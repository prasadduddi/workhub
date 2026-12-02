'use strict';
// SSH terminal extras: 🎨 words coloured in the output (ERROR red, WARN yellow, and
// your own words), 🗂 saved sets of terminals opened together, and ⚡ snippets —
// a server's saved commands, typed into its terminal from the tree.

// ---- 🎨 colour words as the output arrives (only the text: escape codes are left alone) ----
const TermColour = {
  on() { return !S.settings?.no_term_colour; },
  RED: '\x1b[1;31m', YELLOW: '\x1b[1;33m', OFF: '\x1b[22;39m',
  // built in: case as written (so "0 errors" in normal text stays plain)
  base: [[/\b(?:ERROR|FATAL|SEVERE|CRITICAL|FAILED|FAILURE|Exception|ORA-\d{5})\b|\b[A-Z]\w*(?:Exception|Error)\b/g, 'RED'], [/\b(?:WARN|WARNING)\b/g, 'YELLOW']],
  // yours (Settings → Connections): one per line, any case; ~word is yellow
  rules() {
    const src = S.settings?.term_words || '';
    if (this.cache?.src === src) return this.cache.rules;
    const esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), b = w => /^\w/.test(w) ? '\\b' : '', e = w => /\w$/.test(w) ? '\\b' : '';
    const words = src.split('\n').map(w => w.trim()).filter(Boolean);
    const mk = (list, col) => list.length ? [[new RegExp(list.map(w => b(w) + esc(w) + e(w)).join('|'), 'gi'), col]] : [];
    const rules = [...this.base, ...mk(words.filter(w => !w.startsWith('~')), 'RED'), ...mk(words.filter(w => w.startsWith('~')).map(w => w.slice(1).trim()).filter(Boolean), 'YELLOW')];
    this.cache = { src, rules };
    return rules;
  },
  paint(t, bytes) {
    t.dec ||= new TextDecoder();
    const s = t.dec.decode(bytes, { stream: true }); // a character split between two pieces is kept for the next
    // text between escape sequences only; a piece with an unfinished escape at its end is left as it is
    return s.split(/(\x1b(?:\[[0-?]*[ -/]*[@-~]|\][^\x07\x1b]*(?:\x07|\x1b\\)|[@-Z\\-_]))/).map((part, i) => {
      if (i % 2 || !part || part.includes('\x1b')) return part;
      for (const [re, col] of this.rules()) part = part.replace(re, m => this[col] + m + this.OFF);
      return part;
    }).join('');
  },
  async editWords() {
    let d = $('#twDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'twDlg', className: 'standup-dlg' });
      d.innerHTML = `<h3>🎨 Words coloured in SSH terminals</h3>
        <p class="muted tiny">Always: <b style="color:#d32f2f">ERROR FATAL SEVERE CRITICAL FAILED …Exception ORA-00000</b> and <b style="color:#b45309">WARN WARNING</b>. Add your own, one per line (any case) — red, or yellow when it starts with ~ (e.g. ~timeout). Payment IDs, a host name, a queue…</p>
        <textarea id="twText" rows="8" style="width:100%" spellcheck="false" placeholder="DECLINED&#10;~timeout&#10;settlement failed"></textarea>
        <div class="row"><span class="spacer"></span><button type="button" class="primary" data-tw="save">Save</button><button type="button" data-tw="close">Cancel</button></div>`;
      document.body.append(d);
      d.addEventListener('click', async e => {
        const b = e.target.closest('[data-tw]'); if (!b) return;
        if (b.dataset.tw === 'save') { await saveSettings({ term_words: $('#twText').value.trim() }); toast('Saved — new output is coloured with them'); }
        d.close();
      });
    }
    $('#twText').value = S.settings.term_words || ''; d.showModal(); $('#twText').focus();
  },
};

// ---- 🗂 sets of terminals: save the open ones under a name, open them again together ----
const TermSets = {
  list() { return S.settings.term_sets || []; },
  menu(btn) {
    const r = btn.getBoundingClientRect(), open = [...new Set(Term.tabs.filter(t => !t.local).map(t => t.entry.id))].filter(byId);
    Tree.showMenu({ clientX: r.left, clientY: r.bottom + 4 }, ['#Sets of terminals', ...this.list().map(s => [`▶ ${s.name} (${s.ids.length})`, () => this.open(s)]),
      ...(this.list().length ? [] : [['No sets yet — open the servers, then save them as a set', null]]), '-',
      [`💾 Save the ${open.length || ''} open terminal${open.length === 1 ? '' : 's'} as a set…`, open.length ? () => this.save(open) : null],
      ...(this.list().length ? [['Remove a set', null, this.list().map((s, i) => [s.name, async () => { if (await askYes(`Remove the set “${s.name}”? (The connections stay.)`)) await saveSettings({ term_sets: this.list().filter((_, j) => j !== i) }); }])]] : [])]);
  },
  async save(ids) {
    const name = (await askText(`Name for this set of ${ids.length} terminal${ids.length > 1 ? 's' : ''} (e.g. Morning checks)`, '', 'Save'))?.trim();
    if (!name) return;
    await saveSettings({ term_sets: [...this.list().filter(s => s.name !== name), { name, ids }] });
    toast(`Saved “${name}” — 🗂 opens them together`);
  },
  async open(set) {
    const list = set.ids.map(byId).filter(e => e && canSSH(e));
    if (!list.length) return toast('Those connections are gone', true);
    const prod = list.filter(isProd);
    if (prod.length && !await askYes(`⚠ PROD — “${set.name}” opens terminals on ${prod.length} production server${prod.length > 1 ? 's' : ''}:\n\n${prod.map(e => '• ' + prodName(e)).join('\n')}\n\nOpen them?`)) return;
    for (const e of list) await Term.open(e, { confirmed: true });
    toast(`Opened “${set.name}”: ${list.length} terminal${list.length > 1 ? 's' : ''}`);
  },
};

// ---- ⚡ snippets: a server's saved commands ("Label :: command", or just the command), one per line ----
const SrvSnips = {
  of(e) {
    return (e.extra?.snippets || '').split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('#'))
      .map(l => { const i = l.indexOf(' :: '); return i > 0 ? { label: l.slice(0, i).trim(), cmd: l.slice(i + 4).trim() } : { label: l.length > 50 ? l.slice(0, 48) + '…' : l, cmd: l }; });
  },
  menuItem(e) {
    const list = this.of(e), edit = ['✎ Edit snippets…', () => this.edit(e)];
    return list.length ? ['⚡ Snippets', null, [...list.map(s => [s.label, () => this.send(e, s.cmd)]), '-', edit]] : ['⚡ Snippets…', () => this.edit(e)];
  },
  edit(e) { openEntryDialog(e); setTimeout(() => { entryMore?.(true); $('#entryForm').snippets?.focus(); }, 50); },
  // typed into its terminal with Enter: the one open (the visible one first), else a new one once it is ready
  async send(e, cmd) {
    if (isProd(e) && !await askYes(`⚠ PROD — run this on ${prodName(e)}?\n\n${cmd}`)) return;
    const open = Term.tabs.filter(t => !t.local && !t.closed && t.entry.id === e.id);
    const t = open.find(x => x === Term.active) || open[0];
    const type = x => { for (const line of cmd.split('\n')) x.ws.send(JSON.stringify({ t: 'd', d: line + '\r' })); show('terminal'); Term.activate(x); };
    if (t) return type(t);
    const before = new Set(Term.tabs);
    await Term.open(e, { confirmed: true });
    const n = Term.tabs.find(x => !before.has(x)); if (!n) return;
    const wait = Date.now();
    const go = () => { if (!n.closed && n.ws?.readyState === 1 && n.seen) return setTimeout(() => type(n), 800); if (Date.now() - wait < 20000) setTimeout(go, 300); };
    go();
  },
};

document.addEventListener('click', e => {
  if (e.target.closest('#termSets')) { const b = e.target.closest('#termSets'); setTimeout(() => TermSets.menu(b)); }
});

// ---- 📌 post terminal output to a thread (the selection, or what's on screen; passwords hidden there) ----
const TermPost = {
  text(t) {
    const sel = t.term.getSelection();
    if (sel.trim()) return sel;
    const b = t.term.buffer.active, rows = [];
    for (let i = b.viewportY; i < b.viewportY + t.term.rows; i++) rows.push(b.getLine(i)?.translateToString(true) ?? '');
    return rows.join('\n').replace(/\s+$/, '');
  },
  async post(btn) {
    const t = Term.active; if (!t) return toast('Open a terminal first', true);
    const text = this.text(t); if (!text.trim()) return toast('Nothing to post', true);
    if (!Work.list.length) await Work.loadList();
    const from = t.local ? 'This PC' : rowName(t.entry);
    Work.pick(btn ? { target: btn } : { clientX: 300, clientY: 120 }, async (id, title) => {
      try { await Work.post('capture', { text, from }, id); toast(`📌 Posted ${text.split('\n').length} line${text.includes('\n') ? 's' : ''} to “${title}”`); } catch (err) { toast(err.message, true); }
    });
  },
};

// ---- 📍 a marker line in your view (nothing is sent): where you were before a restart ----
function termMark() {
  const t = Term.active; if (!t) return;
  const at = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  t.term.write(`\r\n\x1b[30;46m ──────── 📍 ${at} ──────── \x1b[0m\r\n`);
  t.term.focus();
}

// ---- 🕘 command history across servers (⚙ Settings → Connections; off unless switched on) ----
const CmdHist = {
  on() { return !!S.settings?.cmd_history_on; },
  // what you type, as you type it; arrows / Tab (the shell edits the line) → the screen line is read at Enter instead
  feed(t, d) {
    if (t.local || !this.on()) return;
    const h = t.hl ||= { typed: '', odd: false };
    if (d.startsWith('\x1b')) { h.odd = true; return; } // arrows, Home, End…
    for (const ch of d) {
      if (ch === '\r') { this.enter(t); continue; }
      if (ch === '\x7f' || ch === '\b') { h.typed = h.typed.slice(0, -1); continue; }
      if (ch === '\x03' || ch === '\x15') { h.typed = ''; h.odd = false; continue; } // Ctrl+C, Ctrl+U
      if (ch < ' ') { h.odd = true; continue; } // Tab and other keys the shell acts on
      h.typed += ch;
    }
  },
  screenLine(t) {
    const b = t.term.buffer.active; let r = b.baseY + b.cursorY, s = b.getLine(r)?.translateToString(true) || '';
    while (r > 0 && b.getLine(r)?.isWrapped) { r--; s = (b.getLine(r)?.translateToString(true) || '') + s; }
    return s;
  },
  enter(t) {
    const h = t.hl, line = this.screenLine(t);
    const cmd = (h.odd ? line.replace(/^.*?[$#>%]\s+/, '') : h.typed).trim();
    t.hl = { typed: '', odd: false };
    if (!cmd || /pass(word|phrase|code)|\bPIN\b|secret|token/i.test(line)) return; // never what is typed at a password prompt
    if (typeof secretsIn === 'function' && secretsIn(cmd).length) return; // nor a line with a password in it
    api('POST', '/api/cmdhist', { entry: t.entry.id, cmd }).catch(() => {});
  },
  async open() {
    let d = $('#cmdHistDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'cmdHistDlg', className: 'standup-dlg' });
      d.innerHTML = `<h3>🕘 Your commands</h3><div class="row"><input type="search" id="chFind" placeholder="Find a command or server…" style="flex:1" autocomplete="off"><label class="check"><input type="checkbox" id="chHere"> only this server</label></div>
        <div class="ch-list"></div><div class="row"><span class="muted tiny" id="chNote"></span><span class="spacer"></span><button type="button" data-ch="clear" class="danger">🗑 Clear all</button><button type="button" data-ch="close">Close</button></div>`;
      document.body.append(d);
      $('#chFind', d).addEventListener('input', () => this.draw());
      $('#chHere', d).addEventListener('change', () => this.draw());
      d.addEventListener('click', async e => {
        const b = e.target.closest('[data-ch]'); if (!b) return;
        const it = this.items[+b.dataset.i];
        if (b.dataset.ch === 'close') return d.close();
        if (b.dataset.ch === 'clear') { if (await askYes('Clear the whole command history?')) { await api('DELETE', '/api/cmdhist'); this.items = []; this.draw(); } return; }
        if (b.dataset.ch === 'copy') return copyText(it.cmd, 'Command copied');
        if (b.dataset.ch === 'send') {
          const t = Term.active; if (!t || t.closed) return toast('Open a terminal first', true);
          if (!t.local && isProd(t.entry) && !await askYes(`⚠ PROD — run this on ${prodName(t.entry)}?\n\n${it.cmd}`)) return;
          t.ws.send(JSON.stringify({ t: 'd', d: it.cmd + '\r' })); d.close(); t.term.focus();
        }
      });
    }
    this.items = await api('GET', '/api/cmdhist').catch(() => []);
    $('#chNote', d).textContent = this.on() ? 'Kept on this PC only. Never what you type at a password prompt.' : 'Off — switch it on in ⚙ Settings → Connections → Keep my command history.';
    $('#chHere', d).checked = !!(Term.active && !Term.active.local);
    this.draw(); d.showModal(); $('#chFind', d).focus();
  },
  draw() {
    const d = $('#cmdHistDlg'), q = $('#chFind', d).value.trim().toLowerCase(), here = $('#chHere', d).checked && Term.active && !Term.active.local ? Term.active.entry.id : '';
    const shown = this.items.map((it, i) => ({ ...it, i, e: byId(it.entry) })).filter(it => (!here || it.entry === here) && (!q || (it.cmd + ' ' + (it.e ? rowName(it.e) + ' ' + it.e.host : '')).toLowerCase().includes(q))).slice(0, 300);
    $('.ch-list', d).innerHTML = shown.length ? shown.map(it => `<div class="ch-row"><code>${esc(it.cmd)}</code><span class="muted tiny">${esc(it.e ? rowName(it.e) : '(deleted)')} · ${esc(fmtTime(it.at))}</span><span class="spacer"></span><button type="button" class="icon" data-ch="send" data-i="${it.i}" title="Type it into the open terminal (with Enter)">▶</button><button type="button" class="icon" data-ch="copy" data-i="${it.i}" title="Copy">📋</button></div>`).join('')
      : `<div class="empty">${this.items.length ? 'No match.' : 'No commands kept yet.'}</div>`;
  },
};

document.addEventListener('click', e => {
  const b = e.target.closest('#termPost, #termMark, #termHist'); if (!b) return;
  if (b.id === 'termPost') TermPost.post(b);
  if (b.id === 'termMark') termMark();
  if (b.id === 'termHist') CmdHist.open();
});
