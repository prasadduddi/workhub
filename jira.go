package main

// Jira page: tracked issues shown as a tree with their pull requests (from
// Jira's development panel and remote links) and their "CM-" items
// (sub-tasks and linked issues whose key or summary starts with a prefix).

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"sort"
	"strings"
	"sync"
	"time"
)

type JiraConfig struct {
	BaseURL     string   `json:"base_url"`
	Mode        string   `json:"mode"`  // cloud (email + API token), server (personal access token), basic, browser (Desktop: signed-in window)
	User        string   `json:"user"`  // email or username
	Token       string   `json:"token"` // never sent to the page
	ChildPrefix string   `json:"child_prefix"`
	NoMine      bool     `json:"no_mine,omitempty"` // don't add my completed issues automatically
	Removed     []string `json:"removed,omitempty"` // completed issues the user removed: not added again
}

type JiraPR struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Status string `json:"status"` // OPEN, MERGED, DECLINED
	Repo   string `json:"repo,omitempty"`
	Author string `json:"author,omitempty"`
}

type JiraChild struct {
	Key      string `json:"key"`
	Summary  string `json:"summary"`
	Status   string `json:"status"`
	Type     string `json:"type"`
	URL      string `json:"url"`
	Relation string `json:"relation"`        // sub-task or the link name
	Start    string `json:"start,omitempty"` // CM implementation window, from the CM issue's planned start/end fields
	End      string `json:"end,omitempty"`
}

type JiraIssue struct {
	Key      string      `json:"key"`
	Summary  string      `json:"summary"`
	Status   string      `json:"status"`
	Type     string      `json:"type"`
	Assignee string      `json:"assignee"`
	URL      string      `json:"url"`
	PRs      []JiraPR    `json:"prs"`
	Children []JiraChild `json:"children"`           // CM- items (sub-tasks / linked issues with the prefix)
	Kids     []JiraChild `json:"kids,omitempty"`     // child work items: all sub-tasks and issues whose parent is this one
	Done     bool        `json:"done,omitempty"`     // status category "Done"
	Resolved string      `json:"resolved,omitempty"` // resolution date from Jira
	Updated  string      `json:"updated,omitempty"`  // last change in Jira (RFC 3339)
	Mine     bool        `json:"mine,omitempty"`     // added automatically as one of my completed issues
	Error    string      `json:"error,omitempty"`
	Fetched  time.Time   `json:"fetched,omitzero"`
	Added    time.Time   `json:"added"`
}

var jiraKeyRe = regexp.MustCompile(`\b([A-Z][A-Z0-9_]+-\d+)\b`)

// parseJiraRef accepts "PAY-123" or a link like https://jira.corp/browse/PAY-123.
func parseJiraRef(s string) (key, base string) {
	s = strings.TrimSpace(s)
	if u, err := url.Parse(s); err == nil && u.Host != "" {
		if m := jiraKeyRe.FindString(strings.ToUpper(u.Path + " " + u.RawQuery)); m != "" {
			p := u.Path
			if i := strings.Index(p, "/browse/"); i >= 0 {
				p = p[:i]
			} else if i := strings.Index(p, "/projects/"); i >= 0 {
				p = p[:i]
			} else {
				p = ""
			}
			return m, strings.TrimRight(u.Scheme+"://"+u.Host+p, "/")
		}
	}
	return jiraKeyRe.FindString(strings.ToUpper(s)), ""
}

// ---- store ----

func (s *Store) JiraConfig() JiraConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	c := s.st.Jira
	if c.ChildPrefix == "" {
		c.ChildPrefix = "CM-"
	}
	return c
}

func (s *Store) SetJiraConfig(c JiraConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if c.Token == "" { // blank keeps the saved token
		c.Token = s.st.Jira.Token
	}
	c.Removed = s.st.Jira.Removed
	c.BaseURL = siteRoot(c.BaseURL) // a pasted page link: its site
	s.st.Jira = c
	s.changed()
}

func (s *Store) JiraIssues() []JiraIssue {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]JiraIssue, 0, len(s.st.JiraIssues))
	for _, j := range s.st.JiraIssues {
		out = append(out, *j)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Added.After(out[j].Added) })
	return out
}

func (s *Store) putJiraIssue(j JiraIssue) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, x := range s.st.JiraIssues {
		if x.Key == j.Key {
			j.Added, j.Mine = x.Added, x.Mine || j.Mine
			*x = j
			s.changed()
			return
		}
	}
	if j.Added.IsZero() {
		j.Added = time.Now()
	}
	s.st.JiraIssues = append(s.st.JiraIssues, &j)
	s.changed()
}

func (s *Store) removeJiraIssue(key string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, x := range s.st.JiraIssues {
		if x.Key == key {
			if x.Mine && !slices.Contains(s.st.Jira.Removed, key) {
				s.st.Jira.Removed = append(s.st.Jira.Removed, key)
			}
			s.st.JiraIssues = append(s.st.JiraIssues[:i], s.st.JiraIssues[i+1:]...)
			s.changed()
			return
		}
	}
}

// ---- Jira REST ----
//
// Everything that runs by itself only READS from Jira: jiraClient.get sends GET
// requests through readOnlyJira, which refuses anything else. The only changes
// are the Jira page's buttons (status, comment, assign — jirawrite.go), each
// sent when it is pressed. "Stop tracking" only removes it from QuietSignal.

// readOnlyJira refuses any request to Jira that could change something.
type readOnlyJira struct{ next http.RoundTripper }

func (t readOnlyJira) RoundTrip(r *http.Request) (*http.Response, error) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		return nil, fmt.Errorf("QuietSignal only reads from Jira (refused %s %s)", r.Method, r.URL.Path)
	}
	next := t.next
	if next == nil {
		next = http.DefaultTransport
	}
	return next.RoundTrip(r)
}

type jiraClient struct {
	cfg  JiraConfig
	http *http.Client
}

func (c *jiraClient) get(path string, out any) error {
	err := c.get0(path, out)
	noteErr("Jira", err) // for the support report
	return err
}

func (c *jiraClient) get0(path string, out any) error {
	if c.cfg.Mode == "browser" {
		return c.browserGet(path, out)
	}
	req, _ := http.NewRequest(http.MethodGet, c.cfg.BaseURL+path, nil)
	req.Header.Set("Accept", "application/json")
	switch c.cfg.Mode {
	case "server":
		req.Header.Set("Authorization", "Bearer "+c.cfg.Token)
	default: // cloud (email + API token) and basic (username + password)
		req.Header.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(c.cfg.User+":"+c.cfg.Token)))
	}
	hc := http.Client{Timeout: 30 * time.Second}
	if c.http != nil {
		hc = *c.http
	}
	hc.Transport = readOnlyJira{next: hc.Transport} // reads only, whatever happens elsewhere
	resp, err := hc.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	body, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	switch {
	case resp.StatusCode == 401:
		return errors.New("Jira refused the login (401): check the email/username and token in Jira settings")
	case resp.StatusCode == 403:
		return errors.New("Jira says you don't have access (403)")
	case resp.StatusCode == 404:
		return errors.New("not found in Jira (404): check the key and the Jira address")
	case resp.StatusCode >= 300:
		return fmt.Errorf("Jira answered %s", resp.Status)
	}
	if err := webPageAnswer("Jira", resp.StatusCode, resp.Request.URL.String(), string(body), jiraPageHint); err != nil {
		return err
	}
	return json.Unmarshal(body, out)
}

type jiraStatus struct {
	Name     string `json:"name"`
	Category struct {
		Key string `json:"key"`
	} `json:"statusCategory"`
}

type jiraFields struct {
	Summary   string                `json:"summary"`
	Status    jiraStatus            `json:"status"`
	Resolved  string                `json:"resolutiondate"`
	Updated   string                `json:"updated"`
	IssueType struct{ Name string } `json:"issuetype"`
	Assignee  *struct {
		DisplayName string `json:"displayName"`
	} `json:"assignee"`
	Subtasks []struct {
		Key    string `json:"key"`
		Fields struct {
			Summary   string                `json:"summary"`
			Status    struct{ Name string } `json:"status"`
			IssueType struct{ Name string } `json:"issuetype"`
		} `json:"fields"`
	} `json:"subtasks"`
	IssueLinks []struct {
		Type struct {
			Inward  string `json:"inward"`
			Outward string `json:"outward"`
		} `json:"type"`
		InwardIssue, OutwardIssue *struct {
			Key    string `json:"key"`
			Fields struct {
				Summary   string                `json:"summary"`
				Status    struct{ Name string } `json:"status"`
				IssueType struct{ Name string } `json:"issuetype"`
			} `json:"fields"`
		}
	} `json:"issuelinks"`
}

var prURLRe = regexp.MustCompile(`(?i)/pull/\d+|/pull-requests/\d+|/merge_requests/\d+|/pullrequests?/\d+`)

// fetchJira reads one issue with its pull requests and prefixed children.
func fetchJira(cfg JiraConfig, key string) JiraIssue {
	j := JiraIssue{Key: key, URL: cfg.BaseURL + "/browse/" + key, Fetched: time.Now(), PRs: []JiraPR{}, Children: []JiraChild{}}
	if cfg.BaseURL == "" {
		j.Error = "set the Jira address in Jira settings first"
		return j
	}
	c := &jiraClient{cfg: cfg, http: &http.Client{Timeout: 20 * time.Second}}
	var issue struct {
		ID     string     `json:"id"`
		Key    string     `json:"key"`
		Fields jiraFields `json:"fields"`
	}
	if err := c.get("/rest/api/2/issue/"+url.PathEscape(key)+"?fields=summary,status,issuetype,assignee,subtasks,issuelinks,resolutiondate,updated", &issue); err != nil {
		j.Error = err.Error()
		return j
	}
	f := issue.Fields
	j.Summary, j.Status, j.Type = f.Summary, f.Status.Name, f.IssueType.Name
	j.Done, j.Resolved = f.Status.Category.Key == "done", f.Resolved
	if t, err := time.Parse("2006-01-02T15:04:05.000-0700", f.Updated); err == nil {
		j.Updated = t.Format(time.RFC3339)
	}
	if f.Assignee != nil {
		j.Assignee = f.Assignee.DisplayName
	}
	prefix := strings.ToUpper(strings.TrimSpace(orDefault(cfg.ChildPrefix, "CM-")))
	wanted := func(k, summary string) bool { // only issues whose key starts with the prefix (CM-1234)
		return prefix == "*" || strings.HasPrefix(strings.ToUpper(k), prefix)
	}
	for _, st := range f.Subtasks {
		if wanted(st.Key, st.Fields.Summary) {
			j.Children = append(j.Children, JiraChild{st.Key, st.Fields.Summary, st.Fields.Status.Name, st.Fields.IssueType.Name, cfg.BaseURL + "/browse/" + st.Key, "sub-task", "", ""})
		}
	}
	for _, l := range f.IssueLinks {
		other, rel := l.OutwardIssue, l.Type.Outward
		if other == nil {
			other, rel = l.InwardIssue, l.Type.Inward
		}
		if other != nil && wanted(other.Key, other.Fields.Summary) {
			j.Children = append(j.Children, JiraChild{other.Key, other.Fields.Summary, other.Fields.Status.Name, other.Fields.IssueType.Name, cfg.BaseURL + "/browse/" + other.Key, rel, "", ""})
		}
	}

	for i := range j.Children {
		j.Children[i].Start, j.Children[i].End = cmWindow(c, j.Children[i].Key)
	}

	// Child work items: every sub-task, plus issues whose parent is this one
	// (an epic's stories on Jira Cloud; "Epic Link" on older Jira Server).
	seenKid := map[string]bool{}
	for _, st := range f.Subtasks {
		seenKid[st.Key] = true
		j.Kids = append(j.Kids, JiraChild{st.Key, st.Fields.Summary, st.Fields.Status.Name, st.Fields.IssueType.Name, cfg.BaseURL + "/browse/" + st.Key, "sub-task", "", ""})
	}
	kids, err := searchChildren(cfg, "parent = "+key+" ORDER BY created ASC")
	if err != nil || (len(kids) == 0 && strings.EqualFold(j.Type, "epic")) {
		kids, _ = searchChildren(cfg, `"Epic Link" = `+key+" ORDER BY created ASC")
	}
	for _, k := range kids {
		if !seenKid[k.Key] {
			seenKid[k.Key] = true
			k.URL = cfg.BaseURL + "/browse/" + k.Key
			j.Kids = append(j.Kids, k)
		}
	}

	// Pull requests from the development panel (GitHub, Bitbucket, GitLab…).
	seen := map[string]bool{}
	var summary struct {
		Summary struct {
			PullRequest struct {
				ByInstanceType map[string]any `json:"byInstanceType"`
			} `json:"pullrequest"`
		} `json:"summary"`
	}
	types := []string{}
	if c.get("/rest/dev-status/latest/issue/summary?issueId="+url.QueryEscape(issue.ID), &summary) == nil {
		for t := range summary.Summary.PullRequest.ByInstanceType {
			types = append(types, t)
		}
	}
	if len(types) == 0 {
		types = []string{"GitHub", "bitbucket", "stash", "gitlab"}
	}
	sort.Strings(types)
	for _, t := range types {
		var det struct {
			Detail []struct {
				PullRequests []struct {
					Name           string `json:"name"`
					URL            string `json:"url"`
					Status         string `json:"status"`
					RepositoryName string `json:"repositoryName"`
					Author         struct {
						Name string `json:"name"`
					} `json:"author"`
				} `json:"pullRequests"`
			} `json:"detail"`
		}
		if c.get("/rest/dev-status/latest/issue/detail?issueId="+url.QueryEscape(issue.ID)+"&applicationType="+url.QueryEscape(t)+"&dataType=pullrequest", &det) != nil {
			continue
		}
		for _, d := range det.Detail {
			for _, p := range d.PullRequests {
				if p.URL != "" && !seen[p.URL] {
					seen[p.URL] = true
					j.PRs = append(j.PRs, JiraPR{p.Name, p.URL, strings.ToUpper(p.Status), p.RepositoryName, p.Author.Name})
				}
			}
		}
	}
	// Pull requests attached as plain web links.
	var links []struct {
		Object struct {
			URL   string `json:"url"`
			Title string `json:"title"`
		} `json:"object"`
	}
	if c.get("/rest/api/2/issue/"+url.PathEscape(key)+"/remotelink", &links) == nil {
		for _, l := range links {
			if prURLRe.MatchString(l.Object.URL) && !seen[l.Object.URL] {
				seen[l.Object.URL] = true
				j.PRs = append(j.PRs, JiraPR{Name: orDefault(l.Object.Title, l.Object.URL), URL: l.Object.URL, Status: ""})
			}
		}
	}
	return j
}

// ---- background refresh ----

var jiraMu sync.Mutex

func (a *App) refreshJira(keys ...string) {
	jiraMu.Lock()
	defer jiraMu.Unlock()
	cfg := a.store.JiraConfig()
	if len(keys) == 0 {
		for _, j := range a.store.JiraIssues() {
			if j.Done && time.Since(j.Fetched) < 24*time.Hour {
				continue // completed issues rarely change: once a day is enough
			}
			keys = append(keys, j.Key)
		}
	}
	before := map[string]string{}
	for _, j := range a.store.JiraIssues() {
		before[j.Key] = j.Status
	}
	for _, k := range keys {
		j := fetchJira(cfg, k)
		if old := before[k]; old != "" && j.Status != "" && !strings.EqualFold(old, j.Status) { // 🔔 a tracked issue moved
			go a.notify("jira", "◆ "+k+" is now "+j.Status, j.Summary+" (was "+old+")", "jira", k)
		}
		a.store.putJiraIssue(j)
	}
}

const maxMineDone = 300

// searchMine lists my completed issues, newest first (Cloud's new search
// endpoint, else the classic one Server/Data Center has).
// searchKeys runs a JQL search (up to limit keys). It uses Jira Cloud's
// current search first, for every sign-in type (the old /rest/api/2/search
// is switched off on Cloud), and the classic search for Jira Server / DC.
func searchKeys(cfg JiraConfig, jqlText string, limit int) ([]string, error) {
	c := &jiraClient{cfg: cfg, http: &http.Client{Timeout: 30 * time.Second}}
	jql := url.QueryEscape(jqlText)
	var keys []string
	type page struct {
		Issues []struct {
			Key string `json:"key"`
		} `json:"issues"`
		Total         int    `json:"total"`
		NextPageToken string `json:"nextPageToken"`
	}
	var cloudErr error
	{
		token := ""
		for len(keys) < limit {
			var p page
			q := "/rest/api/3/search/jql?jql=" + jql + "&fields=key&maxResults=100"
			if token != "" {
				q += "&nextPageToken=" + url.QueryEscape(token)
			}
			if err := c.get(q, &p); err != nil {
				if len(keys) == 0 {
					cloudErr = err
					break // Jira Server / DC: try the classic search below
				}
				return keys, nil
			}
			for _, i := range p.Issues {
				keys = append(keys, i.Key)
			}
			if token = p.NextPageToken; token == "" || len(p.Issues) == 0 {
				return keys, nil
			}
		}
		if len(keys) > 0 {
			return keys, nil
		}
	}
	if cloudErr == nil {
		return keys, nil // the current search worked: nothing (more) to find
	}
	for start := 0; start < limit; start += 100 {
		var p page
		if err := c.get(fmt.Sprintf("/rest/api/2/search?jql=%s&fields=key&maxResults=100&startAt=%d", jql, start), &p); err != nil {
			if len(keys) > 0 {
				return keys, nil
			}
			if strings.Contains(err.Error(), "404") || strings.Contains(err.Error(), "410") {
				return nil, cloudErr // Cloud: the first error says more
			}
			return nil, err
		}
		for _, i := range p.Issues {
			keys = append(keys, i.Key)
		}
		if len(p.Issues) == 0 || start+len(p.Issues) >= p.Total {
			break
		}
	}
	return keys, nil
}

// searchChildren lists issues for a JQL with their summary, status and type
// (up to 100), using the same Cloud-then-Server searches as searchKeys.
func searchChildren(cfg JiraConfig, jqlText string) ([]JiraChild, error) {
	c := &jiraClient{cfg: cfg, http: &http.Client{Timeout: 30 * time.Second}}
	jql := url.QueryEscape(jqlText)
	var p struct {
		Issues []struct {
			Key    string `json:"key"`
			Fields struct {
				Summary   string                `json:"summary"`
				Status    struct{ Name string } `json:"status"`
				IssueType struct{ Name string } `json:"issuetype"`
			} `json:"fields"`
		} `json:"issues"`
	}
	err := c.get("/rest/api/3/search/jql?jql="+jql+"&fields=summary,status,issuetype&maxResults=100", &p)
	if err != nil {
		if err2 := c.get("/rest/api/2/search?jql="+jql+"&fields=summary,status,issuetype&maxResults=100", &p); err2 != nil {
			return nil, err2
		}
	}
	out := make([]JiraChild, 0, len(p.Issues))
	for _, i := range p.Issues {
		out = append(out, JiraChild{Key: i.Key, Summary: i.Fields.Summary, Status: i.Fields.Status.Name, Type: i.Fields.IssueType.Name, Relation: "child"})
	}
	return out, nil
}

// My issues: everything assigned to me that is open, and my completed ones.
const (
	jqlMineOpen = "assignee = currentUser() AND statusCategory != Done ORDER BY updated DESC"
	jqlMineDone = "assignee = currentUser() AND statusCategory = Done ORDER BY resolved DESC"
	maxMineOpen = 150
)

func searchMine(cfg JiraConfig) ([]string, error) {
	open, err := searchKeys(cfg, jqlMineOpen, maxMineOpen)
	if err != nil {
		return nil, err
	}
	done, err := searchKeys(cfg, jqlMineDone, maxMineDone)
	if err != nil && len(open) == 0 {
		return nil, err
	}
	return append(open, done...), nil
}

// addMine adds my issues (open and completed) not tracked yet (or removed by the user).
func (a *App) addMine() (int, error) {
	cfg := a.store.JiraConfig()
	if !jiraReady(cfg) {
		return 0, errors.New("set up Jira first (address and sign-in in Jira settings)")
	}
	keys, err := searchMine(cfg)
	if err != nil {
		return 0, fmt.Errorf("couldn't list your Jira issues: %w", err)
	}
	have := map[string]bool{}
	for _, j := range a.store.JiraIssues() {
		have[j.Key] = true
	}
	for _, k := range cfg.Removed {
		have[k] = true
	}
	n := 0
	jiraMu.Lock()
	defer jiraMu.Unlock()
	for _, k := range keys {
		if have[k] {
			continue
		}
		j := fetchJira(cfg, k)
		j.Mine = true
		a.store.putJiraIssue(j)
		n++
	}
	return n, nil
}

func (a *App) jiraWatcher() {
	for range time.Tick(15 * time.Minute) {
		if c := a.store.JiraConfig(); c.BaseURL != "" {
			a.refreshJira()
			if !c.NoMine && jiraReady(c) {
				if _, err := a.addMine(); err != nil {
					log.Println("jira: my completed issues:", err)
				}
			}
		}
	}
}

// ---- HTTP ----

func (a *App) handleJiraConfigGet(w http.ResponseWriter, r *http.Request) {
	c := a.store.JiraConfig()
	has := c.Token != ""
	c.Token = ""
	writeJSON(w, map[string]any{"config": c, "has_token": has})
}

func (a *App) handleJiraConfigPut(w http.ResponseWriter, r *http.Request) {
	var c JiraConfig
	if err := readJSON(r, &c); err != nil {
		writeErr(w, 400, err)
		return
	}
	a.store.SetJiraConfig(c)
	go func() {
		a.refreshJira()
		if c := a.store.JiraConfig(); !c.NoMine && jiraReady(c) {
			_, _ = a.addMine()
		}
	}()
	writeJSON(w, map[string]bool{"ok": true})
}

func (a *App) handleJiraList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, a.store.JiraIssues())
}

func (a *App) handleJiraAdd(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Ref string `json:"ref"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	var keys []string
	for _, part := range strings.FieldsFunc(in.Ref, func(r rune) bool { return r == ',' || r == ' ' || r == '\n' || r == ';' }) {
		key, base := parseJiraRef(part)
		if key == "" {
			continue
		}
		if base != "" && a.store.JiraConfig().BaseURL == "" { // first pasted link sets the Jira address
			c := a.store.JiraConfig()
			c.BaseURL = base
			a.store.SetJiraConfig(c)
		}
		keys = append(keys, key)
	}
	if len(keys) == 0 {
		writeErr(w, 400, errors.New("type a Jira key like PAY-123, or paste an issue link"))
		return
	}
	a.refreshJira(keys...)
	writeJSON(w, a.store.JiraIssues())
}

func (a *App) handleJiraRefresh(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Key string `json:"key"`
	}
	_ = readJSON(r, &in)
	if in.Key != "" {
		a.refreshJira(in.Key)
	} else {
		a.refreshJira()
	}
	writeJSON(w, a.store.JiraIssues())
}

func (a *App) handleJiraMine(w http.ResponseWriter, r *http.Request) {
	n, err := a.addMine()
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	writeJSON(w, map[string]any{"added": n, "issues": a.store.JiraIssues()})
}

func (a *App) handleJiraRemove(w http.ResponseWriter, r *http.Request) {
	a.store.removeJiraIssue(r.PathValue("key"))
	writeJSON(w, map[string]bool{"ok": true})
}

// Field names that hold a change's implementation window, best first. Jira
// sites name them differently (Jira Service Management uses "Planned start").
var (
	reCMStart = []*regexp.Regexp{regexp.MustCompile(`(?i)implementation start|start of implementation`), regexp.MustCompile(`(?i)planned start`),
		regexp.MustCompile(`(?i)(change|scheduled|window) start`), regexp.MustCompile(`(?i)^start (date|time)`)}
	reCMEnd = []*regexp.Regexp{regexp.MustCompile(`(?i)implementation (end|finish)|end of implementation`), regexp.MustCompile(`(?i)planned (end|finish)`),
		regexp.MustCompile(`(?i)(change|scheduled|window) (end|finish|completion)`), regexp.MustCompile(`(?i)^end (date|time)|^due date`)}
)

// cmWindow reads a CM issue's planned start and end (RFC 3339), if it has them.
func cmWindow(c *jiraClient, key string) (start, end string) {
	var r struct {
		Names  map[string]string `json:"names"`
		Fields map[string]any    `json:"fields"`
	}
	if c.get("/rest/api/2/issue/"+url.PathEscape(key)+"?expand=names&fields=*all", &r) != nil {
		return "", ""
	}
	pick := func(res []*regexp.Regexp) string {
		for _, re := range res {
			for id, name := range r.Names {
				if !re.MatchString(name) {
					continue
				}
				if v, ok := r.Fields[id].(string); ok && v != "" {
					if t, ok := parseJiraTime(v); ok {
						return t.Format(time.RFC3339)
					}
				}
			}
		}
		return ""
	}
	return pick(reCMStart), pick(reCMEnd)
}

func parseJiraTime(v string) (time.Time, bool) {
	for _, layout := range []string{"2006-01-02T15:04:05.000-0700", "2006-01-02T15:04:05-0700", time.RFC3339, "2006-01-02T15:04", "2006-01-02"} {
		if t, err := time.ParseInLocation(layout, v, time.Local); err == nil {
			return t, true
		}
	}
	return time.Time{}, false
}
