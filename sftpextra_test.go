package main

import (
	"bytes"
	"errors"
	"io"
	"path"
	"sort"
	"strings"
	"testing"
)

// memFS: a pretend server's files, in memory.
type memFS struct{ files map[string]string }

type memW struct {
	fs *memFS
	p  string
	b  bytes.Buffer
}

func (w *memW) Write(b []byte) (int, error) { return w.b.Write(b) }
func (w *memW) Close() error                { w.fs.files[w.p] = w.b.String(); return nil }

func (m *memFS) ReadDir(p string) ([]fileInfo, error) {
	seen := map[string]bool{}
	var out []fileInfo
	for k := range m.files {
		if rest, ok := strings.CutPrefix(k, strings.TrimSuffix(p, "/")+"/"); ok && rest != "" {
			name, sub, _ := strings.Cut(rest, "/")
			if !seen[name] {
				seen[name] = true
				out = append(out, fileInfo{Name: name, Dir: sub != "" || strings.HasSuffix(k, "/")})
			}
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Name < out[j].Name })
	return out, nil
}
func (m *memFS) Stat(p string) (bool, int64, error) {
	if v, ok := m.files[p]; ok {
		return false, int64(len(v)), nil
	}
	for k := range m.files {
		if strings.HasPrefix(k, p+"/") {
			return true, 0, nil
		}
	}
	return false, 0, errors.New("no such file")
}
func (m *memFS) Open(p string) (io.ReadCloser, error) {
	v, ok := m.files[p]
	if !ok {
		return nil, errors.New("no such file")
	}
	return io.NopCloser(strings.NewReader(v)), nil
}
func (m *memFS) Create(p string) (io.WriteCloser, error) { return &memW{fs: m, p: p}, nil }
func (m *memFS) MkdirAll(string) error                   { return nil }
func (m *memFS) Rename(a, b string) error {
	v, ok := m.files[a]
	if !ok {
		return errors.New("no such file")
	}
	delete(m.files, a)
	m.files[b] = v
	return nil
}
func (m *memFS) RemoveAll(p string) error { delete(m.files, p); return nil }
func (m *memFS) Home() string             { return "/" }
func (m *memFS) Close() error             { return nil }

func TestSFTPEditAndCopy(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s, sftp: newSFTPManager()}
	uat := &memFS{files: map[string]string{"/opt/app/app.conf": "port=8443\n", "/opt/app/bin.dat": "a\x00b", "/in/a.csv": "1", "/in/sub/b.csv": "2"}}
	prod := &memFS{files: map[string]string{}}
	a.sftp.m["u"] = &sftpSess{fs: uat, entry: Entry{Name: "uat", Env: "UAT"}}
	a.sftp.m["p"] = &sftpSess{fs: prod, entry: Entry{Name: "prod", Env: "PROD"}}

	code, out := call(t, a.handleSFTPTextGet, "GET", "/?sid=u&path=/opt/app/app.conf", "")
	if code != 200 || out["text"] != "port=8443\n" {
		t.Fatalf("read: %d %v", code, out)
	}
	if code, _ := call(t, a.handleSFTPTextGet, "GET", "/?sid=u&path=/opt/app/bin.dat", ""); code != 400 {
		t.Fatal("a binary file opened as text")
	}
	if code, _ := call(t, a.handleSFTPTextPut, "POST", "/", `{"sid":"u","path":"/opt/app/app.conf","text":"port=9443\n"}`); code != 200 {
		t.Fatalf("save: %d", code)
	}
	if uat.files["/opt/app/app.conf"] != "port=9443\n" || uat.files["/opt/app/app.conf.bak"] != "port=8443\n" {
		t.Fatalf("after save: %v", uat.files)
	}
	prod.files["/etc/x.conf"] = "a"
	if code, _ := call(t, a.handleSFTPTextPut, "POST", "/", `{"sid":"p","path":"/etc/x.conf","text":"b"}`); code != 403 {
		t.Fatal("PROD saved without being confirmed")
	}

	if code, _ := call(t, a.handleSFTPCopy, "POST", "/", `{"from":"u","to":"p","dir":"/in","names":["a.csv","sub"],"to_dir":"/drop"}`); code != 403 {
		t.Fatal("copied to PROD without being confirmed")
	}
	code, out = call(t, a.handleSFTPCopy, "POST", "/", `{"from":"u","to":"p","dir":"/in","names":["a.csv","sub"],"to_dir":"/drop","prod_ok":true}`)
	if code != 200 || prod.files[path.Join("/drop", "a.csv")] != "1" || prod.files["/drop/sub/b.csv"] != "2" {
		t.Fatalf("copy: %d %v %v", code, out, prod.files)
	}
}
