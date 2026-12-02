package main

import (
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"time"
)

// ThreadTemplate: a thread to start from — "+ New thread ▾" (Incident, Release,
// UAT defect are built into the page; these are the ones the user saved).
type ThreadTemplate struct {
	Name   string   `json:"name"`
	Title  string   `json:"title,omitempty"` // the start of the new thread's name, e.g. "Release: "
	Status string   `json:"status,omitempty"`
	Tags   []string `json:"tags,omitempty"`
	HTML   string   `json:"html,omitempty"` // the first message (a checklist)
}

// TermSet: SSH terminals opened together in one click (e.g. "Morning checks").
type TermSet struct {
	Name string   `json:"name"`
	IDs  []string `json:"ids"`
}

// SetDue puts a due date on a thread ("2006-01-02"; empty: none).
func (s *Store) SetDue(id, due string) error {
	if due != "" {
		if _, err := time.Parse("2006-01-02", due); err != nil {
			return errors.New("the date must look like 2026-12-24")
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	w := s.workItem(id)
	if w == nil {
		return errors.New("thread not found")
	}
	w.Due = due
	s.changed()
	return nil
}

func (a *App) handleWorkDue(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Due string `json:"due"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	if err := a.store.SetDue(r.PathValue("id"), strings.TrimSpace(in.Due)); err != nil {
		writeErr(w, 400, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// MergeThreads moves everything in one thread into another: its messages (in
// time order with the others, each top one marked "Merged from …"), files, tags
// and sub-threads. The emptied thread goes to the 🗑 Recycle bin.
func (s *Store) MergeThreads(fromID, intoID string) error {
	s.mu.Lock()
	src, dst := s.workItem(fromID), s.workItem(intoID)
	if src == nil || dst == nil {
		s.mu.Unlock()
		return errors.New("thread not found")
	}
	if src == dst {
		s.mu.Unlock()
		return errors.New("that is the same thread")
	}
	if src.General {
		s.mu.Unlock()
		return errors.New("the default thread can't be merged away (merge the other one into it)")
	}
	for _, p := range src.Posts {
		if p.Parent == "" {
			p.Via = fmt.Sprintf("Merged from “%s”", src.Title)
		}
		dst.Posts = append(dst.Posts, p)
	}
	slices.SortStableFunc(dst.Posts, func(a, b *Post) int { return a.At.Compare(b.At) })
	for _, f := range src.Files {
		if !hasFile(dst.Files, f.ID) {
			dst.Files = append(dst.Files, f)
		}
	}
	for _, t := range src.Tags {
		if !slices.Contains(dst.Tags, t) {
			dst.Tags = append(dst.Tags, t)
		}
	}
	if dst.Jira == "" {
		dst.Jira = src.Jira
	}
	if dst.Ado == 0 {
		dst.Ado = src.Ado
	}
	for _, x := range s.st.WorkItems {
		if x.Parent == src.ID && x.ID != dst.ID {
			x.Parent = dst.ID
		}
	}
	if dst.Parent == src.ID {
		dst.Parent = src.Parent
	}
	if s.st.Settings.ActiveThread == src.ID {
		s.st.Settings.ActiveThread = dst.ID // captures keep going to the merged thread
	}
	src.Posts, src.Files = nil, nil
	dst.Updated = time.Now()
	s.changed()
	s.mu.Unlock()
	s.DeleteWorkItem(src.ID)
	return nil
}

// SnoozeWork hides a thread until the time (zero: back now).
func (s *Store) SnoozeWork(id string, until time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	w := s.workItem(id)
	if w == nil {
		return errors.New("thread not found")
	}
	w.SnoozeUntil, w.Woke = until, false
	s.changed()
	return nil
}

// WakeSnoozed brings back the threads whose snooze is over, marked until opened.
func (s *Store) WakeSnoozed(now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, w := range s.st.WorkItems {
		if !w.SnoozeUntil.IsZero() && !now.Before(w.SnoozeUntil) {
			w.SnoozeUntil, w.Woke = time.Time{}, true
			s.changed()
		}
	}
}

func (a *App) handleWorkMerge(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Into string `json:"into"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	if err := a.store.MergeThreads(r.PathValue("id"), in.Into); err != nil {
		writeErr(w, 400, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

func (a *App) handleWorkSnooze(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Until time.Time `json:"until"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	if err := a.store.SnoozeWork(r.PathValue("id"), in.Until); err != nil {
		writeErr(w, 404, err)
		return
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// Mentions: the threads with a message linking to this one (🔗 #thread links: …#tasks/<id>).
func (s *Store) Mentions(id string) []map[string]string {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := []map[string]string{}
	ref := "#tasks/" + id
	for _, w := range s.st.WorkItems {
		if w.ID == id {
			continue
		}
		for _, p := range w.Posts {
			if strings.Contains(p.HTML, ref) {
				out = append(out, map[string]string{"id": w.ID, "title": w.Title})
				break
			}
		}
	}
	return out
}

func (a *App) handleWorkMentions(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, a.store.Mentions(r.PathValue("id")))
}

// POST /api/notify: a notice raised by the page (🔔 a command finished in a terminal),
// so it also shows as a Windows notification in the Desktop version.
func (a *App) handlePageNotify(w http.ResponseWriter, r *http.Request) {
	var in struct{ Title, Body, View, Ref string }
	if err := readJSON(r, &in); err != nil || strings.TrimSpace(in.Title) == "" {
		writeErr(w, 400, errors.New("a title is needed"))
		return
	}
	a.notify("terminal", in.Title, in.Body, orDefault(in.View, "terminal"), in.Ref)
	writeJSON(w, map[string]bool{"ok": true})
}
