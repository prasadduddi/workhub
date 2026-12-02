// QuietSignal: a portable, no-install, no-admin workbench that collects work
// information (hosts, ports, URLs, credentials) from the clipboard and offers
// SSH terminals, SFTP transfers and notes from one local browser UI.
package main

import (
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"hash/fnv"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"strings"
	"sync"
	"sync/atomic"
	"time"
)

//go:embed static
var staticFS embed.FS

const defaultPort = 47821

type App struct {
	store       *Store
	dataDir     string
	workspace   string
	ownData     bool // started with -data: outside the workspace switching (always captures)
	recoveryErr string
	addr        string
	token       string
	sftp        *sftpManager
	dbs         *dbManager
	tunnels     *tunnelManager
	mail        mailStatus
	mailNow     chan struct{}
	jobs        *jobList
	mon         *monitor

	lock     lockState
	lockPath string // set when -data is given, so a test or demo folder has its own PIN

	khMu     sync.Mutex
	backupMu sync.Mutex
	backedUp map[string]bool

	shots shotLog // screenshots posted (clipboard and Screenshots folder)

	restarted atomic.Bool // started by QuietSignal itself (update, install): the page reopens the last session

	demo atomic.Pointer[demoLab] // a demo workspace's pretend servers (demolab.go); nil elsewhere
}

func main() {
	if os.Getenv("QS_ASKPASS") == "1" { // ssh asking for a password: started as SSH_ASKPASS with the question (jumpcmd.go)
		askpassMain(strings.Join(os.Args[1:], " "))
		return
	}
	port := flag.Int("port", defaultPort, "port to listen on (always bound to 127.0.0.1)")
	dataDir := flag.String("data", "", `data folder (default: %LOCALAPPDATA%\WorkHub\data, or the folder chosen in the app)`)
	noBrowser := flag.Bool("no-browser", false, "do not open the browser on start")
	workspace := flag.String("workspace", "", "separate workspace name, e.g. ClientB (own data, key and port); Default = the default one")
	serverOnly := flag.Bool("server-only", false, "run without a window (another QuietSignal window shows it)")
	sampleData := flag.Bool("sample-data", false, "a new workspace starts with made-up sample data (for demos)")
	flag.Parse()
	wsGiven := false
	flag.Visit(func(f *flag.Flag) { wsGiven = wsGiven || f.Name == "workspace" || f.Name == "data" })

	ws := wsName(*workspace)
	if !wsGiven {
		ws = lastWorkspace() // started normally: the workspace used last time
	}
	if ws != "" && !wsNameRe.MatchString(ws) {
		fatal("workspace name %q: use letters, digits, space, _ . - (max 40)", ws)
	}
	dir := *dataDir
	if dir == "" {
		dir = chosenDataDir(ws)
	}
	if *port == defaultPort {
		*port = workspacePort(ws) // stable per workspace
	}
	_, statErr := os.Stat(filepath.Join(dir, "workhub.dat"))
	firstRun := statErr != nil

	ln, err := listen(*port, dir)
	if err != nil {
		fatal("%v", err)
	}
	if ln == nil { // already running; its window was opened
		return
	}
	if !*serverOnly && *dataDir == "" {
		setLastWorkspace(ws) // reopened next time
	}

	app := &App{
		dataDir:   dir,
		workspace: ws,
		addr:      ln.Addr().String(),
		token:     browserKey(dir), // the same after a restart: open tabs stay signed in
		sftp:      newSFTPManager(),
		dbs:       newDBManager(),
		tunnels:   &tunnelManager{},
		mailNow:   make(chan struct{}, 1),
		jobs:      &jobList{},
		mon:       &monitor{status: map[string]*monStatus{}, kick: make(chan struct{}, 1)},
		backedUp:  map[string]bool{},
	}
	app.restarted.Store(os.Getenv("WORKHUB_RESTART") == "1")
	url := fmt.Sprintf("http://%s/?t=%s", app.pageHost(), app.token)

	_ = os.MkdirAll(dir, 0o700) // a brand-new data folder: make it before writing into it
	if err := os.WriteFile(filepath.Join(dir, "session.token"), []byte(app.token), 0o600); err != nil {
		fmt.Println("session token:", err) // a second start could not find this one
	}
	if *dataDir != "" {
		app.lockPath = filepath.Join(dir, "pin-lock.json")
		app.ownData = true // a data folder given at start: not part of the workspace switching
	}
	sw := &switchHandler{}

	// boot runs once the data is open (straight away, or after the gate).
	var bootOnce sync.Once
	boot := func(store *Store) {
		bootOnce.Do(func() {
			app.store = store
			setUpdChannel(store.Settings().UpdateChannel) // Stable or Beta
			if firstRun {
				name := ws
				if name == "" {
					name, _ = os.Hostname()
				}
				st := store.Settings()
				st.Workspace = name
				if ws != "" {
					st.NoBrowserSync = true // a new workspace doesn't take this PC's browser bookmarks (they'd show in a demo)
				}
				store.SetSettings(st)
				// Old-version folders only ever belong to the default workspace; named
				// workspaces start empty so clients' data never mixes.
				if *dataDir == "" && ws == "" && dir == defaultDataDir() {
					importOldFolders(store, dir)
				}
				if *sampleData { // a demo workspace: made-up sample data
					seedSample(store)
				}
			}
			if _, ok := app.lockConf(); ok && !hasMaster(dir) {
				app.setLocked(true) // a PIN is set: start locked (the master password already asked)
			}
			go app.watchClipboard()
			restartApp = func() {
				if exe, err := os.Executable(); err == nil {
					if exe, err = filepath.EvalSymlinks(exe); err == nil {
						app.restartAs(exe)
					}
				}
			}
			captureSwitch = func(flip bool) bool {
				st := app.store.Settings()
				if flip {
					st.Watch = !st.Watch
					app.store.SetSettings(st)
				}
				return st.Watch
			}
			go app.watchScreenshots()
			go app.watchUpdates()
			go app.syncBrowserBookmarks()
			go app.mailWatcher()
			go app.jiraWatcher()
			go app.adoWatcher()
			go app.jiraKeepAlive()
			go app.confIndexLoop() // Ask: the Confluence local index
			go app.binLoop()       // 🗑 empties what's older than 30 days
			go app.reminderLoop()  // 🔔 reminders due
			go app.tunnelKeeper()
			go app.jumpKeeper() // 🪜 connect when QuietSignal starts, and again after a drop
			go app.backupWatcher()
			app.startDemoLab() // a demo workspace only: pretend servers on 127.0.0.1
			go app.monitorLoop()
			removeOldCopy() // after "Install for easy access"
			go app.renameOldShortcuts()
			go func() { time.Sleep(15 * time.Second); cleanOldExe(); app.pruneSessionLogs() }()
			sw.set(app.routes())
		})
	}
	// Don't just exit when the data can't be opened (the console window would
	// vanish): show a page where the user can pick another data folder.
	showRecovery := func(err error) {
		fmt.Println("QuietSignal cannot open its data:", err)
		fmt.Println("  Open:  ", url, " to choose another data folder.")
		app.recoveryErr = err.Error()
		sw.set(app.recoveryRoutes())
	}

	opened := false
	if key := cachedKey(dir); hasMaster(dir) && key != nil && app.accessOK() {
		// the master password was already given for this version
		if store, err := OpenStoreKey(dir, key); err == nil {
			boot(store)
			opened = true
		} else {
			_ = os.Remove(cachePath(dir)) // stale: ask for the password instead
		}
	}
	switch {
	case opened:
	case !app.accessOK() || hasMaster(dir):
		fmt.Println("QuietSignal is waiting for its password in the window.")
		sw.set(app.gateRoutes(func(key []byte) error {
			store, err := OpenStoreKey(dir, key)
			if err != nil {
				return err
			}
			boot(store)
			return nil
		}))
	default:
		if store, err := OpenStore(dir); err != nil {
			showRecovery(err)
		} else {
			boot(store)
		}
	}

	sig := make(chan os.Signal, 1)
	signal.Notify(sig, os.Interrupt)
	go func() {
		<-sig
		app.shutdown()
	}()

	fmt.Println("QuietSignal", version, "is running.")
	fmt.Println("  Open:  ", url)
	fmt.Println("  Data:  ", dir)
	fmt.Println("Close this window (or use Quit in the app) to stop.")
	srv := &http.Server{Handler: sw}
	if isDesktop && !*serverOnly {
		// Desktop version: own window; closing it stops QuietSignal. Without
		// WebView2 it carries on in the browser like the web version.
		go func() { fatal("%v", srv.Serve(ln)) }()
		if runDesktop(url, app.openLink) {
			app.shutdown()
		}
		openBrowser(url)
		select {}
	}
	if !*noBrowser && !*serverOnly {
		openBrowser(url)
	}
	fatal("%v", srv.Serve(ln))
}

// fatal prints the error and waits a little so it can be read before a
// double-clicked console window closes.
func fatal(format string, args ...any) {
	fmt.Fprintf(os.Stderr, "QuietSignal error: "+format+"\n", args...)
	if isDesktop {
		desktopMessage("QuietSignal", fmt.Sprintf(format, args...))
		os.Exit(1)
	}
	time.Sleep(15 * time.Second)
	os.Exit(1)
}

// listen binds the port. If QuietSignal with the same data folder is already
// running it opens that window instead and returns a nil listener. After a
// restart it waits briefly for the previous process to release the port.
func listen(port int, dir string) (net.Listener, error) {
	addr := fmt.Sprintf("127.0.0.1:%d", port)
	for i := 0; ; i++ {
		ln, err := net.Listen("tcp", addr)
		if err == nil {
			return ln, nil
		}
		if url, ok := existingInstance(dir, port); ok {
			// An older QuietSignal left running would otherwise keep showing its
			// old screens: ask it to close and take over.
			if running := instanceVersion(dir, port); running != version && version != "dev" {
				fmt.Printf("Closing the running QuietSignal %s to start %s…\n", orDefault(running, "(older)"), version)
				if stopInstance(dir, port) {
					for j := 0; j < 40; j++ {
						time.Sleep(250 * time.Millisecond)
						if ln, err := net.Listen("tcp", addr); err == nil {
							return ln, nil
						}
					}
				}
			}
			fmt.Println("QuietSignal is already running:", url)
			if !isDesktop || !runDesktop(url, (&App{}).openLink) { // desktop: a window onto the running QuietSignal
				openBrowser(url)
			}
			return nil, nil
		}
		if os.Getenv("WORKHUB_RESTART") == "" || i >= 20 {
			break
		}
		time.Sleep(250 * time.Millisecond)
	}
	return net.Listen("tcp", "127.0.0.1:0")
}

// version is set at build time (-ldflags "-X main.version=...").
var version = "dev"

// defaultDataDir is one fixed per-user folder, so every copy and version of
// copy of QuietSignal (whatever folder it runs from) sees the same data.
func defaultDataDir() string {
	if d := os.Getenv("LOCALAPPDATA"); d != "" {
		return filepath.Join(d, "WorkHub", "data")
	}
	if d, err := os.UserConfigDir(); err == nil {
		return filepath.Join(d, "WorkHub", "data")
	}
	home, _ := os.UserHomeDir()
	return filepath.Join(home, ".workhub")
}

// findOldFolders looks for "workhub-data" folders left by versions that kept
// data next to the exe.
func findOldFolders() []string {
	home, _ := os.UserHomeDir()
	exe, _ := os.Executable()
	roots := []struct {
		dir   string
		depth int
	}{{filepath.Dir(filepath.Dir(exe)), 3}, {home, 1}}
	for _, d := range []string{"Downloads", "Documents", "Desktop"} {
		roots = append(roots, struct {
			dir   string
			depth int
		}{filepath.Join(home, d), 4})
	}
	if od := os.Getenv("OneDrive"); od != "" {
		roots = append(roots, struct {
			dir   string
			depth int
		}{od, 4})
	}
	seen := map[string]bool{}
	var out []string
	for _, r := range roots {
		base := strings.Count(filepath.Clean(r.dir), string(filepath.Separator))
		_ = filepath.WalkDir(r.dir, func(p string, d fs.DirEntry, err error) error {
			if err != nil || !d.IsDir() {
				return nil
			}
			if strings.Count(p, string(filepath.Separator))-base > r.depth || (p != r.dir && strings.HasPrefix(d.Name(), ".")) || d.Name() == "AppData" || d.Name() == "node_modules" {
				return filepath.SkipDir
			}
			if d.Name() == "workhub-data" {
				if _, err := os.Stat(filepath.Join(p, "workhub.dat")); err == nil && !seen[p] {
					seen[p] = true
					out = append(out, p)
				}
				return filepath.SkipDir
			}
			return nil
		})
	}
	return out
}

func importOldFolders(store *Store, dir string) {
	for _, old := range findOldFolders() {
		st, err := readDataFolder(old)
		if err != nil {
			fmt.Printf("  Could not import %s: %v\n", old, err)
			continue
		}
		e, n := store.Merge(st)
		fmt.Printf("  Imported %d connections and %d notes from %s\n", e, n, old)
		_ = copyDir(filepath.Join(old, "backups"), filepath.Join(dir, "backups"))
		if kh, err := os.ReadFile(filepath.Join(old, "known_hosts")); err == nil {
			f, err := os.OpenFile(filepath.Join(dir, "known_hosts"), os.O_APPEND|os.O_CREATE|os.O_WRONLY, 0o600)
			if err == nil {
				f.Write(kh)
				f.Close()
			}
		}
	}
	store.Flush()
}

func copyDir(src, dst string) error {
	ents, err := os.ReadDir(src)
	if err != nil {
		return err
	}
	_ = os.MkdirAll(dst, 0o700)
	for _, e := range ents {
		if !e.IsDir() {
			_ = copyFile(filepath.Join(src, e.Name()), filepath.Join(dst, e.Name()))
		}
	}
	return nil
}

// restartApp restarts QuietSignal, for the tray menu.
var restartApp func()

// captureSwitch reads "Watch clipboard" (flip: turns it over first), for the
// tray menu: capture can be paused without opening or closing QuietSignal.
var captureSwitch func(flip bool) bool

// beforeExit runs just before QuietSignal quits (e.g. removing the tray icon).
var beforeExit []func()

func (a *App) shutdown() {
	for _, f := range beforeExit {
		f()
	}
	if a.store != nil { // nil while the password page or the recovery page is shown
		a.store.Flush()
	}
	_ = os.Remove(filepath.Join(a.dataDir, "session.token"))
	os.Exit(0)
}

// instanceCall talks to the QuietSignal already running on port with its saved
// session token (cookie names: "wh<port>" from v1.1, "wh" in v1.0).
func instanceCall(dir string, port int, method, path string) (*http.Response, error) {
	tok, err := os.ReadFile(filepath.Join(dir, "session.token"))
	if err != nil {
		return nil, err
	}
	t := strings.TrimSpace(string(tok))
	req, _ := http.NewRequest(method, fmt.Sprintf("http://127.0.0.1:%d%s", port, path), nil)
	req.Header.Set("Cookie", fmt.Sprintf("wh%d=%s; wh=%s", port, t, t))
	return (&http.Client{Timeout: 3 * time.Second}).Do(req)
}

// instanceVersion returns the running QuietSignal's version ("" if unknown/old).
func instanceVersion(dir string, port int) string {
	resp, err := instanceCall(dir, port, "GET", "/api/version")
	if err != nil {
		return ""
	}
	defer resp.Body.Close()
	var v struct {
		AppVersion string `json:"app_version"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&v)
	return v.AppVersion
}

// stopInstance asks the running QuietSignal to save and quit.
func stopInstance(dir string, port int) bool {
	resp, err := instanceCall(dir, port, "POST", "/api/quit")
	if err != nil {
		return false
	}
	resp.Body.Close()
	return resp.StatusCode == http.StatusOK
}

func existingInstance(dir string, port int) (string, bool) {
	tok, err := os.ReadFile(filepath.Join(dir, "session.token"))
	if err != nil {
		return "", false
	}
	c := http.Client{Timeout: 2 * time.Second}
	resp, err := c.Get(fmt.Sprintf("http://127.0.0.1:%d/api/ping", port))
	if err != nil {
		return "", false
	}
	defer resp.Body.Close()
	b, _ := io.ReadAll(resp.Body)
	if string(b) != pingReply(dir) { // a different workspace is on that port
		return "", false
	}
	return fmt.Sprintf("http://%s:%d/?t=%s", appHost, port, strings.TrimSpace(string(tok))), true
}

// pingReply identifies the instance by its data folder so a second
// workspace never attaches to another workspace's window.
func pingReply(dir string) string {
	abs, _ := filepath.Abs(dir)
	h := fnv.New64a()
	h.Write([]byte(strings.ToLower(abs)))
	return fmt.Sprintf("workhub %x", h.Sum64())
}

// appHost is the address the page is opened at, so the browser shows the
// app's name, not "127.0.0.1:47950", e.g. in "… wants to share your screen".
// Browsers send every *.localhost name to this PC itself (never to the
// network or DNS), so it is as local as 127.0.0.1; a web page elsewhere can't
// use that name (DNS rebinding stays blocked). 127.0.0.1 keeps working too.
const appHost = "quietsignal.localhost"

// oldAppHost: the address 1.21.0 used, before the app was renamed again.
const oldAppHost = "northstar.localhost"

// pageHost: quietsignal.localhost:<port>.
func (a *App) pageHost() string {
	_, port, _ := net.SplitHostPort(a.addr)
	return appHost + ":" + port
}

// cookieName includes the port: browsers share cookies across ports, and each
// workspace has its own session token.
func (a *App) cookieName() string {
	_, port, _ := net.SplitHostPort(a.addr)
	return "wh" + port
}

// signedOutPage: this browser has no QuietSignal cookie (another browser or
// profile, cookies cleared, or a different data folder). Starting QuietSignal
// opens a signed-in window; nothing here can sign in by itself.
const signedOutPage = `<!doctype html><meta charset="utf-8"><title>QuietSignal</title>
<body style="font:15px/1.5 Segoe UI,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;background:#f4f5f7;color:#1d2330">
<div style="max-width:440px;background:#fff;border:1px solid #dde1e6;border-radius:12px;padding:24px 28px">
<h2 style="margin:0 0 8px">Open QuietSignal from its icon</h2>
<p style="margin:0 0 6px">This browser window isn't signed in to QuietSignal — for example after clearing cookies, or in another browser.</p>
<p style="margin:0;color:#555d69">Start QuietSignal (Start menu, desktop or tray icon): it opens a signed-in window. You can close this one.</p></div></body>`

// browserKey is the key the browser's QuietSignal cookie carries. It is kept in
// the data folder (only you can read it; not in backups) so a restart — an
// update, File → Restart, a reboot — doesn't sign open tabs and bookmarks out.
func browserKey(dir string) string {
	p := filepath.Join(dir, "browser.key")
	if b, err := os.ReadFile(p); err == nil {
		if k := strings.TrimSpace(string(b)); len(k) == 32 {
			if _, err := hex.DecodeString(k); err == nil {
				return k
			}
		}
	}
	k := randomHex(16)
	_ = os.MkdirAll(dir, 0o700)
	_ = os.WriteFile(p, []byte(k), 0o600)
	return k
}

func randomHex(n int) string {
	b := make([]byte, n)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}

// guard keeps other local programs and web pages away from the API: the Host
// header must be our loopback address (blocks DNS rebinding) and requests must
// carry the session cookie handed out via the one-time launch URL.
func (a *App) guard(next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, port, _ := net.SplitHostPort(a.addr)
		oldHost := r.Host == "localhost:"+port || r.Host == oldAppHost+":"+port // bookmarks from before: sent to the app's address
		if r.Host != a.addr && !oldHost && r.Host != a.pageHost() {
			http.Error(w, "forbidden host", http.StatusForbidden)
			return
		}
		if r.URL.Path == "/api/ping" {
			w.Write([]byte(pingReply(a.dataDir)))
			return
		}
		if oldHost && r.Method == http.MethodGet { // the cookie lives on the app's address: go there
			http.Redirect(w, r, "http://"+a.pageHost()+r.URL.RequestURI(), http.StatusFound)
			return
		}
		if t := r.URL.Query().Get("t"); t != "" && subtle.ConstantTimeCompare([]byte(t), []byte(a.token)) == 1 {
			// kept for 400 days (the most browsers allow): closing the browser or a reboot doesn't sign you out
			http.SetCookie(w, &http.Cookie{Name: a.cookieName(), Value: a.token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode, MaxAge: 400 * 24 * 3600})
			http.Redirect(w, r, "/", http.StatusFound)
			return
		}
		c, err := r.Cookie(a.cookieName())
		if err != nil || subtle.ConstantTimeCompare([]byte(c.Value), []byte(a.token)) != 1 {
			w.WriteHeader(http.StatusUnauthorized)
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			w.Write([]byte(signedOutPage))
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		if a.isLocked() && !a.lockAllowed(r.URL.Path) {
			writeErr(w, http.StatusLocked, errors.New("QuietSignal is locked"))
			return
		}
		next.ServeHTTP(w, r)
	})
}

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	static, _ := fs.Sub(staticFS, "static")
	mux.Handle("GET /", http.FileServerFS(static))

	mux.HandleFunc("GET /api/version", a.handleVersion)
	mux.HandleFunc("POST /api/import", a.handleImport)
	mux.HandleFunc("POST /api/datadir/pick", a.handleDataDirPick)
	mux.HandleFunc("POST /api/datadir/set", a.handleDataDirSet)
	mux.HandleFunc("POST /api/datadir/open", func(w http.ResponseWriter, r *http.Request) {
		openPath(a.dataDir) // Explorer at the data folder
		writeJSON(w, map[string]string{"path": a.dataDir})
	})
	mux.HandleFunc("POST /api/quit", a.handleQuit)
	mux.HandleFunc("GET /api/settings", a.handleGetSettings)
	mux.HandleFunc("PUT /api/settings", a.handlePutSettings)

	mux.HandleFunc("GET /api/entries", a.handleListEntries)
	mux.HandleFunc("POST /api/entries", a.handleSaveEntry)
	mux.HandleFunc("DELETE /api/entries/{id}", a.handleDeleteEntry)
	mux.HandleFunc("GET /api/entries/{id}/secret", a.handleSecret)
	mux.HandleFunc("POST /api/projects/rename", a.handleRenameProject)
	mux.HandleFunc("POST /api/entries/{id}/opened", a.handleOpened)
	mux.HandleFunc("POST /api/entries/{id}/hide", a.handleHide)
	mux.HandleFunc("POST /api/entries/bulk", a.handleBulk)
	mux.HandleFunc("POST /api/bookmarks/sync", a.handleSyncBookmarks)

	mux.HandleFunc("POST /api/ingest", a.handleIngest)
	mux.HandleFunc("POST /api/parse", a.handleParse)
	mux.HandleFunc("GET /api/capture/proposals", a.handleCaptureProposals)
	mux.HandleFunc("POST /api/capture/ocr", a.handleCaptureOCR)
	mux.HandleFunc("POST /api/capture/accept", a.handleCaptureAccept)
	mux.HandleFunc("POST /api/capture/dismiss", a.handleCaptureDismiss)
	mux.HandleFunc("GET /api/clips", a.handleListClips)
	mux.HandleFunc("DELETE /api/clips/{id}", a.handleDeleteClip)

	mux.HandleFunc("GET /api/http", a.handleHTTPData)
	mux.HandleFunc("POST /api/http/send", a.handleHTTPSend)
	mux.HandleFunc("POST /api/http/req", a.handleHTTPSaveReq)
	mux.HandleFunc("DELETE /api/http/req/{id}", a.handleHTTPDeleteReq)
	mux.HandleFunc("POST /api/http/env", a.handleHTTPSaveEnv)
	mux.HandleFunc("DELETE /api/http/env/{id}", a.handleHTTPDeleteEnv)
	mux.HandleFunc("GET /api/snippets", a.handleSnippets)
	mux.HandleFunc("POST /api/snippets", a.handleSaveSnippet)
	mux.HandleFunc("POST /api/snippets/{id}/used", a.handleUseSnippet)
	mux.HandleFunc("DELETE /api/snippets/{id}", a.handleDeleteSnippet)
	mux.HandleFunc("GET /api/notes", a.handleListNotes)
	mux.HandleFunc("POST /api/notes", a.handleSaveNote)
	mux.HandleFunc("DELETE /api/notes/{id}", a.handleDeleteNote)
	mux.HandleFunc("POST /api/notes/{id}/sketch", a.handleNoteSketch)
	mux.HandleFunc("DELETE /api/notes/{id}/sketch/{sketch}", a.handleNoteSketchDelete)
	mux.HandleFunc("GET /api/file", a.handleReadFile)
	mux.HandleFunc("PUT /api/file", a.handleWriteFile)
	mux.HandleFunc("POST /api/file", a.handleWriteFile) // sendBeacon on tab close
	mux.HandleFunc("GET /api/recent", a.handleRecent)

	mux.HandleFunc("GET /ws/term", a.handleTerm)
	mux.HandleFunc("GET /ws/tail", a.handleTail)
	mux.HandleFunc("POST /api/logs/find", a.handleFindLogs)
	mux.HandleFunc("POST /api/capture/text", a.handleCaptureText)
	mux.HandleFunc("GET /ws/local", a.handleLocalTerm)
	mux.HandleFunc("GET /api/local/shells", a.handleLocalShells)
	mux.HandleFunc("GET /api/git/info", a.handleGitInfo)
	mux.HandleFunc("GET /api/git/log", a.handleGitLog)
	mux.HandleFunc("GET /api/git/commit", a.handleGitCommit)
	mux.HandleFunc("GET /api/git/status", a.handleGitStatus)
	mux.HandleFunc("POST /api/git/fetch", a.handleGitFetch)
	mux.HandleFunc("POST /api/git/branch", a.handleGitBranch)          // a branch for a ticket (working files untouched)
	mux.HandleFunc("GET /api/git/mentions", a.handleGitMentions)       // commits and branches that mention a ticket
	mux.HandleFunc("GET /api/git/aheadbehind", a.handleGitAheadBehind) // local branches against the main branch
	mux.HandleFunc("GET /api/git/find", a.handleGitFind)

	mux.HandleFunc("POST /api/sftp/open", a.handleSFTPOpen)
	mux.HandleFunc("POST /api/sftp/close", a.handleSFTPClose)
	mux.HandleFunc("GET /api/sftp/ls", a.handleSFTPList)
	mux.HandleFunc("GET /api/sftp/download", a.handleSFTPDownload)
	mux.HandleFunc("POST /api/sftp/upload", a.handleSFTPUpload)
	mux.HandleFunc("POST /api/sftp/op", a.handleSFTPOp)
	mux.HandleFunc("POST /api/sftp/transfer", a.handleSFTPTransfer)
	mux.HandleFunc("GET /api/sftp/text", a.handleSFTPTextGet)
	mux.HandleFunc("POST /api/sftp/text", a.handleSFTPTextPut)
	mux.HandleFunc("POST /api/sftp/copy", a.handleSFTPCopy)
	mux.HandleFunc("GET /api/sessionlogs", a.handleSessionLogs)
	mux.HandleFunc("POST /api/sessionlogs/open", a.handleSessionLogOpen)
	mux.HandleFunc("POST /api/review", a.handleReview) // fetches the PR read-only; nothing is sent
	mux.HandleFunc("GET /api/monitor", a.handleMonitorGet)
	mux.HandleFunc("POST /api/monitor", a.handleMonitorSave)
	mux.HandleFunc("POST /api/monitor/run", a.handleMonitorRun)
	mux.HandleFunc("GET /api/monitor/suggest", a.handleMonitorSuggest)
	mux.HandleFunc("GET /api/jobs", a.handleJobs)
	mux.HandleFunc("POST /api/jobs/{id}/cancel", a.handleJobCancel)
	mux.HandleFunc("POST /api/jobs/{id}/retry", a.handleJobRetry)
	mux.HandleFunc("POST /api/jobs/clear", a.handleJobsClear)
	mux.HandleFunc("GET /api/local/ls", a.handleLocalList)
	mux.HandleFunc("POST /api/local/mkdir", a.handleLocalMkdir)
	mux.HandleFunc("POST /api/local/pick", a.handleLocalPick)
	mux.HandleFunc("POST /api/local/pickfile", a.handlePickFile)
	mux.HandleFunc("GET /api/local/places", a.handleLocalPlaces)
	mux.HandleFunc("POST /api/links/check", a.handleCheckLinks)
	mux.HandleFunc("POST /api/test", a.handleTestConnection)
	mux.HandleFunc("GET /api/jira/config", a.handleJiraConfigGet)
	mux.HandleFunc("PUT /api/jira/config", a.handleJiraConfigPut)
	mux.HandleFunc("POST /api/jira/test", a.handleJiraTest) // the settings window's Test (reads only)
	mux.HandleFunc("GET /api/jira", a.handleJiraList)
	mux.HandleFunc("POST /api/jira", a.handleJiraAdd)
	mux.HandleFunc("POST /api/jira/refresh", a.handleJiraRefresh)
	mux.HandleFunc("POST /api/jira/mine", a.handleJiraMine)
	mux.HandleFunc("POST /api/jira/create", a.handleJiraCreate) // only when "◆ Create in Jira" is pressed
	mux.HandleFunc("GET /api/jira/browser", a.handleJiraBrowserStatus)
	mux.HandleFunc("POST /api/jira/browser", a.handleJiraBrowserOpen)
	mux.HandleFunc("DELETE /api/jira/{key}", a.handleJiraRemove)
	mux.HandleFunc("GET /api/jira/{key}/detail", a.handleJiraDetail)
	mux.HandleFunc("POST /api/jira/{key}/{what}", a.handleJiraChange) // transition, comment, assign — only when a button is pressed
	mux.HandleFunc("GET /api/ado/config", a.handleAdoConfigGet)
	mux.HandleFunc("PUT /api/ado/config", a.handleAdoConfigPut)
	mux.HandleFunc("GET /api/ado/status", a.handleAdoStatus)
	mux.HandleFunc("POST /api/ado/signin", a.handleAdoSignIn)
	mux.HandleFunc("POST /api/ado/signout", a.handleAdoSignOut)
	mux.HandleFunc("GET /api/ado", a.handleAdoList)
	mux.HandleFunc("POST /api/ado", a.handleAdoAdd)
	mux.HandleFunc("POST /api/ado/refresh", a.handleAdoRefresh)
	mux.HandleFunc("POST /api/ado/mine", a.handleAdoMine)
	mux.HandleFunc("GET /api/ado/types", a.handleAdoTypes)
	mux.HandleFunc("GET /api/ado/reviews", a.handleAdoReviews)
	mux.HandleFunc("GET /api/work/standup", a.handleStandup)
	mux.HandleFunc("GET /api/ado/pipelines", a.handleAdoPipelines)
	mux.HandleFunc("GET /api/ado/pipelines/{id}/failure", a.handleAdoPipelineFailure)
	mux.HandleFunc("POST /api/ado/new", a.handleAdoNew) // the changes below happen only when a button is pressed
	mux.HandleFunc("GET /api/ado/{id}/detail", a.handleAdoDetail)
	mux.HandleFunc("POST /api/ado/{id}/state", a.handleAdoState)
	mux.HandleFunc("POST /api/ado/{id}/assign", a.handleAdoAssign)
	mux.HandleFunc("POST /api/ado/{id}/comment", a.handleAdoComment)
	mux.HandleFunc("DELETE /api/ado/{id}", a.handleAdoRemove)
	mux.HandleFunc("GET /api/tunnels", a.handleTunnelsList)
	mux.HandleFunc("POST /api/tunnels/{id}/start", a.handleTunnelsStart)
	mux.HandleFunc("POST /api/tunnels/{id}/stop", a.handleTunnelsStop)
	mux.HandleFunc("POST /api/tunnels/{id}/enabled", a.handleTunnelsEnabled)
	mux.HandleFunc("GET /api/mail/status", a.handleMailStatus)
	mux.HandleFunc("POST /api/mail/check", a.handleMailCheck)
	mux.HandleFunc("POST /api/db/open", a.handleDBOpen)
	mux.HandleFunc("POST /api/db/close", a.handleDBClose)
	mux.HandleFunc("POST /api/db/exec", a.handleDBExec)
	mux.HandleFunc("POST /api/db/cancel", a.handleDBCancel)
	mux.HandleFunc("POST /api/db/tx", a.handleDBTx)
	mux.HandleFunc("GET /api/db/objects", a.handleDBObjects)
	mux.HandleFunc("GET /api/db/columns", a.handleDBColumns)
	mux.HandleFunc("GET /api/db/tree", a.handleDBTree)
	mux.HandleFunc("GET /api/work", a.handleWorkList)
	mux.HandleFunc("POST /api/work", a.handleWorkSave)
	mux.HandleFunc("POST /api/work/import", a.handleWorkImport)
	mux.HandleFunc("GET /api/work/{id}", a.handleWorkGet)
	mux.HandleFunc("DELETE /api/work/{id}", a.handleWorkDelete)
	mux.HandleFunc("POST /api/work/{id}/archive", a.handleWorkArchive)
	mux.HandleFunc("POST /api/work/{id}/read", a.handleWorkRead)
	mux.HandleFunc("POST /api/work/{id}/star", a.handleWorkStar)
	mux.HandleFunc("POST /api/work/{id}/parent", a.handleWorkParent)
	mux.HandleFunc("POST /api/work/{id}/merge", a.handleWorkMerge)
	mux.HandleFunc("POST /api/work/{id}/snooze", a.handleWorkSnooze)
	mux.HandleFunc("POST /api/work/{id}/due", a.handleWorkDue)
	mux.HandleFunc("GET /api/work/{id}/mentions", a.handleWorkMentions)
	mux.HandleFunc("POST /api/notify", a.handlePageNotify)
	mux.HandleFunc("GET /api/jump", a.handleJumpGet)
	mux.HandleFunc("PUT /api/jump", a.handleJumpPut)
	mux.HandleFunc("POST /api/jump/test", a.handleJumpTest)       // logs in only
	mux.HandleFunc("POST /api/jump/testlog", a.handleJumpTestLog) // the same, told line by line
	mux.HandleFunc("GET /api/jump/status", a.handleJumpStatus)
	mux.HandleFunc("POST /api/jump/connect", a.handleJumpConnect)
	mux.HandleFunc("POST /api/jump/disconnect", a.handleJumpDisconnect)
	mux.HandleFunc("GET /api/cmdhist", a.handleCmdHistGet)
	mux.HandleFunc("POST /api/cmdhist", a.handleCmdHistAdd)
	mux.HandleFunc("DELETE /api/cmdhist", a.handleCmdHistClear)
	mux.HandleFunc("GET /api/work/{id}/subsearch", a.handleSubSearch)
	mux.HandleFunc("POST /api/work/{id}/email", a.handleWorkEmail)
	mux.HandleFunc("POST /api/work/{id}/import", a.handleWorkDocxInto)
	mux.HandleFunc("GET /api/work/saved", a.handleMarked(false))
	mux.HandleFunc("GET /api/work/files", a.handleWorkFileSearch)
	mux.HandleFunc("GET /api/work/search", a.handleThreadSearch)
	mux.HandleFunc("GET /api/clipboard/text", a.handleClipboardText)
	mux.HandleFunc("GET /api/clipboard/html", a.handleClipboardHTML)
	mux.HandleFunc("GET /api/workspaces", a.handleWorkspaces)
	mux.HandleFunc("GET /api/support", a.handleSupportReport)
	mux.HandleFunc("GET /api/notifications", a.handleNotifications)
	mux.HandleFunc("GET /api/bin", a.handleBinList)
	mux.HandleFunc("POST /api/bin/{id}/restore", a.handleBinRestore)
	mux.HandleFunc("DELETE /api/bin/{id}", a.handleBinDelete)
	mux.HandleFunc("DELETE /api/bin", a.handleBinEmpty)
	mux.HandleFunc("POST /api/workspaces/open", a.handleWorkspaceOpen)
	mux.HandleFunc("POST /api/workspaces/close", a.handleWorkspaceClose)
	mux.HandleFunc("POST /api/workspaces/active", a.handleWorkspaceActive)
	mux.HandleFunc("POST /api/workspaces/copy", a.handleWorkspaceCopy)
	mux.HandleFunc("POST /api/pcap/start", a.handlePcapStart)
	mux.HandleFunc("GET /api/prodlog", a.handleProdLog)    // 🛡 PROD activity log (prodlog.go)
	mux.HandleFunc("POST /api/multirun", a.handleMultiRun) // ▶ a command on several servers (multirun.go)
	mux.HandleFunc("GET /api/pcap/{id}", a.handlePcapPoll)
	mux.HandleFunc("POST /api/pcap/{id}/stop", a.handlePcapStop)
	mux.HandleFunc("GET /api/pcap/{id}/file", a.handlePcapFile)
	mux.HandleFunc("DELETE /api/pcap/{id}", a.handlePcapClose)
	mux.HandleFunc("POST /api/pcap/{id}/thread", a.handlePcapToThread)
	mux.HandleFunc("POST /api/ask", a.handleAsk)
	mux.HandleFunc("GET /api/ask/config", a.handleAskConfigGet)
	mux.HandleFunc("PUT /api/ask/config", a.handleAskConfigPut)
	mux.HandleFunc("GET /api/confluence/config", a.handleConfluenceGet)
	mux.HandleFunc("PUT /api/confluence/config", a.handleConfluencePut)
	mux.HandleFunc("POST /api/confluence/test", a.handleConfluenceTest)
	mux.HandleFunc("POST /api/confluence/try", a.handleConfluenceTry) // Test in the Jira & Confluence window (unsaved values, reads only)
	mux.HandleFunc("POST /api/confluence/browser", a.handleConfluenceBrowser)
	mux.HandleFunc("GET /api/confluence/spaces", a.handleConfSpaces)
	mux.HandleFunc("GET /api/confindex", a.handleConfIndexStatus)
	mux.HandleFunc("PUT /api/confindex", a.handleConfIndexConfig)
	mux.HandleFunc("POST /api/confindex/sync", a.handleConfIndexSync)
	mux.HandleFunc("DELETE /api/confindex", a.handleConfIndexDelete)
	mux.HandleFunc("GET /api/teams/status", a.handleTeamsStatus)
	mux.HandleFunc("PUT /api/teams/config", a.handleTeamsConfig)
	mux.HandleFunc("POST /api/teams/signin", a.handleTeamsSignIn)
	mux.HandleFunc("POST /api/teams/signout", a.handleTeamsSignOut)
	mux.HandleFunc("POST /api/teams/send", a.handleTeamsSend)
	mux.HandleFunc("GET /api/teams/chats", a.handleTeamsChats)
	mux.HandleFunc("GET /api/teams/messages", a.handleTeamsMessages)
	mux.HandleFunc("POST /api/teams/import", a.handleTeamsImport)
	mux.HandleFunc("GET /api/work/reminders", a.handleMarked(true))
	mux.HandleFunc("POST /api/work/{id}/blocks", a.handleWorkAdd)
	mux.HandleFunc("PUT /api/work/{id}/doc", a.handleWorkDoc)
	mux.HandleFunc("POST /api/work/{id}/doc", a.handleWorkDoc) // sendBeacon on tab close
	mux.HandleFunc("POST /api/work/{id}/files", a.handleWorkFile)
	mux.HandleFunc("POST /api/recording", a.handleRecording)
	mux.HandleFunc("GET /api/speech", a.handleSpeech)
	mux.HandleFunc("POST /api/speech/setup", a.handleSpeechSetup)
	mux.HandleFunc("POST /api/work/{id}/word", a.handleWorkWord)
	mux.HandleFunc("POST /api/work/{id}/markdown", a.handleWorkMarkdown)
	mux.HandleFunc("PUT /api/work/{id}/blocks/{bid}", a.handleWorkBlock)
	mux.HandleFunc("DELETE /api/work/{id}/blocks/{bid}", a.handleWorkBlockDelete)
	mux.HandleFunc("POST /api/work/{id}/posts", a.handlePostAdd)
	mux.HandleFunc("PUT /api/work/{id}/posts/{pid}", a.handlePostEdit)
	mux.HandleFunc("DELETE /api/work/{id}/posts/{pid}", a.handlePostDelete)
	mux.HandleFunc("POST /api/work/{id}/posts/{pid}/move", a.handlePostMove)
	mux.HandleFunc("GET /api/backups", a.handleBackupsList)
	mux.HandleFunc("POST /api/backups", a.handleBackupNow)
	mux.HandleFunc("POST /api/backups/reveal", a.handleBackupReveal)
	mux.HandleFunc("POST /api/backups/copy", a.handleBackupCopy)
	mux.HandleFunc("GET /api/external", a.handleExternalList)
	mux.HandleFunc("POST /api/external/paths", a.handleExternalPaths)
	mux.HandleFunc("POST /api/external/open", a.handleExternalOpen)
	mux.HandleFunc("GET /api/events", a.handleEventsList)
	mux.HandleFunc("POST /api/events", a.handleEventSave)
	mux.HandleFunc("DELETE /api/events/{id}", a.handleEventDelete)
	mux.HandleFunc("GET /api/calendar/outlook", a.handleOutlookEvents)
	mux.HandleFunc("GET /api/update", a.handleUpdateCheck)
	mux.HandleFunc("POST /api/update", a.handleUpdateApply)
	mux.HandleFunc("POST /api/update/restart", a.handleUpdateRestart)
	mux.HandleFunc("POST /api/restart", a.handleRestart)
	mux.HandleFunc("GET /api/install", a.handleInstallGet)
	mux.HandleFunc("POST /api/install", a.handleInstall)
	mux.HandleFunc("GET /api/master", a.handleMasterGet)
	mux.HandleFunc("POST /api/master", a.handleMasterSet)
	mux.HandleFunc("POST /api/master/remove", a.handleMasterRemove)
	mux.HandleFunc("GET /api/profile", a.handleProfileGet)
	mux.HandleFunc("PUT /api/profile", a.handleProfilePut)
	mux.HandleFunc("GET /api/lock", a.handleLockStatus)
	mux.HandleFunc("POST /api/lock", a.handleLockNow)
	mux.HandleFunc("POST /api/lock/unlock", a.handleUnlock)
	mux.HandleFunc("POST /api/lock/set", a.handleLockSet)
	mux.HandleFunc("POST /api/lock/recover", a.handleLockRecover)
	mux.HandleFunc("POST /api/lock/email", a.handleLockEmail)
	mux.HandleFunc("GET /api/lock/reminders", a.handleLockReminders)
	mux.HandleFunc("GET /api/tips", a.handleTipsGet)
	mux.HandleFunc("POST /api/tips", a.handleTipsHide)
	mux.HandleFunc("GET /api/ref", a.handleRefTree)
	mux.HandleFunc("POST /api/ref/folder", a.handleRefFolder)
	mux.HandleFunc("POST /api/ref/link", a.handleRefLink)
	mux.HandleFunc("GET /api/ref/file", a.handleRefRead)
	mux.HandleFunc("PUT /api/ref/file", a.handleRefWrite)
	mux.HandleFunc("POST /api/ref/move", a.handleRefMove)
	mux.HandleFunc("POST /api/ref/copy", a.handleRefCopy)
	mux.HandleFunc("DELETE /api/ref/file", a.handleRefDelete)
	mux.HandleFunc("POST /api/ref/reveal", a.handleRefReveal)
	mux.HandleFunc("POST /api/ref/open", a.handleRefOpen)
	mux.HandleFunc("GET /api/ref/search", a.handleRefSearch)
	mux.HandleFunc("GET /api/sshkeys", a.handleSSHKeys)              // read-only
	mux.HandleFunc("POST /api/sshkeys/create", a.handleSSHKeyCreate) // a new key pair; never overwrites
	mux.HandleFunc("GET /api/import/conns/scan", a.handleImportScan) // read-only: DBeaver, PuTTY, FileZilla, SQL Developer
	mux.HandleFunc("POST /api/import/conns/read", a.handleImportRead)
	mux.HandleFunc("POST /api/import/conns/apply", a.handleImportApply)
	mux.HandleFunc("POST /api/compare/dirs", a.handleCompareDirs)
	mux.HandleFunc("POST /api/compare/stat", a.handleCompareStat)
	mux.HandleFunc("POST /api/compare/remote", a.handleCompareRemote) // read-only
	mux.HandleFunc("GET /api/ref/history", a.handleRefHistory)
	mux.HandleFunc("GET /api/props", a.handlePropsList)
	mux.HandleFunc("POST /api/props", a.handlePropsSave)
	mux.HandleFunc("DELETE /api/props/{id}", a.handlePropsDelete)
	mux.HandleFunc("POST /api/props/{id}/files", a.handlePropsUpload)
	mux.HandleFunc("GET /api/props/files/{aid}", a.handlePropsFile)
	mux.HandleFunc("PUT /api/props/files/{aid}", a.handlePropsFileSave)
	mux.HandleFunc("DELETE /api/props/files/{aid}", a.handlePropsFileDelete)
	mux.HandleFunc("GET /api/props/search", a.handlePropsSearch)
	mux.HandleFunc("GET /api/db/ddl", a.handleDBDDL)

	return a.guard(mux)
}
