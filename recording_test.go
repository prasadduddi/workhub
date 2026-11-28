package main

import (
	"bytes"
	"encoding/json"
	"mime/multipart"
	"net/http/httptest"
	"net/textproto"
	"strings"
	"testing"
	"time"
)

var testNow = time.Date(2026, 11, 28, 14, 5, 33, 0, time.Local)

func TestRecordingNames(t *testing.T) {
	w := &WorkItem{Jira: "PAY-301"}
	for _, c := range []struct {
		rc   recording
		want string
	}{
		{recording{Surface: "monitor", Ext: "mp4"}, "recording-PAY-301-screen-"},
		{recording{Surface: "window", Label: "Report.xlsx - Excel", Ext: "webm"}, "recording-PAY-301-excel-"},
		{recording{Surface: "window", Label: "deploy@app-01: ~ — PuTTY", Ext: "mp4"}, "recording-PAY-301-putty-"},
		{recording{Surface: "window", Label: "window:1234:0", Ext: "mp4"}, "recording-PAY-301-window-"},
		{recording{Surface: "window", Label: "DV4MsJujEEhePq6z5AzyFcj-hu-6ic", Ext: "mp4"}, "recording-PAY-301-window-"},
		{recording{Surface: "window", Label: "Notepad", Ext: "mp4"}, "recording-PAY-301-notepad-"},
		{recording{Surface: "window", Label: "y4Sa7b8rP3sFaSQxFxgpwf6RfOpI5Gwj6pkU/TumJ/C6K==", Ext: "mp4"}, "recording-PAY-301-window-"},
		{recording{Surface: "audio", Sound: "microphone + computer sound", Ext: "webm"}, "sound-recording-PAY-301-2"},
	} {
		if got := c.rc.name(w, testNow); !strings.HasPrefix(got, c.want) || !strings.HasSuffix(got, "2026-11-28-14-05-33."+c.rc.Ext) {
			t.Errorf("%+v: %s", c.rc, got)
		}
	}
	if got := (recording{Surface: "monitor", Ext: "mp4"}).name(&WorkItem{}, testNow); got != "recording-screen-2026-11-28-14-05-33.mp4" {
		t.Errorf("no Jira key: %s", got)
	}
}

// uploadRecording sends a recording the way the page does.
func uploadRecording(t *testing.T, a *App, typ string, fields map[string]string, data []byte) (int, map[string]any) {
	t.Helper()
	var b bytes.Buffer
	mw := multipart.NewWriter(&b)
	for k, v := range fields {
		mw.WriteField(k, v)
	}
	h := textproto.MIMEHeader{}
	h.Set("Content-Disposition", `form-data; name="file"; filename="recording"`)
	h.Set("Content-Type", typ)
	p, _ := mw.CreatePart(h)
	p.Write(data)
	mw.Close()
	req := httptest.NewRequest("POST", "/api/recording", &b)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rw := httptest.NewRecorder()
	a.handleRecording(rw, req)
	var out map[string]any
	_ = json.Unmarshal(rw.Body.Bytes(), &out)
	return rw.Code, out
}

func TestRecordingUpload(t *testing.T) {
	s, _ := OpenStore(t.TempDir())
	a := &App{store: s}
	th := s.SaveWorkItem(WorkItem{Title: "Refund limits", Jira: "PAY-301", Status: "doing"})
	s.mu.Lock()
	s.st.Settings.ActiveThread = th.ID // 📥 Capture here
	s.mu.Unlock()

	video := bytes.Repeat([]byte("frame-"), 20000)
	code, out := uploadRecording(t, a, "video/mp4", map[string]string{"surface": "window", "label": "Site Manager - FileZilla", "sound": "computer sound", "seconds": "83"}, video)
	if code != 200 || out["thread"] != th.ID || !strings.HasPrefix(out["name"].(string), "recording-PAY-301-filezilla-") || !strings.HasSuffix(out["name"].(string), ".mp4") {
		t.Fatalf("upload: %d %v", code, out)
	}
	w, _ := s.GetWorkItem(th.ID)
	post := w.Posts[len(w.Posts)-1].HTML
	if !strings.Contains(post, `<video src="/api/props/files/`+out["id"].(string)+`">`) || !strings.Contains(post, "1:23") || !strings.Contains(post, "Site Manager - FileZilla, with computer sound") {
		t.Fatalf("post: %s", post)
	}

	// it plays in the page, and the player can jump (ranges), straight from the file
	get := func(rng string) *httptest.ResponseRecorder {
		req := httptest.NewRequest("GET", "/api/props/files/"+out["id"].(string), nil)
		req.SetPathValue("aid", out["id"].(string))
		if rng != "" {
			req.Header.Set("Range", rng)
		}
		rw := httptest.NewRecorder()
		a.handlePropsFile(rw, req)
		return rw
	}
	if r := get(""); r.Code != 200 || r.Header().Get("Content-Type") != "video/mp4" || !strings.HasPrefix(r.Header().Get("Content-Disposition"), "inline") || r.Body.Len() != len(video) {
		t.Fatalf("play: %d %v", r.Code, r.Header())
	}
	if r := get("bytes=100-109"); r.Code != 206 || r.Body.String() != string(video[100:110]) {
		t.Fatalf("range: %d %q", r.Code, r.Body.String())
	}

	// sound only (a Teams meeting): an <audio> player, a "sound-recording" name
	code, out = uploadRecording(t, a, "audio/webm", map[string]string{"surface": "audio", "sound": "microphone + computer sound", "seconds": "3720"}, []byte("opus-audio"))
	if code != 200 || !strings.HasPrefix(out["name"].(string), "sound-recording-PAY-301-") || !strings.HasSuffix(out["name"].(string), ".webm") {
		t.Fatalf("sound only: %d %v", code, out)
	}
	w, _ = s.GetWorkItem(th.ID)
	if post := w.Posts[len(w.Posts)-1].HTML; !strings.Contains(post, "<audio src=") || !strings.Contains(post, "1:02:00") || !strings.Contains(post, "🎙 Sound recording (microphone + computer sound)") {
		t.Fatalf("sound post: %s", post)
	}
	if at, ok := s.AttachmentInfo(out["id"].(string)); !ok || at.Mime != "audio/webm" {
		t.Fatalf("sound mime: %+v", at)
	}

	// captures off: the thread open in the page; nothing open: General
	s.mu.Lock()
	s.st.Settings.ActiveThread = "off"
	s.mu.Unlock()
	other := s.SaveWorkItem(WorkItem{Title: "Batch timing", Status: "doing"})
	if _, out = uploadRecording(t, a, "video/webm", map[string]string{"surface": "monitor", "thread": other.ID}, []byte("x")); out["thread"] != other.ID {
		t.Fatalf("open thread: %v", out)
	}
	if _, out = uploadRecording(t, a, "video/webm", map[string]string{"surface": "monitor"}, []byte("x")); out["title"] != "General" {
		t.Fatalf("general: %v", out)
	}
	// nothing recorded / a made-up sound text
	if code, _ = uploadRecording(t, a, "video/webm", map[string]string{"surface": "monitor"}, nil); code != 400 {
		t.Fatal("an empty recording was saved")
	}
	uploadRecording(t, a, "video/webm", map[string]string{"surface": "window", "label": "<b>x</b>", "sound": "<i>y</i>"}, []byte("x"))
	for _, x := range s.WorkItems() {
		for _, p := range x.Posts {
			if strings.Contains(p.HTML, "<b>") || strings.Contains(p.HTML, "<i>") {
				t.Fatalf("the page's text went into the post as HTML: %s", p.HTML)
			}
		}
	}
}
