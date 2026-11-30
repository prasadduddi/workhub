package main

// Azure DevOps page (Boards work items), like the Jira page: work items you
// track — added by number or link, or "my work items" — shown as a tree with
// their parent, children and pull requests, refreshed every 15 minutes.
//
// Unlike Jira (read-only), Azure DevOps can be MANAGED from here — but only
// when the person presses a button for one work item: change its state,
// assign it to me / nobody, add a comment, create a new one. Nothing is ever
// changed in the background; the refresh only reads.
//
// Sign-in, by default with the company account: Microsoft's sign-in page (SSO,
// MFA) through the device code flow and an app IT registers in Entra ID (as
// for Teams; QuietSignal never sees the password, only keeps a refresh token).
// Or the Azure CLI's sign-in (az login) on this PC, or a Personal Access Token.
// Tokens stay in the encrypted data file and are never sent to the page.

import (
	"bytes"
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
	"strconv"
	"strings"
	"sync"
	"time"
)

type AdoConfig struct {
	OrgURL   string `json:"org_url"`             // https://dev.azure.com/acme, https://acme.visualstudio.com or https://tfs.corp/tfs/Collection
	Project  string `json:"project"`             // for "my work items" and new work items; empty = the whole organization
	Mode     string `json:"mode"`                // "" / company (Microsoft sign-in, the default), azcli (az login), pat
	Tenant   string `json:"tenant,omitempty"`    // company sign-in: the Entra tenant (empty = any work account)
	ClientID string `json:"client_id,omitempty"` // company sign-in: the app IT registered
	Refresh  string `json:"refresh,omitempty"`   // company sign-in — never sent to the page
	User     string `json:"user,omitempty"`      // who signed in
	Token    string `json:"token"`               // Personal Access Token — never sent to the page
	Me       string `json:"me,omitempty"`
	MeName   string `json:"me_name,omitempty"`
	Removed  []int  `json:"removed,omitempty"` // my work items the person stopped tracking: not added again
}

type AdoRef struct {
	ID    int    `json:"id"`
	Title string `json:"title"`
	State string `json:"state"`
	Type  string `json:"type"`
	URL   string `json:"url"`
}

type AdoPR struct {
	Name   string `json:"name"`
	URL    string `json:"url"`
	Status string `json:"status,omitempty"` // open, draft, merged, declined
	Repo   string `json:"repo,omitempty"`
	By     string `json:"by,omitempty"`
}

type AdoItem struct {
	ID          int       `json:"id"`
	Title       string    `json:"title"`
	State       string    `json:"state"`
	Type        string    `json:"type"`
	AssignedTo  string    `json:"assigned_to,omitempty"`
	AssignedID  string    `json:"assigned_id,omitempty"` // their sign-in name (e-mail)
	Project     string    `json:"project,omitempty"`
	Area        string    `json:"area,omitempty"`
	Iteration   string    `json:"iteration,omitempty"`
	Priority    int       `json:"priority,omitempty"`
	Tags        string    `json:"tags,omitempty"`
	Description string    `json:"description,omitempty"` // HTML from Azure DevOps (the page cleans it)
	Changed     string    `json:"changed,omitempty"`
	URL         string    `json:"url"`
	Parent      *AdoRef   `json:"parent,omitempty"`
	Children    []AdoRef  `json:"children,omitempty"`
	PRs         []AdoPR   `json:"prs,omitempty"`
	Done        bool      `json:"done,omitempty"`
	Mine        bool      `json:"mine,omitempty"`
	Error       string    `json:"error,omitempty"`
	Fetched     time.Time `json:"fetched,omitzero"`
	Added       time.Time `json:"added"`
}

// states that mean "finished" in the usual processes (Agile, Scrum, Basic, CMMI)
var adoDoneStates = map[string]bool{"closed": true, "done": true, "removed": true, "completed": true}

// ---- store ----

func (s *Store) AdoConfig() AdoConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.st.Ado
}

func (s *Store) SetAdoConfig(c AdoConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()
	old := s.st.Ado
	if c.Token == "" { // blank keeps the saved token
		c.Token = old.Token
	}
	if c.Refresh == "" && c.Tenant == old.Tenant && c.ClientID == old.ClientID && c.Mode == old.Mode {
		c.Refresh, c.User = old.Refresh, orDefault(c.User, old.User) // same sign-in: still signed in
	}
	c.OrgURL = strings.TrimRight(strings.TrimSpace(c.OrgURL), "/")
	c.Project = strings.TrimSpace(c.Project)
	c.Removed = old.Removed
	if c.OrgURL == old.OrgURL && c.Token == old.Token && c.Refresh == old.Refresh && c.Mode == old.Mode { // who "me" is stays known
		c.Me, c.MeName = orDefault(c.Me, old.Me), orDefault(c.MeName, old.MeName)
	}
	s.st.Ado = c
	s.changed()
}

func (s *Store) AdoItems() []AdoItem {
	s.mu.RLock()
	defer s.mu.RUnlock()
	out := make([]AdoItem, 0, len(s.st.AdoItems))
	for _, x := range s.st.AdoItems {
		out = append(out, *x)
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Added.After(out[j].Added) })
	return out
}

func (s *Store) putAdoItem(it AdoItem) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, x := range s.st.AdoItems {
		if x.ID == it.ID {
			it.Added, it.Mine = x.Added, x.Mine || it.Mine
			*x = it
			s.changed()
			return
		}
	}
	if it.Added.IsZero() {
		it.Added = time.Now()
	}
	s.st.AdoItems = append(s.st.AdoItems, &it)
	s.changed()
}

func (s *Store) removeAdoItem(id int) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for i, x := range s.st.AdoItems {
		if x.ID == id {
			if x.Mine && !slices.Contains(s.st.Ado.Removed, id) {
				s.st.Ado.Removed = append(s.st.Ado.Removed, id)
			}
			s.st.AdoItems = append(s.st.AdoItems[:i], s.st.AdoItems[i+1:]...)
			s.changed()
			return
		}
	}
}

// ---- Azure DevOps REST ----

type adoClient struct {
	cfg  AdoConfig
	http *http.Client
	auth func() (string, error) // the Authorization header value
}

func adoMode(c AdoConfig) string { return orDefault(c.Mode, "company") }

// adoSignedIn: is there a way to sign in right now?
func adoSignedIn(c AdoConfig) bool {
	switch adoMode(c) {
	case "pat":
		return c.Token != ""
	case "azcli":
		return true // az says so when asked
	}
	return c.Refresh != ""
}

// ado: a client signed in the way Azure DevOps settings say.
func (a *App) ado() *adoClient {
	cfg := a.store.AdoConfig()
	c := &adoClient{cfg: cfg, http: &http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{Proxy: http.ProxyFromEnvironment}}}
	switch adoMode(cfg) {
	case "pat":
		c.auth = func() (string, error) {
			return "Basic " + base64.StdEncoding.EncodeToString([]byte(":"+cfg.Token)), nil
		}
	case "azcli":
		c.auth = func() (string, error) { t, err := adoCLIToken(cfg.Tenant); return "Bearer " + t, err }
	default:
		c.auth = func() (string, error) { t, err := a.adoCompanyToken(); return "Bearer " + t, err }
	}
	return c
}

func (c *adoClient) ready() error {
	if c.cfg.OrgURL == "" {
		return errors.New("set up Azure DevOps first (Tickets → 🔷 Azure DevOps → ⚙ Settings…): your organization address and sign in")
	}
	if !adoSignedIn(c.cfg) {
		return errors.New("sign in to Azure DevOps first (Tickets → 🔷 Azure DevOps → ⚙ Settings… → Sign in with your company account)")
	}
	return nil
}

// do sends one request. Only the button-press handlers below send anything but GET.
func (c *adoClient) do(method, path string, body any, contentType string, out any) error {
	if err := c.ready(); err != nil {
		return err
	}
	var rd io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		rd = bytes.NewReader(b)
	}
	req, err := http.NewRequest(method, c.cfg.OrgURL+path, rd)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/json")
	if body != nil {
		req.Header.Set("Content-Type", orDefault(contentType, "application/json"))
	}
	h, err := c.auth()
	if err != nil {
		noteErr("Azure DevOps", err)
		return err
	}
	req.Header.Set("Authorization", h)
	resp, err := c.http.Do(req)
	if err != nil {
		noteErr("Azure DevOps", err)
		return err
	}
	defer resp.Body.Close()
	data, _ := io.ReadAll(io.LimitReader(resp.Body, 8<<20))
	var apiErr struct {
		Message string `json:"message"`
	}
	_ = json.Unmarshal(data, &apiErr)
	switch {
	case resp.StatusCode == 401 || resp.StatusCode == 203 || (resp.StatusCode < 300 && !strings.Contains(resp.Header.Get("Content-Type"), "json")):
		// a wrong or expired token gets a sign-in page (203 / HTML), not JSON
		err = errors.New(map[string]string{
			"pat":     "Azure DevOps refused the token: check it in Azure DevOps settings (it needs Work Items: Read & write, and must not be expired)",
			"azcli":   "Azure DevOps refused the Azure CLI sign-in: run az login again (with your company account)",
			"company": "Azure DevOps refused the sign-in: sign in again (Azure DevOps settings…), or ask IT whether the app has the Azure DevOps permission and your account is in the organization",
		}[adoMode(c.cfg)])
	case resp.StatusCode == 403:
		err = errors.New("Azure DevOps says you don't have access (403)" + orDefault(": "+apiErr.Message, ""))
	case resp.StatusCode == 404:
		err = errors.New("not found in Azure DevOps (404): check the number, the organization address and the project" + map[bool]string{true: " — " + apiErr.Message}[apiErr.Message != ""])
	case resp.StatusCode >= 300:
		err = fmt.Errorf("Azure DevOps answered %s%s", resp.Status, map[bool]string{true: ": " + apiErr.Message}[apiErr.Message != ""])
	}
	if err != nil {
		noteErr("Azure DevOps", err)
		return err
	}
	if out != nil && len(data) > 0 {
		return json.Unmarshal(data, out)
	}
	return nil
}

func (c *adoClient) projectPath() string {
	if c.cfg.Project == "" {
		return ""
	}
	return "/" + url.PathEscape(c.cfg.Project)
}

// webURL: the work item's page in the browser.
func (c *adoClient) webURL(project string, id int) string {
	p := orDefault(project, c.cfg.Project)
	if p == "" {
		return fmt.Sprintf("%s/_workitems/edit/%d", c.cfg.OrgURL, id)
	}
	return fmt.Sprintf("%s/%s/_workitems/edit/%d", c.cfg.OrgURL, url.PathEscape(p), id)
}

type adoWI struct {
	ID        int            `json:"id"`
	Fields    map[string]any `json:"fields"`
	Relations []struct {
		Rel        string         `json:"rel"`
		URL        string         `json:"url"`
		Attributes map[string]any `json:"attributes"`
	} `json:"relations"`
}

func fstr(f map[string]any, k string) string {
	switch v := f[k].(type) {
	case string:
		return v
	case float64:
		return strconv.FormatFloat(v, 'f', -1, 64)
	case map[string]any: // identities: {displayName, uniqueName}
		if s, ok := v["displayName"].(string); ok {
			return s
		}
	}
	return ""
}

func identityID(f map[string]any, k string) string {
	if m, ok := f[k].(map[string]any); ok {
		if s, ok := m["uniqueName"].(string); ok {
			return s
		}
	}
	return ""
}

var adoIDInURL = regexp.MustCompile(`/workItems/(\d+)$`)

// getItems reads work items (with links) by number, 200 at a time.
func (c *adoClient) getItems(ids []int) (map[int]adoWI, error) {
	out := map[int]adoWI{}
	for len(ids) > 0 {
		n := min(len(ids), 200)
		parts := make([]string, n)
		for i, id := range ids[:n] {
			parts[i] = strconv.Itoa(id)
		}
		var r struct {
			Value []adoWI `json:"value"`
		}
		if err := c.do("GET", "/_apis/wit/workitems?ids="+strings.Join(parts, ",")+"&$expand=relations&errorPolicy=omit&api-version=7.0", nil, "", &r); err != nil {
			return out, err
		}
		for _, w := range r.Value {
			if w.ID != 0 {
				out[w.ID] = w
			}
		}
		ids = ids[n:]
	}
	return out, nil
}

// fetchAdo reads tracked work items with their parent, children and pull requests.
func fetchAdo(c *adoClient, ids []int) []AdoItem {
	cfg := c.cfg
	got, err := c.getItems(ids)
	items := make([]AdoItem, 0, len(ids))
	var related []int
	for _, id := range ids {
		w, ok := got[id]
		it := AdoItem{ID: id, Fetched: time.Now(), URL: c.webURL("", id)}
		if !ok {
			it.Error = "not found in Azure DevOps (or no access)"
			if err != nil {
				it.Error = err.Error()
			}
			items = append(items, it)
			continue
		}
		f := w.Fields
		it.Title, it.State, it.Type = fstr(f, "System.Title"), fstr(f, "System.State"), fstr(f, "System.WorkItemType")
		it.AssignedTo, it.AssignedID = fstr(f, "System.AssignedTo"), identityID(f, "System.AssignedTo")
		it.Project, it.Area, it.Iteration = fstr(f, "System.TeamProject"), fstr(f, "System.AreaPath"), fstr(f, "System.IterationPath")
		it.Tags, it.Description, it.Changed = fstr(f, "System.Tags"), fstr(f, "System.Description"), fstr(f, "System.ChangedDate")
		it.Priority, _ = strconv.Atoi(fstr(f, "Microsoft.VSTS.Common.Priority"))
		it.Done = adoDoneStates[strings.ToLower(it.State)]
		it.URL = c.webURL(it.Project, id)
		for _, rel := range w.Relations {
			switch rel.Rel {
			case "System.LinkTypes.Hierarchy-Reverse", "System.LinkTypes.Hierarchy-Forward":
				m := adoIDInURL.FindStringSubmatch(rel.URL)
				if m == nil {
					continue
				}
				rid, _ := strconv.Atoi(m[1])
				ref := AdoRef{ID: rid}
				if rel.Rel == "System.LinkTypes.Hierarchy-Reverse" {
					it.Parent = &ref
				} else {
					it.Children = append(it.Children, ref)
				}
				related = append(related, rid)
			case "ArtifactLink":
				if name, _ := rel.Attributes["name"].(string); strings.EqualFold(name, "Pull Request") {
					pr := AdoPR{Name: "Pull request " + prNumber(rel.URL), URL: prWebURL(cfg, rel.URL)}
					c.prInfo(rel.URL, &pr) // its title and state
					it.PRs = append(it.PRs, pr)
				}
			}
		}
		items = append(items, it)
	}
	// the parent's and children's titles and states, in one more call
	if len(related) > 0 {
		if rel, _ := c.getItems(related); len(rel) > 0 {
			fill := func(r *AdoRef) {
				if w, ok := rel[r.ID]; ok {
					r.Title, r.State, r.Type = fstr(w.Fields, "System.Title"), fstr(w.Fields, "System.State"), fstr(w.Fields, "System.WorkItemType")
					r.URL = c.webURL(fstr(w.Fields, "System.TeamProject"), r.ID)
				}
			}
			for i := range items {
				if items[i].Parent != nil {
					fill(items[i].Parent)
				}
				for j := range items[i].Children {
					fill(&items[i].Children[j])
				}
			}
		}
	}
	return items
}

// vstfs:///Git/PullRequestId/{project}%2F{repo}%2F{number}
func prNumber(artifact string) string {
	s, _ := url.PathUnescape(artifact)
	if i := strings.LastIndex(s, "/"); i >= 0 {
		return "#" + s[i+1:]
	}
	return ""
}

func prWebURL(cfg AdoConfig, artifact string) string {
	s, _ := url.PathUnescape(strings.TrimPrefix(artifact, "vstfs:///Git/PullRequestId/"))
	p := strings.Split(s, "/")
	if len(p) == 3 { // project id / repo id / number: the ids work in the web address too
		return fmt.Sprintf("%s/%s/_git/%s/pullrequest/%s", cfg.OrgURL, url.PathEscape(p[0]), url.PathEscape(p[1]), p[2])
	}
	return cfg.OrgURL
}

// whoAmI: the signed-in person (for "my work items" and "assign to me").
func (c *adoClient) whoAmI() (id, name string, err error) {
	var r struct {
		AuthenticatedUser struct {
			ProviderDisplayName string         `json:"providerDisplayName"`
			Properties          map[string]any `json:"properties"`
		} `json:"authenticatedUser"`
	}
	if err := c.do("GET", "/_apis/connectionData", nil, "", &r); err != nil {
		return "", "", err
	}
	u := r.AuthenticatedUser
	if acc, ok := u.Properties["Account"].(map[string]any); ok {
		id, _ = acc["$value"].(string)
	}
	return id, u.ProviderDisplayName, nil
}

// queryMine: open work items assigned to me (WIQL), newest change first.
func (c *adoClient) queryMine() ([]int, error) {
	q := "SELECT [System.Id] FROM WorkItems WHERE [System.AssignedTo] = @Me AND [System.State] NOT IN ('Closed', 'Done', 'Removed', 'Completed')"
	if c.cfg.Project != "" {
		q += " AND [System.TeamProject] = @project"
	}
	q += " ORDER BY [System.ChangedDate] DESC"
	var r struct {
		WorkItems []struct {
			ID int `json:"id"`
		} `json:"workItems"`
	}
	if err := c.do("POST", c.projectPath()+"/_apis/wit/wiql?$top=200&api-version=7.0", map[string]string{"query": q}, "", &r); err != nil {
		return nil, err
	}
	ids := make([]int, 0, len(r.WorkItems))
	for _, w := range r.WorkItems {
		ids = append(ids, w.ID)
	}
	return ids, nil
}

// patch changes fields of one work item (a JSON Patch, as Azure DevOps wants).
func (c *adoClient) patch(id int, ops []map[string]any) error {
	return c.do("PATCH", fmt.Sprintf("/_apis/wit/workitems/%d?api-version=7.0", id), ops, "application/json-patch+json", nil)
}

// ---- background refresh (reads only) ----

var adoMu sync.Mutex

func (a *App) refreshAdo(ids ...int) {
	adoMu.Lock()
	defer adoMu.Unlock()
	c := a.ado()
	if c.ready() != nil {
		return
	}
	before := map[int]string{}
	for _, it := range a.store.AdoItems() {
		before[it.ID] = it.State
		if len(ids) == 0 && !(it.Done && time.Since(it.Fetched) < 24*time.Hour) { // closed ones: once a day is enough
			ids = append(ids, it.ID)
		}
	}
	if len(ids) == 0 {
		return
	}
	for _, it := range fetchAdo(c, ids) {
		if old := before[it.ID]; old != "" && it.State != "" && !strings.EqualFold(old, it.State) { // 🔔 a tracked work item moved
			go a.notify("ado", fmt.Sprintf("🔷 #%d is now %s", it.ID, it.State), it.Title+" (was "+old+")", "ado", strconv.Itoa(it.ID))
		}
		a.store.putAdoItem(it)
	}
}

func (a *App) addMyAdo() (int, error) {
	c := a.ado()
	cfg := c.cfg
	if err := c.ready(); err != nil {
		return 0, err
	}
	ids, err := c.queryMine()
	if err != nil {
		return 0, err
	}
	have := map[int]bool{}
	for _, it := range a.store.AdoItems() {
		have[it.ID] = true
	}
	var add []int
	for _, id := range ids {
		if !have[id] && !slices.Contains(cfg.Removed, id) {
			add = append(add, id)
		}
	}
	for _, it := range fetchAdo(c, add) {
		it.Mine = true
		a.store.putAdoItem(it)
	}
	return len(add), nil
}

func (a *App) adoWatcher() {
	a.watchAdoExtras() // the starting point for "new review" / "pipeline failed"
	for range time.Tick(15 * time.Minute) {
		if a.ado().ready() == nil {
			a.watchAdoExtras()
			a.refreshAdo()
			if _, err := a.addMyAdo(); err != nil {
				log.Println("azure devops: my work items:", err)
			}
		}
	}
}

// parseAdoRefs reads "1234", "#1234", "AB#1234" or work item links.
var adoRefRe = regexp.MustCompile(`(?i)(?:_workitems/edit/|workitems/|ab#|#|^)(\d{1,9})\b`)

func parseAdoRefs(s string) []int {
	var out []int
	for _, part := range strings.FieldsFunc(s, func(r rune) bool { return r == ',' || r == ' ' || r == '\n' || r == ';' }) {
		if m := adoRefRe.FindAllStringSubmatch(part, -1); m != nil {
			id, _ := strconv.Atoi(m[len(m)-1][1])
			if id > 0 && !slices.Contains(out, id) {
				out = append(out, id)
			}
		}
	}
	return out
}

// ---- HTTP ----

func (a *App) handleAdoConfigGet(w http.ResponseWriter, r *http.Request) {
	c := a.store.AdoConfig()
	has, signed := c.Token != "", adoSignedIn(c) // before the secrets are taken out
	c.Token, c.Refresh = "", ""                  // secrets stay here
	c.Mode = adoMode(c)
	writeJSON(w, map[string]any{"config": c, "has_token": has, "signed_in": signed})
}

func (a *App) handleAdoConfigPut(w http.ResponseWriter, r *http.Request) {
	var c AdoConfig
	if err := readJSON(r, &c); err != nil {
		writeErr(w, 400, err)
		return
	}
	if c.OrgURL != "" {
		u, err := url.Parse(strings.TrimSpace(c.OrgURL))
		if err != nil || (u.Scheme != "https" && u.Scheme != "http") || u.Host == "" {
			writeErr(w, 400, errors.New("the organization address looks like https://dev.azure.com/yourcompany"))
			return
		}
	}
	c.Refresh, c.User = "", "" // only the sign-in sets these
	a.store.SetAdoConfig(c)
	cfg := a.store.AdoConfig()
	if cfg.OrgURL != "" && adoSignedIn(cfg) && (adoMode(cfg) != "company" || cfg.Refresh != "") { // check the sign-in at once, and remember who "me" is
		id, name, err := a.ado().whoAmI()
		if err != nil {
			writeErr(w, 502, err)
			return
		}
		cfg.Me, cfg.MeName = id, name
		a.store.SetAdoConfig(cfg)
		go func() { a.refreshAdo(); _, _ = a.addMyAdo() }()
		writeJSON(w, map[string]any{"ok": true, "me": name})
		return
	}
	writeJSON(w, map[string]any{"ok": true})
}

func (a *App) handleAdoList(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, a.store.AdoItems())
}

func (a *App) handleAdoAdd(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Ref string `json:"ref"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	ids := parseAdoRefs(in.Ref)
	if len(ids) == 0 {
		writeErr(w, 400, errors.New("type a work item number like 1234, or paste its link"))
		return
	}
	if err := a.ado().ready(); err != nil {
		writeErr(w, 400, err)
		return
	}
	a.refreshAdo(ids...)
	writeJSON(w, a.store.AdoItems())
}

func (a *App) handleAdoRefresh(w http.ResponseWriter, r *http.Request) {
	var in struct {
		ID int `json:"id"`
	}
	_ = readJSON(r, &in)
	if in.ID > 0 {
		a.refreshAdo(in.ID)
	} else {
		a.refreshAdo()
	}
	writeJSON(w, a.store.AdoItems())
}

func (a *App) handleAdoMine(w http.ResponseWriter, r *http.Request) {
	n, err := a.addMyAdo()
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	writeJSON(w, map[string]any{"added": n, "items": a.store.AdoItems()})
}

func adoID(r *http.Request) (int, error) {
	id, err := strconv.Atoi(r.PathValue("id"))
	if err != nil || id <= 0 {
		return 0, errors.New("bad work item number")
	}
	return id, nil
}

func (a *App) handleAdoRemove(w http.ResponseWriter, r *http.Request) {
	id, err := adoID(r)
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	a.store.removeAdoItem(id)
	writeJSON(w, map[string]bool{"ok": true})
}

// handleAdoDetail: the comments and the states this work item's type can move to.
func (a *App) handleAdoDetail(w http.ResponseWriter, r *http.Request) {
	id, err := adoID(r)
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	c := a.ado()
	var item *AdoItem
	for _, it := range a.store.AdoItems() {
		if it.ID == id {
			item = &it
			break
		}
	}
	if item == nil || item.Project == "" {
		writeErr(w, 404, errors.New("add the work item first"))
		return
	}
	proj := "/" + url.PathEscape(item.Project)
	var cm struct {
		Comments []struct {
			Text        string `json:"text"`
			CreatedDate string `json:"createdDate"`
			CreatedBy   struct {
				DisplayName string `json:"displayName"`
			} `json:"createdBy"`
		} `json:"comments"`
	}
	errC := c.do("GET", fmt.Sprintf("%s/_apis/wit/workItems/%d/comments?api-version=7.0-preview.3", proj, id), nil, "", &cm)
	var st struct {
		Value []struct {
			Name     string `json:"name"`
			Category string `json:"category"`
		} `json:"value"`
	}
	errS := c.do("GET", fmt.Sprintf("%s/_apis/wit/workitemtypes/%s/states?api-version=7.0", proj, url.PathEscape(item.Type)), nil, "", &st)
	type comment struct {
		HTML string `json:"html"`
		By   string `json:"by"`
		At   string `json:"at"`
	}
	out := struct {
		Comments []comment `json:"comments"`
		States   []string  `json:"states"`
		Error    string    `json:"error,omitempty"`
	}{Comments: []comment{}, States: []string{}}
	for _, x := range cm.Comments {
		out.Comments = append(out.Comments, comment{x.Text, x.CreatedBy.DisplayName, x.CreatedDate})
	}
	for _, s := range st.Value {
		out.States = append(out.States, s.Name)
	}
	if e := errors.Join(errC, errS); e != nil {
		out.Error = e.Error()
	}
	writeJSON(w, out)
}

// The changes — each one only because a button was pressed for this work item.

func (a *App) handleAdoState(w http.ResponseWriter, r *http.Request) {
	id, err := adoID(r)
	var in struct {
		State string `json:"state"`
	}
	if err == nil {
		err = readJSON(r, &in)
	}
	if err == nil && strings.TrimSpace(in.State) == "" {
		err = errors.New("pick a state")
	}
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	if err := a.ado().patch(id, []map[string]any{{"op": "add", "path": "/fields/System.State", "value": in.State}}); err != nil {
		writeErr(w, 502, err)
		return
	}
	a.afterAdoChange(w, id)
}

func (a *App) handleAdoAssign(w http.ResponseWriter, r *http.Request) {
	id, err := adoID(r)
	var in struct {
		Me bool `json:"me"`
	}
	if err == nil {
		err = readJSON(r, &in)
	}
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	c := a.ado()
	cfg := c.cfg
	value := ""
	if in.Me {
		if cfg.Me == "" {
			if cfg.Me, cfg.MeName, err = c.whoAmI(); err != nil {
				writeErr(w, 502, err)
				return
			}
			a.store.SetAdoConfig(cfg)
		}
		value = cfg.Me
	}
	if err := c.patch(id, []map[string]any{{"op": "add", "path": "/fields/System.AssignedTo", "value": value}}); err != nil {
		writeErr(w, 502, err)
		return
	}
	a.afterAdoChange(w, id)
}

func (a *App) handleAdoComment(w http.ResponseWriter, r *http.Request) {
	id, err := adoID(r)
	var in struct {
		HTML string `json:"html"`
	}
	if err == nil {
		err = readJSON(r, &in)
	}
	if err == nil && strings.TrimSpace(tagRe.ReplaceAllString(in.HTML, "")) == "" {
		err = errors.New("write the comment first")
	}
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	var project string
	for _, it := range a.store.AdoItems() {
		if it.ID == id {
			project = it.Project
		}
	}
	if project == "" {
		writeErr(w, 404, errors.New("add the work item first"))
		return
	}
	path := fmt.Sprintf("/%s/_apis/wit/workItems/%d/comments?api-version=7.0-preview.3", url.PathEscape(project), id)
	if err := a.ado().do("POST", path, map[string]string{"text": in.HTML}, "", nil); err != nil {
		writeErr(w, 502, err)
		return
	}
	a.afterAdoChange(w, id)
}

// handleAdoNew creates a work item in the project and starts tracking it.
func (a *App) handleAdoNew(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Type        string `json:"type"`
		Title       string `json:"title"`
		Description string `json:"description"`
		Parent      int    `json:"parent"`
		AssignMe    bool   `json:"assign_me"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	cfg := a.store.AdoConfig()
	if cfg.Project == "" {
		writeErr(w, 400, errors.New("set the project in Azure DevOps settings first — new work items go there"))
		return
	}
	if strings.TrimSpace(in.Title) == "" {
		writeErr(w, 400, errors.New("give it a title"))
		return
	}
	ops := []map[string]any{{"op": "add", "path": "/fields/System.Title", "value": strings.TrimSpace(in.Title)}}
	if d := strings.TrimSpace(in.Description); d != "" {
		ops = append(ops, map[string]any{"op": "add", "path": "/fields/System.Description", "value": d})
	}
	if in.AssignMe && cfg.Me != "" {
		ops = append(ops, map[string]any{"op": "add", "path": "/fields/System.AssignedTo", "value": cfg.Me})
	}
	if in.Parent > 0 {
		ops = append(ops, map[string]any{"op": "add", "path": "/relations/-", "value": map[string]any{
			"rel": "System.LinkTypes.Hierarchy-Reverse", "url": fmt.Sprintf("%s/_apis/wit/workItems/%d", cfg.OrgURL, in.Parent)}})
	}
	var made struct {
		ID int `json:"id"`
	}
	path := fmt.Sprintf("/%s/_apis/wit/workitems/$%s?api-version=7.0", url.PathEscape(cfg.Project), url.PathEscape(orDefault(in.Type, "Task")))
	if err := a.ado().do("POST", path, ops, "application/json-patch+json", &made); err != nil {
		writeErr(w, 502, err)
		return
	}
	if in.Parent > 0 {
		a.refreshAdo(in.Parent)
	}
	a.afterAdoChange(w, made.ID)
}

// handleAdoTypes: the work item types new ones can be (for the New box).
func (a *App) handleAdoTypes(w http.ResponseWriter, r *http.Request) {
	cfg := a.store.AdoConfig()
	if cfg.Project == "" {
		writeJSON(w, []string{})
		return
	}
	var t struct {
		Value []struct {
			Name     string `json:"name"`
			IsHidden bool   `json:"isDisabled"`
		} `json:"value"`
	}
	if err := a.ado().do("GET", "/"+url.PathEscape(cfg.Project)+"/_apis/wit/workitemtypes?api-version=7.0", nil, "", &t); err != nil {
		writeErr(w, 502, err)
		return
	}
	out := []string{}
	for _, x := range t.Value {
		if !x.IsHidden && !strings.Contains(x.Name, "Test ") && x.Name != "Shared Steps" && x.Name != "Code Review Request" && x.Name != "Code Review Response" && x.Name != "Feedback Request" && x.Name != "Feedback Response" && x.Name != "Shared Parameter" {
			out = append(out, x.Name)
		}
	}
	writeJSON(w, out)
}

// afterAdoChange reads the work item again (so the page shows what Azure DevOps now says).
func (a *App) afterAdoChange(w http.ResponseWriter, id int) {
	a.refreshAdo(id)
	for _, it := range a.store.AdoItems() {
		if it.ID == id {
			writeJSON(w, map[string]any{"item": it, "items": a.store.AdoItems()})
			return
		}
	}
	writeJSON(w, map[string]any{"items": a.store.AdoItems()})
}
