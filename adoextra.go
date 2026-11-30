package main

// Azure DevOps beyond work items (all reads): the pull requests linked to a work
// item with their title and state, pull requests waiting for my review, the latest
// run of each pipeline (for Monitor), and Ask searching work items.

import (
	"errors"
	"fmt"
	"html"
	"net/http"
	"net/url"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

type adoPRJSON struct {
	ID         int                          `json:"pullRequestId"`
	Title      string                       `json:"title"`
	Status     string                       `json:"status"` // active, completed, abandoned
	IsDraft    bool                         `json:"isDraft"`
	Created    string                       `json:"creationDate"`
	CreatedBy  struct{ DisplayName string } `json:"createdBy"`
	Repository struct {
		Name    string                `json:"name"`
		Project struct{ Name string } `json:"project"`
	} `json:"repository"`
	Reviewers []struct {
		ID   string `json:"id"`
		Vote int    `json:"vote"` // 0: no vote yet
	} `json:"reviewers"`
}

// prInfo fills a linked pull request's title, state and repository (vstfs:///Git/PullRequestId/{project}/{repo}/{n}).
func (c *adoClient) prInfo(artifact string, pr *AdoPR) {
	s, _ := url.PathUnescape(strings.TrimPrefix(artifact, "vstfs:///Git/PullRequestId/"))
	p := strings.Split(s, "/")
	if len(p) != 3 {
		return
	}
	var r adoPRJSON
	if c.do("GET", fmt.Sprintf("/%s/_apis/git/repositories/%s/pullrequests/%s?api-version=7.0", url.PathEscape(p[0]), url.PathEscape(p[1]), url.PathEscape(p[2])), nil, "", &r) != nil {
		return // the number alone still links to it
	}
	pr.Name, pr.Status, pr.Repo, pr.By = fmt.Sprintf("#%d %s", r.ID, r.Title), prStatus(r), r.Repository.Name, r.CreatedBy.DisplayName
}

func prStatus(r adoPRJSON) string {
	if r.IsDraft && r.Status == "active" {
		return "draft"
	}
	return map[string]string{"active": "open", "completed": "merged", "abandoned": "declined"}[r.Status]
}

// myID: the signed-in person's id, which the pull request search needs.
func (c *adoClient) myID() (string, error) {
	var r struct {
		AuthenticatedUser struct{ ID string } `json:"authenticatedUser"`
	}
	if err := c.do("GET", "/_apis/connectionData", nil, "", &r); err != nil {
		return "", err
	}
	return r.AuthenticatedUser.ID, nil
}

type adoReview struct {
	ID      int    `json:"id"`
	Title   string `json:"title"`
	Repo    string `json:"repo"`
	By      string `json:"by"`
	Created string `json:"created"`
	Draft   bool   `json:"draft,omitempty"`
	URL     string `json:"url"`
}

// reviews: open pull requests where I'm a reviewer and haven't voted yet.
func (c *adoClient) reviews() ([]adoReview, error) {
	me, err := c.myID()
	if err != nil {
		return nil, err
	}
	var res struct {
		Value []adoPRJSON `json:"value"`
	}
	q := "searchCriteria.reviewerId=" + url.QueryEscape(me) + "&searchCriteria.status=active&$top=50&api-version=7.0"
	if err := c.do("GET", c.projectPath()+"/_apis/git/pullrequests?"+q, nil, "", &res); err != nil {
		return nil, err
	}
	out := []adoReview{}
	for _, p := range res.Value {
		voted := false
		for _, rv := range p.Reviewers {
			voted = voted || (strings.EqualFold(rv.ID, me) && rv.Vote != 0)
		}
		if voted {
			continue
		}
		out = append(out, adoReview{ID: p.ID, Title: p.Title, Repo: p.Repository.Name, By: p.CreatedBy.DisplayName, Created: p.Created, Draft: p.IsDraft,
			URL: fmt.Sprintf("%s/%s/_git/%s/pullrequest/%d", c.cfg.OrgURL, url.PathEscape(p.Repository.Project.Name), url.PathEscape(p.Repository.Name), p.ID)})
	}
	return out, nil
}

// GET /api/ado/reviews
func (a *App) handleAdoReviews(w http.ResponseWriter, r *http.Request) {
	c := a.ado()
	if err := c.ready(); err != nil {
		writeJSON(w, map[string]any{"reviews": []adoReview{}, "off": true})
		return
	}
	out, err := c.reviews()
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	writeJSON(w, map[string]any{"reviews": out})
}

type adoPipeline struct {
	ID       int    `json:"id"` // the run (build) id
	Name     string `json:"name"`
	Number   string `json:"number"`
	Status   string `json:"status"` // inProgress, completed, notStarted…
	Result   string `json:"result"` // succeeded, failed, partiallySucceeded, canceled
	Branch   string `json:"branch"`
	Finished string `json:"finished,omitempty"`
	URL      string `json:"url"`
}

func pipelineBad(p adoPipeline) bool { return p.Result == "failed" || p.Result == "partiallySucceeded" }

// pipelines: the latest run of each pipeline in the project, failed first, then by name.
func (c *adoClient) pipelines() ([]adoPipeline, error) {
	var res struct {
		Value []struct {
			ID           int                   `json:"id"`
			Definition   struct{ Name string } `json:"definition"`
			BuildNumber  string                `json:"buildNumber"`
			Status       string                `json:"status"`
			Result       string                `json:"result"`
			SourceBranch string                `json:"sourceBranch"`
			FinishTime   string                `json:"finishTime"`
			Links        struct {
				Web struct{ Href string } `json:"web"`
			} `json:"_links"`
		} `json:"value"`
	}
	if err := c.do("GET", c.projectPath()+"/_apis/build/builds?queryOrder=finishTimeDescending&maxBuildsPerDefinition=1&$top=100&api-version=7.0", nil, "", &res); err != nil {
		return nil, err
	}
	out := []adoPipeline{}
	for _, b := range res.Value {
		out = append(out, adoPipeline{ID: b.ID, Name: b.Definition.Name, Number: b.BuildNumber, Status: b.Status, Result: b.Result,
			Branch: strings.TrimPrefix(b.SourceBranch, "refs/heads/"), Finished: b.FinishTime, URL: b.Links.Web.Href})
	}
	sort.SliceStable(out, func(i, j int) bool {
		if pipelineBad(out[i]) != pipelineBad(out[j]) {
			return pipelineBad(out[i])
		}
		return strings.ToLower(out[i].Name) < strings.ToLower(out[j].Name)
	})
	return out, nil
}

// GET /api/ado/pipelines (Monitor shows them)
func (a *App) handleAdoPipelines(w http.ResponseWriter, r *http.Request) {
	c := a.ado()
	if err := c.ready(); err != nil || c.cfg.Project == "" {
		writeJSON(w, map[string]any{"pipelines": []adoPipeline{}, "off": true})
		return
	}
	out, err := c.pipelines()
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	writeJSON(w, map[string]any{"pipelines": out})
}

// GET /api/ado/pipelines/{id}/failure: which steps failed in a run, their messages and the last lines of the first failed step's log.
func (a *App) handleAdoPipelineFailure(w http.ResponseWriter, r *http.Request) {
	c := a.ado()
	id, _ := strconv.Atoi(r.PathValue("id"))
	if err := c.ready(); err != nil || c.cfg.Project == "" || id <= 0 {
		writeErr(w, 400, errors.New("set up Azure DevOps with a project first"))
		return
	}
	var tl struct {
		Records []struct {
			Name   string `json:"name"`
			Type   string `json:"type"`
			Result string `json:"result"`
			Order  int    `json:"order"`
			Log    *struct {
				ID int `json:"id"`
			} `json:"log"`
			Issues []struct {
				Type    string `json:"type"`
				Message string `json:"message"`
			} `json:"issues"`
		} `json:"records"`
	}
	if err := c.do("GET", fmt.Sprintf("%s/_apis/build/builds/%d/timeline?api-version=7.0", c.projectPath(), id), nil, "", &tl); err != nil {
		writeErr(w, 502, err)
		return
	}
	type step struct {
		Name   string   `json:"name"`
		Issues []string `json:"issues"`
	}
	steps, logID := []step{}, 0
	for _, rec := range tl.Records {
		if rec.Type != "Task" || rec.Result != "failed" {
			continue
		}
		st := step{Name: rec.Name, Issues: []string{}}
		for _, is := range rec.Issues {
			if is.Type == "error" {
				st.Issues = append(st.Issues, is.Message)
			}
		}
		steps = append(steps, st)
		if logID == 0 && rec.Log != nil {
			logID = rec.Log.ID
		}
	}
	lines := []string{}
	if logID > 0 {
		var lg struct {
			Value []string `json:"value"`
		}
		if err := c.do("GET", fmt.Sprintf("%s/_apis/build/builds/%d/logs/%d?api-version=7.0", c.projectPath(), id, logID), nil, "", &lg); err == nil {
			lines = lg.Value[max(0, len(lg.Value)-40):]
		}
	}
	writeJSON(w, map[string]any{"steps": steps, "log": lines})
}

// adoSeen: what the watcher saw last time, so it tells only what changed.
var adoSeen = struct {
	sync.Mutex
	started bool
	reviews map[int]bool
	pipes   map[string]string // pipeline name → the last finished run's result
}{reviews: map[int]bool{}, pipes: map[string]string{}}

// watchAdoExtras (every 15 minutes, reads only): 🔔 a new pull request waits for my review;
// a pipeline goes from passing to failing (and back). Nothing on the first look — that is the starting point.
func (a *App) watchAdoExtras() {
	c := a.ado()
	if c.ready() != nil {
		return
	}
	revs, rerr := c.reviews()
	var pipes []adoPipeline
	var perr error = errors.New("no project")
	if c.cfg.Project != "" {
		pipes, perr = c.pipelines()
	}
	adoSeen.Lock()
	defer adoSeen.Unlock()
	first := !adoSeen.started
	adoSeen.started = true
	if rerr == nil {
		now := map[int]bool{}
		for _, r := range revs {
			now[r.ID] = true
			if !first && !adoSeen.reviews[r.ID] {
				go a.notify("ado", fmt.Sprintf("👀 Review requested: !%d %s", r.ID, r.Title), r.Repo+", by "+r.By, "dashboard", "") // no ref: the page opens the view
			}
		}
		adoSeen.reviews = now
	}
	if perr == nil {
		for _, p := range pipes {
			if p.Status != "completed" {
				continue
			}
			was := adoSeen.pipes[p.Name]
			adoSeen.pipes[p.Name] = p.Result
			switch {
			case first || was == "" || was == p.Result:
			case pipelineBad(p) && !pipelineBad(adoPipeline{Result: was}):
				go a.notify("ado", "❌ Pipeline failed: "+p.Name, p.Branch+" · "+p.Number, "monitor", "")
			case p.Result == "succeeded" && pipelineBad(adoPipeline{Result: was}):
				go a.notify("ado", "✅ Pipeline passing again: "+p.Name, p.Branch+" · "+p.Number, "monitor", "")
			}
		}
	}
}

var adoTags = regexp.MustCompile(`<[^>]*>`)

// adoTextSearch: work items with the words in the title or description (newest change first), for Ask.
func (a *App) adoTextSearch(words []string, anyWord bool, limit int) ([]askResult, error) {
	c := a.ado()
	if err := c.ready(); err != nil {
		return nil, err
	}
	var conds []string
	for _, w := range words {
		w = strings.ReplaceAll(w, "'", "''")
		conds = append(conds, fmt.Sprintf("([System.Title] CONTAINS '%s' OR [System.Description] CONTAINS WORDS '%s')", w, w))
	}
	if len(conds) == 0 {
		return nil, nil
	}
	join := " AND "
	if anyWord {
		join = " OR "
	}
	q := "SELECT [System.Id] FROM WorkItems WHERE (" + strings.Join(conds, join) + ")"
	if c.cfg.Project != "" {
		q += " AND [System.TeamProject] = @project"
	}
	q += " ORDER BY [System.ChangedDate] DESC"
	var r struct {
		WorkItems []struct {
			ID int `json:"id"`
		} `json:"workItems"`
	}
	if err := c.do("POST", c.projectPath()+"/_apis/wit/wiql?$top="+strconv.Itoa(limit)+"&api-version=7.0", map[string]string{"query": q}, "", &r); err != nil {
		return nil, err
	}
	var ids []int
	for _, x := range r.WorkItems {
		if len(ids) < limit {
			ids = append(ids, x.ID)
		}
	}
	got, err := c.getItems(ids)
	if err != nil {
		return nil, err
	}
	out := []askResult{}
	for _, id := range ids {
		wi, ok := got[id]
		if !ok {
			continue
		}
		f := wi.Fields
		title := fstr(f, "System.Title")
		text := strings.Join(strings.Fields(html.UnescapeString(adoTags.ReplaceAllString(fstr(f, "System.Description"), " "))), " ")
		t, _ := time.Parse(time.RFC3339, fstr(f, "System.ChangedDate"))
		out = append(out, askResult{Source: "ado", ID: "#" + strconv.Itoa(id), Title: title, URL: c.webURL(fstr(f, "System.TeamProject"), id),
			Where: fstr(f, "System.TeamProject"), Kind: fstr(f, "System.WorkItemType"), Status: fstr(f, "System.State"),
			Snip: snipAround(title+". "+text, words), Updated: t, text: text})
	}
	return out, nil
}
