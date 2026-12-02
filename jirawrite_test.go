package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
)

// The Jira page's buttons: move to another status, comment, assign to me / unassign —
// sent only when pressed; afterwards the issue is read again. Refresh stays read-only.
func TestJiraChanges(t *testing.T) {
	var mu sync.Mutex
	status, assignee, comments, writes := "To Do", "", []string{}, []string{}
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		if r.Header.Get("Authorization") != "Bearer tok" {
			w.WriteHeader(401)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		send := func(v any) { json.NewEncoder(w).Encode(v) }
		var body map[string]any
		json.NewDecoder(r.Body).Decode(&body)
		if r.Method != "GET" {
			writes = append(writes, r.Method+" "+r.URL.Path)
		}
		p := r.URL.Path
		switch {
		case p == "/rest/api/2/myself":
			send(map[string]string{"name": "demo"}) // Server / Data Center: a name, no accountId
		case p == "/rest/api/2/issue/PAY-1/transitions" && r.Method == "GET":
			send(map[string]any{"transitions": []any{map[string]any{"id": "21", "name": "Start work", "to": map[string]string{"name": "In Progress"}}}})
		case p == "/rest/api/2/issue/PAY-1/transitions":
			if body["transition"].(map[string]any)["id"] == "21" {
				status = "In Progress"
			}
			w.WriteHeader(204)
		case p == "/rest/api/2/issue/PAY-1/comment":
			comments = append(comments, body["body"].(string))
			w.WriteHeader(201)
			send(map[string]string{"id": "1"})
		case p == "/rest/api/2/issue/PAY-1/assignee":
			assignee, _ = body["name"].(string)
			w.WriteHeader(204)
		case p == "/rest/api/2/issue/PAY-1":
			var as any
			if assignee != "" {
				as = map[string]any{"name": assignee, "displayName": "Demo User"}
			}
			cs := []any{}
			for _, c := range comments {
				cs = append(cs, map[string]any{"author": map[string]string{"displayName": "Demo User"}, "body": c, "created": "2026-12-01T09:00:00.000+0000"})
			}
			send(map[string]any{"id": "1", "key": "PAY-1", "fields": map[string]any{"summary": "Limits", "status": map[string]any{"name": status},
				"issuetype": map[string]any{"name": "Story"}, "assignee": as, "comment": map[string]any{"comments": cs}}})
		default:
			w.WriteHeader(404)
		}
	}))
	defer srv.Close()
	s, _ := OpenStore(t.TempDir())
	s.SetJiraConfig(JiraConfig{BaseURL: srv.URL, Mode: "server", Token: "tok"})
	a := &App{store: s}
	a.refreshJira("PAY-1")
	s.putJiraIssue(fetchJira(s.JiraConfig(), "PAY-1"))
	if len(writes) != 0 {
		t.Fatalf("reading wrote: %v", writes)
	}
	_, out := call(t, a.handleJiraDetail, "GET", "/", "", "key", "PAY-1")
	if tr := out["transitions"].([]any); len(tr) != 1 || tr[0].(map[string]any)["to"] != "In Progress" || out["mine"] == true {
		t.Fatalf("detail: %v", out)
	}
	for _, c := range []struct{ what, body string }{{"transition", `{"id":"21"}`}, {"comment", `{"text":"Deployed to UAT"}`}, {"assign", `{"me":true}`}} {
		if code, out := call(t, a.handleJiraChange, "POST", "/", c.body, "key", "PAY-1", "what", c.what); code != 200 {
			t.Fatalf("%s: %d %v", c.what, code, out)
		}
	}
	if status != "In Progress" || assignee != "demo" || len(comments) != 1 || len(writes) != 3 {
		t.Fatalf("status %q assignee %q comments %v writes %v", status, assignee, comments, writes)
	}
	if j := s.JiraIssues()[0]; j.Status != "In Progress" {
		t.Fatalf("not read again: %+v", j)
	}
	_, out = call(t, a.handleJiraDetail, "GET", "/", "", "key", "PAY-1")
	if out["mine"] != true || len(out["comments"].([]any)) != 1 || !strings.Contains(out["comments"].([]any)[0].(map[string]any)["text"].(string), "UAT") {
		t.Fatalf("detail after: %v", out)
	}
	if code, _ := call(t, a.handleJiraChange, "POST", "/", `{"me":false}`, "key", "PAY-1", "what", "assign"); code != 200 || assignee != "" {
		t.Fatalf("unassign: %d %q", code, assignee)
	}
	// the browser sign-in only reads
	s.SetJiraConfig(JiraConfig{BaseURL: srv.URL, Mode: "browser"})
	if code, out := call(t, a.handleJiraChange, "POST", "/", `{"text":"x"}`, "key", "PAY-1", "what", "comment"); code != 502 || !strings.Contains(out["error"].(string), "token") {
		t.Fatalf("browser mode: %d %v", code, out)
	}
}

// ◆ Create in Jira (from a thread): one POST with the project, type and summary; the key comes back.
func TestJiraCreate(t *testing.T) {
	var got map[string]any
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/json")
		if r.Method == "POST" && r.URL.Path == "/rest/api/2/issue" {
			json.NewDecoder(r.Body).Decode(&got)
			w.WriteHeader(201)
			json.NewEncoder(w).Encode(map[string]string{"id": "1", "key": "PAY-900"})
			return
		}
		w.WriteHeader(404)
	}))
	defer srv.Close()
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s}
	if code, _ := call(t, a.handleJiraCreate, "POST", "/", `{"project":"pay","summary":"x"}`); code != 400 {
		t.Fatalf("without Jira set up: %d", code)
	}
	s.SetJiraConfig(JiraConfig{BaseURL: srv.URL, Mode: "server", Token: "tok"})
	if code, _ := call(t, a.handleJiraCreate, "POST", "/", `{"project":"PAY"}`); code != 400 {
		t.Fatalf("no summary: %d", code)
	}
	code, out := call(t, a.handleJiraCreate, "POST", "/", `{"project":"pay","type":"Bug","summary":"Refunds failing","description":"from the thread"}`)
	if code != 200 || out["key"] != "PAY-900" {
		t.Fatalf("create: %d %v", code, out)
	}
	f := got["fields"].(map[string]any)
	if f["project"].(map[string]any)["key"] != "PAY" || f["issuetype"].(map[string]any)["name"] != "Bug" || f["summary"] != "Refunds failing" {
		t.Fatalf("sent: %v", f)
	}
}
