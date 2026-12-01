'use strict';
// Folders page: a tree of plain folders and files kept for reference (JSON,
// YAML, properties, schemas…). They live as ordinary files in
// <data>/reference, so every QuietSignal version (and Explorer) sees them.
// Saving over a file keeps the old copy; deleting moves it to
// reference-deleted. Nothing is ever erased.

const Ref = {
  multi: new Set(), anchor: '', clip: null, // the selection (Ctrl / Shift+click) and Cut / Copy
  items: [], root: '', sel: (() => { try { return localStorage.getItem('refSel') || ''; } catch { return ''; } })(),
  open: new Set((() => { try { return JSON.parse(localStorage.getItem('refOpen') || '[]'); } catch { return []; } })()),
  hits: null, cm: null, loaded: '', dirty: false,

  persist() { try { localStorage.setItem('refSel', this.sel); localStorage.setItem('refOpen', JSON.stringify([...this.open])); } catch { /* ignore */ } },
  item(p) { return this.items.find(i => i.path === p); },
  isDir(p) { return p === '' || !!this.item(p)?.dir; },
  parent(p) { return p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : ''; },
  base(p) { return p.split('/').pop(); },
  kids(p) {
    return this.items.filter(i => this.parent(i.path) === p)
      .sort((a, b) => (b.dir - a.dir) || a.path.localeCompare(b.path, undefined, { numeric: true, sensitivity: 'base' }));
  },
  icon(i) {
    if (i.missing) return '⚠';
    if (i.link) return i.dir ? '🔗📁' : '🔗📄';
    if (i.dir) return this.open.has(i.path) ? '📂' : '📁';
    const x = i.path.split('.').pop().toLowerCase();
    return /^(json|jsonc|avsc)$/.test(x) ? '🧾' : /^(ya?ml)$/.test(x) ? '📘' : /^(properties|ini|conf|cfg|env|toml)$/.test(x) ? '⚙' : /^(png|jpe?g|gif|bmp|webp|svg)$/.test(x) ? '🖼' : /^(sql|sh|ps1|bat|cmd|py|groovy)$/.test(x) ? '📜' : '📄';
  },
  isImage: p => /\.(png|jpe?g|gif|bmp|webp|svg)$/i.test(p),
  isText: p => !/\.(png|jpe?g|gif|bmp|webp|zip|gz|tgz|jar|war|ear|exe|dll|so|class|pdf|docx?|xlsx?|pptx?|msi|7z|rar|jks|p12|pfx|keystore|ico)$/i.test(p),
  url: (p, dl) => '/api/ref/file?path=' + encodeURIComponent(p) + (dl ? '&download=1' : ''),

  async load() {
    try { const r = await api('GET', '/api/ref'); this.items = r.items || []; this.root = r.root || ''; }
    catch (err) { toast(err.message, true); }
    if (this.sel && !this.item(this.sel)) this.sel = '';
    this.render();
  },

  render() {
    let show = null;
    if (this.hits) { show = new Set(); for (const h of this.hits) for (let p = h; p; p = this.parent(p)) show.add(p); }
    const walk = (p, d) => this.kids(p).filter(i => !show || show.has(i.path)).map(i => {
      const open = i.dir && (show ? true : this.open.has(i.path)), n = i.dir ? this.items.filter(x => !x.dir && x.path.startsWith(i.path + '/')).length : 0;
      return `<div class="tnode rnode ${i.dir ? 'folder' : 'item'} ${i.path === this.sel || this.multi.has(i.path) ? 'sel' : ''} ${this.clip?.mode === 'cut' && this.clip.paths.includes(i.path) ? 'cut' : ''} ${this.hits?.includes(i.path) ? 'hit' : ''}" draggable="true" data-rp="${esc(i.path)}" style="padding-left:${8 + d * 14}px" title="${esc(i.missing ? 'Not found: ' + i.link : i.link ? 'Linked to ' + i.link : i.path)}">
        <span class="tw">${i.dir ? (open ? '▾' : '▸') : ''}</span>${this.icon(i)} <span class="nm ${i.linked ? 'linked' : ''} ${i.missing ? 'missing' : ''}">${esc(this.base(i.path))}</span>${i.dir ? `<span class="n">${n || ''}</span>` : ''}${i.dir && !i.link && !i.linked ? '<button class="radd" data-radd title="Add a sub-folder, file or link to a path here">+</button>' : ''}</div>` + (open ? walk(i.path, d + 1) : '');
    }).join('');
    $('#refTree').innerHTML = walk('', 0) || `<div class="empty">${this.hits ? 'Nothing matches.' : 'No folders yet. Press <b>+</b>.'}</div>`;
    $('#refWhere').innerHTML = `Copies are kept as plain files in <a href="#" data-rreveal="" title="${esc(this.root)}">${esc(this.root)}</a> · <a href="#" data-rreveal="history">older copies</a> · <a href="#" data-rreveal="deleted">deleted items</a>`;
    this.renderDetail();
  },

  renderDetail() {
    if (this.sel && !this.item(this.sel)) this.sel = ''; // removed outside QuietSignal
    const el = $('#refDetail'), p = this.sel;
    if (this.multi.size > 1) return this.renderMulti(el);
    if (this.isDir(p)) {
      if (this.cm) { this.cm = null; this.loaded = ''; }
      const kids = this.kids(p), it = this.item(p) || {}, inside = it.linked;
      el.innerHTML = `<div class="ghead"><h3>${p ? this.icon({ ...it, dir: true }) + ' ' + esc(this.base(p)) : 'All folders'}</h3><span class="muted tiny">${esc(p)}</span><span class="spacer"></span>
          ${inside || it.link ? '' : `<button data-ra="folder">+ Folder</button><button data-ra="newfile">+ New file</button>
          <label class="btnlike">Upload files…<input type="file" multiple hidden data-rup></label>
          <button data-ra="link" title="Show a folder or file from anywhere on this PC here, without copying it">🔗 Link to a path…</button>`}
          <button data-ra="reveal" title="Open this folder in Explorer">Open in Explorer</button>
          ${!p || inside ? '' : it.link ? '<button data-ra="rename">Rename link</button><button data-ra="delete" class="danger" title="Removes only the link — your files stay where they are">Remove link</button>' : '<button data-ra="rename">Rename</button><button data-ra="delete" class="danger">🗑 Delete</button>'}</div>
        ${this.linkNote(it)}
        <div class="gsec rdrop">${kids.map(i => `<div class="grow rrow" data-rp="${esc(i.path)}">${this.icon(i)} <span class="link">${esc(this.base(i.path))}</span><span class="spacer"></span>
            <span class="muted tiny">${i.dir ? '' : fmtSize(i.size) + ' · '}<span title="${esc(whenTitle(i.mod))}">${esc(fmtTime(i.mod))}</span></span></div>`).join('')
          || '<div class="muted tiny">Empty folder.</div>'}
          ${inside || it.link ? '' : '<div class="muted tiny" style="margin-top:10px">Drop files or whole folders here (or onto a folder on the left) to keep a copy. Files with the same name are kept side by side, never overwritten. To use files where they already are, use <b>🔗 Link to a path…</b> instead.</div>'}</div>`;
      return;
    }
    const it = this.item(p);
    if (it.missing) { el.innerHTML = `<div class="ghead"><h3>⚠ ${esc(this.base(p))}</h3><span class="spacer"></span><button data-ra="delete" class="danger">Remove link</button></div><div class="dberr">Can't find <b>${esc(it.link)}</b> from this PC (drive not connected, or moved?). The link is kept.</div>`; return; }
    const json = /\.(json|jsonc|avsc)$/i.test(p);
    el.innerHTML = `<div class="ghead"><h3>${this.icon(it)} ${esc(this.base(p))}</h3><span class="muted tiny">${esc(p)} · ${fmtSize(it.size)} · ${esc(fmtDateTime(it.mod))}</span><span class="spacer"></span>
        ${/\.(md|markdown)$/i.test(p) ? '<button data-runbook title="Its commands (``` code blocks) as steps: send each to the SSH tab you have open">▶ Run steps</button>' : ''}
        ${this.isText(p) ? '<button class="primary" data-ra="save" title="Ctrl+S">Save</button>' : ''}
        <button data-ra="openfile" title="Open it in its default program (Word, Excel, Notepad…)">↗ Open</button><a class="btnlike" href="${this.url(p, 1)}">Download</a><button class="icon" data-ramore title="More: older copies, Open in Explorer, rename, delete" aria-label="More">⋯</button>
        <span class="ra-more" hidden><button data-ra="history">🕘 Older copies</button><button data-ra="reveal">📂 Open in Explorer</button>${it.linked ? '' : it.link ? '<button data-ra="rename">✎ Rename link</button><button data-ra="delete" title="Removes only the link — the file stays where it is">🗑 Remove link</button>' : '<button data-ra="rename">✎ Rename</button><button data-ra="delete">🗑 Delete</button>'}</span></div>
      ${this.linkNote(it)}
      ${json ? `<div class="row" style="margin-bottom:6px"><button data-rjson="format">Format</button><button data-rjson="check">Check JSON</button>
        <select id="refSchema" title="Schema to validate against">${this.schemas(p).map(s => `<option value="${esc(s)}">${esc(s)}</option>`).join('') || '<option value="">(no schema found)</option>'}</select>
        <button data-rjson="validate">Validate against schema</button></div><div id="refJsonOut" class="jsonout"></div>` : ''}
      <div id="refHist"></div>
      ${this.isImage(p) ? `<img class="refimg" src="${this.url(p)}&t=${Date.parse(it.mod) || 0}" alt="">`
        : this.isText(p) ? '<div id="refEditor" class="refeditor"></div><div class="muted tiny" id="refStatus">Ctrl+S saves · the previous version is kept under Older copies</div>'
          : '<div class="muted">This kind of file can\'t be shown here — use Download or Open in Explorer.</div>'}`;
    if (this.isText(p)) this.mountEditor(p);
  },

  // Where a linked item really lives.
  linkNote(it) {
    if (!it) return '';
    let link = it.link, p = it.path;
    if (!link && it.linked) for (let x = this.parent(p); x; x = this.parent(x)) { const l = this.item(x); if (l?.link) { link = l.link + p.slice(x.length).replace(/\//g, link?.includes('\\') || l.link.includes('\\') ? '\\' : '/'); break; } }
    return link ? `<div class="reflink">🔗 ${it.link ? 'Linked to' : 'Real file'}: <code>${esc(link)}</code> — not copied; ${it.dir ? 'shown live from there' : 'edits are saved there (older copies kept in QuietSignal)'}</div>` : '';
  },

  async linkPath() {
    const d = $('#refLinkDlg'), at = this.folderOf(this.sel);
    if (this.item(at)?.linked || this.item(at)?.link) return toast('Links go in your own folders — pick a folder that is not linked first', true);
    $('#refLinkWhere').textContent = at || 'the top level';
    $('#refLinkPath').value = ''; $('#refLinkName').value = ''; d.returnValue = ''; d.showModal();
    d.onclose = async () => {
      if (d.returnValue !== 'ok' || !$('#refLinkPath').value.trim()) return;
      try {
        const r = await api('POST', '/api/ref/link', { dir: at, name: $('#refLinkName').value.trim(), target: $('#refLinkPath').value.trim() });
        if (at) this.open.add(at);
        this.sel = r.path; this.persist(); await this.load(); toast('Linked ' + r.target);
      } catch (err) { toast(err.message, true); }
    };
  },

  async mountEditor(p) {
    const host = $('#refEditor');
    this.cm = makeEditor(host, { mode: modeOf(langForPath(p)), value: '' });
    this.cm.setSize(null, '100%');
    const text = await fetch(this.url(p)).then(r => r.ok ? r.text() : Promise.reject(new Error('could not read file'))).catch(err => (toast(err.message, true), ''));
    if (this.sel !== p) return;
    this.cm.setValue(text); this.cm.clearHistory(); this.loaded = p; this.dirty = false;
    this.cm.on('change', () => { this.dirty = true; $('#refStatus') && ($('#refStatus').textContent = '● Unsaved changes — Ctrl+S saves'); });
    this.cm.setOption('extraKeys', { ...this.cm.getOption('extraKeys'), 'Ctrl-S': () => this.save(), 'Cmd-S': () => this.save() });
  },

  async save() {
    if (!this.cm || !this.loaded) return;
    const p = this.loaded;
    const r = await fetch('/api/ref/file?path=' + encodeURIComponent(p), { method: 'PUT', body: this.cm.getValue() });
    if (!r.ok) return toast((await r.json().catch(() => ({}))).error || 'Save failed', true);
    this.dirty = false; toast('Saved ' + this.base(p));
    const st = $('#refStatus'); if (st) st.textContent = '✓ Saved ' + new Date().toLocaleTimeString() + ' · the previous version is kept under Older copies';
    const it = this.item(p); if (it) { it.size = new Blob([this.cm.getValue()]).size; it.mod = new Date().toISOString(); }
  },

  async okToLeave() { return !this.dirty || await askYes(`${this.base(this.loaded)} has unsaved changes. Discard them?`); },

  async select(p) {
    this.multi = new Set(p ? [p] : []); this.anchor = p;
    if (p === this.sel) return this.render();
    if (!await this.okToLeave()) return;
    this.dirty = false; this.sel = p; this.persist(); this.render();
  },

  // JSON schemas offered for a file: files named *schema*.json anywhere,
  // nearest folders first.
  schemas(p) {
    const dir = this.parent(p);
    return this.items.filter(i => !i.dir && i.path !== p && /\.(json|avsc)$/i.test(i.path) && (/schema/i.test(this.base(i.path)) || this.parent(i.path) === dir))
      .sort((a, b) => (!/schema/i.test(a.path) - !/schema/i.test(b.path)) || (this.parent(b.path) === dir) - (this.parent(a.path) === dir) || a.path.localeCompare(b.path))
      .map(i => i.path);
  },

  async jsonTool(kind) {
    const cm = this.cm, out = $('#refJsonOut');
    let data;
    try { data = JSON.parse(cm.getValue()); } catch (err) {
      out.className = 'jsonout bad'; out.textContent = '✗ Not valid JSON: ' + err.message;
      const m = /position (\d+)/.exec(err.message); if (m) { cm.setCursor(cm.posFromIndex(+m[1])); cm.focus(); }
      return;
    }
    if (kind === 'format') { cm.setValue(JSON.stringify(data, null, 2) + '\n'); out.className = 'jsonout ok'; out.textContent = '✓ Formatted — press Save to keep it'; return; }
    if (kind === 'check') { out.className = 'jsonout ok'; out.textContent = '✓ Valid JSON'; return; }
    const sp = $('#refSchema').value;
    if (!sp) { out.className = 'jsonout bad'; out.textContent = 'Add a schema file (e.g. order.schema.json) to this folder first.'; return; }
    try {
      const schema = JSON.parse(await fetch(this.url(sp)).then(r => r.text()));
      const ver = String(schema.$schema || '');
      const lib = /2020-12/.test(ver) ? window.ajv2020 : /2019-09/.test(ver) ? window.ajv2019 : window.ajv7;
      const ajv = new (lib.default || lib)({ allErrors: true, strict: false });
      for (const other of this.schemas(this.loaded)) { // schemas next to it can be referenced by $id
        if (other === sp) continue;
        try { const o = JSON.parse(await fetch(this.url(other)).then(r => r.text())); if (o.$id && o.$id !== schema.$id) ajv.addSchema(o); } catch { /* not a schema */ }
      }
      const validate = ajv.compile(schema);
      if (validate(data)) { out.className = 'jsonout ok'; out.textContent = '✓ Valid against ' + sp; return; }
      out.className = 'jsonout bad';
      out.innerHTML = `✗ ${validate.errors.length} problem(s) against ${esc(sp)}:<br>` + validate.errors.slice(0, 50).map(e => `<code>${esc(e.instancePath || '(root)')}</code> ${esc(e.message)}`).join('<br>');
    } catch (err) { out.className = 'jsonout bad'; out.textContent = '✗ Could not validate: ' + err.message; }
  },

  folderOf(p) { return this.isDir(p) ? p : this.parent(p); },
  join: (dir, name) => (dir ? dir + '/' : '') + name,

  async newFolder() {
    const at = this.folderOf(this.sel);
    const name = await askText(`New folder ${at ? 'inside ' + at : 'at the top level'}:`, ''); if (!name?.trim()) return;
    try {
      const r = await api('POST', '/api/ref/folder', { path: this.join(at, name.trim()) });
      if (at) this.open.add(at);
      this.sel = r.path; this.persist(); await this.load();
    } catch (err) { toast(err.message, true); }
  },

  async newFile() {
    const at = this.folderOf(this.sel);
    const name = await askText(`New file in ${at || 'the top level'} (e.g. app.properties, config.yaml, sample.json):`, ''); if (!name?.trim()) return;
    const r = await fetch('/api/ref/file?new=1&path=' + encodeURIComponent(this.join(at, name.trim())), { method: 'PUT', body: '' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) return toast(j.error || 'Could not create the file', true);
    if (at) this.open.add(at);
    this.sel = j.path; this.persist(); await this.load();
  },

  async uploadFiles(files, dir) {
    let n = 0;
    for (const { file, rel } of files) {
      const r = await fetch('/api/ref/file?new=1&path=' + encodeURIComponent(this.join(dir, rel)), { method: 'PUT', body: file });
      if (r.ok) n++; else toast(`${rel}: ${(await r.json().catch(() => ({}))).error || 'failed'}`, true);
    }
    if (dir) this.open.add(dir);
    this.persist(); await this.load();
    toast(`Added ${n} file(s) to ${dir || 'the top level'}`);
  },

  // Dropped files and folders (with their sub-folders) from Explorer.
  async dropped(dt, dir) {
    const entries = [...dt.items].map(i => i.webkitGetAsEntry?.()).filter(Boolean);
    if (!entries.length) return this.uploadFiles([...dt.files].map(f => ({ file: f, rel: f.name })), dir);
    const readAll = d => new Promise(res => { const r = d.createReader(), all = []; const next = () => r.readEntries(b => { if (!b.length) return res(all); all.push(...b); next(); }, () => res(all)); next(); });
    const fileOf = fe => new Promise(res => fe.file(res, () => res(null)));
    const out = [];
    const walk = async (list, prefix) => {
      for (const e of list) {
        if (/^\./.test(e.name)) continue;
        if (e.isFile) { const f = await fileOf(e); if (f) out.push({ file: f, rel: prefix + e.name }); }
        else if (e.isDirectory) {
          const sub = await readAll(e);
          if (!sub.length) await api('POST', '/api/ref/folder', { path: this.join(dir, prefix + e.name) }).catch(() => {});
          await walk(sub, prefix + e.name + '/');
        }
      }
    };
    await walk(entries, '');
    await this.uploadFiles(out, dir);
  },

  async rename() {
    const p = this.sel; if (!p) return;
    const name = await askText('New name:', this.base(p)); if (!name?.trim() || name.trim() === this.base(p)) return;
    await this.moveTo(p, this.join(this.parent(p), name.trim()));
  },

  async moveTo(from, to) {
    if (from === this.loaded && !await this.okToLeave()) return;
    try {
      const r = await api('POST', '/api/ref/move', { from, to });
      const wasOpen = [...this.open].filter(o => o === from || o.startsWith(from + '/'));
      wasOpen.forEach(o => { this.open.delete(o); this.open.add(r.path + o.slice(from.length)); });
      this.dirty = false; this.loaded = ''; this.sel = r.path; this.open.add(this.parent(r.path)); this.persist(); await this.load();
    } catch (err) { toast(err.message, true); }
  },

  async remove() {
    const p = this.sel; if (!p) return;
    const isDir = this.isDir(p), it = this.item(p);
    if (it?.link) {
      if (!await askYes(`Remove the link "${this.base(p)}"?\n\nOnly the link is removed — ${it.link} and its files are not touched.`)) return;
      try { await api('DELETE', '/api/ref/file?path=' + encodeURIComponent(p)); this.dirty = false; this.loaded = ''; this.sel = this.parent(p); this.persist(); await this.load(); toast('Link removed'); }
      catch (err) { toast(err.message, true); }
      return;
    }
    if (!await askYes(`Delete ${isDir ? 'the folder' : ''} "${p}"${isDir ? ' and everything in it' : ''}?\n\nIt is moved to "reference-deleted" in your data folder, so it can still be recovered.`)) return;
    try { await api('DELETE', '/api/ref/file?path=' + encodeURIComponent(p)); this.dirty = false; this.loaded = ''; this.sel = this.parent(p); this.persist(); await this.load(); toast('Deleted (kept in reference-deleted)'); }
    catch (err) { toast(err.message, true); }
  },

  async history() {
    const p = this.sel, box = $('#refHist');
    if (box.innerHTML) { box.innerHTML = ''; return; }
    const vers = await api('GET', '/api/ref/history?path=' + encodeURIComponent(p)).catch(() => []);
    box.innerHTML = `<div class="gsec"><h4>Older copies <span class="n">${vers.length}</span></h4>${vers.map(v => `<div class="grow"><span>${esc(fmtDateTime(v.mod))}</span><span class="muted tiny">${fmtSize(v.size)}</span><span class="spacer"></span>
        <a class="icon btnlike" href="/api/ref/history?path=${encodeURIComponent(p)}&v=${encodeURIComponent(v.name)}" target="_blank">View</a>
        ${this.isText(p) ? `<button class="icon" data-rrestore="${esc(v.name)}" title="Put this version in the editor (then Save)">Use this version</button>` : ''}</div>`).join('')
      || '<div class="muted tiny">No older copies yet — one is kept every time you save over this file.</div>'}</div>`;
  },

  async restore(v) {
    const text = await fetch(`/api/ref/history?path=${encodeURIComponent(this.sel)}&v=${encodeURIComponent(v)}`).then(r => r.text());
    this.cm.setValue(text); toast('Older version loaded — press Save to keep it');
  },

  async search(q) {
    this.hits = q ? await api('GET', '/api/ref/search?q=' + encodeURIComponent(q)).catch(() => []) : null;
    this.render();
  },
};

$('#refNewFolder').onclick = () => Ref.newFolder();
$('#refLinkFolderBtn').onclick = async () => { const r = await api('POST', '/api/local/pick', { key: 'ref-link-folder', start: $('#refLinkPath').value.trim() }).catch(err => (toast(err.message, true), {})); if (r.ok) $('#refLinkPath').value = r.path; };
$('#refLinkFileBtn').onclick = async () => { const r = await api('POST', '/api/local/pickfile', { key: 'ref-link-file' }).catch(err => (toast(err.message, true), {})); if (r.ok) $('#refLinkPath').value = r.path; };
let refSearchTimer;
$('#refSearch').addEventListener('input', e => { clearTimeout(refSearchTimer); refSearchTimer = setTimeout(() => Ref.search(e.target.value.trim()), 250); });
$('#refTree').addEventListener('click', async e => {
  const n = e.target.closest('[data-rp]'); if (!n) return;
  const p = n.dataset.rp;
  if (e.target.closest('[data-radd]')) { // the + on a folder: add inside it
    e.stopPropagation();
    const r = e.target.getBoundingClientRect();
    if (p !== Ref.sel) { if (!await Ref.okToLeave()) return; Ref.dirty = false; Ref.sel = p; }
    Ref.open.add(p); Ref.persist(); Ref.render();
    return setTimeout(() => Tree.showMenu({ clientX: r.left, clientY: r.bottom }, [
      ['📁 New sub-folder…', () => Ref.newFolder()], ['📄 New file…', () => Ref.newFile()],
      ['🔗 Link to a folder or file path…', () => Ref.linkPath()]]));
  }
  if (Ref.isDir(p) && (e.target.closest('.tw') || p === Ref.sel)) { if (p === Ref.sel) { Ref.multi = new Set([p]); Ref.anchor = p; } Ref.open.has(p) ? Ref.open.delete(p) : Ref.open.add(p); Ref.persist(); return Ref.render(); }
  if (Ref.isDir(p)) Ref.open.add(p);
  Ref.select(p);
});
// Windows-style selection: Ctrl+click adds / removes, Shift+click selects a range (no compare by itself any more)
$('#refTree').addEventListener('click', e => {
  if (!(e.ctrlKey || e.metaKey || e.shiftKey) || e.target.closest('[data-radd]')) return;
  const n = e.target.closest('[data-rp]'); if (!n) return;
  e.stopImmediatePropagation(); e.preventDefault();
  Ref.pickMore(n.dataset.rp, e.shiftKey);
}, true);
$('#refCompare').onclick = () => Compare.chooser(Compare.pick || Ref.sel || '');
$('#refTree').addEventListener('contextmenu', e => {
  const n = e.target.closest('[data-rp]'); e.preventDefault();
  if (n && !Ref.multi.has(n.dataset.rp)) Ref.select(n.dataset.rp); // right-click outside the selection: just that one
  if (!n) Ref.select('');
  setTimeout(() => Tree.showMenu(e, Ref.menuItems()));
});
$('#refDetail').addEventListener('click', e => {
  const row = e.target.closest('.rrow'); if (row) { const p = row.dataset.rp; Ref.open.add(Ref.parent(p)); if (Ref.isDir(p)) Ref.open.add(p); return Ref.select(p); }
  const j = e.target.closest('[data-rjson]'); if (j) return Ref.jsonTool(j.dataset.rjson);
  const rs = e.target.closest('[data-rrestore]'); if (rs) return Ref.restore(rs.dataset.rrestore);
  const a = e.target.closest('[data-ra]')?.dataset.ra; if (!a) return;
  ({ openfile: () => api('POST', '/api/ref/open', { path: Ref.sel }).then(r => toast('Opening ' + r.path.split(/[\\/]/).pop())).catch(err => toast(err.message, true)), link: () => Ref.linkPath(), folder: () => Ref.newFolder(), newfile: () => Ref.newFile(), save: () => Ref.save(), rename: () => Ref.rename(), delete: () => Ref.remove(),
    history: () => Ref.history(), reveal: () => api('POST', '/api/ref/reveal', { path: Ref.sel }) })[a]?.();
});
$('#refDetail').addEventListener('change', e => {
  if (!e.target.matches('[data-rup]')) return;
  Ref.uploadFiles([...e.target.files].map(f => ({ file: f, rel: f.name })), Ref.folderOf(Ref.sel)); e.target.value = '';
});
$('#refWhere').addEventListener('click', e => { const a = e.target.closest('[data-rreveal]'); if (a) { e.preventDefault(); api('POST', '/api/ref/reveal', { where: a.dataset.rreveal }); } });

// Drag and drop: files from Explorer upload into the folder they're dropped
// on; tree items dragged onto a folder move there.
for (const zone of [$('#refTree'), $('#refDetail')]) {
  zone.addEventListener('dragover', e => {
    e.preventDefault();
    $$('.rnode.drop').forEach(x => x.classList.remove('drop'));
    e.target.closest('.rnode.folder')?.classList.add('drop');
  });
  zone.addEventListener('dragleave', e => e.target.closest?.('.rnode.folder')?.classList.remove('drop'));
  zone.addEventListener('drop', async e => {
    e.preventDefault();
    $$('.rnode.drop').forEach(x => x.classList.remove('drop'));
    const target = e.target.closest('.rnode.folder')?.dataset.rp ?? (zone.id === 'refDetail' ? Ref.folderOf(Ref.sel) : '');
    const moving = e.dataTransfer.getData('text/x-ref');
    if (moving) { if (Ref.parent(moving) !== target) await Ref.moveTo(moving, Ref.join(target, Ref.base(moving))); return; }
    if (Ref.item(target)?.linked || Ref.item(target)?.link) return toast('That is a linked folder — add files to it in Explorer', true);
    if (e.dataTransfer.files.length) Ref.dropped(e.dataTransfer, target);
  });
}
$('#refTree').addEventListener('dragstart', e => { const n = e.target.closest('[data-rp]'); if (n) e.dataTransfer.setData('text/x-ref', n.dataset.rp); });
window.addEventListener('beforeunload', e => { if (Ref.dirty) { e.preventDefault(); e.returnValue = ''; } });

// ⋯ beside Save / Open / Download: the rarer file actions in a menu (they took a second row of buttons)
$('#refDetail')?.addEventListener('click', e => {
  const b = e.target.closest('[data-ramore]'); if (!b) return;
  const r = b.getBoundingClientRect(), list = [...b.parentElement.querySelectorAll('.ra-more [data-ra]')];
  setTimeout(() => Tree.showMenu({ clientX: r.right - 220, clientY: r.bottom + 4 }, list.flatMap((x, i) => [...(x.dataset.ra === 'delete' && i ? ['-'] : []), [x.textContent, () => x.click()]])));
});

// ---- Windows-style selection, Cut / Copy / Paste, Move to, Delete, Compare ----
Object.assign(Ref, {
  shown() { return [...$('#refTree').querySelectorAll('[data-rp]')].map(x => x.dataset.rp); }, // the rows as they are on screen
  picked() { return this.multi.size ? [...this.multi] : this.sel ? [this.sel] : []; },
  pickMore(p, range) {
    if (!this.multi.size && this.sel) this.multi.add(this.sel);
    if (range && this.anchor) {
      const rows = this.shown(), a = rows.indexOf(this.anchor), b = rows.indexOf(p);
      if (a >= 0 && b >= 0) this.multi = new Set(rows.slice(Math.min(a, b), Math.max(a, b) + 1));
    } else {
      this.multi.has(p) ? this.multi.delete(p) : this.multi.add(p);
      this.anchor = p;
    }
    if (this.multi.size === 1) { const only = [...this.multi][0]; this.sel = only; this.persist(); }
    else if (this.multi.size === 0) this.sel = '';
    this.render();
  },
  // where a paste goes: the folder right-clicked / selected, or the folder a selected file is in
  pasteDir() { const p = this.sel; return !p ? '' : this.isDir(p) && !this.item(p)?.link ? p : this.parent(p); },
  canCompare(list) { return list.length === 2 && list.every(p => this.item(p) && !this.item(p).missing) && this.isDir(list[0]) === this.isDir(list[1]); },
  cut(list = this.picked()) { if (!list.length) return; if (list.some(p => this.item(p)?.linked)) return toast('Files inside a linked folder can only be copied, not cut — move them in Explorer', true); this.clip = { mode: 'cut', paths: list }; this.render(); toast(`✂ ${this.count(list)} cut — right-click a folder → Paste (Ctrl+V)`); },
  copy(list = this.picked()) { if (!list.length) return; this.clip = { mode: 'copy', paths: list }; this.render(); toast(`📋 ${this.count(list)} copied — right-click a folder → Paste (Ctrl+V)`); },
  // a name in dir that isn't taken: "name.ext", else "name (2).ext" … (as a copy gets; nothing is replaced)
  freeName(dir, base) {
    const dot = base.lastIndexOf('.'), stem = dot > 0 ? base.slice(0, dot) : base, ext = dot > 0 ? base.slice(dot) : '';
    for (let i = 1; ; i++) { const p = this.join(dir, i === 1 ? base : `${stem} (${i})${ext}`); if (!this.item(p)) return p; }
  },
  count(list) { return list.length === 1 ? `“${this.base(list[0])}”` : `${list.length} items`; },
  async paste(dir = this.pasteDir()) {
    const c = this.clip; if (!c) return;
    if (this.item(dir)?.linked || this.item(dir)?.link) return toast('Paste into one of your own folders — linked folders are only shown here', true);
    let done = 0; const errs = [];
    for (const p of c.paths) {
      try {
        if (c.mode === 'copy') await api('POST', '/api/ref/copy', { from: p, to_dir: dir });
        else { if (this.parent(p) === dir) continue; await api('POST', '/api/ref/move', { from: p, to: this.freeName(dir, this.base(p)) }); }
        done++;
      } catch (err) { errs.push(`${this.base(p)}: ${err.message}`); }
    }
    if (c.mode === 'cut') this.clip = null; // moved: nothing left to paste
    if (dir) this.open.add(dir);
    this.multi = new Set(); this.loaded = ''; this.persist(); await this.load();
    errs.length ? toast(`${done ? `${c.mode === 'copy' ? 'Copied' : 'Moved'} ${done}. ` : ''}${errs.join(' · ')}`, true) : toast(`${c.mode === 'copy' ? '📋 Copied' : '✂ Moved'} ${done} into ${dir || 'All folders'}`);
  },
  async moveMany(list = this.picked()) {
    if (list.some(p => this.item(p)?.linked)) return toast('Files inside a linked folder can only be copied — move them in Explorer', true);
    const dir = await this.pickFolder(`Move ${this.count(list)} to…`, list); if (dir === null) return;
    this.clip = { mode: 'cut', paths: list }; await this.paste(dir);
  },
  async removeMany(list = this.picked()) {
    if (list.length === 1) { this.sel = list[0]; return this.remove(); }
    if (list.some(p => this.item(p)?.linked)) return toast('Files inside a linked folder are not deleted from here — use Explorer', true);
    if (!await askYes(`Delete these ${list.length} items (folders with everything in them)?\n\n${list.slice(0, 8).map(p => '• ' + p).join('\n')}${list.length > 8 ? '\n…' : ''}\n\nThey are moved to "reference-deleted" in your data folder, so they can still be recovered.`)) return;
    const errs = [];
    for (const p of list.filter(p => !list.some(q => q !== p && p.startsWith(q + '/')))) { // a folder takes what is inside it
      try { await api('DELETE', '/api/ref/file?path=' + encodeURIComponent(p)); } catch (err) { errs.push(`${this.base(p)}: ${err.message}`); }
    }
    this.multi = new Set(); this.sel = ''; this.loaded = ''; this.dirty = false; this.persist(); await this.load();
    errs.length ? toast(errs.join(' · '), true) : toast(`🗑 Deleted ${list.length} items (kept in reference-deleted)`);
  },
  compareMany(list = this.picked()) { if (this.canCompare(list)) Compare.open(Compare.ref(list[0]), Compare.ref(list[1])); },
  // a list of your folders to choose from (QuietSignal's own box)
  pickFolder(title, moving = []) {
    const dirs = ['', ...this.items.filter(i => i.dir && !i.linked && !i.link && !moving.some(m => i.path === m || i.path.startsWith(m + '/'))).map(i => i.path)].sort((a, b) => a.localeCompare(b));
    return new Promise(done => {
      const d = Object.assign(document.createElement('dialog'), { className: 'askyes refpick' });
      d.innerHTML = `<div class="ask-head"><span class="ask-logo">Q</span>QuietSignal</div><h3>${esc(title)}</h3>
        <input type="search" class="rp-find" placeholder="Find a folder"><div class="rp-list">${dirs.map(p => `<button type="button" data-to="${esc(p)}" style="padding-left:${10 + (p ? p.split('/').length - 1 : 0) * 14}px">📁 ${esc(p ? this.base(p) : 'All folders (top)')}</button>`).join('')}</div>
        <div class="row end"><button type="button" data-to-cancel>Cancel</button></div>`;
      document.body.append(d);
      const finish = v => { d.close(); d.remove(); done(v); };
      d.addEventListener('click', e => { if (e.target.closest('[data-to-cancel]')) return finish(null); const b = e.target.closest('[data-to]'); if (b) finish(b.dataset.to); });
      d.addEventListener('cancel', e => { e.preventDefault(); finish(null); });
      d.querySelector('.rp-find').addEventListener('input', e => { const q = e.target.value.toLowerCase(); d.querySelectorAll('[data-to]').forEach(b => { b.hidden = q && !b.dataset.to.toLowerCase().includes(q); }); });
      d.showModal(); d.querySelector('.rp-find').focus();
    });
  },
  menuItems() {
    const list = this.picked(), it = list.length === 1 ? this.item(list[0]) : null, n = list.length;
    const anyLinked = list.some(p => this.item(p)?.linked), clip = this.clip;
    const pasteTo = this.pasteDir(), pasteHere = clip && !this.item(pasteTo)?.linked && !this.item(pasteTo)?.link
      ? [[`📋 Paste ${clip.paths.length > 1 ? clip.paths.length + ' items' : '“' + this.base(clip.paths[0]) + '”'} into ${pasteTo ? this.base(pasteTo) : 'All folders'}\tCtrl+V`, () => this.paste()]] : [];
    if (!n) return [...pasteHere, ...(pasteHere.length ? ['-'] : []), ['📁 New folder…', () => this.newFolder()], ['📄 New file…', () => this.newFile()], ['🔗 Link to a path…', () => this.linkPath()]];
    const items = [];
    if (it && !it.dir && !it.missing) items.push(['↗ Open (in its default program)', () => api('POST', '/api/ref/open', { path: it.path }).then(r => toast('Opening ' + r.path.split(/[\\/]/).pop())).catch(err => toast(err.message, true))]);
    if (this.canCompare(list)) items.push([`⇆ Compare these two ${this.isDir(list[0]) ? 'folders' : 'files'}`, () => this.compareMany(list)]);
    if (items.length) items.push('-');
    if (!anyLinked) items.push([`✂ Cut${n > 1 ? ` (${n})` : ''}\tCtrl+X`, () => this.cut(list)]);
    items.push([`📋 Copy${n > 1 ? ` (${n})` : ''}\tCtrl+C`, () => this.copy(list)], ...pasteHere);
    if (!anyLinked) items.push([`📂 Move to…`, () => this.moveMany(list)]);
    items.push('-');
    if (it && !it.dir) items.push([`⇆ Compare with a file on this PC…`, async () => { const r = await api('POST', '/api/local/pickfile', { key: 'ref-compare-file' }).catch(err => (toast(err.message, true), {})); if (r.ok) Compare.open(Compare.ref(it.path), Compare.local(r.path)); }]);
    if (it?.dir) items.push(['📁 New folder here…', () => this.newFolder()], ['📄 New file here…', () => this.newFile()], ['🔗 Link to a path here…', () => this.linkPath()]);
    if (n === 1) items.push(['📂 Open in Explorer', () => api('POST', '/api/ref/reveal', { path: list[0] })]);
    if (it?.link) items.push('-', ['✎ Rename link…\tF2', () => this.rename()], ['🗑 Remove link (files stay)', () => this.remove()]);
    else if (!anyLinked) items.push('-', ...(n === 1 ? [['✎ Rename…\tF2', () => this.rename()]] : []), [`🗑 Delete${n > 1 ? ` (${n})` : ''}\tDel`, () => this.removeMany(list)]);
    return items;
  },
  renderMulti(el) {
    const list = this.picked(), files = list.filter(p => !this.isDir(p)).length, size = list.reduce((t, p) => t + (this.item(p)?.size || 0), 0);
    el.innerHTML = `<div class="ghead"><h3>${list.length} items selected</h3><span class="muted tiny">${files} file${files === 1 ? '' : 's'}, ${list.length - files} folder${list.length - files === 1 ? '' : 's'}${files ? ' · ' + fmtSize(size) : ''}</span></div>
      <div class="row ref-multi">${this.canCompare(list) ? `<button class="primary" data-rm="compare">⇆ Compare these two</button>` : ''}<button data-rm="cut">✂ Cut</button><button data-rm="copy">📋 Copy</button><button data-rm="move">📂 Move to…</button><button data-rm="delete" class="danger">🗑 Delete</button></div>
      <div class="gsec">${list.map(p => `<div class="grow">${this.icon(this.item(p) || { dir: this.isDir(p) })} ${esc(p)}</div>`).join('')}</div>
      <p class="muted tiny">Ctrl+click adds or removes one · Shift+click selects a range · right-click for more · Ctrl+C / Ctrl+X / Ctrl+V · Del</p>`;
  },
});
$('#refDetail').addEventListener('click', e => {
  const b = e.target.closest('[data-rm]'); if (!b) return;
  ({ compare: () => Ref.compareMany(), cut: () => Ref.cut(), copy: () => Ref.copy(), move: () => Ref.moveMany(), delete: () => Ref.removeMany() })[b.dataset.rm]?.();
});
// the keys Explorer uses, while the Folders page is open and you aren't typing
document.addEventListener('keydown', e => {
  if (!$('#view-ref')?.classList.contains('active') || e.target.closest?.('input, textarea, select, [contenteditable="true"], .CodeMirror, dialog[open]')) return;
  const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
  const act = mod && k === 'c' ? () => Ref.copy() : mod && k === 'x' ? () => Ref.cut() : mod && k === 'v' ? () => Ref.paste()
    : mod && k === 'a' ? () => { Ref.multi = new Set(Ref.shown()); Ref.render(); } : !mod && k === 'delete' ? () => Ref.removeMany()
    : !mod && k === 'f2' ? () => Ref.rename() : k === 'escape' && (Ref.clip || Ref.multi.size > 1) ? () => { Ref.clip = null; Ref.select(Ref.sel); } : null;
  if (act) { e.preventDefault(); act(); }
});
// ▶ Run steps: a Markdown runbook as steps for the SSH tab you have open (runbook.js)
$('#refDetail').addEventListener('click', e => { if (e.target.closest('[data-runbook]') && Ref.cm) Runbook.open(Ref.base(Ref.sel), Ref.cm.getValue()); });

