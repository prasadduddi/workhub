package main

import (
	"strings"
	"testing"
	"time"
)

func TestMarkdownToHTML(t *testing.T) {
	md := "## Steps\n\nRun **this** and *that* ~~not~~ `a*b*c`.\nSecond line, see https://jira.example.com/browse/PAY-1\n\n" +
		"- one\n- two\n  - two a\n1. first\n\n```\n<b>raw</b>\n```\n\n> quoted\n\n| Host | Port |\n|---|---|\n| app01 | 22 |\n\n" +
		"[docs](https://wiki.example.com/x) [file](notes.txt) ![shot](files/a.png) <script>x</script>"
	got := mdToHTML(md)
	for _, want := range []string{
		"<h2>Steps</h2>", "<b>this</b>", "<i>that</i>", "<s>not</s>", "<code>a*b*c</code>", "<br>Second line",
		`<a href="https://jira.example.com/browse/PAY-1"`, "<ul><li>one</li><li>two<ul><li>two a</li></ul></li></ul>", "<ol><li>first</li></ol>",
		"<pre>&lt;b&gt;raw&lt;/b&gt;</pre>", "<blockquote><p>quoted</p></blockquote>", "<tr><th>Host</th><th>Port</th></tr><tr><td>app01</td><td>22</td></tr>",
		`<a href="https://wiki.example.com/x" target="_blank" rel="noopener">docs</a>`, " file ", "🖼 <i>shot</i>", "&lt;script&gt;",
	} {
		if !strings.Contains(got, want) {
			t.Errorf("missing %q in\n%s", want, got)
		}
	}
	if strings.Contains(got, "<script>") || strings.Contains(got, `href="notes.txt"`) {
		t.Errorf("unsafe: %s", got)
	}
}

// A thread exported as Markdown comes back as the same posts: times, 📌, replies, status, Jira.
func TestMarkdownRoundTrip(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	w := s.SaveWorkItem(WorkItem{Title: "Refund limits", Status: "blocked", Jira: "PAY-205"})
	at := time.Date(2026, 11, 27, 9, 30, 0, 0, time.Local)
	p1, _ := s.AddPost(w.ID, Post{Kind: "note", HTML: "<p>First <b>bold</b></p><ul><li>a</li><li>b</li></ul>", At: at, Pinned: true})
	s.AddPost(w.ID, Post{Kind: "note", HTML: "<p>a reply</p>", At: at.Add(5 * time.Minute), Parent: p1.ID})
	s.AddPost(w.ID, Post{Kind: "note", HTML: "<p>Next day</p>", At: at.Add(25 * time.Hour)})
	w, _ = s.GetWorkItem(w.ID)
	md, _ := s.threadMarkdown(w, "")

	got, err := s.ImportMarkdown("x.md", []byte(md))
	if err != nil {
		t.Fatal(err)
	}
	if got.Title != "Refund limits" || got.Status != "blocked" || got.Jira != "PAY-205" || len(got.Posts) != 3 {
		t.Fatalf("thread: %q %q %q %d posts\n%s", got.Title, got.Status, got.Jira, len(got.Posts), md)
	}
	a, r, c := got.Posts[0], got.Posts[1], got.Posts[2]
	if !a.Pinned || !a.At.Equal(at) || !strings.Contains(a.HTML, "<b>bold</b>") || !strings.Contains(a.HTML, "<li>b</li>") {
		t.Errorf("first post: %+v", a)
	}
	if r.Parent != a.ID || !strings.Contains(r.HTML, "a reply") || !r.At.Equal(at.Add(5*time.Minute)) {
		t.Errorf("reply: %+v", r)
	}
	if c.Parent != "" || !strings.Contains(c.HTML, "Next day") || !c.At.Equal(at.Add(25*time.Hour)) {
		t.Errorf("next day: %+v", c)
	}
}

// Any other .md: the title from "# ", one post per heading; into a thread: one message with the file attached.
func TestMarkdownImportPlainAndInto(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	md := "# Release PAY-301 checklist\n\nIntro text\n\n## Before\n- backup\n\n```\n## not a heading\n```\n\n## After\nsmoke test\n"
	w, err := s.ImportMarkdown("checklist.md", []byte(md))
	if err != nil {
		t.Fatal(err)
	}
	if w.Title != "Release PAY-301 checklist" || w.Jira != "PAY-301" || len(w.Posts) != 3 || !strings.Contains(w.Posts[1].HTML, "## not a heading") {
		t.Fatalf("plain: %q %q %d %+v", w.Title, w.Jira, len(w.Posts), w.Posts)
	}
	if _, err := s.ImportMarkdown("empty.md", []byte("\n")); err == nil {
		t.Error("an empty file made a thread")
	}
	if w2, _ := s.ImportMarkdown("notes.md", []byte("just a line")); w2.Title != "notes" {
		t.Errorf("no heading: title %q", w2.Title)
	}
	p, err := s.ImportMarkdownInto(w.ID, "checklist.md", []byte(md), func(a Attachment) string { return "/f/" + a.ID })
	if err != nil {
		t.Fatal(err)
	}
	w, _ = s.GetWorkItem(w.ID)
	if !strings.HasPrefix(p.HTML, "<p>📝 <b>Release PAY-301 checklist</b></p><p>Intro text</p><h2>Before</h2>") || len(w.Files) != 1 || !strings.Contains(p.HTML, "/f/"+w.Files[0].ID) {
		t.Fatalf("into: %s", p.HTML)
	}
}
