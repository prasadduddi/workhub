package main

// Files extras: ✎ edit a remote text file in place (Save writes it back and keeps
// the old one as <name>.bak) and ⇄ copy between two servers you have open in Files
// (through this PC: read from one, written to the other). PROD asks in the page,
// and the server refuses a PROD write the page didn't confirm.

import (
	"bytes"
	"errors"
	"io"
	"net/http"
	"path"
	"strings"
)

const maxEditBytes = 2 << 20 // 2 MB: bigger files are downloaded instead

// GET /api/sftp/text?sid=&path= → {text}
func (a *App) handleSFTPTextGet(w http.ResponseWriter, r *http.Request) {
	s, err := a.sftp.get(r.URL.Query().Get("sid"))
	if err != nil {
		writeErr(w, 410, err)
		return
	}
	p := r.URL.Query().Get("path")
	if isDir, size, err := s.fs.Stat(p); err != nil {
		writeErr(w, 404, err)
		return
	} else if isDir || size > maxEditBytes {
		writeErr(w, 400, errors.New("only text files up to 2 MB open here — download bigger ones"))
		return
	}
	f, err := s.fs.Open(p)
	if err != nil {
		writeErr(w, 404, err)
		return
	}
	defer f.Close()
	b, err := io.ReadAll(io.LimitReader(f, maxEditBytes+1))
	if err != nil {
		writeErr(w, 502, err)
		return
	}
	if bytes.IndexByte(b, 0) >= 0 {
		writeErr(w, 400, errors.New("not a text file — download it instead"))
		return
	}
	writeJSON(w, map[string]string{"text": string(b)})
}

// POST /api/sftp/text {sid, path, text, prod_ok}: the old file becomes <name>.bak, then the new text is written.
func (a *App) handleSFTPTextPut(w http.ResponseWriter, r *http.Request) {
	var in struct {
		SID    string `json:"sid"`
		Path   string `json:"path"`
		Text   string `json:"text"`
		ProdOK bool   `json:"prod_ok"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	s, err := a.sftp.get(in.SID)
	if err != nil {
		writeErr(w, 410, err)
		return
	}
	if isProdEntry(s.entry) && !in.ProdOK {
		writeErr(w, 403, errors.New(orDefault(s.entry.Name, s.entry.Host)+" is PROD — confirm first"))
		return
	}
	bak := in.Path + ".bak"
	_ = s.fs.RemoveAll(bak)
	if err := s.fs.Rename(in.Path, bak); err != nil {
		writeErr(w, 502, errors.New("couldn't keep a .bak copy, so nothing was changed: "+err.Error()))
		return
	}
	if err := writeRemote(s.fs, in.Path, strings.NewReader(in.Text)); err != nil {
		_ = s.fs.Rename(bak, in.Path) // put the old one back
		writeErr(w, 502, err)
		return
	}
	a.prodLog(s.entry, "files", "", "Saved "+in.Path+" (old one kept as "+path.Base(bak)+")", "")
	writeJSON(w, map[string]string{"backup": bak})
}

func writeRemote(fs remoteFS, p string, r io.Reader) error {
	dst, err := fs.Create(p)
	if err != nil {
		return err
	}
	_, err = io.Copy(dst, r)
	if cerr := dst.Close(); err == nil {
		err = cerr
	}
	return err
}

// POST /api/sftp/copy {from, to, dir, names, to_dir, prod_ok}: files and folders from one open server to another.
func (a *App) handleSFTPCopy(w http.ResponseWriter, r *http.Request) {
	var in struct {
		From   string   `json:"from"`
		To     string   `json:"to"`
		Dir    string   `json:"dir"`
		Names  []string `json:"names"`
		ToDir  string   `json:"to_dir"`
		ProdOK bool     `json:"prod_ok"`
	}
	if err := readJSON(r, &in); err != nil {
		writeErr(w, 400, err)
		return
	}
	src, err := a.sftp.get(in.From)
	if err != nil {
		writeErr(w, 410, err)
		return
	}
	dst, err := a.sftp.get(in.To)
	if err != nil {
		writeErr(w, 410, err)
		return
	}
	if src == dst {
		writeErr(w, 400, errors.New("that is the same server"))
		return
	}
	if isProdEntry(dst.entry) && !in.ProdOK {
		writeErr(w, 403, errors.New(orDefault(dst.entry.Name, dst.entry.Host)+" is PROD — confirm first"))
		return
	}
	n := 0
	var copyOne func(from, to string) error
	copyOne = func(from, to string) error {
		isDir, _, err := src.fs.Stat(from)
		if err != nil {
			return err
		}
		if isDir {
			if err := dst.fs.MkdirAll(to); err != nil {
				return err
			}
			list, err := src.fs.ReadDir(from)
			if err != nil {
				return err
			}
			for _, f := range list {
				if err := copyOne(path.Join(from, f.Name), path.Join(to, f.Name)); err != nil {
					return err
				}
			}
			return nil
		}
		rd, err := src.fs.Open(from)
		if err != nil {
			return err
		}
		defer rd.Close()
		if err := writeRemote(dst.fs, to, rd); err != nil {
			return err
		}
		n++
		return nil
	}
	for _, name := range in.Names {
		if name == "" || strings.Contains(name, "/") {
			continue
		}
		if err := copyOne(path.Join(in.Dir, name), path.Join(in.ToDir, name)); err != nil {
			writeErr(w, 502, errors.New(name+": "+err.Error()))
			return
		}
	}
	a.prodLog(dst.entry, "files", "", "Copied "+strings.Join(in.Names, ", ")+" from "+orDefault(src.entry.Name, src.entry.Host)+" into "+in.ToDir, "")
	writeJSON(w, map[string]int{"files": n})
}
