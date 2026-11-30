package main

import (
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"testing"
	"time"
)

// fakeAdo is a pretend Azure DevOps (the parts QuietSignal uses) with made-up work items.
type fakeAdo struct {
	mu       sync.Mutex
	items    map[int]map[string]any
	rels     map[int][]map[string]any
	comments map[int][]map[string]any
	auth     string // the Authorization header it accepts
	writes   []string
	next     int
}

func newFakeAdo(auth string) *fakeAdo {
	f := &fakeAdo{auth: auth, next: 500, comments: map[int][]map[string]any{}, rels: map[int][]map[string]any{}}
	me := map[string]any{"displayName": "Demo User", "uniqueName": "demo.user@acme.example.com"}
	f.items = map[int]map[string]any{
		101: {"System.Title": "Refund limits per merchant", "System.State": "Active", "System.WorkItemType": "User Story", "System.TeamProject": "Payments", "System.AssignedTo": me, "System.Description": "<div>Tier <b>A</b> 5000 EUR</div>"},
		102: {"System.Title": "Write limit tests", "System.State": "New", "System.WorkItemType": "Task", "System.TeamProject": "Payments"},
		100: {"System.Title": "Refunds 2.0", "System.State": "Active", "System.WorkItemType": "Feature", "System.TeamProject": "Payments"},
		103: {"System.Title": "Old report", "System.State": "Closed", "System.WorkItemType": "Bug", "System.TeamProject": "Payments", "System.AssignedTo": me},
	}
	f.rels[101] = []map[string]any{
		{"rel": "System.LinkTypes.Hierarchy-Reverse", "url": "https://x/_apis/wit/workItems/100"},
		{"rel": "System.LinkTypes.Hierarchy-Forward", "url": "https://x/_apis/wit/workItems/102"},
		{"rel": "ArtifactLink", "url": "vstfs:///Git/PullRequestId/p1%2Fr1%2F42", "attributes": map[string]any{"name": "Pull Request"}},
	}
	return f
}

func (f *fakeAdo) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	f.mu.Lock()
	defer f.mu.Unlock()
	if r.Header.Get("Authorization") != f.auth {
		w.Header().Set("Content-Type", "text/html")
		w.WriteHeader(203) // what Azure DevOps does with a bad token: a sign-in page
		io.WriteString(w, "<html>Sign in</html>")
		return
	}
	send := func(v any) { w.Header().Set("Content-Type", "application/json; charset=utf-8"); json.NewEncoder(w).Encode(v) }
	p := r.URL.Path
	wi := func(id int) map[string]any {
		fields := map[string]any{}
		for k, v := range f.items[id] {
			fields[k] = v
		}
		return map[string]any{"id": id, "fields": fields, "relations": f.rels[id]}
	}
	switch {
	case p == "/_apis/connectionData":
		send(map[string]any{"authenticatedUser": map[string]any{"providerDisplayName": "Demo User", "properties": map[string]any{"Account": map[string]any{"$value": "demo.user@acme.example.com"}}}})
	case p == "/_apis/wit/workitems" && r.Method == "GET":
		var out []any
		for _, s := range strings.Split(r.URL.Query().Get("ids"), ",") {
			id, _ := strconv.Atoi(s)
			if _, ok := f.items[id]; ok {
				out = append(out, wi(id))
			}
		}
		send(map[string]any{"value": out})
	case strings.HasSuffix(p, "/_apis/wit/wiql"):
		var q struct{ Query string }
		json.NewDecoder(r.Body).Decode(&q)
		var out []any
		for id, it := range f.items { // assigned to me and open
			if a, _ := it["System.AssignedTo"].(map[string]any); a != nil && !strings.Contains(q.Query, "'"+it["System.State"].(string)+"'") {
				out = append(out, map[string]int{"id": id})
			}
		}
		send(map[string]any{"workItems": out})
	case strings.HasPrefix(p, "/_apis/wit/workitems/") && r.Method == "PATCH":
		id, _ := strconv.Atoi(strings.TrimPrefix(p, "/_apis/wit/workitems/"))
		var ops []struct {
			Path  string
			Value any
		}
		json.NewDecoder(r.Body).Decode(&ops)
		for _, o := range ops {
			k := strings.TrimPrefix(o.Path, "/fields/")
			if k == "System.AssignedTo" {
				if v, _ := o.Value.(string); v != "" {
					f.items[id][k] = map[string]any{"displayName": "Demo User", "uniqueName": v}
				} else {
					delete(f.items[id], k)
				}
			} else {
				f.items[id][k] = o.Value
			}
			f.writes = append(f.writes, "PATCH "+strconv.Itoa(id)+" "+k)
		}
		send(wi(id))
	case strings.Contains(p, "/_apis/wit/workItems/") && strings.HasSuffix(p, "/comments"):
		id, _ := strconv.Atoi(strings.Split(p, "/")[5])
		if r.Method == "POST" {
			var c struct{ Text string }
			json.NewDecoder(r.Body).Decode(&c)
			f.comments[id] = append(f.comments[id], map[string]any{"text": c.Text, "createdDate": "2026-11-29T10:00:00Z", "createdBy": map[string]any{"displayName": "Demo User"}})
			f.writes = append(f.writes, "COMMENT "+strconv.Itoa(id))
		}
		send(map[string]any{"comments": f.comments[id]})
	case strings.HasSuffix(p, "/states"):
		send(map[string]any{"value": []map[string]string{{"name": "New"}, {"name": "Active"}, {"name": "Resolved"}, {"name": "Closed"}}})
	case strings.HasSuffix(p, "/_apis/wit/workitemtypes"):
		send(map[string]any{"value": []map[string]any{{"name": "Bug"}, {"name": "Task"}, {"name": "User Story"}, {"name": "Test Case"}}})
	case strings.Contains(p, "/_apis/wit/workitems/$") && r.Method == "POST":
		typ, _ := url.PathUnescape(p[strings.Index(p, "$")+1:])
		var ops []struct {
			Path  string
			Value any
		}
		json.NewDecoder(r.Body).Decode(&ops)
		f.next++
		it := map[string]any{"System.WorkItemType": typ, "System.State": "New", "System.TeamProject": "Payments"}
		for _, o := range ops {
			if strings.HasPrefix(o.Path, "/fields/") {
				it[strings.TrimPrefix(o.Path, "/fields/")] = o.Value
			} else if o.Path == "/relations/-" {
				m := o.Value.(map[string]any)
				f.rels[f.next] = append(f.rels[f.next], map[string]any{"rel": m["rel"], "url": m["url"]})
			}
		}
		f.items[f.next] = it
		f.writes = append(f.writes, "CREATE "+typ)
		send(map[string]any{"id": f.next})
	default:
		w.WriteHeader(404)
		send(map[string]string{"message": "no such thing: " + p})
	}
}

func adoTestApp(t *testing.T, cfg AdoConfig) (*App, *fakeAdo) {
	t.Helper()
	auth := "Basic " + base64.StdEncoding.EncodeToString([]byte(":demo-pat"))
	if cfg.Mode == "company" || cfg.Mode == "" {
		auth = "Bearer access-1"
	}
	if cfg.Mode == "azcli" {
		auth = "Bearer cli-token"
	}
	fk := newFakeAdo(auth)
	srv := httptest.NewServer(fk)
	t.Cleanup(srv.Close)
	s, _ := OpenStore(t.TempDir())
	cfg.OrgURL = srv.URL
	s.mu.Lock()
	s.st.Ado = cfg
	s.mu.Unlock()
	return &App{store: s}, fk
}

func call(t *testing.T, h http.HandlerFunc, method, target, body string, pv ...string) (int, map[string]any) {
	t.Helper()
	r := httptest.NewRequest(method, target, strings.NewReader(body))
	for i := 0; i+1 < len(pv); i += 2 {
		r.SetPathValue(pv[i], pv[i+1])
	}
	w := httptest.NewRecorder()
	h(w, r)
	var out map[string]any
	json.Unmarshal(w.Body.Bytes(), &out)
	if out == nil {
		var list []any
		if json.Unmarshal(w.Body.Bytes(), &list) == nil {
			out = map[string]any{"list": list}
		}
	}
	return w.Code, out
}

func TestAdoRefs(t *testing.T) {
	got := parseAdoRefs("1234, #55 AB#77 https://dev.azure.com/acme/Payments/_workitems/edit/901 junk")
	if len(got) != 4 || got[0] != 1234 || got[1] != 55 || got[2] != 77 || got[3] != 901 {
		t.Fatalf("refs: %v", got)
	}
}

// Track work items (the parent, children and pull request come along), my work items, and
// the changes — each only when asked: state, assign, comment, new.
func TestAdoTrackAndManage(t *testing.T) {
	a, fk := adoTestApp(t, AdoConfig{Mode: "pat", Token: "demo-pat", Project: "Payments"})
	if code, out := call(t, a.handleAdoAdd, "POST", "/api/ado", `{"ref":"101"}`); code != 200 || len(out["list"].([]any)) != 1 {
		t.Fatalf("add: %d %v", code, out)
	}
	it := a.store.AdoItems()[0]
	if it.Title != "Refund limits per merchant" || it.State != "Active" || it.Parent == nil || it.Parent.Title != "Refunds 2.0" ||
		len(it.Children) != 1 || it.Children[0].State != "New" || len(it.PRs) != 1 || !strings.Contains(it.PRs[0].URL, "/_git/r1/pullrequest/42") ||
		!strings.Contains(it.URL, "/Payments/_workitems/edit/101") || it.AssignedTo != "Demo User" {
		t.Fatalf("item: %+v", it)
	}
	if len(fk.writes) != 0 {
		t.Fatalf("reading changed something: %v", fk.writes)
	}
	// my open work items: 101 is there already, 103 is closed
	if code, out := call(t, a.handleAdoMine, "POST", "/api/ado/mine", `{}`); code != 200 || out["added"].(float64) != 0 {
		t.Fatalf("mine: %d %v", code, out)
	}
	// details: states and comments
	code, out := call(t, a.handleAdoDetail, "GET", "/", "", "id", "101")
	if code != 200 || len(out["states"].([]any)) != 4 {
		t.Fatalf("detail: %d %v", code, out)
	}
	// the changes
	if code, out := call(t, a.handleAdoState, "POST", "/", `{"state":"Resolved"}`, "id", "101"); code != 200 || out["item"].(map[string]any)["state"] != "Resolved" {
		t.Fatalf("state: %d %v", code, out)
	}
	if code, _ := call(t, a.handleAdoAssign, "POST", "/", `{"me":false}`, "id", "101"); code != 200 || a.store.AdoItems()[0].AssignedTo != "" {
		t.Fatalf("unassign: %d %+v", code, a.store.AdoItems()[0])
	}
	if code, _ := call(t, a.handleAdoAssign, "POST", "/", `{"me":true}`, "id", "101"); code != 200 || a.store.AdoItems()[0].AssignedID != "demo.user@acme.example.com" {
		t.Fatalf("assign to me: %d %+v", code, a.store.AdoItems()[0])
	}
	if code, _ := call(t, a.handleAdoComment, "POST", "/", `{"html":"<p>Deployed to UAT</p>"}`, "id", "101"); code != 200 || len(fk.comments[101]) != 1 {
		t.Fatalf("comment: %d", code)
	}
	if code, _ := call(t, a.handleAdoComment, "POST", "/", `{"html":"<p> </p>"}`, "id", "101"); code != 400 {
		t.Fatalf("an empty comment was sent: %d", code)
	}
	code, out = call(t, a.handleAdoNew, "POST", "/", `{"type":"Bug","title":"Limit not applied for tier C","parent":101,"assign_me":true}`)
	if code != 200 || out["item"].(map[string]any)["type"] != "Bug" || out["item"].(map[string]any)["parent"].(map[string]any)["id"].(float64) != 101 {
		t.Fatalf("new: %d %v", code, out)
	}
	if code, out := call(t, a.handleAdoTypes, "GET", "/", ""); code != 200 || len(out["list"].([]any)) != 3 { // Test Case left out
		t.Fatalf("types: %d %v", code, out)
	}
	// the page never gets a secret, but knows it is signed in
	_, cfg := call(t, a.handleAdoConfigGet, "GET", "/", "")
	if cfg["signed_in"] != true {
		t.Fatalf("signed in with a token, but the page is told otherwise: %v", cfg)
	}
	if b, _ := json.Marshal(cfg); strings.Contains(string(b), "demo-pat") {
		t.Fatal("the token went to the page")
	}
	// stop tracking: nothing changes in Azure DevOps
	n := len(fk.writes)
	call(t, a.handleAdoRemove, "DELETE", "/", "", "id", "102")
	if len(fk.writes) != n {
		t.Fatal("stop tracking changed Azure DevOps")
	}
}

// A wrong token: Azure DevOps answers with a sign-in page — said in plain words.
func TestAdoBadToken(t *testing.T) {
	a, _ := adoTestApp(t, AdoConfig{Mode: "pat", Token: "wrong"})
	if code, out := call(t, a.handleAdoAdd, "POST", "/api/ado", `{"ref":"101"}`); code != 200 || !strings.Contains(a.store.AdoItems()[0].Error, "refused the token") {
		t.Fatalf("bad token: %d %v %+v", code, out, a.store.AdoItems())
	}
}

// Company sign-in: Microsoft's device code flow (a pretend login server); the refresh token
// is kept here, the access token is used, and neither reaches the page.
func TestAdoCompanySignIn(t *testing.T) {
	a, _ := adoTestApp(t, AdoConfig{Mode: "company", ClientID: "app-123", Project: "Payments"})
	polls := 0
	login := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.ParseForm()
		w.Header().Set("Content-Type", "application/json")
		if r.Form.Get("client_id") != "app-123" || (r.Form.Get("grant_type") != "urn:ietf:params:oauth:grant-type:device_code" && !strings.Contains(r.Form.Get("scope"), adoResource)) {
			json.NewEncoder(w).Encode(map[string]string{"error": "invalid_client"})
			return
		}
		switch {
		case strings.HasSuffix(r.URL.Path, "/devicecode"):
			json.NewEncoder(w).Encode(map[string]any{"device_code": "dev-1", "user_code": "ABCD-1234", "verification_uri": "https://microsoft.com/devicelogin", "interval": 1, "expires_in": 60})
		case r.Form.Get("grant_type") == "refresh_token":
			json.NewEncoder(w).Encode(map[string]any{"access_token": "access-1", "refresh_token": "refresh-2", "expires_in": 3600})
		default:
			if polls++; polls < 2 {
				json.NewEncoder(w).Encode(map[string]string{"error": "authorization_pending"})
				return
			}
			json.NewEncoder(w).Encode(map[string]any{"access_token": "access-1", "refresh_token": "refresh-1", "expires_in": 3600})
		}
	}))
	defer login.Close()
	old := adoLogin
	adoLogin = login.URL
	defer func() { adoLogin = old; adoAuth.mu.Lock(); adoAuth.access = ""; adoAuth.mu.Unlock() }()

	if code, _ := call(t, a.handleAdoAdd, "POST", "/api/ado", `{"ref":"101"}`); code != 400 {
		t.Fatalf("not signed in yet, but: %d", code)
	}
	code, out := call(t, a.handleAdoSignIn, "POST", "/", "")
	if code != 200 || out["user_code"] != "ABCD-1234" {
		t.Fatalf("sign in: %d %v", code, out)
	}
	for i := 0; i < 50 && a.store.AdoConfig().MeName == ""; i++ {
		time.Sleep(100 * time.Millisecond)
	}
	if c := a.store.AdoConfig(); c.Refresh != "refresh-1" || c.MeName != "Demo User" {
		t.Fatalf("after sign-in: %+v", c)
	}
	if code, _ := call(t, a.handleAdoAdd, "POST", "/api/ado", `{"ref":"101"}`); code != 200 || a.store.AdoItems()[0].Title == "" {
		t.Fatalf("with the company sign-in: %d %+v", code, a.store.AdoItems())
	}
	_, st := call(t, a.handleAdoStatus, "GET", "/", "")
	_, cfg := call(t, a.handleAdoConfigGet, "GET", "/", "")
	if b, _ := json.Marshal([]any{st, cfg}); strings.Contains(string(b), "refresh-1") || strings.Contains(string(b), "access-1") {
		t.Fatal("a token went to the page")
	}
	if st["signed_in"] != true || st["user"] != "Demo User" {
		t.Fatalf("status: %v", st)
	}
	call(t, a.handleAdoSignOut, "POST", "/", "")
	if c := a.store.AdoConfig(); c.Refresh != "" || adoSignedIn(c) {
		t.Fatalf("sign out kept the sign-in: %+v", c)
	}
}

// Azure CLI sign-in: az is asked for a token for Azure DevOps.
func TestAdoAzureCLI(t *testing.T) {
	a, _ := adoTestApp(t, AdoConfig{Mode: "azcli"})
	old := adoCLIRun
	var asked []string
	adoCLIRun = func(args ...string) ([]byte, error) { asked = args; return []byte("cli-token\n"), nil }
	defer func() { adoCLIRun = old; adoCLI.Lock(); adoCLI.tok = ""; adoCLI.Unlock() }()
	if code, _ := call(t, a.handleAdoAdd, "POST", "/api/ado", `{"ref":"101"}`); code != 200 || a.store.AdoItems()[0].Error != "" {
		t.Fatalf("az: %d %+v", code, a.store.AdoItems())
	}
	if !strings.Contains(strings.Join(asked, " "), "--resource "+adoResource) {
		t.Fatalf("az asked: %v", asked)
	}
}
