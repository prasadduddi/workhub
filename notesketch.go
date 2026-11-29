package main

// ✏️ Sketches on notes: a note's text is plain text, so its drawings are kept
// beside it — PNGs in the encrypted file store, their ids in Note.Sketches —
// and shown as a strip under the note. Threads don't need this: a sketch is
// posted there as a picture like a screenshot.

import (
	"errors"
	"io"
	"net/http"
	"slices"
	"time"
)

// SetNoteSketch adds a drawing to a note, or puts it in place of an older one (replace = its id).
func (s *Store) SetNoteSketch(id, replace string, png []byte) (Note, error) {
	if http.DetectContentType(png) != "image/png" { // looked at, not taken from the name
		return Note{}, errors.New("a sketch must be a PNG picture")
	}
	at, err := s.storeAttachment("sketch-"+time.Now().Format("2006-01-02-15-04-05")+".png", png)
	if err != nil {
		return Note{}, err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, n := range s.st.Notes {
		if n.ID != id {
			continue
		}
		if i := slices.Index(n.Sketches, replace); replace != "" && i >= 0 {
			n.Sketches[i] = at.ID
		} else {
			n.Sketches = append(n.Sketches, at.ID)
		}
		n.Updated = time.Now()
		s.changed()
		return *n, nil
	}
	return Note{}, errors.New("note not found")
}

// RemoveNoteSketch takes a drawing off a note (the deleted note in the 🗑 bin keeps its own list).
func (s *Store) RemoveNoteSketch(id, sketch string) (Note, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, n := range s.st.Notes {
		if n.ID == id {
			n.Sketches = slices.DeleteFunc(n.Sketches, func(x string) bool { return x == sketch })
			s.changed()
			return *n, nil
		}
	}
	return Note{}, errors.New("note not found")
}

// handleNoteSketch: POST multipart "file" (a PNG), optional "replace" = the sketch it updates.
func (a *App) handleNoteSketch(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseMultipartForm(1 << 20); err != nil {
		writeErr(w, 400, err)
		return
	}
	f, _, err := r.FormFile("file")
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, maxAttachment+1))
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	n, err := a.store.SetNoteSketch(r.PathValue("id"), r.FormValue("replace"), data)
	if err != nil {
		writeErr(w, 400, err)
		return
	}
	writeJSON(w, n)
}

func (a *App) handleNoteSketchDelete(w http.ResponseWriter, r *http.Request) {
	n, err := a.store.RemoveNoteSketch(r.PathValue("id"), r.PathValue("sketch"))
	if err != nil {
		writeErr(w, 404, err)
		return
	}
	writeJSON(w, n)
}

// noteHasSketch: is id one of the notes' drawings (caller holds s.mu)?
func (s *Store) noteHasSketch(id string) bool {
	for _, n := range s.st.Notes {
		if slices.Contains(n.Sketches, id) {
			return true
		}
	}
	return false
}
