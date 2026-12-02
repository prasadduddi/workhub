package main

import (
	"strings"
	"testing"
	"time"
)

// Merging moves every message (in time order), tags, the ticket and sub-threads;
// the emptied thread goes to the Recycle bin.
func TestMergeThreads(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	a := s.SaveWorkItem(WorkItem{Title: "PAY-1 refunds failing", Tags: []string{"incident"}, Jira: "PAY-1"})
	b := s.SaveWorkItem(WorkItem{Title: "Refund errors on UAT"})
	kid := s.SaveWorkItem(WorkItem{Title: "logs"})
	_ = s.SetWorkParent(kid.ID, a.ID)
	_, _ = s.AddPost(b.ID, Post{Kind: "note", HTML: "<p>first</p>"})
	time.Sleep(2 * time.Millisecond)
	_, _ = s.AddPost(a.ID, Post{Kind: "note", HTML: "<p>second</p>"})
	time.Sleep(2 * time.Millisecond)
	_, _ = s.AddPost(b.ID, Post{Kind: "note", HTML: "<p>third</p>"})

	if err := s.MergeThreads(a.ID, b.ID); err != nil {
		t.Fatal(err)
	}
	if _, ok := s.GetWorkItem(a.ID); ok {
		t.Fatal("the merged thread is still in the list")
	}
	w, _ := s.GetWorkItem(b.ID)
	var order []string
	for _, p := range w.Posts {
		order = append(order, p.HTML)
	}
	if strings.Join(order, "") != "<p>first</p><p>second</p><p>third</p>" {
		t.Fatalf("not in time order: %v", order)
	}
	if !strings.Contains(w.Posts[1].Via, "PAY-1 refunds failing") {
		t.Fatalf("no 'Merged from': %+v", w.Posts[1])
	}
	if w.Jira != "PAY-1" || len(w.Tags) != 1 || w.Tags[0] != "incident" {
		t.Fatalf("ticket / tags not carried: %q %v", w.Jira, w.Tags)
	}
	if k, _ := s.GetWorkItem(kid.ID); k.Parent != b.ID {
		t.Fatalf("sub-thread not moved: %q", k.Parent)
	}
	if err := s.MergeThreads(b.ID, b.ID); err == nil {
		t.Fatal("merged into itself")
	}
}

// A snoozed thread wakes once its time has come, marked until it is opened.
func TestSnoozeWork(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	w := s.SaveWorkItem(WorkItem{Title: "Waiting on the DBA"})
	now := time.Now()
	_ = s.SnoozeWork(w.ID, now.Add(time.Hour))
	s.WakeSnoozed(now)
	if x, _ := s.GetWorkItem(w.ID); x.Woke || x.SnoozeUntil.IsZero() {
		t.Fatal("woke too early")
	}
	s.WakeSnoozed(now.Add(2 * time.Hour))
	if x, _ := s.GetWorkItem(w.ID); !x.Woke || !x.SnoozeUntil.IsZero() {
		t.Fatal("didn't wake")
	}
	s.MarkRead(w.ID)
	if x, _ := s.GetWorkItem(w.ID); x.Woke {
		t.Fatal("still marked after opening")
	}
}
