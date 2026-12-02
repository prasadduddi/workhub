'use strict';
// Files extras: ✎ edit a remote text file in QuietSignal (Save writes it back; the old
// one is kept as <name>.bak; PROD asks), and ⇄ copy files between two servers open in
// Files — ⋯ → Copy to another server, or drag them onto that server's tab.

const RemoteEdit = {
  modeFor(name) {
    const x = name.toLowerCase().split('.').pop();
    return { sh: 'shell', bash: 'shell', ksh: 'shell', profile: 'shell', properties: 'properties', conf: 'properties', cfg: 'properties', ini: 'properties', env: 'properties',
      json: 'javascript', js: 'javascript', xml: 'htmlmixed', html: 'htmlmixed', sql: 'text/x-plsql', py: 'python', pl: 'perl', yml: null, yaml: null }[x] ?? null;
  },
  async open(f) {
    const sid = Remote.sid, e = Remote.entry, p = Remote.join(f.name);
    let text;
    try { text = (await api('GET', `/api/sftp/text?sid=${sid}&path=${encodeURIComponent(p)}`)).text; } catch (err) { return toast(err.message, true); }
    let d = $('#redDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'redDlg', className: 'red-dlg' });
      d.innerHTML = `<div class="rb-head"><b id="redTitle"></b><span class="spacer"></span><span class="muted tiny">Save keeps the old one as .bak</span>
        <button type="button" class="primary" data-red="save">💾 Save to the server</button><button type="button" data-red="close">Close</button></div><div id="redHost" class="red-host"></div>`;
      document.body.append(d);
      this.cm = makeEditor($('#redHost', d), {});
      d.addEventListener('click', ev => { const b = ev.target.closest('[data-red]'); if (b) b.dataset.red === 'save' ? this.save() : this.close(); });
      d.addEventListener('cancel', ev => { ev.preventDefault(); this.close(); });
      this.cm.addKeyMap({ 'Ctrl-S': () => this.save(), 'Cmd-S': () => this.save() });
    }
    this.cur = { sid, e, p, orig: text };
    $('#redTitle', d).textContent = `✎ ${p} — ${rowName(e)}${isProd(e) ? ' (PROD)' : ''}`;
    this.cm.setOption('mode', this.modeFor(f.name));
    this.cm.setValue(text); this.cm.clearHistory();
    d.showModal(); setTimeout(() => { this.cm.refresh(); this.cm.focus(); }, 30);
  },
  async save() {
    const c = this.cur, text = this.cm.getValue();
    if (text === c.orig) return toast('No changes');
    if (isProd(c.e) && !await askYes(`⚠ PROD — save ${c.p} on ${prodName(c.e)}?\n\nThe old one is kept as ${c.p.split('/').pop()}.bak.`)) return;
    try {
      const r = await api('POST', '/api/sftp/text', { sid: c.sid, path: c.p, text, prod_ok: isProd(c.e) });
      c.orig = text; toast(`Saved — the old one is ${r.backup.split('/').pop()}`);
      if (Remote.sid === c.sid) Remote.load(Remote.path);
    } catch (err) { toast(err.message, true); }
  },
  async close() {
    if (this.cur && this.cm.getValue() !== this.cur.orig && !await askYes('Close without saving your changes?')) return;
    $('#redDlg').close();
  },
};

// ⇄ copy to another open server (into the folder that tab is in)
async function copyToServer(tab, names = Remote.selected().map(f => f.name)) {
  if (!names.length) return toast('Select files first', true);
  const to = tab, toDir = tab === Remote.tab ? Remote.path : tab.path;
  if (to === Remote.tab) return toast('That is this server — pick another tab', true);
  if (isProd(to.entry) && !await askYes(`⚠ PROD — copy ${names.length} item${names.length > 1 ? 's' : ''} to ${prodName(to.entry)}, into ${toDir}?\n\n${names.slice(0, 10).join('\n')}${names.length > 10 ? '\n…' : ''}`)) return;
  toast(`Copying ${names.length} item${names.length > 1 ? 's' : ''} to ${rowName(to.entry)}…`);
  try {
    const r = await api('POST', '/api/sftp/copy', { from: Remote.sid, to: to.sid, dir: Remote.path, names, to_dir: toDir, prod_ok: isProd(to.entry) });
    toast(`⇄ Copied ${r.files} file${r.files === 1 ? '' : 's'} to ${rowName(to.entry)} (${toDir})`);
  } catch (err) { toast(err.message, true); }
}

// ⋯ menu of the Files page: Edit (one text file), Copy to another server ▸
$('#remotePane').addEventListener('click', e => {
  const m = e.target.closest('[data-ftpmore]'); if (!m) return;
  setTimeout(() => {
    const menu = $('#ctxMenu'); if (menu.hidden) return;
    const sel = Remote.selected(), others = Remote.tabs.filter(t => t !== Remote.tab);
    const add = [...(sel.length === 1 && !sel[0].dir ? [['✎ Edit in QuietSignal…', () => RemoteEdit.open(sel[0])]] : []),
      ...(others.length && sel.length ? [['⇄ Copy to another server', null, others.map(t => [`${rowName(t.entry)} — ${t.path || '/'}`, () => copyToServer(t)])]] : [])];
    if (!add.length) return;
    const r = m.getBoundingClientRect();
    Tree.showMenu({ clientX: r.left - 120, clientY: r.bottom }, [...add, '-', ['Rename…', () => $('#remotePane [data-act=rename]').click()], ['Delete…', () => $('#remotePane [data-act=delete]').click()]]);
  }, 10);
});

// drag files onto another server's tab: copied there
Remote.dragRows = true;
$('#remotePane').addEventListener('dragstart', e => {
  const row = e.target.closest('.listing .frow'); if (!row) return;
  const n = row.dataset.n, names = Remote.sel.has(n) ? Remote.selected().map(f => f.name) : [n];
  e.dataTransfer.setData('text/x-qs-files', JSON.stringify(names)); e.dataTransfer.effectAllowed = 'copy';
});
$('#remotePane').addEventListener('dragover', e => { const t = e.target.closest('.ftab'); if (t && e.dataTransfer.types.includes('text/x-qs-files')) { e.preventDefault(); t.classList.add('dropinto'); } });
$('#remotePane').addEventListener('dragleave', e => e.target.closest('.ftab')?.classList.remove('dropinto'));
$('#remotePane').addEventListener('drop', e => {
  const t = e.target.closest('.ftab'); if (!t || !e.dataTransfer.types.includes('text/x-qs-files')) return;
  e.preventDefault(); t.classList.remove('dropinto');
  const tab = Remote.tabs[+t.dataset.ftab]; if (tab) copyToServer(tab, JSON.parse(e.dataTransfer.getData('text/x-qs-files')));
});
