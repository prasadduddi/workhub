package main

// Transcripts of recordings, written on this PC: whisper.cpp (open source)
// turns the sound into text, nothing is sent anywhere. The page records the
// microphone ("You") and the computer's sound ("Others", the meeting) apart, as
// plain 16 kHz WAV, so the transcript says who spoke. The engine (Windows) and
// a model are downloaded once, after the page asked, and checked against the
// fingerprints below before they are used. When the transcript is ready the
// recording is renamed with the meeting's topic and the transcript (.txt) is
// posted under it with the same name.

import (
	"archive/zip"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"log"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/anthropics/anthropic-sdk-go/v2"
	"github.com/anthropics/anthropic-sdk-go/v2/option"
)

// The engine for Windows: whisper.cpp's own release build, this exact file.
var speechEngine = struct{ URL, SHA256 string }{
	"https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip",
	"ecca07b277d943e9b9f4712856a144b857271a6b333104e511e1988e80db582b",
}

type speechModelInfo struct {
	URL, SHA256, Label string
	Size               int64
	English            bool
}

// The models (from whisper.cpp's page on Hugging Face), these exact files.
var speechModels = map[string]speechModelInfo{
	"base.en": {"https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin",
		"a03779c86df3323075f5e796cb2ce5029f00ec8869eee3fdfb897afe36c6d002", "English, quick", 147964211, true},
	"small.en": {"https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-small.en.bin",
		"c6138d6d58ecc8322097e0f987c32f1be8bb0a18532a3f88f734d1bbf9c41e5d", "English, better (slower)", 487614201, true},
	"base": {"https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.bin",
		"60ed5bc3dd14eea856493d334349b405782ddcaf0028d4b5df4088345fba2efe", "Any language", 147951465, false},
}

const defaultSpeechModel = "base.en"

// speechHome: shared by every workspace (the engine and models are big).
var speechHome = func() string { return filepath.Join(filepath.Dir(defaultDataDir()), "speech") }

// speechEngineOverride: tests use a pretend engine.
var speechEngineOverride = ""

// enginePath: the whisper.cpp program, "" if it isn't there.
func enginePath() string {
	if speechEngineOverride != "" {
		return speechEngineOverride
	}
	if runtime.GOOS == "windows" {
		p := filepath.Join(speechHome(), "engine", "whisper-cli.exe")
		if fileExists(p) {
			return p
		}
		return ""
	}
	if p, err := exec.LookPath("whisper-cli"); err == nil {
		return p
	}
	for _, p := range []string{"/opt/homebrew/bin/whisper-cli", "/usr/local/bin/whisper-cli"} {
		if fileExists(p) {
			return p
		}
	}
	return ""
}

func (a *App) speechModel() string {
	m := a.store.Settings().SpeechModel
	if _, ok := speechModels[m]; !ok {
		m = defaultSpeechModel
	}
	return m
}

func modelPath(m string) string { return filepath.Join(speechHome(), "models", "ggml-"+m+".bin") }

// ---- the one-time download ----

var speechSetup = struct {
	sync.Mutex
	Busy  bool   `json:"busy"`
	Stage string `json:"stage"` // what is being downloaded
	Done  int64  `json:"done"`
	Total int64  `json:"total"`
	Err   string `json:"error,omitempty"`
}{}

var speechReady = sync.NewCond(&sync.Mutex{}) // jobs wait here while the download runs

type speechProgress struct{ n *int64 }

func (p speechProgress) Write(b []byte) (int, error) {
	speechSetup.Lock()
	*p.n += int64(len(b))
	speechSetup.Unlock()
	return len(b), nil
}

// fetchChecked downloads url to path, refusing it unless its SHA-256 is want.
func fetchChecked(url, want, path, stage string) error {
	speechSetup.Lock()
	speechSetup.Stage, speechSetup.Done, speechSetup.Total = stage, 0, 0
	speechSetup.Unlock()
	req, _ := http.NewRequest("GET", url, nil)
	req.Header.Set("User-Agent", "QuietSignal/"+version)
	resp, err := (&http.Client{Timeout: 60 * time.Minute, Transport: updClient.Transport}).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	if resp.StatusCode != 200 {
		return fmt.Errorf("the download answered %s", resp.Status)
	}
	speechSetup.Lock()
	speechSetup.Total = resp.ContentLength
	speechSetup.Unlock()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	tmp := path + ".part"
	f, err := os.Create(tmp)
	if err != nil {
		return err
	}
	h := sha256.New()
	_, err = io.Copy(io.MultiWriter(f, h, speechProgress{&speechSetup.Done}), resp.Body)
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err == nil && hex.EncodeToString(h.Sum(nil)) != want {
		err = errors.New("the downloaded file isn't the expected one (its fingerprint differs) — not used")
	}
	if err != nil {
		_ = os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

// installEngine unpacks whisper-cli.exe and the libraries it needs.
func installEngine(zipPath string) error {
	zr, err := zip.OpenReader(zipPath)
	if err != nil {
		return err
	}
	defer zr.Close()
	dir := filepath.Join(speechHome(), "engine")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	for _, f := range zr.File {
		name := filepath.Base(f.Name)
		if name != "whisper-cli.exe" && !strings.HasSuffix(strings.ToLower(name), ".dll") {
			continue
		}
		rc, err := f.Open()
		if err != nil {
			return err
		}
		out, err := os.Create(filepath.Join(dir, name))
		if err == nil {
			_, err = io.Copy(out, rc)
			if cerr := out.Close(); err == nil {
				err = cerr
			}
		}
		rc.Close()
		if err != nil {
			return err
		}
	}
	if !fileExists(filepath.Join(dir, "whisper-cli.exe")) {
		return errors.New("the speech engine wasn't in the download")
	}
	return nil
}

func (a *App) runSpeechSetup(model string) {
	err := func() error {
		if enginePath() == "" {
			if runtime.GOOS != "windows" {
				return errors.New("install whisper.cpp first (in Terminal: brew install whisper-cpp)")
			}
			zp := filepath.Join(speechHome(), "engine.zip")
			if err := fetchChecked(speechEngine.URL, speechEngine.SHA256, zp, "the speech engine"); err != nil {
				return err
			}
			err := installEngine(zp)
			_ = os.Remove(zp)
			if err != nil {
				return err
			}
		}
		if !fileExists(modelPath(model)) {
			mi := speechModels[model]
			if err := fetchChecked(mi.URL, mi.SHA256, modelPath(model), "the speech model"); err != nil {
				return err
			}
		}
		return nil
	}()
	speechSetup.Lock()
	speechSetup.Busy, speechSetup.Stage = false, ""
	speechSetup.Err = ""
	if err != nil {
		speechSetup.Err = err.Error()
		log.Println("speech setup:", err)
	}
	speechSetup.Unlock()
	speechReady.Broadcast()
}

// ---- status and setup (routes) ----

func (a *App) speechIsReady() bool {
	return enginePath() != "" && fileExists(modelPath(a.speechModel()))
}

func (a *App) handleSpeech(w http.ResponseWriter, r *http.Request) {
	m := a.speechModel()
	speechSetup.Lock()
	setup := map[string]any{"busy": speechSetup.Busy, "stage": speechSetup.Stage, "done": speechSetup.Done, "total": speechSetup.Total, "error": speechSetup.Err}
	speechSetup.Unlock()
	var models []map[string]any
	for k, v := range speechModels {
		models = append(models, map[string]any{"id": k, "label": v.Label, "size": v.Size, "have": fileExists(modelPath(k))})
	}
	sort.Slice(models, func(i, j int) bool { return models[i]["size"].(int64) < models[j]["size"].(int64) })
	engineSize := int64(0)
	if enginePath() == "" && runtime.GOOS == "windows" {
		engineSize = 9168428
	}
	speechJobs.Lock()
	pending, done := speechJobs.pending, append([]speechDone(nil), speechJobs.done...)
	speechJobs.Unlock()
	writeJSON(w, map[string]any{"ready": a.speechIsReady(), "engine": enginePath() != "", "can_download_engine": runtime.GOOS == "windows",
		"model": m, "models": models, "engine_size": engineSize, "setup": setup, "pending": pending, "done": done})
}

func (a *App) handleSpeechSetup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Model string `json:"model"`
	}
	_ = readJSON(r, &in)
	if in.Model != "" {
		if _, ok := speechModels[in.Model]; !ok {
			writeErr(w, 400, errors.New("unknown speech model"))
			return
		}
		st := a.store.Settings()
		st.SpeechModel = in.Model
		a.store.SetSettings(st)
	}
	if enginePath() == "" && runtime.GOOS != "windows" {
		writeErr(w, 400, errors.New("install whisper.cpp first (in Terminal: brew install whisper-cpp), then try again"))
		return
	}
	speechSetup.Lock()
	busy := speechSetup.Busy
	if !busy {
		speechSetup.Busy, speechSetup.Err = true, ""
	}
	speechSetup.Unlock()
	if !busy {
		go a.runSpeechSetup(a.speechModel())
	}
	writeJSON(w, map[string]bool{"ok": true})
}

// ---- transcribing ----

type speechJob struct {
	Thread, Post, Reply, File string // the thread, the recording's post, the "writing…" reply, the recording file
	Dir                       string // you.wav / others.wav
	Seconds                   int
	At                        time.Time
}

type speechDone struct {
	Thread string `json:"thread"`
	Title  string `json:"title"`
	Name   string `json:"name"`
	Error  string `json:"error,omitempty"`
	N      int    `json:"n"`
}

var speechJobs = struct {
	sync.Mutex
	queue   chan speechJob
	pending int
	done    []speechDone
	n       int
	once    sync.Once
}{queue: make(chan speechJob, 50)}

func (a *App) queueTranscript(j speechJob) {
	speechJobs.once.Do(func() { go a.speechWorker() })
	speechJobs.Lock()
	speechJobs.pending++
	speechJobs.Unlock()
	speechJobs.queue <- j
}

func (a *App) speechWorker() {
	for j := range speechJobs.queue {
		d := a.transcribeJob(j)
		_ = os.RemoveAll(j.Dir)
		speechJobs.Lock()
		speechJobs.pending--
		speechJobs.n++
		d.N = speechJobs.n
		speechJobs.done = append(speechJobs.done, d)
		if len(speechJobs.done) > 20 {
			speechJobs.done = speechJobs.done[len(speechJobs.done)-20:]
		}
		speechJobs.Unlock()
	}
}

type segment struct {
	From int // ms
	Who  string
	Text string
}

// runWhisper transcribes one WAV file into timed segments.
func (a *App) runWhisper(wav, who string) ([]segment, error) {
	m := a.speechModel()
	lang := "en"
	if !speechModels[m].English {
		lang = "auto"
	}
	base := strings.TrimSuffix(wav, ".wav")
	threads := max(1, min(8, runtime.NumCPU()-1))
	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Hour)
	defer cancel()
	cmd := exec.CommandContext(ctx, enginePath(), "-m", modelPath(m), "-f", wav, "-l", lang, "-t", fmt.Sprint(threads), "-oj", "-of", base, "-np")
	hideConsole(cmd)
	if out, err := cmd.CombinedOutput(); err != nil {
		return nil, fmt.Errorf("the speech engine stopped: %v %s", err, strings.TrimSpace(string(out[max(0, len(out)-300):])))
	}
	b, err := os.ReadFile(base + ".json")
	if err != nil {
		return nil, err
	}
	var res struct {
		Transcription []struct {
			Offsets struct{ From int } `json:"offsets"`
			Text    string             `json:"text"`
		} `json:"transcription"`
	}
	if err := json.Unmarshal(b, &res); err != nil {
		return nil, err
	}
	var out []segment
	for _, t := range res.Transcription {
		txt := strings.TrimSpace(t.Text)
		if txt == "" || reNoSpeech.MatchString(txt) {
			continue
		}
		out = append(out, segment{t.Offsets.From, who, txt})
	}
	return out, nil
}

// whisper's marks for silence and noise, e.g. [BLANK_AUDIO], (music)
var reNoSpeech = regexp.MustCompile(`^[\[(][^\])]*[\])]$`)

func clock(ms int) string {
	s := ms / 1000
	if s >= 3600 {
		return fmt.Sprintf("%d:%02d:%02d", s/3600, s/60%60, s%60)
	}
	return fmt.Sprintf("%02d:%02d", s/60, s%60)
}

// transcriptText: the segments in time order, "[01:23] You: …".
func transcriptText(segs []segment, labelled bool) string {
	sort.SliceStable(segs, func(i, j int) bool { return segs[i].From < segs[j].From })
	var b strings.Builder
	for _, s := range segs {
		b.WriteString("[" + clock(s.From) + "] ")
		if labelled {
			b.WriteString(s.Who + ": ")
		}
		b.WriteString(s.Text + "\n")
	}
	return b.String()
}

func (a *App) transcribeJob(j speechJob) speechDone {
	fail := func(err error) speechDone {
		h := "<p>📝 The transcript couldn’t be written: " + html.EscapeString(err.Error()) + "</p>"
		_ = a.store.EditPost(j.Thread, j.Reply, &h, nil)
		return speechDone{Thread: j.Thread, Error: err.Error()}
	}
	// wait for the one-time download, if it is running
	speechReady.L.Lock()
	for {
		speechSetup.Lock()
		busy := speechSetup.Busy
		speechSetup.Unlock()
		if !busy {
			break
		}
		speechReady.Wait()
	}
	speechReady.L.Unlock()
	if !a.speechIsReady() {
		speechSetup.Lock()
		msg := orDefault(speechSetup.Err, "the speech engine isn't set up")
		speechSetup.Unlock()
		return fail(errors.New(msg))
	}
	var segs []segment
	tracks := 0
	for _, t := range []struct{ file, who string }{{"you.wav", "You"}, {"others.wav", "Others"}} {
		p := filepath.Join(j.Dir, t.file)
		if !fileExists(p) {
			continue
		}
		tracks++
		s, err := a.runWhisper(p, t.who)
		if err != nil {
			return fail(err)
		}
		segs = append(segs, s...)
	}
	body := transcriptText(segs, tracks > 1)
	if strings.TrimSpace(body) == "" {
		return fail(errors.New("no speech was heard in the recording"))
	}

	w, ok := a.store.GetWorkItem(j.Thread)
	if !ok {
		return speechDone{Thread: j.Thread, Error: "the thread was deleted"}
	}
	var recName string
	for _, f := range w.Files {
		if f.ID == j.File {
			recName = f.Name
		}
	}
	topic := a.claudeTopic(body)
	if topic == "" {
		topic = localTopic(body, w.Jira)
	}
	newName := withTopic(recName, topic, w.Jira)
	if newName != recName {
		a.store.renameThreadFile(j.Thread, j.File, recName, newName)
	}
	txtName := strings.TrimSuffix(newName, filepath.Ext(newName)) + ".txt"
	head := fmt.Sprintf("Transcript — %s\nRecorded %s, %s long. Written on this PC by whisper.cpp (%s); it can contain mistakes.\n\n",
		w.Title, j.At.Format("2 Jan 2006 15:04"), fmtClock(j.Seconds), speechModels[a.speechModel()].Label)
	at, err := a.store.storeAttachment(txtName, []byte(head+body))
	if err == nil {
		err = a.store.AddWorkFile(j.Thread, at)
	}
	if err != nil {
		return fail(err)
	}
	lines := strings.Split(strings.TrimSpace(body), "\n")
	preview := lines[:min(6, len(lines))]
	h := fmt.Sprintf(`<p>📝 Transcript: <a href="/api/props/files/%s?download=1">%s</a> (%d lines)</p><blockquote>%s%s</blockquote>`,
		at.ID, html.EscapeString(txtName), len(lines), html.EscapeString(strings.Join(preview, "\n")), map[bool]string{true: "\n…", false: ""}[len(lines) > 6])
	h = strings.ReplaceAll(h, "\n", "<br>")
	_ = a.store.EditPost(j.Thread, j.Reply, &h, nil)
	a.notify("transcript", "📝 Transcript ready", txtName, "tasks", j.Thread)
	return speechDone{Thread: j.Thread, Title: w.Title, Name: txtName}
}

// renameThreadFile gives a thread's file a new name, in its posts too.
func (s *Store) renameThreadFile(threadID, fileID, oldName, newName string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	w := s.workItem(threadID)
	if w == nil {
		return
	}
	for i := range w.Files {
		if w.Files[i].ID == fileID {
			w.Files[i].Name = newName
		}
	}
	oldH, newH := ">"+html.EscapeString(oldName)+"<", ">"+html.EscapeString(newName)+"<"
	for _, p := range w.Posts {
		if strings.Contains(p.HTML, fileID) {
			p.HTML = strings.ReplaceAll(p.HTML, oldH, newH)
		}
	}
	s.changed()
}

// ---- the meeting's topic, for the names ----

var reStamp6 = regexp.MustCompile(`-\d{4}-\d{2}-\d{2}-\d{2}-\d{2}-\d{2}\.\w+$`)

// withTopic puts the topic before the date and time:
// sound-recording-PAY-301-2026-…webm → sound-recording-PAY-301-refund-limits-2026-…webm
func withTopic(name, topic, jira string) string {
	topic = slugUpTo(topic, 50)
	if jira != "" {
		topic = strings.Trim(strings.ReplaceAll("-"+topic+"-", "-"+strings.ToLower(jira)+"-", "-"), "-")
	}
	loc := reStamp6.FindStringIndex(name)
	if topic == "" || loc == nil {
		return name
	}
	return name[:loc[0]] + "-" + topic + name[loc[0]:]
}

var reJiraWord = regexp.MustCompile(`\b[A-Z][A-Z0-9]+-\d+\b`)

var stopWords = map[string]bool{}

func init() {
	for _, w := range strings.Fields(`about above after again against all also although always among another anybody anyone anything anyway are aren around
because been before being below between both but can cannot could couldn did didn does doesn doing done don down during each either else enough even ever every
everybody everyone everything few for from further gets getting give given goes going gone gonna good got gotta had hadn has hasn have haven having hello here hers
herself him himself his how however into isn its itself just keep kind know knew known last later least less let like likely look looking lot lots made make makes
making many maybe mean means might mine more most much must myself need needs never next nobody none nor not nothing now off okay once one only onto other others
ours ourselves out over own perhaps please pretty probably quite rather really right said same say saying says see seem seems should shouldn show since some
somebody someone something sometimes sort still such sure take talk tell than thank thanks that the their theirs them themselves then there these they thing
things think this those though thought through thus today together too toward under until upon very want wanted wants was wasn way well went were weren what whatever
when where whether which while who whole whom whose why will with within without won would wouldn yeah yes yet you your yours yourself yourselves actually basically
call called come comes coming could yeah alright anyway gonna wanna kinda guys bit back again also just already first second minute minutes hour time times day days
week people person stuff part point able little big great fine sounds sound feel hear heard work working worked question questions answer`) {
		stopWords[w] = true
	}
}

// localTopic: the Jira keys said in the meeting, else its three most used words.
func localTopic(text, ownJira string) string {
	var keys []string
	for _, k := range reJiraWord.FindAllString(text, -1) {
		if k != ownJira && !containsStr(keys, k) && len(keys) < 2 {
			keys = append(keys, k)
		}
	}
	count := map[string]int{}
	first := map[string]int{}
	for i, w := range strings.FieldsFunc(strings.ToLower(reStampLine.ReplaceAllString(text, "")), func(r rune) bool { return !(r >= 'a' && r <= 'z') }) {
		if len(w) < 4 || stopWords[w] {
			continue
		}
		if _, ok := first[w]; !ok {
			first[w] = i
		}
		count[w]++
	}
	words := make([]string, 0, len(count))
	for w, n := range count {
		if n >= 2 {
			words = append(words, w)
		}
	}
	sort.Slice(words, func(i, j int) bool {
		if count[words[i]] != count[words[j]] {
			return count[words[i]] > count[words[j]]
		}
		return first[words[i]] < first[words[j]]
	})
	words = words[:min(3, len(words))]
	sort.Slice(words, func(i, j int) bool { return first[words[i]] < first[words[j]] }) // in the order they were said
	return strings.Join(append(keys, words...), " ")
}

var reStampLine = regexp.MustCompile(`(?m)^\[[\d:]+\] (You|Others): `)

func containsStr(list []string, s string) bool {
	for _, x := range list {
		if x == s {
			return true
		}
	}
	return false
}

// claudeTopic: a short title written by Claude — only when Ask's AI answers
// are switched on with an API key (the transcript is then sent to Anthropic,
// as Ask's searches are); "" otherwise or if it fails.
func (a *App) claudeTopic(transcript string) string {
	cfg := a.store.AskConfig()
	if !cfg.AI || cfg.Key == "" {
		return ""
	}
	opts := []option.RequestOption{option.WithAPIKey(cfg.Key), option.WithRequestTimeout(60 * time.Second)}
	if askAPIBase != "" {
		opts = append(opts, option.WithBaseURL(askAPIBase))
	}
	client := anthropic.NewClient(opts...)
	ctx, cancel := context.WithTimeout(context.Background(), 90*time.Second)
	defer cancel()
	msg, err := client.Beta.Messages.New(ctx, anthropic.BetaMessageNewParams{
		Model:     anthropic.Model(orDefault(cfg.Model, askDefaultModel)),
		MaxTokens: 2000,
		System: []anthropic.BetaTextBlockParam{{Text: "You name meeting recordings. Reply with only a title of 3 to 6 plain words for what the meeting was about " +
			"(include a ticket key like PAY-301 if one was discussed), no quotes, no punctuation, no date."}},
		Messages:     []anthropic.BetaMessageParam{anthropic.NewBetaUserMessage(anthropic.NewBetaTextBlock("Transcript:\n" + transcript))},
		OutputConfig: anthropic.BetaOutputConfigParam{Effort: anthropic.BetaOutputConfigEffortLow},
		Betas:        []anthropic.AnthropicBeta{anthropic.AnthropicBetaServerSideFallback2026_07_01},
		Fallbacks:    anthropic.BetaFallbacksParamOfDefault(),
	})
	if err != nil {
		log.Println("recording title:", err)
		return ""
	}
	if msg.StopReason == anthropic.BetaStopReasonRefusal {
		return ""
	}
	for _, b := range msg.Content {
		if t, ok := b.AsAny().(anthropic.BetaTextBlock); ok && strings.TrimSpace(t.Text) != "" {
			words := strings.Fields(t.Text)
			return strings.Join(words[:min(6, len(words))], " ")
		}
	}
	return ""
}
