package main

// Import Markdown (.md) files into threads, as Word documents are imported:
// a file becomes a thread (Import / drop on the thread list), or one message
// in the open thread (drop on it). A thread QuietSignal exported as Markdown is
// split back into its posts (day headings, "**15:04**" times, 📌, replies);
// any other file gets one post per heading. Pictures are not in a .md file
// (only their names), so they are shown as their names.

import (
	"errors"
	"html"
	"path"
	"regexp"
	"strings"
	"time"
)

var (
	mdHeading   = regexp.MustCompile(`^(#{1,6})\s+(.*?)\s*#*\s*$`)
	mdBullet    = regexp.MustCompile(`^(\s*)[-*+]\s+(.*)$`)
	mdNumber    = regexp.MustCompile(`^(\s*)\d+[.)]\s+(.*)$`)
	mdRule      = regexp.MustCompile(`^\s*(?:(?:-\s*){3,}|(?:\*\s*){3,}|(?:_\s*){3,})$`)
	mdTableSep  = regexp.MustCompile(`^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$`)
	mdCode      = regexp.MustCompile("`([^`]+)`")
	mdImage     = regexp.MustCompile(`!\[([^\]]*)\]\(([^)\s]+)[^)]*\)`)
	mdLink      = regexp.MustCompile(`\[([^\]]+)\]\(([^)\s]+)[^)]*\)`)
	mdBold      = regexp.MustCompile(`\*\*(.+?)\*\*|__(.+?)__`)
	mdItalic    = regexp.MustCompile(`(^|[^\w*])\*([^*\s][^*]*?)\*|(^|[^\w])_([^_\s][^_]*?)_`)
	mdStrike    = regexp.MustCompile(`~~(.+?)~~`)
	mdBareURL   = regexp.MustCompile(`(^|[\s(])(https?://[^\s<>"')]+)`)
	mdDayHead   = regexp.MustCompile(`^## (\w+day \d{1,2} \w+ \d{4})$`)
	mdPostTime  = regexp.MustCompile(`^\*\*(\d{2}:\d{2})\*\*( 📌)?$`)
	mdReplyTime = regexp.MustCompile(`^> \*\*↳ (\d{2}:\d{2})\*\*$`)
	mdStatus    = regexp.MustCompile(`^Status: \*\*(.+?)\*\*(.*)$`)
)

// mdInline turns one line of Markdown into HTML (text escaped first).
func mdInline(s string) string {
	var codes []string // `code` is kept as it is: no bold/links inside
	s = mdCode.ReplaceAllStringFunc(s, func(m string) string {
		codes = append(codes, "<code>"+html.EscapeString(m[1:len(m)-1])+"</code>")
		return "\x00" + string(rune('A'+len(codes)-1)) + "\x00"
	})
	s = html.EscapeString(s)
	s = mdImage.ReplaceAllStringFunc(s, func(m string) string {
		p := mdImage.FindStringSubmatch(m)
		name := p[1]
		if name == "" {
			name = path.Base(p[2])
		}
		return "🖼 <i>" + name + "</i>" // the picture itself is not in the .md file
	})
	s = mdLink.ReplaceAllStringFunc(s, func(m string) string {
		p := mdLink.FindStringSubmatch(m)
		u := html.UnescapeString(p[2])
		if !strings.HasPrefix(u, "http://") && !strings.HasPrefix(u, "https://") && !strings.HasPrefix(u, "mailto:") {
			return p[1] // a link to a file beside the .md: only its text
		}
		return `<a href="` + html.EscapeString(u) + `" target="_blank" rel="noopener">` + p[1] + `</a>`
	})
	s = mdBareURL.ReplaceAllStringFunc(s, func(m string) string {
		p := mdBareURL.FindStringSubmatch(m)
		if strings.Contains(s, `href="`+p[2]) {
			return m
		}
		return p[1] + `<a href="` + p[2] + `" target="_blank" rel="noopener">` + p[2] + `</a>`
	})
	s = mdBold.ReplaceAllString(s, "<b>$1$2</b>")
	s = mdItalic.ReplaceAllString(s, "$1$3<i>$2$4</i>")
	s = mdStrike.ReplaceAllString(s, "<s>$1</s>")
	for i, c := range codes {
		s = strings.Replace(s, "\x00"+string(rune('A'+i))+"\x00", c, 1)
	}
	return s
}

// mdToHTML turns Markdown into the HTML a thread message uses: headings,
// paragraphs (line breaks kept), lists (nested by indent), code blocks,
// quotes, tables and lines.
func mdToHTML(md string) string {
	lines := strings.Split(strings.ReplaceAll(md, "\r\n", "\n"), "\n")
	var b strings.Builder
	var para []string
	flush := func() {
		if len(para) > 0 {
			b.WriteString("<p>" + strings.Join(para, "<br>") + "</p>")
			para = nil
		}
	}
	for i := 0; i < len(lines); i++ {
		l := lines[i]
		t := strings.TrimSpace(l)
		switch {
		case t == "":
			flush()
		case strings.HasPrefix(t, "```") || strings.HasPrefix(t, "~~~"):
			flush()
			fence := t[:3]
			var code []string
			for i++; i < len(lines) && !strings.HasPrefix(strings.TrimSpace(lines[i]), fence); i++ {
				code = append(code, lines[i])
			}
			b.WriteString("<pre>" + html.EscapeString(strings.Join(code, "\n")) + "</pre>")
		case mdHeading.MatchString(t):
			flush()
			m := mdHeading.FindStringSubmatch(t)
			n := string(rune('0' + min(len(m[1]), 3))) // h1–h3, as Word import and the editor use
			b.WriteString("<h" + n + ">" + mdInline(m[2]) + "</h" + n + ">")
		case mdRule.MatchString(t):
			flush()
			b.WriteString("<hr>")
		case strings.HasPrefix(t, ">"):
			flush()
			var q []string
			for ; i < len(lines) && strings.HasPrefix(strings.TrimSpace(lines[i]), ">"); i++ {
				q = append(q, strings.TrimPrefix(strings.TrimPrefix(strings.TrimSpace(lines[i]), ">"), " "))
			}
			i--
			b.WriteString("<blockquote>" + mdToHTML(strings.Join(q, "\n")) + "</blockquote>")
		case mdBullet.MatchString(l) || mdNumber.MatchString(l):
			flush()
			var items []string
			for ; i < len(lines) && (mdBullet.MatchString(lines[i]) || mdNumber.MatchString(lines[i]) || (strings.TrimSpace(lines[i]) != "" && strings.HasPrefix(lines[i], "  ") && len(items) > 0)); i++ {
				items = append(items, lines[i])
			}
			i--
			b.WriteString(mdList(items))
		case strings.Contains(t, "|") && i+1 < len(lines) && mdTableSep.MatchString(lines[i+1]):
			flush()
			row := func(s string) []string {
				s = strings.Trim(strings.TrimSpace(s), "|")
				cells := strings.Split(s, "|")
				for k := range cells {
					cells[k] = mdInline(strings.TrimSpace(cells[k]))
				}
				return cells
			}
			b.WriteString("<table><tr><th>" + strings.Join(row(t), "</th><th>") + "</th></tr>")
			for i += 2; i < len(lines) && strings.Contains(lines[i], "|") && strings.TrimSpace(lines[i]) != ""; i++ {
				b.WriteString("<tr><td>" + strings.Join(row(lines[i]), "</td><td>") + "</td></tr>")
			}
			i--
			b.WriteString("</table>")
		default:
			para = append(para, mdInline(t))
		}
	}
	flush()
	return b.String()
}

// mdList: list lines → <ul>/<ol>, a deeper indent starting a list inside the item before.
func mdList(lines []string) string {
	indent := func(s string) int { return len(s) - len(strings.TrimLeft(strings.ReplaceAll(s, "\t", "    "), " ")) }
	var b strings.Builder
	type open struct {
		tag    string
		indent int
	}
	var stack []open
	for _, l := range lines {
		l = strings.ReplaceAll(l, "\t", "    ")
		tag, text := "ul", ""
		if m := mdBullet.FindStringSubmatch(l); m != nil {
			text = m[2]
		} else if m := mdNumber.FindStringSubmatch(l); m != nil {
			tag, text = "ol", m[2]
		} else { // a continued line of the item before
			b.WriteString("<br>" + mdInline(strings.TrimSpace(l)))
			continue
		}
		in := indent(l)
		for len(stack) > 0 && in < stack[len(stack)-1].indent {
			b.WriteString("</li></" + stack[len(stack)-1].tag + ">")
			stack = stack[:len(stack)-1]
		}
		if len(stack) > 0 && in == stack[len(stack)-1].indent && tag != stack[len(stack)-1].tag { // bullets, then numbers: a new list
			b.WriteString("</li></" + stack[len(stack)-1].tag + ">")
			stack = stack[:len(stack)-1]
		}
		if len(stack) == 0 || in > stack[len(stack)-1].indent {
			b.WriteString("<" + tag + ">")
			stack = append(stack, open{tag, in})
		} else {
			b.WriteString("</li>")
		}
		b.WriteString("<li>" + mdInline(text))
	}
	for len(stack) > 0 {
		b.WriteString("</li></" + stack[len(stack)-1].tag + ">")
		stack = stack[:len(stack)-1]
	}
	return b.String()
}

type mdPost struct {
	at     time.Time
	pinned bool
	reply  bool
	md     []string
}

// readMarkdownThread reads a .md file: its title, status, Jira key and posts.
func readMarkdownThread(name, md string) (title, status, jira string, posts []mdPost) {
	lines := strings.Split(strings.ReplaceAll(md, "\r\n", "\n"), "\n")
	base := path.Base(strings.ReplaceAll(name, `\`, "/"))
	title = strings.TrimSuffix(base, path.Ext(base))
	start := 0
	for start < len(lines) && strings.TrimSpace(lines[start]) == "" {
		start++
	}
	if start < len(lines) && strings.HasPrefix(lines[start], "# ") {
		title = strings.TrimSpace(lines[start][2:])
		start++
	}
	for i := start; i < len(lines) && i < start+3; i++ { // "Status: **In progress** · Updated … · Jira: PAY-1" (QuietSignal's export)
		if m := mdStatus.FindStringSubmatch(strings.TrimSpace(lines[i])); m != nil {
			status = map[string]string{"To do": "todo", "In progress": "doing", "Blocked": "blocked", "Done": "done"}[m[1]]
			if k := strings.Index(m[2], "Jira: "); k >= 0 {
				jira = strings.Fields(m[2][k+6:] + " ")[0]
			}
			lines[i] = ""
		}
	}
	lines = lines[start:]

	exported := false
	for _, l := range lines {
		exported = exported || mdDayHead.MatchString(l)
	}
	if exported { // QuietSignal's own export: day headings, "**15:04**" posts, "> **↳ 15:04**" replies
		var day time.Time
		skip := false
		for i := 0; i < len(lines); i++ {
			l := lines[i]
			switch {
			case strings.HasPrefix(l, "## "):
				skip = strings.HasPrefix(l, "## 📌") // the pinned list repeats posts: they are marked 📌 below
				if m := mdDayHead.FindStringSubmatch(l); m != nil {
					day, _ = time.ParseInLocation("Monday 2 January 2006", m[1], time.Local)
				}
			case skip:
			case mdPostTime.MatchString(l):
				m := mdPostTime.FindStringSubmatch(l)
				posts = append(posts, mdPost{at: atTime(day, m[1]), pinned: m[2] != ""})
			case mdReplyTime.MatchString(l):
				m := mdReplyTime.FindStringSubmatch(l)
				r := mdPost{at: atTime(day, m[1]), reply: true}
				for i++; i < len(lines) && strings.HasPrefix(lines[i], ">"); i++ {
					r.md = append(r.md, strings.TrimPrefix(strings.TrimPrefix(lines[i], ">"), " "))
				}
				i--
				posts = append(posts, r)
			case len(posts) > 0:
				posts[len(posts)-1].md = append(posts[len(posts)-1].md, l)
			}
		}
		return
	}
	// any other file: one post per heading, at the highest level it uses
	level := ""
	for _, h := range []string{"# ", "## ", "### "} {
		for _, l := range lines {
			if level == "" && strings.HasPrefix(l, h) {
				level = h
			}
		}
	}
	fence := false
	for _, l := range lines {
		if strings.HasPrefix(strings.TrimSpace(l), "```") {
			fence = !fence
		}
		if len(posts) == 0 || (!fence && level != "" && strings.HasPrefix(l, level)) {
			posts = append(posts, mdPost{})
		}
		posts[len(posts)-1].md = append(posts[len(posts)-1].md, l)
	}
	return
}

func atTime(day time.Time, hm string) time.Time {
	t, err := time.ParseInLocation("15:04", hm, time.Local)
	if day.IsZero() || err != nil {
		return time.Now()
	}
	return time.Date(day.Year(), day.Month(), day.Day(), t.Hour(), t.Minute(), 0, 0, time.Local)
}

func isMarkdownName(name string) bool {
	ext := strings.ToLower(path.Ext(name))
	return ext == ".md" || ext == ".markdown"
}

// ImportMarkdown makes a thread from a .md file.
func (s *Store) ImportMarkdown(name string, data []byte) (WorkItem, error) {
	title, status, jira, posts := readMarkdownThread(name, string(data))
	if len(posts) == 0 {
		return WorkItem{}, errors.New(name + ": the file is empty")
	}
	w := s.SaveWorkItem(WorkItem{Title: title, Status: orDefault(status, "todo"), Jira: orDefault(jira, jiraKeyOf(title))})
	lastTop := ""
	for _, p := range posts {
		h := mdToHTML(strings.Join(p.md, "\n"))
		if strings.TrimSpace(tagRe.ReplaceAllString(h, "")) == "" {
			continue
		}
		post := Post{Kind: "note", HTML: h, Pinned: p.pinned}
		if !p.at.IsZero() {
			post.At = p.at
		}
		if p.reply {
			post.Parent = lastTop
		}
		added, err := s.AddPost(w.ID, post)
		if err == nil && added.Parent == "" {
			lastTop = added.ID
		}
	}
	got, _ := s.GetWorkItem(w.ID)
	return got, nil
}

// ImportMarkdownInto adds a .md file to a thread as one message, the file attached.
func (s *Store) ImportMarkdownInto(id, name string, data []byte, fileLink func(Attachment) string) (Post, error) {
	if _, ok := s.GetWorkItem(id); !ok {
		return Post{}, errors.New("thread not found")
	}
	base := path.Base(strings.ReplaceAll(name, `\`, "/"))
	title, _, _, _ := readMarkdownThread(name, string(data))
	md := string(data)
	if l := strings.SplitN(strings.TrimLeft(md, "\r\n "), "\n", 2); strings.HasPrefix(l[0], "# ") { // the title goes in the first line
		md = ""
		if len(l) > 1 {
			md = l[1]
		}
	}
	var b strings.Builder
	b.WriteString("<p>📝 <b>" + html.EscapeString(title) + "</b></p>" + mdToHTML(md))
	if at, err := s.storeAttachment(base, data); err == nil {
		_ = s.AddWorkFile(id, at)
		b.WriteString(`<p>📎 <a href="` + html.EscapeString(fileLink(at)) + `">` + html.EscapeString(at.Name) + `</a></p>`)
	}
	return s.AddPost(id, Post{Kind: "note", HTML: b.String(), From: "Markdown"})
}
