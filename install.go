package main

// "Install for easy access" (⚙ Settings): copies Northstar into the user's own
// programs folder (%LOCALAPPDATA%\Programs\Northstar — no admin, out of the way
// of Downloads clean-ups and accidental deletes), adds it to the Start menu
// and, if wanted, to the Desktop and to start with Windows, then restarts
// from there and removes the old copy. The data folder is not touched.

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

// newExeName: the release files' names since the app was renamed
// (WorkHub-Desktop.exe → Northstar-Desktop.exe); other names stay.
func newExeName(n string) string {
	if rest, ok := strings.CutPrefix(n, "WorkHub-"); ok && (rest == "web.exe" || rest == "Desktop.exe") {
		return "Northstar-" + rest
	}
	return n
}

func installDir() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "Northstar") }
func startMenuDir() string {
	return filepath.Join(os.Getenv("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs")
}

// shortcutName: "Northstar", or "Northstar - ClientB" for a named workspace.
func (a *App) shortcutName() string {
	if a.workspace != "" {
		return "Northstar - " + a.workspace + ".lnk"
	}
	return "Northstar.lnk"
}

func (a *App) shortcutPaths() map[string]string { return a.shortcutsNamed(a.shortcutName()) }

func (a *App) shortcutsNamed(name string) map[string]string {
	return map[string]string{
		"start_menu": filepath.Join(startMenuDir(), name),
		"startup":    filepath.Join(startMenuDir(), "Startup", name),
		"desktop":    filepath.Join(desktopDir(), name),
	}
}

// oldShortcuts: the shortcuts as they were named before the app was renamed.
func (a *App) oldShortcuts() map[string]string {
	name := "WorkHub.lnk"
	if a.workspace != "" {
		name = "WorkHub - " + a.workspace + ".lnk"
	}
	return a.shortcutsNamed(name)
}

// renameOldShortcuts gives shortcuts made before the rename the new name
// (they still start the same program), at start-up.
func (a *App) renameOldShortcuts() {
	if runtime.GOOS != "windows" {
		return
	}
	cur := a.shortcutPaths()
	for k, old := range a.oldShortcuts() {
		if fileExists(old) && !fileExists(cur[k]) {
			_ = os.Rename(old, cur[k])
		}
	}
}

func currentExe() string {
	exe, err := os.Executable()
	if err != nil {
		return ""
	}
	if p, err := filepath.EvalSymlinks(exe); err == nil {
		exe = p
	}
	return exe
}

func samePath(a, b string) bool {
	return strings.EqualFold(filepath.Clean(a), filepath.Clean(b))
}

func (a *App) handleInstallGet(w http.ResponseWriter, r *http.Request) {
	exe := currentExe()
	out := map[string]any{"supported": runtime.GOOS == "windows", "exe": exe, "target": installDir(),
		"installed": samePath(filepath.Dir(exe), installDir())}
	for k, p := range a.shortcutPaths() {
		out[k] = fileExists(p)
	}
	writeJSON(w, out)
}

// handleInstall copies the exe (and its twin, web/desktop) into installDir,
// creates or removes the shortcuts, and restarts from there if it moved.
func (a *App) handleInstall(w http.ResponseWriter, r *http.Request) {
	if runtime.GOOS != "windows" {
		writeErr(w, 400, errors.New("installing works on Windows"))
		return
	}
	var in struct {
		Desktop, Startup, RemoveOld bool
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	exe := currentExe()
	if exe == "" {
		writeErr(w, 500, errors.New("can't tell where Northstar is running from"))
		return
	}
	dir, target := installDir(), filepath.Join(installDir(), newExeName(filepath.Base(exe)))
	moved := !samePath(filepath.Dir(exe), dir)
	if moved {
		if err := os.MkdirAll(dir, 0o755); err != nil {
			writeErr(w, 500, err)
			return
		}
		names := map[string]bool{filepath.Base(exe): true} // its twin too, if beside it (also with the name it had before the rename)
		for _, n := range []string{"Northstar-web.exe", "Northstar-Desktop.exe", "WorkHub-web.exe", "WorkHub-Desktop.exe"} {
			names[n] = true
		}
		for name := range names {
			src, dst := filepath.Join(filepath.Dir(exe), name), filepath.Join(dir, newExeName(name))
			if !fileExists(src) {
				continue
			}
			if err := copyFile(src, dst+".new"); err != nil {
				writeErr(w, 500, fmt.Errorf("can't copy %s: %v", name, err))
				return
			}
			_ = os.Remove(dst + ".old")
			if fileExists(dst) {
				_ = os.Rename(dst, dst+".old") // an older copy that may be running: renaming is allowed
			}
			if err := os.Rename(dst+".new", dst); err != nil {
				writeErr(w, 500, err)
				return
			}
		}
	}
	args := ""
	if a.workspace != "" {
		args = fmt.Sprintf("-workspace %q", a.workspace)
	}
	sc := a.shortcutPaths()
	want := map[string]bool{"start_menu": true, "desktop": in.Desktop, "startup": in.Startup}
	for _, p := range a.oldShortcuts() { // the new ones replace them
		_ = os.Remove(p)
	}
	for k, p := range sc {
		if want[k] {
			if err := makeShortcut(p, target, args, dir); err != nil {
				writeErr(w, 500, fmt.Errorf("couldn't make the %s shortcut: %v", strings.ReplaceAll(k, "_", " "), err))
				return
			}
		} else {
			_ = os.Remove(p)
		}
	}
	writeJSON(w, map[string]any{"target": target, "moved": moved})
	if moved {
		if in.RemoveOld {
			os.Setenv("WORKHUB_REMOVE_OLD", exe)
		}
		a.restartAs(target)
	}
}

// removeOldCopy deletes the exe Northstar was installed from, once that copy
// has stopped (called at start-up after "Install for easy access").
func removeOldCopy() {
	old := os.Getenv("WORKHUB_REMOVE_OLD")
	if old == "" || samePath(old, currentExe()) {
		return
	}
	os.Unsetenv("WORKHUB_REMOVE_OLD")
	go func() {
		for i := 0; i < 20; i++ {
			time.Sleep(time.Second)
			if err := os.Remove(old); err == nil || errors.Is(err, os.ErrNotExist) {
				return
			}
		}
	}()
}
