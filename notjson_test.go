package main

import (
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// A sign-in page (after a redirect) or the wrong address: a clear message, not "invalid character '<'".
func TestWebPageAnswer(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if strings.HasPrefix(r.URL.Path, "/rest/") || strings.HasPrefix(r.URL.Path, "/wiki/") {
			http.Redirect(w, r, "/login", http.StatusFound) // SSO / a Jira page for an unknown path
			return
		}
		w.Header().Set("Content-Type", "text/html")
		_, _ = w.Write([]byte("<!DOCTYPE html><html><head><title>Sign in &ndash; Acme SSO</title></head><body>…</body></html>"))
	}))
	defer srv.Close()
	s, _ := OpenStore(t.TempDir())
	s.SetJiraConfig(JiraConfig{BaseURL: srv.URL, Mode: "server", Token: "tok"})
	a := &App{store: s}
	var me jiraMe
	err := (&jiraClient{cfg: s.JiraConfig()}).get0("/rest/api/2/myself", &me)
	if err == nil || !strings.Contains(err.Error(), "Jira answered with a web page") || !strings.Contains(err.Error(), "/login") || !strings.Contains(err.Error(), "Sign in – Acme SSO") {
		t.Fatalf("Jira: %v", err)
	}
	// Confluence "same as Jira" = <Jira>/wiki: the message says that is for Cloud only
	_, out := call(t, a.handleConfluenceTest, "POST", "/", "")
	if msg, _ := out["error"].(string); !strings.Contains(msg, "Confluence answered with a web page") || !strings.Contains(msg, "Atlassian Cloud") {
		t.Fatalf("Confluence: %v", out)
	}
	if webPageAnswer("Jira", 200, "x", `{"a":1}`, "") != nil {
		t.Fatal("JSON taken for a page")
	}
}

func TestSiteRoot(t *testing.T) {
	for in, want := range map[string]string{
		"https://jira.example.com/secure/Dashboard.jspa":                 "https://jira.example.com",
		"https://jira.example.com/browse/PAY-123?filter=1":               "https://jira.example.com",
		"https://acme.example.com/jira/browse/PAY-1":                     "https://acme.example.com/jira",
		"https://acme.atlassian.net/jira/software/projects/PAY/boards/1": "https://acme.atlassian.net",
		"https://acme.atlassian.net/jira/your-work":                      "https://acme.atlassian.net",
		"https://confluence.example.com/display/OPS/Runbook":             "https://confluence.example.com",
		"https://wiki.example.com/confluence/spaces/OPS/pages/1/Runbook": "https://wiki.example.com/confluence",
		"https://acme.atlassian.net/wiki/spaces/OPS/overview":            "https://acme.atlassian.net/wiki",
		"https://jira.example.com/":                                      "https://jira.example.com",
		"  https://jira.example.com/jira  ":                              "https://jira.example.com/jira",
	} {
		if got := siteRoot(in); got != want {
			t.Errorf("%s → %s, want %s", in, got, want)
		}
	}
}

// 🔌 Test in Jira settings: the typed values (blank token = the saved one); nothing is saved.
func TestJiraSettingsTest(t *testing.T) {
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.Header.Get("Authorization") != "Bearer good" {
			w.WriteHeader(401)
			return
		}
		_, _ = w.Write([]byte(`{"name":"ann","displayName":"Ann Dev"}`))
	}))
	defer srv.Close()
	s, _ := OpenStore(t.TempDir())
	s.SetJiraConfig(JiraConfig{BaseURL: "https://old.example.com", Mode: "server", Token: "good"})
	a := &App{store: s}
	code, out := call(t, a.handleJiraTest, "POST", "/", `{"base_url":"`+srv.URL+`/secure/Dashboard.jspa","mode":"server","token":""}`)
	if code != 200 || out["display"] != "Ann Dev" || out["base_url"] != srv.URL {
		t.Fatalf("test: %d %v", code, out)
	}
	if code, out := call(t, a.handleJiraTest, "POST", "/", `{"base_url":"`+srv.URL+`","mode":"server","token":"bad"}`); code != 400 || !strings.Contains(out["error"].(string), "401") {
		t.Fatalf("bad token: %d %v", code, out)
	}
	if s.JiraConfig().BaseURL != "https://old.example.com" {
		t.Fatal("Test saved the settings")
	}
}
