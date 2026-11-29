'use strict';
// ✏️ Sketch pad: draw or handwrite with the mouse, a pen or a finger — pen, marker,
// arrow, box, eraser, five colours, three sizes, undo / redo. Saved as a PNG picture:
// posted in a thread (+ → ✏️ Draw a sketch…) or kept under a note (✏️ Sketch).
// The paper is always white, so a sketch reads the same in light and dark mode.

const Scribble = {
  W: 1200, H: 700,
  COLORS: ['#1d2330', '#d64545', '#2f6fde', '#1f8a4c', '#e07b00'],
  SIZES: [2, 5, 12],

  // open({ title, saveLabel, image?: url to edit }) → a PNG Blob, or null when closed without saving
  open({ title = 'Sketch', saveLabel = 'Save', image = '' } = {}) {
    return new Promise(resolve => {
      const d = Object.assign(document.createElement('dialog'), { className: 'scribdlg' });
      d.innerHTML = `<div class="scrib-head"><b>✏️ ${esc(title)}</b><span class="spacer"></span>
          <span class="seg scrib-tools">${[['pen', '✏️', 'Pen (P)'], ['marker', '🖍', 'Marker: see-through, for highlighting (M)'], ['arrow', '➝', 'Arrow (A)'], ['box', '▭', 'Box (B)'], ['eraser', '🧽', 'Eraser (E)']]
            .map(([t, i, tt]) => `<button type="button" data-tool="${t}" title="${tt}">${i}</button>`).join('')}</span>
          <span class="scrib-colors">${this.COLORS.map(c => `<button type="button" data-color="${c}" style="--c:${c}" title="Colour" aria-label="Colour ${c}"></button>`).join('')}</span>
          <span class="seg scrib-sizes">${this.SIZES.map((s, i) => `<button type="button" data-size="${s}" title="${['Thin', 'Medium', 'Thick'][i]}"><i style="--s:${2 + i * 3}px"></i></button>`).join('')}</span>
          <button type="button" class="icon" data-act="undo" title="Undo (Ctrl+Z)" aria-label="Undo"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/></svg></button><button type="button" class="icon" data-act="redo" title="Redo (Ctrl+Y)" aria-label="Redo"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/></svg></button>
          <button type="button" data-act="clear" title="Start again">Clear</button></div>
        <div class="scrib-paper"><canvas width="${this.W}" height="${this.H}"></canvas></div>
        <div class="row end"><span class="muted tiny">Draw with the mouse, a pen or a finger · Ctrl+Z undo</span><span class="spacer"></span>
          <button type="button" data-act="cancel">Cancel</button><button type="button" class="primary" data-act="save">${esc(saveLabel)}</button></div>`;
      document.body.append(d);
      const cv = d.querySelector('canvas'), cx = cv.getContext('2d');
      const st = { tool: 'pen', color: this.COLORS[0], size: this.SIZES[0], undo: [], redo: [], drawn: false };
      const white = () => { cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1; cx.fillStyle = '#fff'; cx.fillRect(0, 0, this.W, this.H); };
      white();
      if (image) { const im = new Image(); im.onload = () => cx.drawImage(im, 0, 0, this.W, this.H); im.src = image; }
      const snap = () => { st.undo.push(cx.getImageData(0, 0, this.W, this.H)); if (st.undo.length > 40) st.undo.shift(); st.redo = []; };
      const sel = () => {
        d.querySelectorAll('[data-tool]').forEach(b => b.classList.toggle('active', b.dataset.tool === st.tool));
        d.querySelectorAll('[data-color]').forEach(b => b.classList.toggle('on', b.dataset.color === st.color));
        d.querySelectorAll('[data-size]').forEach(b => b.classList.toggle('active', +b.dataset.size === st.size));
        cv.style.cursor = st.tool === 'eraser' ? 'cell' : 'crosshair';
      };
      sel();
      const at = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) * this.W / r.width, (e.clientY - r.top) * this.H / r.height]; };
      const pen = (alpha, width) => {
        cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = alpha; cx.strokeStyle = st.color; cx.lineWidth = width; cx.lineCap = cx.lineJoin = 'round';
      };
      const shape = (a, b) => { // arrow / box from a to b
        pen(1, st.size + 1);
        cx.beginPath();
        if (st.tool === 'box') cx.rect(a[0], a[1], b[0] - a[0], b[1] - a[1]);
        else {
          const ang = Math.atan2(b[1] - a[1], b[0] - a[0]), head = 10 + st.size * 2;
          cx.moveTo(...a); cx.lineTo(...b);
          for (const s of [-1, 1]) { cx.moveTo(...b); cx.lineTo(b[0] - head * Math.cos(ang + s * 0.45), b[1] - head * Math.sin(ang + s * 0.45)); }
        }
        cx.stroke();
      };
      let down = null, base = null, last = null;
      cv.addEventListener('pointerdown', e => {
        e.preventDefault(); cv.setPointerCapture(e.pointerId);
        snap(); st.drawn = true;
        down = last = at(e); base = cx.getImageData(0, 0, this.W, this.H);
        if (st.tool === 'pen' || st.tool === 'marker' || st.tool === 'eraser') cv.dispatchEvent(new PointerEvent('pointermove', e));
      });
      cv.addEventListener('pointermove', e => {
        if (!down) return;
        const p = at(e);
        if (st.tool === 'arrow' || st.tool === 'box') { cx.putImageData(base, 0, 0); shape(down, p); return; }
        if (st.tool === 'eraser') { cx.globalCompositeOperation = 'source-over'; cx.globalAlpha = 1; cx.strokeStyle = '#fff'; cx.lineWidth = st.size * 4; cx.lineCap = 'round'; }
        else if (st.tool === 'marker') pen(0.35, st.size * 3 + 6);
        else pen(1, st.size * (e.pressure && e.pointerType === 'pen' ? 0.5 + e.pressure : 1));
        cx.beginPath(); cx.moveTo(...last); cx.lineTo(...p); cx.stroke();
        last = p;
      });
      const up = () => { down = null; base = null; };
      cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
      const undo = redo => {
        const from = redo ? st.redo : st.undo, to = redo ? st.undo : st.redo;
        if (!from.length) return;
        to.push(cx.getImageData(0, 0, this.W, this.H)); cx.putImageData(from.pop(), 0, 0);
      };
      const done = async save => {
        if (!save && st.drawn && !await askYes('Close without saving the sketch?')) return;
        const blob = save ? await new Promise(r => cv.toBlob(r, 'image/png')) : null;
        d.close(); d.remove(); resolve(blob);
      };
      d.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.tool) st.tool = b.dataset.tool;
        if (b.dataset.color) { st.color = b.dataset.color; if (st.tool === 'eraser') st.tool = 'pen'; }
        if (b.dataset.size) st.size = +b.dataset.size;
        const a = b.dataset.act;
        if (a === 'undo' || a === 'redo') undo(a === 'redo');
        if (a === 'clear') { snap(); white(); }
        if (a === 'cancel') return done(false);
        if (a === 'save') return done(true);
        sel();
      });
      d.addEventListener('cancel', e => { e.preventDefault(); done(false); }); // Esc
      d.addEventListener('keydown', e => {
        const k = e.key.toLowerCase();
        if ((e.ctrlKey || e.metaKey) && (k === 'z' || k === 'y')) { e.preventDefault(); undo(k === 'y' || e.shiftKey); return; }
        const t = { p: 'pen', m: 'marker', a: 'arrow', b: 'box', e: 'eraser' }[k];
        if (t && !e.ctrlKey && !e.metaKey && !e.altKey) { st.tool = t; sel(); }
      });
      d.showModal();
    });
  },

  stamp() { return new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-'); },

  // threads: the sketch is posted as a picture
  async toThread() {
    if (!Work.current) return toast('Open a thread first', true);
    const blob = await this.open({ title: 'Sketch for ' + Work.current.title, saveLabel: 'Post to the thread' });
    if (!blob) return;
    const html = await Work.storeFiles([new File([blob], `sketch-${this.stamp()}.png`, { type: 'image/png' })]);
    if (html) { await Work.post('note', { html }); toast('✏️ Sketch posted'); }
  },

  // notes: drawings live beside the note's text, in a strip under the editor
  async toNote(replace = '') {
    const d = Notes.active; if (!d?.id) return toast('Open a note first (sketches go with notes, not files)', true);
    const blob = await this.open({ title: 'Sketch in ' + d.title, saveLabel: 'Save to the note', image: replace ? '/api/props/files/' + replace : '' });
    if (!blob) return;
    const fd = new FormData(); fd.append('file', blob, 'sketch.png'); if (replace) fd.append('replace', replace);
    const r = await fetch(`/api/notes/${d.id}/sketch`, { method: 'POST', body: fd });
    const n = await r.json().catch(() => ({}));
    if (!r.ok) return toast(n.error || 'Could not save the sketch', true);
    d.sketches = n.sketches || []; this.strip(); toast('✏️ Sketch saved with the note');
  },

  strip() { // the active note's drawings, under the editor
    const el = $('#noteSketches'); if (!el) return;
    const d = Notes.active, list = d?.id ? d.sketches || [] : [];
    $('#sketchBtn').hidden = !d?.id;
    el.hidden = !list.length;
    el.innerHTML = list.map(id => `<span class="nsk"><img src="/api/props/files/${esc(id)}" alt="Sketch" title="Click to edit the sketch" data-nsk="${esc(id)}"><button type="button" class="icon" data-nskx="${esc(id)}" title="Remove this sketch from the note">✕</button></span>`).join('');
  },
};

$('#noteSketches')?.addEventListener('click', async e => {
  const x = e.target.closest('[data-nskx]'), im = e.target.closest('[data-nsk]'), d = Notes.active;
  if (im) return Scribble.toNote(im.dataset.nsk);
  if (!x || !d?.id || !await askYes('Remove this sketch from the note?')) return;
  const n = await api('DELETE', `/api/notes/${d.id}/sketch/${x.dataset.nskx}`).catch(err => toast(err.message, true));
  if (n) { d.sketches = n.sketches || []; Scribble.strip(); }
});
$('#sketchBtn')?.addEventListener('click', () => Scribble.toNote());
