package main

// 🪜 The jump server: one, set up in ⚙ Settings → Connections (host, port, user,
// password). Once set up, every SSH server and every database is reached through it
// (ssh -J / ProxyJump) — except this PC (localhost) and the jump server itself.
// One login to it is shared and logged in again when it drops. Databases get a
// private port on 127.0.0.1 that leads through it (so every driver and SQL Developer
// work unchanged). Its password stays on the server side.

import (
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"

	"golang.org/x/crypto/ssh"
)

type JumpConfig struct {
	Host     string `json:"host"`
	Port     int    `json:"port,omitempty"`
	User     string `json:"user"`
	Password string `json:"password,omitempty"` // never sent to the page
	KeyFile  string `json:"key_file,omitempty"`
	// ② an optional second step: logged in to through the first (two passwords, as ssh -J a,b)
	Host2     string `json:"host2,omitempty"`
	Port2     int    `json:"port2,omitempty"`
	User2     string `json:"user2,omitempty"`
	Password2 string `json:"password2,omitempty"`  // never sent to the page
	AutoStart bool   `json:"auto_start,omitempty"` // connect when QuietSignal starts, and again when it drops
	// As your own ssh command (jumpcmd.go): ssh -N [-J Via] -L<Forward> User@Host
	Forward string `json:"forward,omitempty"` // e.g. 1522:dbhost:1521 — set: the jump server is that command
	Via     string `json:"via,omitempty"`     // optional -J (else ~/.ssh/config decides, as in Git Bash)
	Command string `json:"command,omitempty"` // the command as shown / edited in the window: run exactly (else built from the fields)
}

// commandMode: the jump server is run as the ssh command (a forward is set).
// setUp: a jump server is set up (a command, or a host for QuietSignal's own SSH).
func (j JumpConfig) setUp() bool {
	return strings.TrimSpace(j.Host) != "" || strings.TrimSpace(j.Command) != ""
}

// commandHost: the server the command logs in to — its destination ([user@]HOST, the first
// word after "ssh" that isn't an option or an option's value). Its password question gets
// the second password.
func (j JumpConfig) commandHost() string {
	a := splitCommand(j.Command)
	withValue := "BbcDEeFIiJLlmOoPpQRSWw" // ssh options followed by a value (-L 1522:…, -J host, -p 22…)
	for i := 1; i < len(a); i++ {
		w := a[i]
		if strings.HasPrefix(w, "-") && len(w) >= 2 {
			if len(w) == 2 && strings.ContainsRune(withValue, rune(w[1])) {
				i++ // its value is the next word
			}
			continue
		}
		if k := strings.LastIndex(w, "@"); k >= 0 {
			w = w[k+1:]
		}
		return w
	}
	return ""
}

func (j JumpConfig) commandMode() bool {
	return strings.TrimSpace(j.Forward) != "" || strings.TrimSpace(j.Command) != ""
}

func (j JumpConfig) entry2() Entry {
	return Entry{Name: "jump server 2", Host: j.Host2, Port: j.Port2, Protocol: "ssh", Username: orDefault(j.User2, j.User), Password: j.Password2} // the same user as ① unless another is set
}

func (j JumpConfig) entry() Entry {
	e := Entry{Name: "jump server", Host: j.Host, Port: j.Port, Protocol: "ssh", Username: j.User, Password: j.Password, KeyFile: j.KeyFile}
	if j.Host2 == "" && j.Password2 != "" { // ① itself asks for a second password: ②'s password answers it
		e.Extra = map[string]string{"password2": j.Password2}
	}
	return e
}

func (s *Store) JumpServer() JumpConfig {
	s.mu.RLock()
	defer s.mu.RUnlock()
	return s.st.Jump
}

func (s *Store) SetJumpServer(j JumpConfig) {
	s.mu.Lock()
	defer s.mu.Unlock()
	if j.Password == "" { // blank keeps the saved one
		j.Password = s.st.Jump.Password
	}
	if j.Password2 == "" {
		j.Password2 = s.st.Jump.Password2
	}
	if strings.TrimSpace(j.Host2) == "" { // no second server (the second password stays: the command's server, or the same one asking twice)
		j.Host2, j.Port2, j.User2 = "", 0, ""
	}
	j.Host2, j.User2 = strings.TrimSpace(j.Host2), strings.TrimSpace(j.User2)
	if !j.setUp() { // emptied: no jump server
		j = JumpConfig{}
	}
	j.Host, j.User, j.KeyFile = strings.TrimSpace(j.Host), strings.TrimSpace(j.User), strings.TrimSpace(j.KeyFile)
	s.st.Jump = j
	s.changed()
}

// GET /api/jump: the jump server without its password
func (a *App) handleJumpGet(w http.ResponseWriter, r *http.Request) {
	j := a.store.JumpServer()
	has, has2 := j.Password != "", j.Password2 != ""
	j.Password, j.Password2 = "", ""
	writeJSON(w, map[string]any{"jump": j, "has_password": has, "has_password2": has2})
}

func (a *App) handleJumpPut(w http.ResponseWriter, r *http.Request) {
	var j JumpConfig
	if err := readJSON(r, &j); err != nil {
		writeErr(w, 400, err)
		return
	}
	a.store.SetJumpServer(j)
	writeJSON(w, map[string]bool{"ok": true})
}

// POST /api/jump/test {host, port, user, password}: log in to the jump server with
// what is typed (a blank password: the saved one); nothing is saved or run.
func (a *App) handleJumpTest(w http.ResponseWriter, r *http.Request) {
	var j JumpConfig
	if err := readJSON(r, &j); err != nil {
		writeErr(w, 400, err)
		return
	}
	saved := a.store.JumpServer()
	if j.Password == "" {
		j.Password = saved.Password
	}
	if j.Password2 == "" {
		j.Password2 = saved.Password2
	}
	if strings.TrimSpace(j.Host) == "" {
		writeErr(w, 400, errors.New("type the jump server's host first"))
		return
	}
	j.Host, j.Host2 = strings.TrimSpace(j.Host), strings.TrimSpace(j.Host2)
	c, err := dialJumpChain(a, j)
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	c.Close()
	writeJSON(w, map[string]string{"host": j.Host, "host2": j.Host2})
}

// viaJump: is host:port reached through the jump server? (set up, not this PC, not the jump server)
func (a *App) viaJump(host string, port int) bool {
	j := a.store.JumpServer()
	if j.Host == "" || isLocalHost(host) || j.commandMode() {
		return false
	}
	same := func(h string, p int) bool {
		if p == 0 {
			p = 22
		}
		return h != "" && strings.EqualFold(strings.TrimSpace(host), h) && (port == p || port == 0)
	}
	return !same(j.Host, j.Port) && !same(j.Host2, j.Port2)
}

// dialJumpChain logs in to ① and, when set, through it to ② (each its own password);
// the last one is where everything else goes through.
func dialJumpChain(a *App, j JumpConfig) (*ssh.Client, error) {
	c1, err := a.dialSSHVia(j.entry(), "", "", 1)
	if err != nil {
		return nil, fmt.Errorf("jump server %s: %w", j.Host, err)
	}
	if j.Host2 == "" {
		return c1, nil
	}
	setJumpState("connecting", "② "+j.Host2, "")
	e2 := j.entry2()
	addr := net.JoinHostPort(e2.Host, strconv.Itoa(sshPort(e2)))
	conn, err := c1.Dial("tcp", addr)
	if err != nil {
		c1.Close()
		return nil, fmt.Errorf("jump server %s couldn't reach %s: %w", j.Host, addr, err)
	}
	cfg, err := a.sshClientConfig(e2, "", "")
	if err != nil {
		c1.Close()
		return nil, err
	}
	cc, chans, reqs, err := ssh.NewClientConn(conn, addr, cfg)
	if err != nil {
		conn.Close()
		c1.Close()
		return nil, fmt.Errorf("jump server %s (second step): %w", j.Host2, err)
	}
	c2 := ssh.NewClient(cc, chans, reqs)
	go func() { _ = c2.Wait(); c1.Close() }() // the first step ends with the second
	go keepAlive(c2)
	return c2, nil
}

// the one login to the jump server, shared by everything that goes through it
var jumpConn struct {
	sync.Mutex
	c   *ssh.Client
	cfg JumpConfig
}

// what the 🪜 button shows: off · connecting (and which step) · connected · failed (why)
var jumpState struct {
	sync.Mutex
	State, Step, Error string
	At                 time.Time
}

func setJumpState(state, step, err string) {
	jumpState.Lock()
	jumpState.State, jumpState.Step, jumpState.Error, jumpState.At = state, step, err, time.Now()
	jumpState.Unlock()
}

func (a *App) jumpClient() (*ssh.Client, error) {
	j := a.store.JumpServer()
	jumpConn.Lock()
	defer jumpConn.Unlock()
	if jumpConn.c != nil && jumpConn.cfg == j {
		return jumpConn.c, nil
	}
	if jumpConn.c != nil {
		jumpConn.c.Close() // the settings changed
	}
	setJumpState("connecting", "① "+j.Host, "")
	c, err := dialJumpChain(a, j)
	if err != nil {
		jumpConn.c = nil
		setJumpState("failed", "", err.Error())
		return nil, err
	}
	jumpConn.c, jumpConn.cfg = c, j
	setJumpState("connected", "", "")
	go func() { _ = c.Wait(); a.dropJump(c) }() // dropped (network, keep-alive): log in again next time
	return c, nil
}

func (a *App) dropJump(c *ssh.Client) {
	jumpConn.Lock()
	defer jumpConn.Unlock()
	if jumpConn.c == c {
		jumpConn.c.Close()
		jumpConn.c = nil
		setJumpState("off", "", "dropped")
	}
}

// the databases' private ports: "host:port" → 127.0.0.1:<local> leading through the jump server
var jumpPorts struct {
	sync.Mutex
	m map[string]int
}

// dbThroughJump: the entry as the database driver should reach it — through the jump
// server (a private local port) when that applies; else as it is.
func (a *App) dbThroughJump(e Entry) (Entry, error) {
	if !a.viaJump(e.Host, dbPort(e)) {
		return e, nil
	}
	target := net.JoinHostPort(strings.TrimSpace(e.Host), strconv.Itoa(dbPort(e)))
	jumpPorts.Lock()
	defer jumpPorts.Unlock()
	if jumpPorts.m == nil {
		jumpPorts.m = map[string]int{}
	}
	if p, ok := jumpPorts.m[target]; ok {
		e.Host, e.Port = "127.0.0.1", p
		return e, nil
	}
	if _, err := a.jumpClient(); err != nil { // say now if the jump server can't be reached
		return e, err
	}
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return e, err
	}
	p := ln.Addr().(*net.TCPAddr).Port
	jumpPorts.m[target] = p
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go a.pipeThroughJump(c, target)
		}
	}()
	e.Host, e.Port = "127.0.0.1", p
	return e, nil
}

func (a *App) pipeThroughJump(c net.Conn, target string) {
	defer c.Close()
	var r net.Conn
	for try := 0; try < 2; try++ { // a dropped jump login is made again once
		jc, err := a.jumpClient()
		if err != nil {
			return
		}
		if r, err = jc.Dial("tcp", target); err == nil {
			break
		}
		a.dropJump(jc)
	}
	if r == nil {
		return
	}
	defer r.Close()
	done := make(chan struct{}, 2)
	go func() { _, _ = io.Copy(r, c); done <- struct{}{} }()
	go func() { _, _ = io.Copy(c, r); done <- struct{}{} }()
	<-done
}

// GET /api/jump/status: for the 🪜 button
func (a *App) handleJumpStatus(w http.ResponseWriter, r *http.Request) {
	jumpState.Lock()
	st := map[string]any{"state": orDefault(jumpState.State, "off"), "step": jumpState.Step, "error": jumpState.Error, "at": jumpState.At}
	jumpState.Unlock()
	j := a.store.JumpServer()
	st["set_up"], st["auto_start"] = j.setUp(), j.AutoStart
	writeJSON(w, st)
}

// POST /api/jump/connect: log in now (in the background; the button follows the progress)
func (a *App) handleJumpConnect(w http.ResponseWriter, r *http.Request) {
	if !a.store.JumpServer().setUp() {
		writeErr(w, 400, errors.New("no jump server is set up — ⚙ Settings → Connections → Jump server"))
		return
	}
	setJumpState("connecting", "", "")
	if j := a.store.JumpServer(); j.commandMode() {
		go func() { _ = a.runJumpCommand(j, func(string) {}, true) }()
	} else {
		go func() { _, _ = a.jumpClient() }()
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// POST /api/jump/disconnect
func (a *App) handleJumpDisconnect(w http.ResponseWriter, r *http.Request) {
	jumpConn.Lock()
	c := jumpConn.c
	jumpConn.Unlock()
	if c != nil {
		a.dropJump(c)
	}
	a.stopJumpCommand()
	setJumpState("off", "", "")
	writeJSON(w, map[string]bool{"ok": true})
}

// jumpKeeper: with "Connect when QuietSignal starts", logs in at start and again when it
// drops (30 s, then longer pauses up to 10 min); a refused password waits for new settings.
// A notice says when it was lost and when it is back.
func (a *App) jumpKeeper() {
	wait, next, was := 30*time.Second, time.Time{}, false
	var refused JumpConfig
	for {
		j := a.store.JumpServer()
		jumpConn.Lock()
		up := jumpConn.c != nil || jumpCommandRunning()
		jumpConn.Unlock()
		switch {
		case up:
			was, wait = true, 30*time.Second
		case !j.setUp() || !j.AutoStart || j == refused || time.Now().Before(next):
		default:
			if was {
				a.notify("tunnel", "🪜 Jump server lost — "+orDefault(j.Host, j.commandHost()), "Connecting again by itself", "terminal", "")
			}
			var err error
			if j.commandMode() {
				err = a.runJumpCommand(j, func(string) {}, true)
			} else {
				_, err = a.jumpClient()
			}
			if err != nil {
				if loginRefused(err) {
					refused = j
					a.notify("tunnel", "🪜 Jump server: login refused — "+orDefault(j.Host, j.commandHost()), err.Error()+" — fix it in ⚙ Settings → Connections → Jump server", "terminal", "")
				} else {
					next, wait = time.Now().Add(wait), min(wait*2, 10*time.Minute)
				}
				was = false
			} else if was {
				a.notify("tunnel", "🪜 Jump server back — "+orDefault(j.Host, j.commandHost()), "", "terminal", "")
			}
		}
		time.Sleep(keeperTick)
	}
}

// ---- 🔌 Test with a live log: each step, and what the servers say, as it happens ----

// loggedConfig: e's login (as sshClientConfig) that also tells log what happens —
// the server's banner, its host key, each password question and which saved password answers it.
func (a *App) loggedConfig(e Entry, which string, log func(string)) (*ssh.ClientConfig, error) {
	cfg, err := a.sshClientConfig(e, "", "")
	if err != nil {
		return nil, err
	}
	cfg.BannerCallback = func(msg string) error {
		for _, l := range strings.Split(strings.TrimRight(msg, "\r\n"), "\n") {
			log("  │ " + strings.TrimRight(l, "\r"))
		}
		return nil
	}
	hk := cfg.HostKeyCallback
	cfg.HostKeyCallback = func(host string, remote net.Addr, key ssh.PublicKey) error {
		log(fmt.Sprintf("  host key %s %s", key.Type(), ssh.FingerprintSHA256(key)))
		return hk(host, remote, key)
	}
	if e.KeyFile == "" && e.Password != "" { // the password answers, told as they are asked
		pass, second, round := e.Password, e.Extra["password2"], 0
		cfg.Auth = []ssh.AuthMethod{
			ssh.PasswordCallback(func() (string, error) {
				log(fmt.Sprintf("  %s@%s's password: (the %s password)", e.Username, e.Host, which))
				return pass, nil
			}),
			ssh.KeyboardInteractive(func(name, instr string, qs []string, _ []bool) ([]string, error) {
				for _, s := range []string{name, instr} {
					if s = strings.TrimSpace(s); s != "" {
						log("  │ " + s)
					}
				}
				ans := make([]string, len(qs))
				for i, q := range qs {
					ans[i], which = pass, "first"
					if second != "" && (round > 0 || i > 0) {
						ans[i], which = second, "second"
					}
					log(fmt.Sprintf("  %s (the %s password)", strings.TrimSpace(q), which))
				}
				if len(qs) > 0 {
					round++
				}
				return ans, nil
			}),
		}
	}
	return cfg, nil
}

// testJumpLogged: ① then ② (when set), told step by step; ends with who you are on the last one.
func (a *App) testJumpLogged(j JumpConfig, log func(string)) error {
	login := func(e Entry, which string, via *ssh.Client) (*ssh.Client, error) {
		addr := net.JoinHostPort(e.Host, strconv.Itoa(sshPort(e)))
		cfg, err := a.loggedConfig(e, which, log)
		if err != nil {
			return nil, err
		}
		var conn net.Conn
		if via == nil {
			log("Connecting to " + addr + " …")
			conn, err = net.DialTimeout("tcp", addr, 15*time.Second)
		} else {
			log("Connecting through it to " + addr + " …")
			conn, err = via.Dial("tcp", addr)
		}
		if err != nil {
			return nil, err
		}
		log("  connected — logging in as " + e.Username)
		cc, chans, reqs, err := ssh.NewClientConn(conn, addr, cfg)
		if err != nil {
			conn.Close()
			return nil, err
		}
		log("  server: " + string(cc.ServerVersion()))
		log("✓ Logged in to " + e.Host)
		return ssh.NewClient(cc, chans, reqs), nil
	}
	c, err := login(j.entry(), "first", nil)
	if err != nil {
		return err
	}
	defer c.Close()
	if j.Host2 != "" {
		c2, err := login(j.entry2(), "second", c)
		if err != nil {
			return fmt.Errorf("second step (%s): %w", j.Host2, err)
		}
		defer c2.Close()
		c = c2
	}
	if s, err := c.NewSession(); err == nil {
		out, _ := s.CombinedOutput("echo \"$(hostname) — you are $(whoami)\"")
		s.Close()
		if l := strings.TrimSpace(string(out)); l != "" {
			log("  $ hostname; whoami → " + l)
		}
	}
	return nil
}

// POST /api/jump/test?log=1: the same Test, sent back line by line as it happens (plain text).
func (a *App) handleJumpTestLog(w http.ResponseWriter, r *http.Request) {
	var in struct {
		JumpConfig
		Keep bool `json:"keep"` // ▶ Connect: leave it running
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	j := in.JumpConfig
	saved := a.store.JumpServer()
	if j.Password == "" {
		j.Password = saved.Password
	}
	if j.Password2 == "" {
		j.Password2 = saved.Password2
	}
	j.Host, j.Host2 = strings.TrimSpace(j.Host), strings.TrimSpace(j.Host2)
	if j.Host == "" && strings.TrimSpace(j.Command) == "" {
		writeErr(w, 400, errors.New("type the jump server's host first"))
		return
	}
	w.Header().Set("Content-Type", "text/plain; charset=utf-8")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	fl, _ := w.(http.Flusher)
	var mu sync.Mutex
	log := func(l string) {
		mu.Lock()
		defer mu.Unlock()
		_, _ = io.WriteString(w, l+"\n")
		if fl != nil {
			fl.Flush()
		}
	}
	if j.commandMode() { // your own ssh command, shown and run as it is
		j.Forward, j.Via = strings.TrimSpace(j.Forward), strings.TrimSpace(j.Via)
		if err := a.runJumpCommand(j, log, in.Keep); err != nil {
			log("✕ " + err.Error())
			return
		}
		if in.Keep {
			log("✓ Connected — it keeps running (🪜 at the top: Disconnect)")
		} else {
			log("✓ The jump server works")
		}
		return
	}
	if err := a.testJumpLogged(j, log); err != nil {
		log("✕ " + err.Error())
		return
	}
	log("✓ The jump server works")
}
