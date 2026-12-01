package main

import (
	"os"
	"path/filepath"
	"testing"
	"time"
)

// The downloaded files carry their version; the installed copy doesn't, so
// shortcuts and updates keep working.
func TestNewExeName(t *testing.T) {
	for in, want := range map[string]string{
		"QuietSignal-Desktop-1.26.0.exe":    "QuietSignal-Desktop.exe",
		"QuietSignal-web-1.27.0-beta.1.exe": "QuietSignal-web.exe",
		"QuietSignal-web.exe":               "QuietSignal-web.exe",
		"WorkHub-Desktop.exe":               "QuietSignal-Desktop.exe",
		"QuietSignal-Desktop (1).exe":       "QuietSignal-Desktop (1).exe",
	} {
		if got := newExeName(in); got != want {
			t.Errorf("newExeName(%q) = %q, want %q", in, got, want)
		}
	}
	if !isOurAsset("QuietSignal-web-1.26.0.exe") || !isOurAsset("QuietSignal-web.exe") || isOurAsset("QuietSignal-Desktop-1.26.0.exe") || isOurAsset("QuietSignal-web-1.26.3-win7.exe") {
		t.Fatal("the web version should pick its own release file, with or without the version")
	}
}

// After "Install for easy access" the new copy deletes the one it came from.
func TestRemoveOldCopy(t *testing.T) {
	old := filepath.Join(t.TempDir(), "QuietSignal-Desktop.exe")
	os.WriteFile(old, []byte("MZ"), 0o755)
	t.Setenv("WORKHUB_REMOVE_OLD", old)
	removeOldCopy()
	for i := 0; i < 30 && fileExists(old); i++ {
		time.Sleep(100 * time.Millisecond)
	}
	if fileExists(old) {
		t.Fatal("old copy not removed")
	}
	if os.Getenv("WORKHUB_REMOVE_OLD") != "" {
		t.Fatal("the variable should be cleared so a later restart doesn't repeat it")
	}
	if !samePath(`C:\Users\Jdoe\AppData`, `c:\users\jdoe\appdata\`) && filepath.Separator == '\\' {
		t.Fatal("paths on Windows compare without case")
	}
}
