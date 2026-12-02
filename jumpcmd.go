package main

// 🪜 The jump server as your own ssh command — exactly what you run in Git Bash:
//   ssh -N [-J <through>] -L<forward> <user>@<host>
// It is the system's ssh, so your ~/.ssh/config (ProxyJump…) applies as it does there.
// QuietSignal answers the password questions itself (SSH_ASKPASS: this same program,
// which ssh starts with the question; QS_ASKPASS=1 marks it): the question for <host>
// gets the second password, any other (the first hop's) the first one. A server seen for
// the first time is accepted (StrictHostKeyChecking=accept-new, as typing "yes"); a
// changed key is still refused. The command and everything ssh prints are shown.

import (
	"bufio"
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"time"
)

// askpassMain: ssh runs "QuietSignal --askpass <question>"; the answer is printed.
func askpassMain(question string) {
	q := strings.ToLower(question)
	switch {
	case strings.Contains(q, "yes/no"): // a new host key: QuietSignal doesn't decide that for you
		fmt.Println("no")
	case os.Getenv("QS_ASK_HOST") != "" && strings.Contains(q, strings.ToLower(os.Getenv("QS_ASK_HOST"))) && os.Getenv("QS_ASK_PW2") != "":
		fmt.Println(os.Getenv("QS_ASK_PW2"))
	default:
		fmt.Println(os.Getenv("QS_ASK_PW1"))
	}
}

// jumpCommand: the ssh command line for these settings (what is run, and shown).
func jumpCommand(j JumpConfig) []string {
	args := []string{"ssh", "-N"}
	if via := strings.TrimSpace(j.Via); via != "" {
		args = append(args, "-J", via)
	}
	if j.Port != 0 && j.Port != 22 {
		args = append(args, "-p", strconv.Itoa(j.Port))
	}
	args = append(args, "-o", "ExitOnForwardFailure=yes", "-o", "ServerAliveInterval=30", "-o", "StrictHostKeyChecking=accept-new", "-L"+strings.TrimSpace(j.Forward))
	target := j.Host
	if j.User != "" {
		target = j.User + "@" + j.Host
	}
	return append(args, target)
}

// shown: the command as you would type it (the -o options left out for reading).
func jumpCommandShown(j JumpConfig) string {
	var out []string
	a := jumpCommand(j)
	for i := 0; i < len(a); i++ {
		if a[i] == "-o" {
			i++
			continue
		}
		out = append(out, a[i])
	}
	return strings.Join(out, " ")
}

// localPort: the local port of the forward ("1522:host:1521"), from the command when it was edited.
func (j JumpConfig) localPort() int {
	p, _ := strconv.Atoi(strings.SplitN(j.forwardSpec(), ":", 2)[0])
	return p
}

// forwardSpec: "1522:host:1521" — from the -L of an edited command, else the Forward field.
func (j JumpConfig) forwardSpec() string {
	if strings.TrimSpace(j.Command) != "" {
		a := splitCommand(j.Command)
		for i, x := range a {
			if x == "-L" && i+1 < len(a) {
				return a[i+1]
			}
			if strings.HasPrefix(x, "-L") && len(x) > 2 {
				return x[2:]
			}
		}
		return ""
	}
	return strings.TrimSpace(j.Forward)
}

// splitCommand: a command line into its words ("…" and '…' keep spaces).
func splitCommand(s string) []string {
	var out []string
	var cur strings.Builder
	quote, in := rune(0), false
	for _, r := range s {
		switch {
		case quote != 0 && r == quote:
			quote = 0
		case quote == 0 && (r == '"' || r == '\''):
			quote, in = r, true
		case quote == 0 && (r == ' ' || r == '\t' || r == '\n' || r == '\r'):
			if in {
				out = append(out, cur.String())
				cur.Reset()
				in = false
			}
		default:
			cur.WriteRune(r)
			in = true
		}
	}
	if in {
		out = append(out, cur.String())
	}
	return out
}

// runArgs: what is run — the edited command exactly (it must be an ssh command), else the one built from the fields.
func (j JumpConfig) runArgs() ([]string, error) {
	if strings.TrimSpace(j.Command) == "" {
		return jumpCommand(j), nil
	}
	a := splitCommand(j.Command)
	if len(a) == 0 || !(a[0] == "ssh" || strings.HasSuffix(strings.ToLower(a[0]), "ssh") || strings.HasSuffix(strings.ToLower(a[0]), "ssh.exe")) {
		return nil, errors.New("the command must start with ssh")
	}
	return a, nil
}

// the running ssh (one), kept by Connect / "Connect when QuietSignal starts"
var jumpProc struct {
	sync.Mutex
	cmd  *exec.Cmd
	done chan struct{} // closed when it has exited
}

// runJumpCommand starts ssh and tells log what it prints; it returns once the
// forwarded port answers (the tunnel is up) or ssh has stopped (with why).
// keep: leave it running afterwards (Connect); else it is stopped (only a test).
func (a *App) runJumpCommand(j JumpConfig, log func(string), keep bool) error {
	if j.localPort() == 0 {
		return errors.New("the command needs a forward, e.g. -L1522:dbhost:1521")
	}
	args, err := j.runArgs()
	if err != nil {
		return err
	}
	ssh := args[0]
	if !strings.ContainsAny(ssh, `/\`) {
		if ssh, err = exec.LookPath(ssh); err != nil {
			return errors.New("no ssh program found on this PC (Windows: Settings → Apps → Optional features → OpenSSH Client)")
		}
	}
	me, _ := os.Executable()
	a.stopJumpCommand() // one at a time
	if portOpen(j.localPort()) {
		return fmt.Errorf("port %d on this PC is already in use (another ssh -L, PuTTY or SQL Developer tunnel?) — close it first", j.localPort())
	}
	if strings.TrimSpace(j.Command) != "" {
		log("$ " + strings.TrimSpace(j.Command))
	} else {
		log("$ " + jumpCommandShown(j))
	}
	cmd := exec.Command(ssh, args[1:]...)
	cmd.Env = append(os.Environ(), "SSH_ASKPASS="+me, "SSH_ASKPASS_REQUIRE=force", "DISPLAY=:0",
		"QS_ASKPASS=1", "QS_ASK_HOST="+orDefault(j.commandHost(), j.Host), "QS_ASK_PW1="+j.Password, "QS_ASK_PW2="+orDefault(j.Password2, j.Password))
	hideConsole(cmd)
	cmd.Stdin = nil
	out, _ := cmd.StdoutPipe()
	errp, _ := cmd.StderrPipe()
	if err := cmd.Start(); err != nil {
		return err
	}
	var logMu sync.Mutex
	say := func(r io.Reader) {
		sc := bufio.NewScanner(r)
		for sc.Scan() {
			if l := strings.TrimRight(sc.Text(), "\r"); strings.TrimSpace(l) != "" {
				logMu.Lock()
				log("  │ " + l)
				logMu.Unlock()
			}
		}
	}
	go say(out)
	go say(errp)
	exited, done := make(chan error, 1), make(chan struct{})
	go func() { err := cmd.Wait(); close(done); exited <- err }()
	jumpProc.Lock()
	jumpProc.cmd, jumpProc.done = cmd, done
	jumpProc.Unlock()
	setJumpState("connecting", "$ ssh … "+orDefault(j.commandHost(), j.Host), "")
	for deadline := time.Now().Add(90 * time.Second); time.Now().Before(deadline); {
		select {
		case err := <-exited:
			jumpProc.Lock()
			jumpProc.cmd = nil
			jumpProc.Unlock()
			msg := "ssh stopped"
			if err != nil {
				msg = "ssh stopped: " + err.Error()
			}
			setJumpState("failed", "", msg)
			return errors.New(msg)
		case <-time.After(300 * time.Millisecond):
		}
		if c, err := net.DialTimeout("tcp", "127.0.0.1:"+strconv.Itoa(j.localPort()), 300*time.Millisecond); err == nil {
			c.Close()
			logMu.Lock()
			log(fmt.Sprintf("✓ Tunnel up: localhost:%d → %s", j.localPort(), strings.SplitN(j.forwardSpec(), ":", 2)[1]))
			logMu.Unlock()
			setJumpState("connected", "", "")
			if !keep {
				a.stopJumpCommand()
				setJumpState("off", "", "") // only a test: the 🪜 button doesn't show it as connected
				log("  (a test: stopped again — ▶ Connect keeps it running)")
			} else {
				go func() { // when it stops by itself, the button says so (the keeper starts it again)
					<-exited
					jumpProc.Lock()
					if jumpProc.cmd == cmd {
						jumpProc.cmd = nil
						setJumpState("off", "", "dropped")
					}
					jumpProc.Unlock()
				}()
			}
			return nil
		}
	}
	a.stopJumpCommand()
	setJumpState("failed", "", "no tunnel after 90 s")
	return errors.New("the tunnel didn't come up within 90 s")
}

// stopJumpCommand ends ssh and waits until it has (so its port is free again).
func (a *App) stopJumpCommand() {
	jumpProc.Lock()
	cmd, done := jumpProc.cmd, jumpProc.done
	jumpProc.cmd, jumpProc.done = nil, nil
	jumpProc.Unlock()
	if cmd != nil && cmd.Process != nil {
		_ = cmd.Process.Kill()
		if done != nil {
			select {
			case <-done:
			case <-time.After(5 * time.Second):
			}
		}
	}
}

func jumpCommandRunning() bool {
	jumpProc.Lock()
	defer jumpProc.Unlock()
	return jumpProc.cmd != nil
}
