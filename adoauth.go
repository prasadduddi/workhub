package main

// Azure DevOps sign-in with the company account (the default):
//   - company: Microsoft's device code flow (as Teams) — a short code, the
//     person signs in on Microsoft's page (SSO, MFA); QuietSignal keeps only the
//     refresh token, encrypted, never sent to the page. Needs an app that IT
//     registers in Entra ID with the Azure DevOps permission (user_impersonation).
//   - azcli: the Azure CLI's own sign-in on this PC (az login), asked for an
//     Azure DevOps token each time one is needed — nothing to register.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"os/exec"
	"strings"
	"sync"
	"time"
)

// Azure DevOps' application id in Entra ID (the same for every company).
const adoResource = "499b84ac-1321-427f-aa17-267ca6975798"
const adoScope = adoResource + "/.default offline_access"

var adoLogin = "https://login.microsoftonline.com" // tests point it at a fake

type adoAuthState struct {
	mu       sync.Mutex
	access   string
	until    time.Time
	pending  string // "", "waiting", "done" or "error: …"
	userCode string
	verify   string
}

var adoAuth = &adoAuthState{}

func adoTenant(c AdoConfig) string { return orDefault(strings.TrimSpace(c.Tenant), "organizations") }

// adoCompanyToken: an access token from the saved refresh token (kept until it nearly expires).
func (a *App) adoCompanyToken() (string, error) {
	adoAuth.mu.Lock()
	if adoAuth.access != "" && time.Now().Before(adoAuth.until) {
		t := adoAuth.access
		adoAuth.mu.Unlock()
		return t, nil
	}
	adoAuth.mu.Unlock()
	c := a.store.AdoConfig()
	if c.Refresh == "" {
		return "", errors.New("not signed in to Azure DevOps — Tickets → 🔷 Azure DevOps → ⚙ Settings… → Sign in with your company account")
	}
	var t tokenReply
	if err := teamsPost(adoLogin+"/"+url.PathEscape(adoTenant(c))+"/oauth2/v2.0/token", url.Values{
		"client_id": {c.ClientID}, "grant_type": {"refresh_token"}, "refresh_token": {c.Refresh}, "scope": {adoScope},
	}, &t); err != nil {
		return "", err
	}
	if t.Access == "" {
		return "", fmt.Errorf("the Azure DevOps sign-in has expired — sign in again (%s)", orDefault(t.Desc, t.Error))
	}
	if t.Refresh != "" && t.Refresh != c.Refresh {
		c.Refresh = t.Refresh
		a.store.SetAdoConfig(c)
	}
	adoAuth.mu.Lock()
	adoAuth.access, adoAuth.until = t.Access, time.Now().Add(time.Duration(max(t.Expires-120, 60))*time.Second)
	adoAuth.mu.Unlock()
	return t.Access, nil
}

// handleAdoSignIn starts Microsoft's device code sign-in; the page shows the code.
func (a *App) handleAdoSignIn(w http.ResponseWriter, r *http.Request) {
	c := a.store.AdoConfig()
	if strings.TrimSpace(c.ClientID) == "" {
		writeErr(w, 400, errors.New("enter the Application (client) ID from IT first — the app they registered for QuietSignal in Entra ID"))
		return
	}
	var d struct {
		DeviceCode string `json:"device_code"`
		UserCode   string `json:"user_code"`
		Verify     string `json:"verification_uri"`
		Interval   int    `json:"interval"`
		Expires    int    `json:"expires_in"`
		Error      string `json:"error"`
		Desc       string `json:"error_description"`
	}
	if err := teamsPost(adoLogin+"/"+url.PathEscape(adoTenant(c))+"/oauth2/v2.0/devicecode", url.Values{"client_id": {c.ClientID}, "scope": {adoScope}}, &d); err != nil {
		writeErr(w, 502, err)
		return
	}
	if d.DeviceCode == "" {
		writeErr(w, 400, fmt.Errorf("Microsoft refused: %s", orDefault(d.Desc, d.Error)))
		return
	}
	adoAuth.mu.Lock()
	adoAuth.pending, adoAuth.userCode, adoAuth.verify = "waiting", d.UserCode, d.Verify
	adoAuth.mu.Unlock()
	go a.adoWaitSignIn(c, d.DeviceCode, max(d.Interval, 1), max(d.Expires, 60))
	writeJSON(w, map[string]string{"user_code": d.UserCode, "verify": d.Verify})
}

func (a *App) adoWaitSignIn(c AdoConfig, device string, interval, expires int) {
	end := time.Now().Add(time.Duration(expires) * time.Second)
	set := func(p string) {
		adoAuth.mu.Lock()
		adoAuth.pending = p
		adoAuth.mu.Unlock()
	}
	for time.Now().Before(end) {
		time.Sleep(time.Duration(interval) * time.Second)
		var t tokenReply
		if err := teamsPost(adoLogin+"/"+url.PathEscape(adoTenant(c))+"/oauth2/v2.0/token", url.Values{
			"client_id": {c.ClientID}, "grant_type": {"urn:ietf:params:oauth:grant-type:device_code"}, "device_code": {device},
		}, &t); err != nil {
			continue
		}
		switch {
		case t.Refresh != "":
			cur := a.store.AdoConfig()
			cur.Refresh = t.Refresh
			a.store.SetAdoConfig(cur)
			adoAuth.mu.Lock()
			adoAuth.access, adoAuth.until = t.Access, time.Now().Add(time.Duration(max(t.Expires-120, 60))*time.Second)
			adoAuth.mu.Unlock()
			if cur.OrgURL != "" { // who signed in, and their work items
				if id, name, err := a.ado().whoAmI(); err == nil {
					cur = a.store.AdoConfig()
					cur.Me, cur.MeName, cur.User = id, name, name
					a.store.SetAdoConfig(cur)
					go func() { a.refreshAdo(); _, _ = a.addMyAdo() }()
				} else {
					set("error: signed in, but Azure DevOps refused: " + err.Error())
					return
				}
			}
			set("done")
			return
		case t.Error == "authorization_pending", t.Error == "slow_down":
			continue
		default:
			set("error: " + orDefault(t.Desc, t.Error))
			return
		}
	}
	set("error: the code expired — press Sign in again")
}

func (a *App) handleAdoSignOut(w http.ResponseWriter, r *http.Request) {
	c := a.store.AdoConfig()
	c.Refresh, c.User, c.Me, c.MeName, c.Token = "", "", "", "", ""
	a.store.mu.Lock()
	a.store.st.Ado = c // as it is: SetAdoConfig would keep the old token
	a.store.changed()
	a.store.mu.Unlock()
	adoAuth.mu.Lock()
	adoAuth.access, adoAuth.pending = "", ""
	adoAuth.mu.Unlock()
	writeJSON(w, map[string]bool{"ok": true})
}

// ---- Azure CLI ----

var adoCLI = struct {
	sync.Mutex
	tok   string
	until time.Time
}{}

// adoCLIRun runs az (tests replace it).
var adoCLIRun = func(args ...string) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 60*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, azPath(), args...)
	hideConsole(cmd)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return out, fmt.Errorf("%w: %s", err, strings.TrimSpace(string(out)))
	}
	return out, nil
}

func azPath() string {
	if p, err := exec.LookPath("az"); err == nil {
		return p
	}
	for _, p := range []string{`C:\Program Files\Microsoft SDKs\Azure\CLI2\wbin\az.cmd`, `C:\Program Files (x86)\Microsoft SDKs\Azure\CLI2\wbin\az.cmd`, "/opt/homebrew/bin/az", "/usr/local/bin/az"} {
		if fileExists(p) {
			return p
		}
	}
	return "az"
}

// adoCLIToken asks the Azure CLI for an Azure DevOps token (kept ~50 minutes).
func adoCLIToken(tenant string) (string, error) {
	adoCLI.Lock()
	defer adoCLI.Unlock()
	if adoCLI.tok != "" && time.Now().Before(adoCLI.until) {
		return adoCLI.tok, nil
	}
	args := []string{"account", "get-access-token", "--resource", adoResource, "--query", "accessToken", "-o", "tsv"}
	if t := strings.TrimSpace(tenant); t != "" {
		args = append(args, "--tenant", t)
	}
	out, err := adoCLIRun(args...)
	tok := strings.TrimSpace(string(out))
	if err != nil || tok == "" || strings.ContainsAny(tok, " \n") {
		msg := "the Azure CLI has no sign-in: run  az login  (with your company account) in a command prompt, then try again"
		if errors.Is(err, exec.ErrNotFound) || strings.Contains(fmt.Sprint(err), "executable file not found") {
			msg = "the Azure CLI (az) is not installed on this PC — use “Company account” sign-in instead, or ask IT to install the Azure CLI"
		}
		return "", errors.New(msg)
	}
	adoCLI.tok, adoCLI.until = tok, time.Now().Add(50*time.Minute)
	return tok, nil
}

// handleAdoStatus: the sign-in as the page needs it (never the tokens).
func (a *App) handleAdoStatus(w http.ResponseWriter, r *http.Request) {
	c := a.store.AdoConfig()
	adoAuth.mu.Lock()
	p, code, verify := adoAuth.pending, adoAuth.userCode, adoAuth.verify
	adoAuth.mu.Unlock()
	writeJSON(w, map[string]any{"mode": adoMode(c), "signed_in": adoSignedIn(c), "user": orDefault(c.MeName, c.User),
		"pending": p, "user_code": code, "verify": verify})
}
