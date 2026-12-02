package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"testing"
	"time"
)

// ssh starts this test program as its password helper (SSH_ASKPASS): answer like QuietSignal does.
func TestMain(m *testing.M) {
	if os.Getenv("QS_ASKPASS") == "1" {
		askpassMain(strings.Join(os.Args[1:], " "))
		os.Exit(0)
	}
	os.Exit(m.Run())
}

func TestJumpCommandLine(t *testing.T) {
	j := JumpConfig{Host: "10.0.0.5", User: "ops", Forward: "1522:10.0.0.9:1521"}
	if got := jumpCommandShown(j); got != "ssh -N -L1522:10.0.0.9:1521 ops@10.0.0.5" {
		t.Fatalf("shown: %q", got)
	}
	j.Via, j.Port = "jump@192.0.2.10", 2222
	if got := jumpCommandShown(j); got != "ssh -N -J jump@192.0.2.10 -p 2222 -L1522:10.0.0.9:1521 ops@10.0.0.5" {
		t.Fatalf("shown with -J: %q", got)
	}
	if j.localPort() != 1522 || !j.commandMode() || (JumpConfig{Host: "x"}).commandMode() {
		t.Fatal("port / mode")
	}
}

// Test runs the command (a stand-in ssh here): shown, both passwords answered by QuietSignal
// (the question for the host: the second, any other: the first), ssh's output shown, tunnel up.
func TestJumpCommandRun(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the stand-in ssh is a shell script")
	}
	py, err := exec_LookPath("python3")
	if err != nil {
		t.Skip("needs python3 for the stand-in ssh")
	}
	dir := t.TempDir()
	// the stand-in: asks both passwords through SSH_ASKPASS, prints warnings like OpenSSH, then listens on the -L port
	script := `#!/bin/sh
for a in "$@"; do case "$a" in -L*) fwd="${a#-L}";; esac; done
port="${fwd%%:*}"
p1=$("$SSH_ASKPASS" "ops@jump-01.example.com's password: ")
echo "** WARNING: connection is not using a post-quantum key exchange algorithm." >&2
p2=$("$SSH_ASKPASS" "ops@10.0.0.5's password: ")
[ "$p1" = "first-pw" ] || { echo "wrong first password: $p1" >&2; exit 5; }
[ "$p2" = "second-pw" ] || { echo "wrong second password: $p2" >&2; exit 6; }
echo "Authenticated to 10.0.0.5" >&2
exec ` + py + ` -c "import socket,time;s=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',$port));s.listen(5);time.sleep(60)"
`
	if err := os.WriteFile(filepath.Join(dir, "ssh"), []byte(script), 0o755); err != nil {
		t.Fatal(err)
	}
	t.Setenv("PATH", dir+string(os.PathListSeparator)+os.Getenv("PATH"))
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s}
	port := freePort()
	j := JumpConfig{Host: "10.0.0.5", User: "ops", Password: "first-pw", Password2: "second-pw", Forward: strconv.Itoa(port) + ":10.0.0.9:1521"}
	var lines []string
	err = a.runJumpCommand(j, func(l string) { lines = append(lines, l) }, false)
	all := strings.Join(lines, "\n")
	if err != nil {
		t.Fatalf("%v\n%s", err, all)
	}
	for _, want := range []string{"$ ssh -N -L" + strconv.Itoa(port) + ":10.0.0.9:1521 ops@10.0.0.5", "post-quantum", "Authenticated to 10.0.0.5", "✓ Tunnel up: localhost:" + strconv.Itoa(port)} {
		if !strings.Contains(all, want) {
			t.Fatalf("missing %q in:\n%s", want, all)
		}
	}
	if jumpCommandRunning() {
		t.Fatal("a test left ssh running")
	}
	// the free-text command (as typed in the window): run exactly; the second password for its server
	c := JumpConfig{Command: filepath.Join(dir, "ssh") + " -N -L" + strconv.Itoa(port) + ":10.0.0.9:1521 ops@10.0.0.5", Password: "first-pw", Password2: "second-pw"}
	if c.commandHost() != "10.0.0.5" || c.localPort() != port || !c.commandMode() || !c.setUp() {
		t.Fatalf("command: host %q port %d", c.commandHost(), c.localPort())
	}
	lines = nil
	if err := a.runJumpCommand(c, func(l string) { lines = append(lines, l) }, false); err != nil || !strings.Contains(strings.Join(lines, "\n"), "$ "+c.Command) {
		t.Fatalf("free-text command: %v\n%s", err, strings.Join(lines, "\n"))
	}
	if _, err := (JumpConfig{Command: "rm -rf / -L1:a:2"}).runArgs(); err == nil {
		t.Fatal("a command that isn't ssh was accepted")
	}
	if h := (JumpConfig{Command: "ssh -N -J me@192.0.2.10 -p 2222 -L 1522:db:1521 cg@10.0.0.5"}).commandHost(); h != "10.0.0.5" {
		t.Fatalf("destination with -J / -p / -L values: %q", h)
	}
	// wrong passwords: ssh's own message, and it says it stopped
	j.Password2 = "nope"
	lines = nil
	if err := a.runJumpCommand(j, func(l string) { lines = append(lines, l) }, false); err == nil || !strings.Contains(strings.Join(lines, "\n"), "wrong second password") {
		t.Fatalf("wrong password: %v\n%s", err, strings.Join(lines, "\n"))
	}
}

var exec_LookPath = exec.LookPath

func TestJumpCommandKeep(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("stand-in is a shell script")
	}
	py, err := exec_LookPath("python3")
	if err != nil {
		t.Skip("python3")
	}
	dir := t.TempDir()
	script := "#!/bin/sh\nfor a in \"$@\"; do case \"$a\" in -L*) fwd=\"${a#-L}\";; esac; done\nport=\"${fwd%%:*}\"\nexec " + py + " -c \"import socket,time;s=socket.socket();s.setsockopt(socket.SOL_SOCKET,socket.SO_REUSEADDR,1);s.bind(('127.0.0.1',$port));s.listen(5);time.sleep(60)\"\n"
	_ = os.WriteFile(filepath.Join(dir, "ssh"), []byte(script), 0o755)
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s}
	port := freePort()
	j := JumpConfig{Command: filepath.Join(dir, "ssh") + " -N -L" + strconv.Itoa(port) + ":10.0.0.9:1521 ops@10.0.0.5", Password: "x"}
	if err := a.runJumpCommand(j, func(l string) { t.Log(l) }, true); err != nil {
		t.Fatal(err)
	}
	time.Sleep(2 * time.Second)
	if !jumpCommandRunning() || !portOpen(port) {
		jumpState.Lock()
		st := jumpState.State + " " + jumpState.Error
		jumpState.Unlock()
		t.Fatalf("Connect didn't keep it running: %s", st)
	}
	a.stopJumpCommand()
}
