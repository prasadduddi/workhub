package main

import (
	"strings"
	"testing"
)

func TestFactsAndCmdHistory(t *testing.T) {
	if got := factsText("OS: Linux 5.14\nRelease: \nUp: 10:00 up 3 days\nCPUs: 8\nnoise without colon\n"); got != "OS: Linux 5.14\nUp: 10:00 up 3 days\nCPUs: 8" {
		t.Fatalf("facts: %q", got)
	}
	s, _ := OpenStore(t.TempDir())
	if s.AddCmd("e1", "ls -l") {
		t.Fatal("kept with the setting off")
	}
	st := s.Settings()
	st.CmdHistoryOn = true
	s.SetSettings(st)
	s.AddCmd("e1", "ls -l")
	s.AddCmd("e1", "ls -l") // the same again: one line
	s.AddCmd("e2", "df -h")
	s.AddCmd("e2", "  ")
	h := s.CmdHistory()
	if len(h) != 2 || h[0].Cmd != "df -h" || h[1].Cmd != "ls -l" {
		t.Fatalf("history: %+v", h)
	}
	for i := 0; i < 3100; i++ {
		s.AddCmd("e3", "echo "+strings.Repeat("x", i%7)+string(rune('a'+i%26)))
	}
	if n := len(s.CmdHistory()); n != 3000 {
		t.Fatalf("not capped: %d", n)
	}
	s.ClearCmdHistory()
	if len(s.CmdHistory()) != 0 {
		t.Fatal("not cleared")
	}
}
