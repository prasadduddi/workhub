package main

// When Jira or Confluence answers with a web page instead of data (a sign-in or
// proxy page, or an address that isn't the site's root), say so — with the status,
// where it ended up and the page's title — instead of Go's "invalid character '<'".

import (
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"strings"
)

var reTitle = regexp.MustCompile(`(?is)<title[^>]*>(.*?)</title>`)

// webPageAnswer: an error when body is a web page (nil when it looks like data).
func webPageAnswer(service string, status int, at string, body, hint string) error {
	b := strings.TrimSpace(body)
	if !strings.HasPrefix(b, "<") {
		return nil
	}
	page := ""
	if m := reTitle.FindStringSubmatch(b); m != nil {
		page = strings.Join(strings.Fields(html.UnescapeString(m[1])), " ")
		if len(page) > 80 {
			page = page[:80] + "…"
		}
		page = fmt.Sprintf(", page “%s”", page)
	}
	return fmt.Errorf("%s answered with a web page, not data (HTTP %d from %s%s): %s", service, status, at, page, hint)
}

const (
	jiraPageHint = "check the Jira address in Jira settings — the site's root, e.g. https://jira.example.com (not …/secure/…, …/browse/…) — or a sign-in / proxy page is in the way (SSO: use a personal access token, or “Sign in with the browser” in QuietSignal-Desktop)"
	confPageHint = "check the Confluence address in ⚙ Settings → Ask — “same as Jira” means <Jira address>/wiki, which is right only for Atlassian Cloud; on Jira Server / Data Center Confluence has its own address (e.g. https://confluence.example.com) — or a sign-in / proxy page is in the way (SSO: use a personal access token)"
)

// siteRoot: a pasted page link cut back to the site's root (…/secure/Dashboard.jspa,
// …/browse/PAY-1, …/display/SPACE/Page, …/spaces/…, …/pages/…); a context path such
// as /jira or /wiki stays.
func siteRoot(u string) string {
	u = strings.TrimRight(strings.TrimSpace(u), "/")
	p, err := url.Parse(u)
	if err != nil || p.Host == "" {
		return u
	}
	parts := strings.Split(strings.Trim(p.Path, "/"), "/")
	for i, s := range parts {
		switch strings.ToLower(s) {
		case "secure", "browse", "projects", "issues", "jira", "display", "spaces", "pages", "dashboard.action", "plugins", "rest", "login.jsp", "login.action", "people":
			if strings.EqualFold(s, "jira") && i == 0 && (len(parts) == 1 || (!strings.EqualFold(parts[1], "your-work") && !strings.EqualFold(parts[1], "software"))) {
				continue // /jira as a context path (jira.example.com/jira/browse/…)
			}
			p.Path = "/" + strings.Join(parts[:i], "/")
			p.RawQuery, p.Fragment = "", ""
			return strings.TrimRight(p.String(), "/")
		}
	}
	p.RawQuery, p.Fragment = "", ""
	return strings.TrimRight(p.String(), "/")
}

// POST /api/jira/test {base_url, mode, user, token}: the Jira settings window's Test —
// the values as typed (a blank token: the saved one), not saved. Reads who you are
// (/rest/api/2/myself): only a read.
func (a *App) handleJiraTest(w http.ResponseWriter, r *http.Request) {
	var in JiraConfig
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	saved := a.store.JiraConfig()
	if in.Token == "" {
		in.Token = saved.Token
	}
	in.BaseURL = siteRoot(in.BaseURL)
	if in.BaseURL == "" {
		writeErr(w, 400, errors.New("type the Jira address first"))
		return
	}
	if in.Mode != "browser" && in.Token == "" {
		writeErr(w, 400, errors.New("type the token / password first"))
		return
	}
	var me struct {
		Name        string `json:"name"`
		Email       string `json:"emailAddress"`
		DisplayName string `json:"displayName"`
	}
	if err := (&jiraClient{cfg: in}).get0("/rest/api/2/myself", &me); err != nil {
		writeErr(w, 400, err)
		return
	}
	writeJSON(w, map[string]string{"display": me.DisplayName, "user": orDefault(me.Name, me.Email), "base_url": in.BaseURL})
}
