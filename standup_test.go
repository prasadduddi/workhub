package main

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestLastWorkday(t *testing.T) {
	mon := time.Date(2026, 11, 30, 9, 0, 0, 0, time.Local)
	if got := lastWorkday(mon); got.Weekday() != time.Friday || got.Day() != 27 || got.Hour() != 0 {
		t.Fatalf("Monday → %v", got)
	}
	if got := lastWorkday(mon.AddDate(0, 0, 2)); got.Day() != 1 { // Wednesday Dec 2 → Tuesday Dec 1
		t.Fatalf("Wednesday → %v", got)
	}
}

// What you wrote since the last working day (not captures), what is in progress and what is blocked.
func TestStandup(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	a := s.SaveWorkItem(WorkItem{Title: "PAY-201 Refund approval", Status: "doing", Jira: "PAY-201"})
	b := s.SaveWorkItem(WorkItem{Title: "Batch window", Status: "blocked", Ado: 4101})
	s.SaveWorkItem(WorkItem{Title: "Old thing", Status: "doing"})
	s.AddPost(a.ID, Post{Kind: "note", HTML: "<p>Second approver <b>done</b></p>"})
	s.AddPost(a.ID, Post{Kind: "capture", Text: "copied text"})
	s.AddPost(b.ID, Post{Kind: "note", Text: "Waiting for the DBA", From: "Outlook"})
	done, doing, blocked := s.standup(time.Now().Add(-time.Hour))
	if len(done) != 1 || done[0].Ticket != "PAY-201" || len(done[0].Notes) != 1 || done[0].Notes[0] != "Second approver done" {
		t.Fatalf("done: %+v", done)
	}
	if len(doing) != 2 || len(blocked) != 1 || blocked[0].Ticket != "AB#4101" {
		t.Fatalf("doing %+v blocked %+v", doing, blocked)
	}
	if done, _, _ := s.standup(time.Now().Add(time.Hour)); len(done) != 0 {
		t.Fatalf("older posts counted: %+v", done)
	}
}

// A branch for a ticket: made from the remote's default branch; the branch you are on and your files stay.
func TestGitBranch(t *testing.T) {
	if _, err := exec.LookPath("git"); err != nil {
		t.Skip("no git")
	}
	t.Setenv("GIT_CONFIG_GLOBAL", "/dev/null")
	root := t.TempDir()
	server, clone := filepath.Join(root, "server.git"), filepath.Join(root, "clone")
	gitT(t, root, "init", "-q", "--bare", "-b", "main", server)
	gitT(t, root, "clone", "-q", server, clone)
	os.WriteFile(filepath.Join(clone, "a.txt"), []byte("a\n"), 0o644)
	gitT(t, clone, "add", ".")
	gitT(t, clone, "-c", "user.name=T", "-c", "user.email=t@example.com", "commit", "-qm", "a")
	gitT(t, clone, "push", "-q", "origin", "main")
	gitT(t, clone, "remote", "set-head", "origin", "main")
	gitT(t, clone, "checkout", "-qb", "work")
	os.WriteFile(filepath.Join(clone, "a.txt"), []byte("changed\n"), 0o644)
	s, _ := OpenStore(t.TempDir())
	st := s.Settings()
	st.Repos = []string{clone}
	s.SetSettings(st)
	a := &App{store: s}
	code, out := call(t, a.handleGitBranch, "POST", "/", `{"path":`+jsonStr(clone)+`,"name":"feature/PAY-205-refund-limits"}`)
	if code != 200 || out["from"] != "origin/main" {
		t.Fatalf("branch: %d %v", code, out)
	}
	if b := strings.TrimSpace(gitT(t, clone, "rev-parse", "--abbrev-ref", "HEAD")); b != "work" {
		t.Fatalf("switched to %s", b)
	}
	if strings.TrimSpace(gitT(t, clone, "status", "--porcelain")) != "M a.txt" {
		t.Fatal("the working files changed")
	}
	for _, bad := range []string{`{"path":` + jsonStr(clone) + `,"name":"bad name"}`, `{"path":"/elsewhere","name":"x"}`, `{"path":` + jsonStr(clone) + `,"name":"-f"}`} {
		if code, _ := call(t, a.handleGitBranch, "POST", "/", bad); code != 400 {
			t.Fatalf("%s: %d", bad, code)
		}
	}
}

func jsonStr(s string) string { b, _ := json.Marshal(s); return string(b) }
