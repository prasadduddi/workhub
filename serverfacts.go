package main

// 🖥 Server facts and 🕘 command history — both off unless switched on in Settings.
//
// Facts: right after an SSH login, one read-only command collects the OS, uptime,
// CPUs, disk and memory, kept with the connection (shown in its details). Never on
// PROD: nothing runs there without being asked.
//
// History: the commands you type in SSH terminals (what the page saw you type,
// never at a password prompt), per server, newest first, at most 3,000.

import (
	"net/http"
	"strings"
	"time"

	"golang.org/x/crypto/ssh"
)

const factsCmd = `echo "OS: $(uname -sr 2>/dev/null)"; ` +
	`echo "Release: $(grep -m1 PRETTY_NAME /etc/os-release 2>/dev/null | cut -d= -f2 | tr -d '\"')"; ` +
	`echo "Up: $(uptime 2>/dev/null | sed 's/^ *//')"; ` +
	`echo "CPUs: $(nproc 2>/dev/null || getconf _NPROCESSORS_ONLN 2>/dev/null)"; ` +
	`echo "Disk /: $(df -hP / 2>/dev/null | awk 'NR==2{print $3" used of "$2" ("$5")"}')"; ` +
	`echo "Memory: $(free -m 2>/dev/null | awk '/^Mem:/{print $2" MB"}')"`

// collectFacts runs factsCmd (10 s at most) and keeps the lines that have a value.
func (a *App) collectFacts(c *ssh.Client, e Entry) {
	if !a.store.Settings().ServerFacts || isProdEntry(e) {
		return
	}
	s, err := c.NewSession()
	if err != nil {
		return
	}
	defer s.Close()
	done := make(chan []byte, 1)
	go func() { out, _ := s.Output(factsCmd); done <- out }()
	var out []byte
	select {
	case out = <-done:
	case <-time.After(10 * time.Second):
		return
	}
	a.store.SetFacts(e.ID, factsText(string(out)))
}

func factsText(out string) string {
	var keep []string
	for _, l := range strings.Split(out, "\n") {
		k, v, ok := strings.Cut(strings.TrimSpace(l), ":")
		if ok && strings.TrimSpace(v) != "" && len(k) < 12 {
			keep = append(keep, k+":"+strings.TrimRight(v, " "))
		}
	}
	s := strings.Join(keep, "\n")
	if len(s) > 2000 {
		s = s[:2000]
	}
	return s
}

func (s *Store) SetFacts(id, facts string) {
	if facts == "" {
		return
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, e := range s.st.Entries {
		if e.ID == id {
			e.Facts, e.FactsAt = facts, time.Now()
			s.changed()
			return
		}
	}
}

// ---- 🕘 command history ----

type CmdHist struct {
	Entry string    `json:"entry"`
	Cmd   string    `json:"cmd"`
	At    time.Time `json:"at"`
}

func (s *Store) AddCmd(entry, cmd string) bool {
	cmd = strings.TrimSpace(cmd)
	s.mu.Lock()
	defer s.mu.Unlock()
	if !s.st.Settings.CmdHistoryOn || cmd == "" || len(cmd) > 2000 {
		return false
	}
	h := s.st.CmdHistory
	if n := len(h); n > 0 && h[n-1].Entry == entry && h[n-1].Cmd == cmd { // the same again: just newer
		h[n-1].At = time.Now()
	} else {
		h = append(h, CmdHist{Entry: entry, Cmd: cmd, At: time.Now()})
	}
	if len(h) > 3000 {
		h = append([]CmdHist(nil), h[len(h)-3000:]...)
	}
	s.st.CmdHistory = h
	s.changed()
	return true
}

func (s *Store) CmdHistory() []CmdHist {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]CmdHist, 0, len(s.st.CmdHistory))
	for i := len(s.st.CmdHistory) - 1; i >= 0; i-- { // newest first
		out = append(out, s.st.CmdHistory[i])
	}
	return out
}

func (s *Store) ClearCmdHistory() {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.st.CmdHistory = nil
	s.changed()
}

func (a *App) handleCmdHistGet(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, a.store.CmdHistory())
}

func (a *App) handleCmdHistAdd(w http.ResponseWriter, r *http.Request) {
	var in struct{ Entry, Cmd string }
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	writeJSON(w, map[string]bool{"kept": a.store.AddCmd(in.Entry, in.Cmd)})
}

func (a *App) handleCmdHistClear(w http.ResponseWriter, r *http.Request) {
	a.store.ClearCmdHistory()
	writeJSON(w, map[string]bool{"ok": true})
}
