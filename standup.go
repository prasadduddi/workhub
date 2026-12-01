package main

// 📝 Stand-up notes, made on this PC: what you wrote in your threads since the
// last working day, what is in progress and what is blocked. The page adds the
// tickets that moved and lets you edit and copy it. Nothing is sent anywhere.

import (
	"net/http"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"time"
)

var attachLine = regexp.MustCompile(`<p>📎[\s\S]*?</p>`)

type standupLine struct {
	Thread string   `json:"thread"`
	Title  string   `json:"title"`
	Ticket string   `json:"ticket,omitempty"` // PAY-201 / AB#4101
	Notes  []string `json:"notes,omitempty"`
}

// lastWorkday: the start of the previous working day (Friday on a Monday).
func lastWorkday(now time.Time) time.Time {
	d := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location()).AddDate(0, 0, -1)
	for d.Weekday() == time.Saturday || d.Weekday() == time.Sunday {
		d = d.AddDate(0, 0, -1)
	}
	return d
}

func (s *Store) standup(since time.Time) (done, doing, blocked []standupLine) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	done, doing, blocked = []standupLine{}, []standupLine{}, []standupLine{}
	for _, w := range s.st.WorkItems {
		if w.Archived {
			continue
		}
		l := standupLine{Thread: w.ID, Title: w.Title, Ticket: w.Jira}
		if w.Ado != 0 {
			l.Ticket = "AB#" + strconv.Itoa(w.Ado)
		}
		var notes []string
		for _, p := range w.Posts {
			if p.Kind != "note" || p.From != "" || p.At.Before(since) { // what you wrote (not captures, emails or documents)
				continue
			}
			if strings.HasPrefix(p.HTML, "<p>📡 Capture on") { // a packet capture's own post
				continue
			}
			t := strings.TrimSpace(p.Text)
			if t == "" { // what you typed: attached files (📎 lines) left out
				t = strings.Join(strings.Fields(tagRe.ReplaceAllString(attachLine.ReplaceAllString(p.HTML, " "), " ")), " ")
			}
			if r := []rune(t); len(r) > 140 {
				t = string(r[:140]) + "…"
			}
			if t != "" {
				notes = append(notes, t)
			}
		}
		if len(notes) > 0 {
			l.Notes = notes[max(0, len(notes)-3):] // the last few say the most
			done = append(done, l)
		}
		l.Notes = nil
		switch {
		case w.Status == "blocked":
			blocked = append(blocked, l)
		case w.Status == "doing" && !w.General:
			doing = append(doing, l)
		}
	}
	byTitle := func(a, b standupLine) int { return strings.Compare(a.Title, b.Title) }
	slices.SortFunc(done, byTitle)
	slices.SortFunc(doing, byTitle)
	slices.SortFunc(blocked, byTitle)
	return
}

// GET /api/work/standup
func (a *App) handleStandup(w http.ResponseWriter, r *http.Request) {
	since := lastWorkday(time.Now())
	done, doing, blocked := a.store.standup(since)
	writeJSON(w, map[string]any{"since": since, "done": done, "doing": doing, "blocked": blocked})
}
