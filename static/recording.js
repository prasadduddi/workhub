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

  // Northstar's own box → { kind: 'monitor' | 'window' | 'audio', mic, sys } or null
  ask(kind) {
    const last = (() => { try { return JSON.parse(localStorage.getItem('recLast') || '{}'); } catch { return {}; } })();
    return new Promise(done => {
      const box = Object.assign(document.createElement('dialog'), { className: 'askyes recask' });
      box.innerHTML = `<div class="ask-head"><span class="ask-logo">N</span>Northstar</div>
        <div class="ask-msg"><b>⏺ Record</b>
          <div class="recopts">
            <label><input type="radio" name="reck" value="monitor"> 🖥 Entire screen</label>
            <label title="One program's window, e.g. PuTTY, FileZilla or Outlook"><input type="radio" name="reck" value="window"> 🪟 One window</label>
            <label title="No picture: e.g. a Teams meeting"><input type="radio" name="reck" value="audio"> 🎙 Sound only (a Teams meeting)</label>
          </div>
          <div class="recopts">
            <label><input type="checkbox" data-snd="mic"> 🎙 My microphone</label>
            <label title="What you hear: the other people in a call, a video"><input type="checkbox" data-snd="sys"> 🔊 Sound from the computer</label>
          </div>
          <div class="muted tiny rechint"></div>
          <span class="muted">On ⏹ Stop it is added to <b>${esc(this.target())}</b>, named with what and when.</span></div>
        <div class="row end"><button type="button" data-rec="no">Cancel</button><button type="button" class="primary" data-rec="ok">⏺ Start</button></div>`;
      document.body.append(box);
      const $b = s => box.querySelector(s), mic = $b('[data-snd=mic]'), sys = $b('[data-snd=sys]');
      const k = kind || last.kind || 'monitor';
      $b(`[name=reck][value=${k}]`).checked = true;
      const defaults = k => { const d = last[k] || (k === 'audio' ? { mic: true, sys: true } : { mic: false, sys: false }); mic.checked = d.mic; sys.checked = d.sys; };
      const hint = () => {
        const k = $b('[name=reck]:checked').value;
        $b('.rechint').textContent = (k === 'audio'
          ? 'Next, pick Entire screen in the list and tick “Also share system audio” — only the sound is kept. '
          : 'Next, pick the ' + (k === 'window' ? 'window' : 'screen') + ' in the list that opens, then press Share. ') +
          (sys.checked && k === 'window' ? 'The computer’s sound comes with Entire screen (or a browser tab), not with one window. ' : '') +
          (mic.checked || sys.checked ? 'Recording a call? Tell the others first.' : '');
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
        const v = { kind: $b('[name=reck]:checked').value, mic: mic.checked, sys: sys.checked };
        if (v.kind === 'audio' && !v.mic && !v.sys) return toast('Tick the microphone, the computer’s sound or both', true);
        last.kind = v.kind; last[v.kind] = { mic: v.mic, sys: v.sys };
        try { localStorage.setItem('recLast', JSON.stringify(last)); } catch { /* ignore */ }
        finish(v);
      });
      box.showModal();
      $b('[data-rec=ok]').focus();
    });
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

  async start(kind) {
    if (this.rec) return this.stop();
    if (!navigator.mediaDevices?.getDisplayMedia || !window.MediaRecorder) return toast('This window can’t record. Open Northstar in Edge or Chrome and try there.', true);
    const o = await this.ask(kind);
    if (!o) return;
    const audioOnly = o.kind === 'audio', parts = [];
    const quit = msg => { parts.forEach(s => s.getTracks().forEach(t => t.stop())); if (msg !== '') toast(msg || 'Recording cancelled', !!msg); };
    let screen = null, micS = null;
    if (!audioOnly || o.sys) {
      try {
        screen = await navigator.mediaDevices.getDisplayMedia({
          video: { displaySurface: audioOnly ? 'monitor' : o.kind, frameRate: { ideal: 30, max: 30 } },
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
    if (o.sys && !sysTrack) {
      if (audioOnly && !micS) return quit('The computer’s sound wasn’t shared. Pick Entire screen and tick “Also share system audio”.');
      toast('The computer’s sound wasn’t shared (tick “Also share system audio” next time) — recording without it', true);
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
    b.querySelector('.rectime').textContent = `Recording ${what}${r.sound && r.surface !== 'audio' ? ' + sound' : ''} · ${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} · ${fmtSize(r.bytes)}`;
  },

  async finish(r) {
    if (r.done) return; r.done = true;
    clearInterval(r.timer);
    r.stream.getTracks().forEach(t => t.stop());
    r.parts.forEach(s => s.getTracks().forEach(t => t.stop()));
    r.ctx?.close();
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
    toast(`${r.kind === 'audio' ? '🎙' : '🎬'} Added ${d.name} to “${d.title}”`, false, () => { show('tasks'); Work.open(d.thread); }, 'Open');
    if (typeof Work !== 'undefined') { await Work.loadList(); if (Work.current?.id === d.thread) Work.open(d.thread); }
  },
};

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
