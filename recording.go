package main

// Recordings: the page records the screen, one window or sound only (a Teams
// meeting), with the microphone and/or the computer's sound (getDisplayMedia,
// getUserMedia, MediaRecorder) and sends the file here when you press Stop.
// It is saved with a name that says what and when, and posted to the active
// thread, the same thread copied screenshots go to.

import (
	"errors"
	"fmt"
	"html"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"
	"unicode"
)

// Recordings are much bigger than screenshots: about 11 MB a minute with the
// picture, so this is roughly half an hour (sound only: many hours).
const maxRecording = 300 << 20

// recording: what the page recorded.
type recording struct {
	Surface string // monitor, window, browser (a tab) or audio (sound only)
	Label   string // the window's title, from the browser
	Sound   string // "microphone + computer sound", "" = none
	Seconds int
	Ext     string // mp4, webm, m4a
}

func (rc recording) audioOnly() bool { return rc.Surface == "audio" }

func (rc recording) mime() string {
	kind := "video/"
	if rc.audioOnly() {
		kind = "audio/"
	}
	if rc.Ext == "webm" {
		return kind + "webm"
	}
	return kind + "mp4"
}

// what: the part of the file name that says what was recorded.
func (rc recording) what() string {
	switch rc.Surface {
	case "monitor":
		return "screen"
	case "browser":
		return "tab"
	case "audio":
		return ""
	}
	l := rc.Label // a window: Chromium's track label is its title; "window:123:0" or a code says nothing
	if !readableTitle(l) {
		return "window"
	}
	// "Report.xlsx - Excel": the program's name comes last in most titles
	if i := strings.LastIndexAny(l, "-–—|"); i > 0 && len(strings.TrimSpace(l[i+1:])) > 1 {
		return strings.TrimSpace(l[i+1:])
	}
	return l
}

// readableTitle: a window title a person would recognise, not "window:123:0"
// or a code like "DV4MsJujEEhePq6z5AzyFcj-hu-6ic".
func readableTitle(l string) bool {
	if l == "" || strings.HasPrefix(l, "window:") || strings.HasPrefix(l, "screen:") {
		return false
	}
	// a long word with digits and no spaces is a code, not a title (window titles have spaces)
	return !(len(l) > 12 && !strings.ContainsAny(l, " \t") && strings.ContainsAny(l, "0123456789"))
}

// title: how the post describes it.
func (rc recording) title() string {
	var what string
	switch rc.Surface {
	case "audio":
		return "🎙 Sound recording (" + orDefault(rc.Sound, "sound") + ")"
	case "monitor":
		what = "entire screen"
	case "browser":
		what = "a browser tab"
	default:
		what = rc.Label
		if !readableTitle(what) {
			what = "a window"
		}
	}
	if rc.Sound != "" {
		what += ", with " + rc.Sound
	}
	return "🎬 Screen recording (" + what + ")"
}

// name: recording-<Jira key>-<what>-<date and time>.<ext>, e.g.
// recording-PAY-301-filezilla-2026-11-28-14-05-33.mp4; sound only:
// sound-recording-PAY-301-2026-11-28-14-05-33.webm.
func (rc recording) name(w *WorkItem, now time.Time) string {
	parts := []string{"recording"}
	if rc.audioOnly() {
		parts[0] = "sound-recording"
	}
	if w != nil && w.Jira != "" {
		parts = append(parts, w.Jira)
	}
	if s := nameSlug(rc.what()); s != "" {
		parts = append(parts, s)
	}
	parts = append(parts, now.Format("2006-01-02-15-04-05"))
	return strings.Join(parts, "-") + "." + rc.Ext
}

// nameSlug: a window title as a short file-name part ("Inbox – Outlook" → "inbox-outlook").
func nameSlug(s string) string { return slugUpTo(s, 30) }

// slugUpTo: s as a file-name part of at most about n letters, whole words.
func slugUpTo(s string, n int) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToLower(s) {
		if r < 128 && (unicode.IsLetter(r) || unicode.IsDigit(r)) {
			b.WriteRune(r)
			dash = false
		} else if b.Len() > 0 && !dash {
			b.WriteByte('-')
			dash = true
		}
		if b.Len() >= n {
			break
		}
	}
	out := strings.Trim(b.String(), "-")
	if len(out) >= n { // cut at the last whole word
		if i := strings.LastIndexByte(out, '-'); i > 0 {
			out = out[:i]
		}
	}
	return out
}

func fmtClock(sec int) string {
	if sec >= 3600 {
		return fmt.Sprintf("%d:%02d:%02d", sec/3600, sec/60%60, sec%60)
	}
	return fmt.Sprintf("%d:%02d", sec/60, sec%60)
}

func fmtSize(n int64) string {
	switch {
	case n < 1<<10:
		return fmt.Sprintf("%d B", n)
	case n < 1<<20:
		return fmt.Sprintf("%.1f KB", float64(n)/(1<<10))
	}
	return fmt.Sprintf("%.1f MB", float64(n)/(1<<20))
}

// AddRecording names a saved recording and posts it to the active thread (or,
// with captures turned off, the thread open in the page, else General).
func (s *Store) AddRecording(at Attachment, rc recording, open string) (*WorkItem, Attachment, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	now := time.Now()
	w := s.captureTarget("", now)
	if w == nil && open != "" {
		if o := s.workItem(open); o != nil && !o.Archived {
			w = o
		}
	}
	if w == nil {
		w = s.generalThread(now)
	}
	if w == nil {
		return nil, at, errors.New("no thread to add the recording to")
	}
	at.Name = rc.name(w, now)
	src := "/api/props/files/" + at.ID
	info := fmtSize(at.Size)
	if rc.Seconds > 0 {
		info = fmtClock(rc.Seconds) + " · " + info
	}
	player := "video"
	if rc.audioOnly() {
		player = "audio"
	}
	w.Files = append(w.Files, at)
	w.Posts = append(w.Posts, &Post{ID: randomHex(8), At: now, Kind: "note", From: "Recording",
		HTML: fmt.Sprintf(`<p>%s: <a href="%s?download=1">%s</a> (%s)</p><p><%s src="%s"></%s></p>`,
			html.EscapeString(rc.title()), src, html.EscapeString(at.Name), info, player, src, player)})
	w.Updated = now
	s.changed()
	c := *w
	return &c, at, nil
}

// handleRecording: POST /api/recording, multipart with the file ("file") and
// what was recorded (surface, label, sound), how long (seconds) and the thread
// open in the page (thread). The file goes to disk, not memory.
func (a *App) handleRecording(w http.ResponseWriter, r *http.Request) {
	tooBig := errors.New("the recording is larger than 300 MB")
	r.Body = http.MaxBytesReader(w, r.Body, maxRecording+2*maxSpeechWAV+1<<20) // the video, and the sound for the transcript
	if err := r.ParseMultipartForm(1 << 20); err != nil {                      // fields in memory, the file in a temp file
		var mb *http.MaxBytesError
		if errors.As(err, &mb) {
			err = tooBig
		}
		writeErr(w, 400, err)
		return
	}
	defer r.MultipartForm.RemoveAll()
	f, hdr, err := r.FormFile("file")
	if err != nil {
		writeErr(w, 400, errors.New("no recording was sent"))
		return
	}
	defer f.Close()
	if hdr.Size > maxRecording {
		writeErr(w, 400, tooBig)
		return
	}
	rc := recording{Surface: r.FormValue("surface"), Label: strings.TrimSpace(r.FormValue("label")), Sound: r.FormValue("sound")}
	rc.Seconds, _ = strconv.Atoi(r.FormValue("seconds"))
	switch {
	case !strings.Contains(hdr.Header.Get("Content-Type"), "mp4"):
		rc.Ext = "webm"
	case rc.audioOnly():
		rc.Ext = "m4a"
	default:
		rc.Ext = "mp4"
	}
	if rc.Sound != "" && rc.Sound != "microphone" && rc.Sound != "computer sound" && rc.Sound != "microphone + computer sound" {
		rc.Sound = "sound"
	}

	at := Attachment{ID: randomHex(10), Name: "recording." + rc.Ext, Mime: rc.mime(), Added: time.Now()}
	if err := os.MkdirAll(a.store.attachDir(), 0o700); err != nil {
		writeErr(w, 500, err)
		return
	}
	path := filepath.Join(a.store.attachDir(), at.ID)
	out, err := os.OpenFile(path, os.O_CREATE|os.O_EXCL|os.O_WRONLY, 0o600)
	if err != nil {
		writeErr(w, 500, err)
		return
	}
	at.Size, err = io.Copy(out, f)
	if cerr := out.Close(); err == nil {
		err = cerr
	}
	if err == nil && at.Size == 0 {
		err = errors.New("the recording is empty")
	}
	if err != nil {
		_ = os.Remove(path)
		writeErr(w, 400, err)
		return
	}
	t, at, err := a.store.AddRecording(at, rc, r.FormValue("thread"))
	if err != nil {
		_ = os.Remove(path)
		writeErr(w, 400, err)
		return
	}
	res := map[string]any{"name": at.Name, "id": at.ID, "size": at.Size, "thread": t.ID, "title": t.Title}
	if r.FormValue("transcribe") == "1" && len(t.Posts) > 0 {
		if err := a.startTranscript(r, t, at, rc); err != nil {
			res["transcript_error"] = err.Error()
		} else {
			res["transcribing"] = true
		}
	}
	writeJSON(w, res)
}

// The sound for a transcript: 16 kHz mono 16-bit WAV, about 115 MB an hour.
const maxSpeechWAV = 250 << 20

// startTranscript keeps the meeting's sound (you.wav / others.wav) until the
// transcript is written, and posts "writing…" under the recording.
func (a *App) startTranscript(r *http.Request, t *WorkItem, at Attachment, rc recording) error {
	dir := filepath.Join(a.dataDir, "speech-jobs", randomHex(8))
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	n := 0
	for _, k := range []string{"you", "others"} {
		f, hdr, err := r.FormFile(k)
		if err != nil {
			continue
		}
		if hdr.Size > maxSpeechWAV {
			f.Close()
			continue
		}
		out, err := os.Create(filepath.Join(dir, k+".wav"))
		if err == nil {
			_, err = io.Copy(out, f)
			if cerr := out.Close(); err == nil {
				err = cerr
			}
		}
		f.Close()
		if err != nil {
			_ = os.RemoveAll(dir)
			return err
		}
		n++
	}
	if n == 0 {
		_ = os.RemoveAll(dir)
		return errors.New("no sound came with the recording")
	}
	rec := t.Posts[len(t.Posts)-1].ID
	reply, err := a.store.AddPost(t.ID, Post{Kind: "note", Parent: rec, From: "Transcript",
		HTML: "<p>📝 Writing the transcript on this PC… (a few minutes; nothing is sent anywhere)</p>"})
	if err != nil {
		_ = os.RemoveAll(dir)
		return err
	}
	a.queueTranscript(speechJob{Thread: t.ID, Post: rec, Reply: reply.ID, File: at.ID, Dir: dir, Seconds: rc.Seconds, At: time.Now()})
	return nil
}

// serveVideo plays a video or sound file straight from disk, with ranges so
// the player can jump to any point (a recording can be hundreds of MB: not read
// into memory for every jump). Other files: false, served as before.
func (a *App) serveVideo(w http.ResponseWriter, r *http.Request) bool {
	at, ok := a.store.AttachmentInfo(r.PathValue("aid"))
	if !ok || !strings.HasPrefix(at.Mime, "video/") && !strings.HasPrefix(at.Mime, "audio/") {
		return false
	}
	f, err := os.Open(filepath.Join(a.store.attachDir(), at.ID))
	if err != nil {
		return false
	}
	defer f.Close()
	head := make([]byte, len(fileMagic))
	if n, _ := io.ReadFull(f, head); string(head[:n]) == fileMagic { // an old encrypted file
		return false
	}
	disp := "inline"
	if r.URL.Query().Get("download") != "" {
		disp = "attachment"
	}
	w.Header().Set("Content-Type", at.Mime)
	w.Header().Set("Content-Disposition", fmt.Sprintf("%s; filename=%q", disp, at.Name))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	http.ServeContent(w, r, "", at.Added, f)
	return true
}

// AttachmentInfo: a stored file's details, without reading it.
func (s *Store) AttachmentInfo(id string) (Attachment, bool) {
	s.mu.RLock()
	defer s.mu.RUnlock()
	if n, i := s.findAttachment(id); n != nil {
		return n.Files[i], true
	}
	if wa := s.workAttachment(id); wa != nil {
		return *wa, true
	}
	return Attachment{}, false
}
