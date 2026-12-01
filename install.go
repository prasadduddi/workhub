package main

// "Install for easy access" (⚙ Settings): copies QuietSignal into the user's own
// programs folder (%LOCALAPPDATA%\Programs\QuietSignal — no admin, out of the way
// of Downloads clean-ups and accidental deletes), adds it to the Start menu
// and, if wanted, to the Desktop and to start with Windows, then restarts
// from there and removes the old copy. The data folder is not touched.

import (
	"errors"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"time"
)

// oldAppNames: what the app was called before (release files, shortcuts).
var oldAppNames = []string{"WorkHub", "Northstar"}

// reVersionedExe: a release file as downloaded, with its version in the name
// (QuietSignal-Desktop-1.26.0.exe, QuietSignal-web-1.27.0-beta.1.exe).
var reVersionedExe = regexp.MustCompile(`(?i)^(QuietSignal-(?:web|Desktop))-v?\d+\.\d+[0-9A-Za-z.\-]*\.exe$`)

// newExeName: the name the installed copy has — without the version, so
// shortcuts and updates keep working — and the new name since the app was
// renamed (WorkHub-Desktop.exe → QuietSignal-Desktop.exe); other names stay.
func newExeName(n string) string {
	if m := reVersionedExe.FindStringSubmatch(n); m != nil {
		return m[1] + ".exe"
	}
	for _, old := range oldAppNames {
		if rest, ok := strings.CutPrefix(n, old+"-"); ok && (rest == "web.exe" || rest == "Desktop.exe") {
			return "QuietSignal-" + rest
		}
	}
	return n
}

func installDir() string { return filepath.Join(os.Getenv("LOCALAPPDATA"), "Programs", "QuietSignal") }
func startMenuDir() string {
	return filepath.Join(os.Getenv("APPDATA"), "Microsoft", "Windows", "Start Menu", "Programs")
}

// shortcutName: "QuietSignal", or "QuietSignal - ClientB" for a named workspace.
func (a *App) shortcutName() string {
	if a.workspace != "" {
		return "QuietSignal - " + a.workspace + ".lnk"
	}
	return "QuietSignal.lnk"
}

func (a *App) shortcutPaths() map[string]string { return a.shortcutsNamed(a.shortcutName()) }

func (a *App) shortcutsNamed(name string) map[string]string {
	return map[string]string{
		"start_menu": filepath.Join(startMenuDir(), name),
		"startup":    filepath.Join(startMenuDir(), "Startup", name),
		"desktop":    filepath.Join(desktopDir(), name),
	}
}

// oldShortcuts: the shortcuts as they were named before the app was renamed
// (key: "<old name>|start_menu" etc.).
func (a *App) oldShortcuts() map[string]string {
	out := map[string]string{}
	for _, old := range oldAppNames {
		name := old + ".lnk"
		if a.workspace != "" {
			name = old + " - " + a.workspace + ".lnk"
		}
		for k, p := range a.shortcutsNamed(name) {
			out[old+"|"+k] = p
		}
	}
	return out
}

// renameOldShortcuts gives shortcuts made before the rename the new name
// (they still start the same program), at start-up.
func (a *App) renameOldShortcuts() {
	if runtime.GOOS != "windows" {
		return
	}
	cur := a.shortcutPaths()
	for key, old := range a.oldShortcuts() {
		_, k, _ := strings.Cut(key, "|")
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
		writeErr(w, 500, errors.New("can't tell where QuietSignal is running from"))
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
		for _, app := range append([]string{"QuietSignal"}, oldAppNames...) {
			names[app+"-web.exe"], names[app+"-Desktop.exe"] = true, true
		}
		if m := reVersionedExe.FindStringSubmatch(filepath.Base(exe)); m != nil { // its twin from the same download
			ver := strings.TrimPrefix(filepath.Base(exe), m[1])
			names["QuietSignal-web"+ver], names["QuietSignal-Desktop"+ver] = true, true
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

// removeOldCopy deletes the exe QuietSignal was installed from, once that copy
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
