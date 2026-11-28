package main

import (
	"archive/zip"
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"mime/multipart"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestRecordingTopicNames(t *testing.T) {
	text := "[00:01] You: Morning, so the refund limits for merchant tier A.\n[00:05] Others: Yes the refund limits were hit twice, see PAY-412.\n" +
		"[00:09] You: Okay, then we raise the refund limits for tier A merchants.\n[00:12] Others: And the merchant report too.\n"
	if got := localTopic(text, "PAY-301"); got != "PAY-412 refund limits merchant" {
		t.Errorf("topic: %q", got)
	}
	if got := localTopic("[00:01] You: hello\n", ""); got != "" {
		t.Errorf("nothing said twice: %q", got)
	}
	n := "sound-recording-PAY-301-2026-11-28-14-05-33.webm"
	if got := withTopic(n, "PAY-301 refund limits review", "PAY-301"); got != "sound-recording-PAY-301-refund-limits-review-2026-11-28-14-05-33.webm" {
		t.Errorf("name: %s", got)
	}
	if withTopic(n, "", "") != n || withTopic("other.webm", "x y", "") != "other.webm" {
		t.Error("no topic / no date: the name stays")
	}
	segs := []segment{{5000, "Others", "Yes"}, {1000, "You", "Hi"}}
	if got := transcriptText(segs, true); got != "[00:01] You: Hi\n[00:05] Others: Yes\n" {
		t.Errorf("text: %q", got)
	}
	if !reNoSpeech.MatchString("[BLANK_AUDIO]") || !reNoSpeech.MatchString("(music)") || reNoSpeech.MatchString("[sic] fine") {
		t.Error("no-speech marks")
	}
}

// a pretend whisper-cli: writes the JSON whisper writes, a line per track
const fakeWhisper = `#!/bin/sh
while [ $# -gt 0 ]; do case "$1" in -f) f="$2"; shift;; -of) of="$2"; shift;; -m) m="$2"; shift;; esac; shift; done
[ -f "$m" ] || { echo "no model $m" >&2; exit 1; }
case "$f" in
*you.wav) printf '{"transcription":[{"offsets":{"from":1000,"to":3000},"text":" We need to change the refund limits for PAY-412."},{"offsets":{"from":9000,"to":9500},"text":" [BLANK_AUDIO]"}]}' > "$of.json";;
*) printf '{"transcription":[{"offsets":{"from":4000,"to":8000},"text":" Agreed, the refund limits are too low for tier A merchants."},{"offsets":{"from":12000,"to":15000},"text":" Merchants complained."}]}' > "$of.json";;
esac
`

func TestRecordingTranscript(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the pretend engine is a shell script")
	}
	home := t.TempDir()
	oldHome, oldEng := speechHome, speechEngineOverride
	defer func() { speechHome, speechEngineOverride = oldHome, oldEng }()
	speechHome = func() string { return home }
	speechEngineOverride = filepath.Join(home, "whisper-cli")
	os.WriteFile(speechEngineOverride, []byte(fakeWhisper), 0o755)

	dir := t.TempDir()
	s, _ := OpenStore(dir)
	a := &App{store: s, dataDir: dir}
	th := s.SaveWorkItem(WorkItem{Title: "Refund limits", Jira: "PAY-301", Status: "doing"})
	s.mu.Lock()
	s.st.Settings.ActiveThread = th.ID
	s.mu.Unlock()

	// the model isn't there yet: the page asks, then downloads it; a wrong file is refused
	model := []byte("pretend model")
	sum := sha256.Sum256(model)
	served := model
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { w.Write(served) }))
	defer srv.Close()
	oldModels := speechModels["base.en"]
	defer func() { speechModels["base.en"] = oldModels }()
	speechModels["base.en"] = speechModelInfo{srv.URL + "/m.bin", hex.EncodeToString(sum[:]), "English, quick", int64(len(model)), true}
	if a.speechIsReady() {
		t.Fatal("ready without a model")
	}
	served = []byte("something else")
	a.runSpeechSetup("base.en")
	if fileExists(modelPath("base.en")) || !strings.Contains(speechSetup.Err, "fingerprint") {
		t.Fatalf("a file with another fingerprint was kept: %q", speechSetup.Err)
	}
	served = model
	a.runSpeechSetup("base.en")
	if !a.speechIsReady() {
		t.Fatalf("not ready after the download: %q", speechSetup.Err)
	}

	// no sound files came with it: said at once, the recording is still saved
	_, out := uploadRecording(t, a, "audio/webm", map[string]string{"surface": "audio", "sound": "microphone", "seconds": "15", "transcribe": "1"}, []byte("opus"))
	if out["transcribing"] == true || !strings.Contains(out["transcript_error"].(string), "no sound") || out["id"] == nil {
		t.Fatalf("upload without sound: %v", out)
	}
}

// uploadMeeting sends a recording with you.wav and others.wav, as the page does.
func uploadMeeting(t *testing.T, a *App) map[string]any {
	t.Helper()
	var b bytes.Buffer
	mw := multipart.NewWriter(&b)
	for k, v := range map[string]string{"surface": "audio", "sound": "microphone + computer sound", "seconds": "15", "transcribe": "1"} {
		mw.WriteField(k, v)
	}
	for name, typ := range map[string]string{"file": "audio/webm", "you": "audio/wav", "others": "audio/wav"} {
		p, _ := mw.CreateFormFile(name, name)
		_ = typ
		p.Write([]byte("RIFF....WAVE"))
	}
	mw.Close()
	req := httptest.NewRequest("POST", "/api/recording", &b)
	req.Header.Set("Content-Type", mw.FormDataContentType())
	rw := httptest.NewRecorder()
	a.handleRecording(rw, req)
	var res map[string]any
	_ = json.Unmarshal(rw.Body.Bytes(), &res)
	return res
}

func TestRecordingTranscriptPosted(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("the pretend engine is a shell script")
	}
	home := t.TempDir()
	oldHome, oldEng := speechHome, speechEngineOverride
	defer func() { speechHome, speechEngineOverride = oldHome, oldEng }()
	speechHome = func() string { return home }
	speechEngineOverride = filepath.Join(home, "whisper-cli")
	os.WriteFile(speechEngineOverride, []byte(fakeWhisper), 0o755)
	os.MkdirAll(filepath.Join(home, "models"), 0o755)
	os.WriteFile(modelPath("base.en"), []byte("m"), 0o644)

	dir := t.TempDir()
	s, _ := OpenStore(dir)
	a := &App{store: s, dataDir: dir}
	th := s.SaveWorkItem(WorkItem{Title: "Refund limits", Jira: "PAY-301", Status: "doing"})
	s.mu.Lock()
	s.st.Settings.ActiveThread = th.ID
	s.mu.Unlock()
	speechJobs.Lock()
	before := speechJobs.n
	speechJobs.Unlock()

	out := uploadMeeting(t, a)
	if out["transcribing"] != true || !strings.HasPrefix(out["name"].(string), "sound-recording-PAY-301-") {
		t.Fatalf("upload: %v", out)
	}
	w, _ := s.GetWorkItem(th.ID)
	if last := w.Posts[len(w.Posts)-1]; last.Parent != w.Posts[len(w.Posts)-2].ID || !strings.Contains(last.HTML, "Writing the transcript") {
		t.Fatalf("no 'writing…' reply under the recording: %+v", last)
	}
	var done speechDone
	for i := 0; i < 200 && done.N <= before; i++ {
		time.Sleep(50 * time.Millisecond)
		speechJobs.Lock()
		if len(speechJobs.done) > 0 {
			done = speechJobs.done[len(speechJobs.done)-1]
		}
		speechJobs.Unlock()
	}
	if done.Error != "" || done.N <= before {
		t.Fatalf("transcript: %+v", done)
	}
	w, _ = s.GetWorkItem(th.ID)
	var rec, txt Attachment
	for _, f := range w.Files {
		if strings.HasSuffix(f.Name, ".webm") {
			rec = f
		}
		if strings.HasSuffix(f.Name, ".txt") {
			txt = f
		}
	}
	// named from what was said: the other ticket and the main words
	if !strings.HasPrefix(rec.Name, "sound-recording-PAY-301-pay-412-refund-limits-merchants-") || strings.TrimSuffix(txt.Name, ".txt") != strings.TrimSuffix(rec.Name, ".webm") {
		t.Fatalf("names: %q %q", rec.Name, txt.Name)
	}
	_, body, _ := s.ReadAttachment(txt.ID)
	want := "[00:01] You: We need to change the refund limits for PAY-412.\n[00:04] Others: Agreed, the refund limits are too low for tier A merchants.\n[00:12] Others: Merchants complained.\n"
	if !strings.HasSuffix(string(body), want) || !strings.Contains(string(body), "Transcript — Refund limits") || strings.Contains(string(body), "BLANK") {
		t.Fatalf("transcript:\n%s", body)
	}
	var recPost, reply *Post
	for _, p := range w.Posts {
		if strings.Contains(p.HTML, rec.ID) && strings.Contains(p.HTML, "<audio") {
			recPost = p
		}
		if strings.Contains(p.HTML, txt.ID) {
			reply = p
		}
	}
	if recPost == nil || !strings.Contains(recPost.HTML, ">"+rec.Name+"<") {
		t.Fatalf("the recording's post keeps the old name")
	}
	if reply == nil || reply.Parent != recPost.ID || !strings.Contains(reply.HTML, "Transcript:") || !strings.Contains(reply.HTML, "You: We need") {
		t.Fatalf("transcript reply: %+v", reply)
	}
	if entries, _ := os.ReadDir(filepath.Join(dir, "speech-jobs")); len(entries) != 0 {
		t.Fatal("the meeting's sound files were kept after the transcript")
	}
}

func TestSpeechEngineUnpack(t *testing.T) {
	home := t.TempDir()
	old := speechHome
	defer func() { speechHome = old }()
	speechHome = func() string { return home }
	zp := filepath.Join(home, "e.zip")
	f, _ := os.Create(zp)
	zw := zip.NewWriter(f)
	for _, n := range []string{"Release/whisper-cli.exe", "Release/whisper.dll", "Release/ggml-cpu-x64.dll", "Release/wchess.exe", "../evil.dll"} {
		w, _ := zw.Create(n)
		w.Write([]byte("x"))
	}
	zw.Close()
	f.Close()
	if err := installEngine(zp); err != nil {
		t.Fatal(err)
	}
	got, _ := os.ReadDir(filepath.Join(home, "engine"))
	var names []string
	for _, e := range got {
		names = append(names, e.Name())
	}
	if strings.Join(names, ",") != "evil.dll,ggml-cpu-x64.dll,whisper-cli.exe,whisper.dll" || fileExists(filepath.Join(filepath.Dir(home), "evil.dll")) {
		t.Fatalf("unpacked: %v", names) // only the program and libraries, and only inside the engine folder
	}
}
