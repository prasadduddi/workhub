'use strict';
// ⏺ Recording: the whole screen, one program's window, or sound only (a Teams
// meeting), each with your microphone and/or the computer's sound if you want.
// The browser's own picker chooses the screen or window (getDisplayMedia);
// MediaRecorder records in the page; on Stop the file goes to the server, which
// names it and posts it to the active thread (where copied screenshots go).
// Nothing leaves this PC.

const Recorder = {
  rec: null, // while recording: { mr, stream, parts, chunks, bytes, started, kind, surface, label, sound }
  MAX: 290 << 20, // the server takes 300 MB: stop just before
  on() { return !!this.rec; },

  // Where it will go: the thread with 📥 Capture here, else General (else the open one).
  target() {
    if (typeof Work === 'undefined') return 'General';
    const id = Work.active(), w = id && Work.list.find(x => x.id === id);
    return w ? w.title : Work.current?.title || 'General';
  },

  // QuietSignal's own box → { kind: 'monitor' | 'window' | 'audio', mic, sys } or null
  ask(kind) {
    const last = (() => { try { return JSON.parse(localStorage.getItem('recLast2') || '{}'); } catch { return {}; } })();
    return new Promise(done => {
      const box = Object.assign(document.createElement('dialog'), { className: 'recask' });
      const kindCard = (v, icon, t, sub) => `<label class="rec-kind"><input type="radio" name="reck" value="${v}"><span class="rk-icon">${icon}</span><b>${t}</b><span class="rk-sub">${sub}</span></label>`;
      const swRow = (key, icon, t, sub) => `<label class="rec-sw"><span class="rs-icon">${icon}</span><span class="rs-text"><b>${t}</b><span>${sub}</span></span><span class="switch"><input type="checkbox" data-snd="${key}"><span></span></span></label>`;
      box.innerHTML = `<div class="rec-head"><span class="rec-dot"></span><div><h3>Record</h3><div class="rec-dest">Saved to <b>${esc(this.target())}</b> when you stop, named with what and when</div></div></div>
        <div class="rec-sec">What to record</div>
        <div class="rec-kinds">
          ${kindCard('monitor', '🖥', 'Entire screen', 'Everything you see')}
          ${kindCard('window', '🪟', 'One window', 'One program, e.g. PuTTY or Outlook')}
          ${kindCard('audio', '🎙', 'Sound only', 'A Teams or Meet call, no picture')}
        </div>
        <div class="rec-sec">Sound</div>
        <div class="rec-list">
          ${swRow('mic', '🎙', 'My microphone', 'Your voice')}
          ${swRow('sys', '🔊', 'Computer sound', 'The others in a call, a video')}
        </div>
        <div class="rec-sec">After recording</div>
        <div class="rec-list">
          ${swRow('txt', '📝', 'Write a transcript', 'Who said what, written on this PC (nothing is sent); the file is named after the topic')}
        </div>
        <div class="rechint"></div>
        <div class="row end rec-foot"><button type="button" data-rec="no">Cancel</button><button type="button" class="rec-start" data-rec="ok"><span class="rec-dot"></span>Start recording</button></div>`;
      document.body.append(box);
      const $b = s => box.querySelector(s), mic = $b('[data-snd=mic]'), sys = $b('[data-snd=sys]'), txt = $b('[data-snd=txt]');
      const k = kind || last.kind || 'monitor';
      $b(`[name=reck][value=${k}]`).checked = true;
      // the microphone and the laptop's sound are always on to start with; only the transcript choice is remembered
      const defaults = k => { mic.checked = true; sys.checked = true; txt.checked = last[k]?.txt ?? k === 'audio'; };
      const hint = () => {
        const k = $b('[name=reck]:checked').value;
        txt.disabled = !mic.checked && !sys.checked; // nothing to write down without sound
        txt.closest('label').classList.toggle('off', txt.disabled);
        $b('.rechint').innerHTML = (k === 'audio'
          ? (sys.checked ? this.othersHelp() : 'Only your microphone is recorded.')
          : 'Next, pick the ' + (k === 'window' ? 'window' : 'screen') + ' in the list that opens, then press Share. ' +
            (sys.checked ? (k === 'window' ? 'The others’ voices don’t come with one window — pick the meeting’s tab or Entire screen. ' : this.othersHelp()) : '')) +
          (mic.checked || sys.checked ? '<div class="rec-warn">Recording a call? Tell the others first.</div>' : '');
      };
      defaults(k); hint();
      box.addEventListener('change', e => { if (e.target.name === 'reck') defaults(e.target.value); hint(); });
      let over = false;
      const finish = v => { if (over) return; over = true; box.close(); box.remove(); done(v); };
      box.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
      box.addEventListener('close', () => finish(null));
      box.addEventListener('click', e => {
        const b = e.target.closest('[data-rec]'); if (!b) return;
        if (b.dataset.rec !== 'ok') return finish(null);
        const v = { kind: $b('[name=reck]:checked').value, mic: mic.checked, sys: sys.checked, txt: txt.checked && !txt.disabled };
        if (v.kind === 'audio' && !v.mic && !v.sys) return toast('Tick the microphone, the computer’s sound or both', true);
        last.kind = v.kind; last[v.kind] = { txt: txt.checked };
        try { localStorage.setItem('recLast2', JSON.stringify(last)); } catch { /* ignore */ }
        finish(v);
      });
      box.showModal();
      $b('[data-rec=ok]').focus();
    });
  },

  mac() { return /^Mac/.test(navigator.platform); },

  // 📝 Transcripts are written on this PC by a speech engine that is downloaded
  // once: ask first. false = record without a transcript.
  async speechReady(kind) {
    let st;
    try { st = await api('GET', '/api/speech'); } catch { return false; }
    if (st.ready || st.setup.busy) return true;
    if (!st.engine && !st.can_download_engine) {
      toast('To write transcripts on a Mac, install the speech engine first — in Terminal: brew install whisper-cpp. Recording without a transcript.', true);
      return false;
    }
    const m = st.models.find(x => x.id === st.model) || st.models[0];
    const mb = n => Math.round(n / 1048576) + ' MB';
    const failed = st.setup?.error ? `⚠ The download didn't work last time: ${st.setup.error}\n\n` : '';
    if (!await askYes(failed + `📝 To write transcripts, QuietSignal downloads a speech engine once (whisper.cpp, open source${st.engine_size ? ', ' + mb(st.engine_size) + ' from GitHub' : ''}) and a speech model (${mb(m.size)} from Hugging Face).\n\nAfter that, transcripts are written on this PC — nothing about your meetings is sent anywhere. Download now? (Your recording starts right away; the transcript is written when the download is done.)`,
      { ok: failed ? 'Try again and record' : 'Download and record', no: 'Record without transcript', danger: false })) {
      // remembered: the box starts unticked from now on, so this isn't asked at every recording (tick it to be asked again)
      try { const l = JSON.parse(localStorage.getItem('recLast2') || '{}'); (l[kind] ||= {}).txt = false; localStorage.setItem('recLast2', JSON.stringify(l)); } catch { /* ignore */ }
      toast('No transcript — 📝 Write a transcript stays off until you tick it');
      return false;
    }
    await api('POST', '/api/speech/setup', { model: m.id }).catch(err => toast(err.message, true));
    return true;
  },

  // Keep each side's sound as 16 kHz samples (what the speech engine reads):
  // tracks { you, others } → { ctx, parts: { you: [Int16Array…], others: […] } }
  keepSound(tracks) {
    const ctx = new AudioContext({ sampleRate: 16000 }), parts = {}, mute = ctx.createGain();
    mute.gain.value = 0; mute.connect(ctx.destination);
    ctx.resume?.();
    for (const [k, t] of Object.entries(tracks)) {
      if (!t) continue;
      parts[k] = [];
      const src = ctx.createMediaStreamSource(new MediaStream([t])), proc = ctx.createScriptProcessor(4096, 1, 1);
      proc.onaudioprocess = e => {
        if (!this.rec || this.rec.pcm?.ctx !== ctx) return;
        const f = e.inputBuffer.getChannelData(0), out = new Int16Array(f.length);
        for (let i = 0; i < f.length; i++) out[i] = Math.max(-1, Math.min(1, f[i])) * 0x7fff;
        parts[k].push(out);
      };
      src.connect(proc); proc.connect(mute);
    }
    return { ctx, parts };
  },

  // after Stop: say when each transcript is ready
  watchTranscripts() {
    if (this.watching) return;
    this.watching = setInterval(async () => {
      let st; try { st = await api('GET', '/api/speech'); } catch { return; }
      for (const d of st.done.filter(x => x.n > (this.seenDone || 0))) {
        this.seenDone = d.n;
        if (d.error) toast('📝 No transcript: ' + d.error, true);
        else toast(`📝 Transcript ready: ${d.name}`, false, () => { show('tasks'); Work.open(d.thread); }, 'Open');
        if (typeof Work !== 'undefined' && Work.current?.id === d.thread) Work.open(d.thread);
      }
      if (!st.pending) { clearInterval(this.watching); this.watching = null; }
    }, 4000);
  },

  // Where the others' voices come from: the meeting's browser tab (Google Meet,
  // Teams on the web) on every PC; the whole computer's sound only on Windows.
  othersHelp() {
    return '<b>To hear the others:</b> meeting in Chrome or Edge (Google Meet, Teams on the web)? Pick the <b>Chrome Tab</b> list, choose the meeting’s tab and keep <b>“Also share tab audio”</b> on. ' +
      (this.mac() ? 'The Teams app on a Mac: join the meeting in the browser instead (teams.microsoft.com) — a Mac doesn’t share the app’s sound.'
        : 'The Teams app: pick <b>Entire screen</b> and switch on <b>“Also share system audio”</b>.');
  },

  type(audioOnly) {
    const list = audioOnly ? ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm']
      : ['video/mp4;codecs=avc1,mp4a.40.2', 'video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp9', 'video/webm'];
    return list.find(t => window.MediaRecorder?.isTypeSupported?.(t)) || '';
  },

  why(err) {
    if (/system/i.test(err.message)) return navigator.platform.startsWith('Mac')
      ? 'The Mac doesn’t allow your browser to record: System Settings → Privacy & Security → Screen Recording (or Microphone) → switch it on for the browser, then restart it.'
      : 'Windows didn’t allow the recording (Settings → Privacy → Microphone).';
    return err.name === 'NotAllowedError' ? '' : 'Couldn’t record: ' + err.message;
  },

  async start(kind, preset) {
    if (this.rec) return this.stop();
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) return toast('This window can’t record. Open QuietSignal in Edge or Chrome and try there.', true);
    const o = preset || await this.ask(kind);
    if (!o) return;
    if (o.txt && !preset) o.txt = await this.speechReady(o.kind);
    const audioOnly = o.kind === 'audio', parts = [];
    const quit = msg => { parts.forEach(s => s.getTracks().forEach(t => t.stop())); if (msg !== '') toast(msg || 'Recording cancelled', !!msg); };
    let screen = null, micS = null;
    if (!audioOnly || o.sys) {
      try {
        screen = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: audioOnly ? 'browser' : o.kind, frameRate: { ideal: 30, max: 30 } }, // sound only: the tabs list first (a meeting's tab)
          audio: o.sys ? { suppressLocalAudioPlayback: false } : false, systemAudio: o.sys ? 'include' : 'exclude',
          selfBrowserSurface: 'exclude', surfaceSwitching: 'include', monitorTypeSurfaces: 'include',
        });
        parts.push(screen);
      } catch (err) { return quit(this.why(err)); }
    }
    if (o.mic) {
      try { micS = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); parts.push(micS); }
      catch (err) { return quit(this.why(err) || 'The microphone wasn’t allowed — recording cancelled'); }
    }
    const vtrack = screen?.getVideoTracks()[0], sysTrack = screen?.getAudioTracks()[0];
    if (o.sys && !sysTrack && !audioOnly) toast(o.kind === 'window' ? 'One window has no sound of its own — recording it with your microphone' : 'The laptop’s sound wasn’t shared (tick “Also share system audio” next time) — recording with your microphone', true);
    if (o.sys && !sysTrack && audioOnly) { // sound only: the others' voices weren't shared — say so now, not after the meeting
      quit('');
      const again = await askYes('⚠ The others in the meeting won’t be heard — their sound wasn’t shared.\n\n' +
        new DOMParser().parseFromString(this.othersHelp(), 'text/html').body.textContent, { ok: 'Try again', no: o.mic ? 'Record only my voice' : 'Cancel', danger: false });
      if (again) return this.start(o.kind, o);
      if (!o.mic) return toast('Recording cancelled');
      return this.start(o.kind, { ...o, sys: false });
    }
    // one sound track: the microphone and the computer's sound mixed together
    const sounds = [sysTrack, micS?.getAudioTracks()[0]].filter(Boolean);
    let audio = sounds[0], ctx = null;
    if (sounds.length > 1) {
      ctx = new AudioContext();
      const out = ctx.createMediaStreamDestination();
      for (const t of sounds) ctx.createMediaStreamSource(new MediaStream([t])).connect(out);
      audio = out.stream.getAudioTracks()[0];
    }
    if (audioOnly && vtrack) vtrack.enabled = false; // the picture isn't kept, but stopping it would end the shared sound
    const stream = new MediaStream([...(audioOnly ? [] : [vtrack]), ...(audio ? [audio] : [])].filter(Boolean));
    const type = this.type(audioOnly);
    let mr;
    try { mr = new MediaRecorder(stream, { ...(type ? { mimeType: type } : {}), videoBitsPerSecond: 1_500_000, audioBitsPerSecond: 96_000 }); }
    catch (err) { ctx?.close(); return quit('Couldn’t record: ' + err.message); }
    const set = vtrack?.getSettings?.() || {};
    const r = this.rec = { mr, stream, parts, ctx, chunks: [], bytes: 0, started: Date.now(), kind: o.kind,
      surface: audioOnly ? 'audio' : set.displaySurface || o.kind, label: audioOnly ? '' : vtrack?.label || '',
      sound: [micS && 'microphone', sysTrack && 'computer sound'].filter(Boolean).join(' + '), discard: false };
    mr.ondataavailable = e => {
      if (!e.data?.size) return;
      r.chunks.push(e.data); r.bytes += e.data.size;
      if (r.bytes > this.MAX && mr.state === 'recording') { toast('The recording reached 300 MB — stopped and saved'); this.stop(); }
    };
    mr.onstop = () => this.finish(r);
    for (const t of [vtrack, sysTrack].filter(Boolean)) t.addEventListener('ended', () => this.stop()); // the browser's own "Stop sharing"
    if (o.txt) r.pcm = this.keepSound({ you: micS?.getAudioTracks()[0], others: sysTrack });
    mr.start(1000);
    r.timer = setInterval(() => this.bar(), 1000);
    this.bar();
    toast(`⏺ Recording${r.sound ? ' with ' + r.sound : ''} — press ⏹ Stop at the bottom when you’re done`);
  },

  stop(discard = false) {
    const r = this.rec; if (!r) return;
    r.discard = discard;
    if (r.mr.state !== 'inactive') r.mr.stop(); else this.finish(r);
  },

  secs(r) { return Math.round((Date.now() - r.started) / 1000); },

  bar() {
    let b = $('#recBar');
    const r = this.rec;
    if (!r) { b?.remove(); return; }
    if (!b) {
      b = Object.assign(document.createElement('div'), { id: 'recBar', className: 'recbar' });
      b.innerHTML = `<span class="recdot"></span><span class="rectime"></span><button type="button" class="primary" data-recbar="stop" title="Stop and add it to the thread">⏹ Stop</button><button type="button" class="icon" data-recbar="discard" title="Stop and throw it away">✕</button>`;
      b.addEventListener('click', async e => {
        const k = e.target.closest('[data-recbar]')?.dataset.recbar;
        if (k === 'stop') this.stop();
        if (k === 'discard' && await askYes('Discard this recording? It is not saved.', { ok: 'Discard' })) this.stop(true);
      });
      document.body.append(b);
    }
    const s = this.secs(r), what = { monitor: 'the screen', browser: 'a tab', window: 'a window', audio: 'sound' }[r.surface] || 'a window';
    const who = r.sound ? ' · ' + [r.sound.includes('microphone') && '🎙 you', r.sound.includes('computer') && '🔊 others'].filter(Boolean).join(' + ') : '';
    b.querySelector('.rectime').textContent = `Recording ${what}${who} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · ${fmtSize(r.bytes)}`;
  },

  async finish(r) {
    if (r.done) return; r.done = true;
    clearInterval(r.timer);
    r.stream.getTracks().forEach(t => t.stop());
    r.parts.forEach(s => s.getTracks().forEach(t => t.stop()));
    r.ctx?.close();
    r.pcm?.ctx.close();
    if (this.rec === r) this.rec = null;
    this.bar();
    if (r.discard) return toast('Recording discarded');
    const type = (r.mr.mimeType || r.chunks[0]?.type || (r.kind === 'audio' ? 'audio/webm' : 'video/webm')).split(';')[0];
    const blob = new Blob(r.chunks, { type });
    if (!blob.size) return toast('Nothing was recorded', true);
    const ext = type.includes('mp4') ? (type.startsWith('audio') ? 'm4a' : 'mp4') : 'webm';
    const fd = new FormData();
    fd.append('surface', r.surface); fd.append('label', r.label); fd.append('sound', r.sound); fd.append('seconds', this.secs(r));
    if (typeof Work !== 'undefined' && Work.current) fd.append('thread', Work.current.id);
    fd.append('file', blob, 'recording.' + ext);
    if (r.pcm) { // the sound of each side for the transcript
      for (const [k, parts] of Object.entries(r.pcm.parts)) if (parts.length) fd.append(k, wavFile(parts, 16000), k + '.wav');
      fd.append('transcribe', '1');
      if (this.seenDone == null) this.seenDone = (await api('GET', '/api/speech').catch(() => ({ done: [] }))).done.at(-1)?.n || 0; // only new ones are announced
    }
    toast('Saving the recording…');
    let d;
    try {
      const res = await fetch('/api/recording', { method: 'POST', body: fd });
      d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Saving failed');
    } catch (err) { // keep it: offer it as a download
      const url = URL.createObjectURL(blob);
      return toast(`Couldn’t add the recording: ${err.message}`, true, () => Object.assign(document.createElement('a'), { href: url, download: 'recording.' + ext }).click(), 'Save to this PC');
    }
    this.last = d;
    toast(`${r.kind === 'audio' ? '🎙' : '🎬'} Added ${d.name} to “${d.title}”${d.transcribing ? ' — writing the transcript…' : ''}`, false, () => { show('tasks'); Work.open(d.thread); }, 'Open');
    if (d.transcript_error) toast('No transcript: ' + d.transcript_error, true);
    if (d.transcribing) this.watchTranscripts();
    if (typeof Work !== 'undefined') { await Work.loadList(); if (Work.current?.id === d.thread) Work.open(d.thread); }
  },
};

// A WAV file (16-bit, mono) from the kept samples.
function wavFile(parts, rate) {
  const n = parts.reduce((x, p) => x + p.length, 0), head = new DataView(new ArrayBuffer(44));
  const str = (o, t) => [...t].forEach((c, i) => head.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); head.setUint32(4, 36 + n * 2, true); str(8, 'WAVE'); str(12, 'fmt '); head.setUint32(16, 16, true);
  head.setUint16(20, 1, true); head.setUint16(22, 1, true); head.setUint32(24, rate, true); head.setUint32(28, rate * 2, true);
  head.setUint16(32, 2, true); head.setUint16(34, 16, true); str(36, 'data'); head.setUint32(40, n * 2, true);
  return new Blob([head, ...parts], { type: 'audio/wav' });
}

// A recording saved by the browser has no length in it: ask the player to find
// it (jump far, then back), so the time bar works and you can skip around.
function fixMediaLength(v) {
  if (v.dataset.fixed) return; v.dataset.fixed = '1';
  v.controls = true; v.preload = 'metadata';
  v.addEventListener('loadedmetadata', () => {
    if (v.duration !== Infinity) return;
    const back = () => { v.removeEventListener('timeupdate', back); v.currentTime = 0; };
    v.addEventListener('timeupdate', back);
    v.currentTime = 1e101;
  }, { once: true });
}
