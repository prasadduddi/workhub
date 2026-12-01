package main

// Git and tickets (reads only, with the installed git): which commits and branches
// in your repositories (Git page list) mention a ticket key, and how far each local
// branch is ahead of / behind the main branch.

import (
	"context"
	"errors"
	"net/http"
	"os/exec"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"time"
)

type gitMention struct {
	Repo     string           `json:"repo"`
	Name     string           `json:"name"`
	Commits  []map[string]any `json:"commits"`
	Branches []string         `json:"branches"`
}

// GET /api/git/mentions?key=PAY-205
func (a *App) handleGitMentions(w http.ResponseWriter, r *http.Request) {
	key := strings.TrimSpace(r.URL.Query().Get("key"))
	if len(key) < 3 || strings.ContainsAny(key, "\n\x00") {
		writeErr(w, 400, errors.New("which ticket?"))
		return
	}
	exe, err := exec.LookPath("git")
	if err != nil {
		writeJSON(w, map[string]any{"repos": []gitMention{}, "nogit": true})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	out := []gitMention{}
	low := strings.ToLower(key)
	for _, dir := range a.store.Settings().Repos {
		g := gitRunner{exe, dir, ctx}
		m := gitMention{Repo: dir, Name: filepath.Base(dir), Commits: []map[string]any{}, Branches: []string{}}
		if s, err := g.run("log", "--all", "-i", "-F", "--grep="+key, "-n", "20", "--format=%H%x1f%h%x1f%s%x1f%an%x1f%aI"); err == nil {
			for _, line := range strings.Split(strings.TrimSpace(s), "\n") {
				f := strings.Split(line, "\x1f")
				if len(f) == 5 {
					t, _ := time.Parse(time.RFC3339, f[4])
					m.Commits = append(m.Commits, map[string]any{"hash": f[0], "short": f[1], "subject": f[2], "author": f[3], "date": t})
				}
			}
		}
		if s, err := g.run("for-each-ref", "--format=%(refname:short)", "refs/heads", "refs/remotes"); err == nil {
			for _, b := range strings.Fields(s) {
				if strings.Contains(strings.ToLower(b), low) && !strings.HasSuffix(b, "/HEAD") {
					m.Branches = append(m.Branches, b)
				}
			}
		}
		if len(m.Commits)+len(m.Branches) > 0 {
			out = append(out, m)
		}
	}
	writeJSON(w, map[string]any{"repos": out})
}

// GET /api/git/aheadbehind?path=…: for each local branch, commits ahead of and behind the main branch.
func (a *App) handleGitAheadBehind(w http.ResponseWriter, r *http.Request) {
	dir := r.URL.Query().Get("path")
	if !slices.Contains(a.store.Settings().Repos, dir) {
		writeErr(w, 400, errors.New("that repository isn't on the Git page"))
		return
	}
	exe, err := exec.LookPath("git")
	if err != nil {
		writeJSON(w, map[string]any{"base": "", "branches": map[string]any{}})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	g := gitRunner{exe, dir, ctx}
	base := ""
	if s, err := g.run("symbolic-ref", "--short", "refs/remotes/origin/HEAD"); err == nil {
		base = strings.TrimSpace(s)
	}
	for _, b := range []string{"origin/main", "origin/master", "origin/develop", "main", "master", "develop"} {
		if base != "" {
			break
		}
		if _, err := g.run("rev-parse", "--verify", "-q", b); err == nil {
			base = b
		}
	}
	res := map[string]any{}
	if base != "" {
		s, _ := g.run("for-each-ref", "--format=%(refname:short)", "refs/heads")
		for i, b := range strings.Fields(s) {
			if i >= 60 || b == base {
				break
			}
			c, err := g.run("rev-list", "--left-right", "--count", base+"..."+b)
			if f := strings.Fields(c); err == nil && len(f) == 2 {
				behind, _ := strconv.Atoi(f[0])
				ahead, _ := strconv.Atoi(f[1])
				res[b] = map[string]int{"ahead": ahead, "behind": behind}
			}
		}
	}
	writeJSON(w, map[string]any{"base": base, "branches": res})
}
