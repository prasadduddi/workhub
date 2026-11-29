package main

import (
	"bytes"
	"encoding/json"
	"image"
	"image/png"
	"mime/multipart"
	"net/http/httptest"
	"testing"
)

func sketchPNG() []byte {
	var b bytes.Buffer
	png.Encode(&b, image.NewRGBA(image.Rect(0, 0, 4, 4)))
	return b.Bytes()
}

// A note keeps its drawings: added, replaced in place, removed — and saving the text never drops them.
func TestNoteSketches(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s}
	n := s.SaveNote(Note{Title: "Cutover", Body: "steps"})
	send := func(replace string, data []byte) (int, Note) {
		var b bytes.Buffer
		mw := multipart.NewWriter(&b)
		p, _ := mw.CreateFormFile("file", "sketch.png")
		p.Write(data)
		if replace != "" {
			mw.WriteField("replace", replace)
		}
		mw.Close()
		r := httptest.NewRequest("POST", "/api/notes/"+n.ID+"/sketch", &b)
		r.Header.Set("Content-Type", mw.FormDataContentType())
		r.SetPathValue("id", n.ID)
		w := httptest.NewRecorder()
		a.handleNoteSketch(w, r)
		var got Note
		json.Unmarshal(w.Body.Bytes(), &got)
		return w.Code, got
	}
	if code, _ := send("", []byte("not a picture")); code != 400 {
		t.Fatalf("text accepted as a sketch: %d", code)
	}
	_, got := send("", sketchPNG())
	_, got = send("", sketchPNG())
	if len(got.Sketches) != 2 {
		t.Fatalf("sketches: %v", got.Sketches)
	}
	first, second := got.Sketches[0], got.Sketches[1]
	_, got = send(first, sketchPNG()) // edited: same place, new picture
	if len(got.Sketches) != 2 || got.Sketches[0] == first || got.Sketches[1] != second {
		t.Fatalf("replace: %v", got.Sketches)
	}
	if _, _, err := s.ReadAttachment(got.Sketches[0]); err != nil {
		t.Fatal("the drawing isn't in the file store")
	}
	s.SaveNote(Note{ID: n.ID, Title: "Cutover", Body: "steps, edited"}) // the page saves the text only
	if notes := s.Notes(); len(notes[0].Sketches) != 2 {
		t.Fatalf("saving the text dropped the drawings: %v", notes[0].Sketches)
	}
	r := httptest.NewRequest("DELETE", "/", nil)
	r.SetPathValue("id", n.ID)
	r.SetPathValue("sketch", second)
	w := httptest.NewRecorder()
	a.handleNoteSketchDelete(w, r)
	if notes := s.Notes(); len(notes[0].Sketches) != 1 || notes[0].Sketches[0] == second {
		t.Fatalf("remove: %v", notes[0].Sketches)
	}
}
