package main

// Changing Jira — only when a button on the Jira page is pressed: move an issue
// to another status, add a comment, assign it to me (or take my name off).
// Everything that runs by itself (refresh, watchers, Ask, the calendar) still goes
// through jiraClient.get and readOnlyJira, which refuse anything but reading.
// The browser sign-in (Desktop) only reads; changes need a token.

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"
)

// write sends one change to Jira (POST / PUT), with the same login as reading.
// With out, Jira's answer is read into it (the new issue's key).
func (c *jiraClient) write(method, path string, body any, out ...any) error {
	if c.cfg.Mode == "browser" {
		return errors.New("changing Jira needs a token (Jira settings): the browser sign-in only reads")
	}
	b, _ := json.Marshal(body)
	req, _ := http.NewRequest(method, c.cfg.BaseURL+path, bytes.NewReader(b))
	req.Header.Set("Accept", "application/json")
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-Atlassian-Token", "no-check")
	if c.cfg.Mode == "server" {
		req.Header.Set("Authorization", "Bearer "+c.cfg.Token)
	} else {
		req.Header.Set("Authorization", "Basic "+base64.StdEncoding.EncodeToString([]byte(c.cfg.User+":"+c.cfg.Token)))
	}
	hc := &http.Client{Timeout: 30 * time.Second}
	if c.http != nil && c.http.Transport != nil {
		hc.Transport = c.http.Transport
	}
	resp, err := hc.Do(req)
	if err != nil {
		noteErr("Jira", err)
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 1<<20))
	if resp.StatusCode >= 300 {
		var e struct {
			ErrorMessages []string          `json:"errorMessages"`
			Errors        map[string]string `json:"errors"`
		}
		_ = json.Unmarshal(data, &e)
		msg := strings.Join(e.ErrorMessages, "; ")
		for k, v := range e.Errors {
			msg = strings.TrimPrefix(msg+"; "+k+": "+v, "; ")
		}
		err = fmt.Errorf("Jira answered %s%s", resp.Status, map[bool]string{true: ": " + msg}[msg != ""])
		noteErr("Jira", err)
		return err
	}
	if len(out) > 0 {
		if err := webPageAnswer("Jira", resp.StatusCode, resp.Request.URL.String(), string(data), jiraPageHint); err != nil {
			return err
		}
		return json.Unmarshal(data, out[0])
	}
	return nil
}

// POST /api/jira/create {project, type, summary, description}: a new issue, made
// only when "◆ Create in Jira" is pressed in a thread. It is tracked at once.
func (a *App) handleJiraCreate(w http.ResponseWriter, r *http.Request) {
	c, err := a.jiraWriter()
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	var in struct {
		Project     string `json:"project"`
		Type        string `json:"type"`
		Summary     string `json:"summary"`
		Description string `json:"description"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	in.Project, in.Summary = strings.ToUpper(strings.TrimSpace(in.Project)), strings.TrimSpace(in.Summary)
	if in.Project == "" || in.Summary == "" {
		writeErr(w, 400, errors.New("the project key and a summary are needed"))
		return
	}
	var out struct {
		Key string `json:"key"`
	}
	fields := map[string]any{"project": map[string]string{"key": in.Project}, "issuetype": map[string]string{"name": orDefault(strings.TrimSpace(in.Type), "Task")},
		"summary": in.Summary, "description": in.Description}
	if err := c.write("POST", "/rest/api/2/issue", map[string]any{"fields": fields}, &out); err != nil {
		writeErr(w, 502, err)
		return
	}
	if out.Key == "" {
		writeErr(w, 502, errors.New("Jira didn't say the new issue's key"))
		return
	}
	a.refreshJira(out.Key)
	writeJSON(w, map[string]string{"key": out.Key})
}

func (a *App) jiraWriter() (*jiraClient, error) {
	cfg := a.store.JiraConfig()
	if !jiraReady(cfg) {
		return nil, errors.New("set up Jira first (Tickets → ◆ Jira → ⚙ Settings…)")
	}
	return &jiraClient{cfg: cfg, http: &http.Client{Timeout: 30 * time.Second}}, nil
}

type jiraMe struct {
	AccountID string `json:"accountId"` // Jira Cloud
	Name      string `json:"name"`      // Server / Data Center
}

// GET /api/jira/{key}/detail: the statuses it can move to, the latest comments, and whether it is mine.
func (a *App) handleJiraDetail(w http.ResponseWriter, r *http.Request) {
	c, err := a.jiraWriter()
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	key := r.PathValue("key")
	var tr struct {
		Transitions []struct {
			ID   string `json:"id"`
			Name string `json:"name"`
			To   struct {
				Name string `json:"name"`
			} `json:"to"`
		} `json:"transitions"`
	}
	var is struct {
		Fields struct {
			Assignee *jiraMe `json:"assignee"`
			Comment  struct {
				Comments []struct {
					Author  struct{ DisplayName string } `json:"author"`
					Body    json.RawMessage              `json:"body"`
					Created string                       `json:"created"`
				} `json:"comments"`
			} `json:"comment"`
		} `json:"fields"`
	}
	var me jiraMe
	out := map[string]any{"transitions": []any{}, "comments": []any{}}
	if err := c.get("/rest/api/2/issue/"+url.PathEscape(key)+"/transitions", &tr); err != nil {
		out["error"] = err.Error()
	}
	for _, t := range tr.Transitions {
		out["transitions"] = append(out["transitions"].([]any), map[string]string{"id": t.ID, "name": t.Name, "to": orDefault(t.To.Name, t.Name)})
	}
	if c.get("/rest/api/2/issue/"+url.PathEscape(key)+"?fields=comment,assignee", &is) == nil {
		cs := is.Fields.Comment.Comments
		for _, cm := range cs[max(0, len(cs)-10):] {
			t, _ := time.Parse("2006-01-02T15:04:05.000-0700", cm.Created)
			out["comments"] = append(out["comments"].([]any), map[string]any{"by": cm.Author.DisplayName, "at": t, "text": strings.TrimSpace(adfText(cm.Body))})
		}
	}
	if c.get("/rest/api/2/myself", &me) == nil && is.Fields.Assignee != nil {
		as := is.Fields.Assignee
		out["mine"] = (me.AccountID != "" && as.AccountID == me.AccountID) || (me.Name != "" && as.Name == me.Name)
	}
	writeJSON(w, out)
}

// POST /api/jira/{key}/transition {id} · comment {text} · assign {me}
func (a *App) handleJiraChange(w http.ResponseWriter, r *http.Request) {
	c, err := a.jiraWriter()
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	key, what := r.PathValue("key"), r.PathValue("what")
	var in struct {
		ID   string `json:"id"`
		Text string `json:"text"`
		Me   bool   `json:"me"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	p := "/rest/api/2/issue/" + url.PathEscape(key)
	switch what {
	case "transition":
		if in.ID == "" {
			writeErr(w, 400, errors.New("choose a status"))
			return
		}
		err = c.write("POST", p+"/transitions", map[string]any{"transition": map[string]string{"id": in.ID}})
	case "comment":
		if strings.TrimSpace(in.Text) == "" {
			writeErr(w, 400, errors.New("write the comment first"))
			return
		}
		err = c.write("POST", p+"/comment", map[string]string{"body": in.Text})
	case "assign":
		var me jiraMe
		if err = c.get("/rest/api/2/myself", &me); err == nil {
			var v any // nil: unassigned
			if in.Me {
				v = orDefault(me.AccountID, me.Name)
			}
			field := "accountId"
			if me.AccountID == "" {
				field = "name"
			}
			err = c.write("PUT", p+"/assignee", map[string]any{field: v})
		}
	default:
		writeErr(w, 404, errors.New("unknown change"))
		return
	}
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	a.refreshJira(key) // what Jira says now
	writeJSON(w, a.store.JiraIssues())
}
