package main

import (
	"strings"
	"testing"
)

// Files starts in "Start in folder", else the last folder used, else home; a folder that isn't there is skipped.
func TestStartFolder(t *testing.T) {
	there := map[string]bool{"/data/inbound": true, "/var/log": true}
	isDir := func(p string) bool { return there[p] }
	cases := []struct {
		start, last, want string
	}{
		{"/data/inbound", "/var/log", "/data/inbound"},
		{"", "/var/log", "/var/log"},
		{"/gone", "/var/log", "/var/log"},
		{"/gone", "", "/home/ops"},
		{"", "", "/home/ops"},
	}
	for _, c := range cases {
		e := Entry{LastDir: c.last, Extra: map[string]string{"start_dir": c.start}}
		if got := startFolder(e, "/home/ops", isDir); got != c.want {
			t.Errorf("start %q last %q: %q, want %q", c.start, c.last, got, c.want)
		}
	}
	// "Open in FileZilla" opens there too
	a := filezillaArgs(Entry{Host: "ftp-01", Port: 21, Protocol: "ftp", Username: "ops", LastDir: "/var/log", Extra: map[string]string{"start_dir": "/data/inbound"}})
	if !strings.HasSuffix(a[0], "/data/inbound") {
		t.Fatalf("FileZilla: %v", a)
	}
}
