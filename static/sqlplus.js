'use strict';
// SQL page, TOAD-like: ✨ Format (Ctrl+Shift+F), table / column names offered as you
// type (Ctrl+Space, and after "alias."), and the results grid sorted by a click on a
// heading and filtered by typing. Colours: style.css (.sql-editor).

// ---- ✨ Format: keywords in capitals, one clause per line, AND / OR and select columns indented ----
const SqlFormat = {
  KW: new Set(('select from where and or not group by order having join inner left right full outer cross on as in is null like between exists union all '
    + 'insert into values update set delete merge using matched when then else end case distinct with limit offset fetch first next rows row only asc desc '
    + 'create table view index alter drop add constraint primary key foreign references default begin declare commit rollback over partition '
    + 'count sum min max avg nvl coalesce decode to_char to_date trunc sysdate rownum minus intersect').split(' ')),
  CLAUSE: new Set(['SELECT', 'FROM', 'WHERE', 'GROUP', 'ORDER', 'HAVING', 'UNION', 'MINUS', 'INTERSECT', 'INSERT', 'UPDATE', 'DELETE', 'SET', 'VALUES', 'MERGE', 'USING', 'WITH']),
  JOINS: new Set(['LEFT', 'RIGHT', 'INNER', 'FULL', 'CROSS', 'JOIN']),
  format(sql) {
    const toks = sql.match(/'(?:''|[^'])*'|"[^"]*"|--[^\n]*|\/\*[\s\S]*?\*\/|\s+|[\w$#.]+|[^\s\w]/g) || [];
    const words = toks.filter(x => !/^\s+$/.test(x));
    let out = '', depth = 0, between = false, selectAt = -1, prev = '';
    const ind = d => '\n' + '    '.repeat(d);
    words.forEach((w, i) => {
      const U = w.toUpperCase(), isWord = /^[\w$#]+$/.test(w), kw = isWord && this.KW.has(w.toLowerCase());
      let tok = kw ? U : w, sep = out && !/[(.]$/.test(out) && !/^[,).;]$/.test(w) ? ' ' : '';
      if (kw && this.CLAUSE.has(U) && out) sep = ind(depth);
      if (kw && this.JOINS.has(U) && !this.JOINS.has(prev) && prev !== 'OUTER') sep = ind(depth);
      if (kw && (U === 'AND' || U === 'OR')) { if (between && U === 'AND') between = false; else sep = ind(depth) + '    '; }
      if (U === 'BETWEEN') between = true;
      if (U === 'SELECT') selectAt = depth;
      if (U === 'FROM' && selectAt === depth) selectAt = -1;
      if (w === '(') depth++;
      if (w === ')') depth = Math.max(0, depth - 1);
      if (prev === ',' && selectAt === depth) sep = ind(depth) + '    ';
      if (prev === ';') sep = '\n\n';
      if (w.startsWith('--')) tok = w + '\n';
      if (out.endsWith('\n') && sep === ' ') sep = '    '.repeat(depth);
      out += sep + tok;
      prev = isWord ? U : w;
    });
    return out.replace(/[ \t]+\n/g, '\n').trim() + '\n';
  },
  run(cm = SQL.cm) {
    const sel = cm.somethingSelected();
    const text = sel ? cm.getSelection() : cm.getValue();
    if (!text.trim()) return;
    const f = this.format(text);
    sel ? cm.replaceSelection(f) : cm.setValue(f);
    cm.focus();
  },
};

// ---- names offered as you type: tables (and views), and a table's columns after "name." or "alias." ----
const SqlAuto = {
  async tables(t) { return t.acTables ||= await api('GET', `/api/db/objects?sid=${t.sid}&filter=`).catch(() => []); },
  async columns(t, ref) {
    const tables = await this.tables(t);
    let [schema, table] = ref.includes('.') ? ref.split('.') : ['', ref];
    const hit = tables.find(o => o.name.toLowerCase() === table.toLowerCase() && (!schema || o.schema.toLowerCase() === schema.toLowerCase()));
    if (hit) { schema = hit.schema; table = hit.name; } else if (!schema) return [];
    const k = schema + '.' + table;
    t.acCols ||= {};
    return t.acCols[k] ||= await api('GET', `/api/db/columns?sid=${t.sid}&schema=${encodeURIComponent(schema)}&table=${encodeURIComponent(table)}`).catch(() => []);
  },
  // FROM / JOIN tables and their aliases in the editor's text
  aliases(text) {
    const m = {};
    for (const x of text.matchAll(/\b(?:from|join|update|into)\s+([\w$#."]+)(?:\s+(?:as\s+)?([A-Za-z_]\w*))?/gi)) {
      const ref = x[1].replace(/"/g, ''); m[ref.split('.').pop().toLowerCase()] = ref;
      if (x[2] && !SqlFormat.KW.has(x[2].toLowerCase())) m[x[2].toLowerCase()] = ref;
    }
    return m;
  },
  async show(cm, auto) {
    const t = SQL.active; if (!t?.sid) return auto ? undefined : toast('Connect to a database first', true);
    const cur = cm.getCursor(), before = cm.getLine(cur.line).slice(0, cur.ch);
    const dot = before.match(/([\w$#]+)\.([\w$#]*)$/), word = (dot ? dot[2] : (before.match(/([\w$#]*)$/) || ['', ''])[1]);
    if (auto && !dot && word.length < 2) return this.close();
    let cands;
    if (dot) {
      const ref = this.aliases(cm.getValue())[dot[1].toLowerCase()] || dot[1];
      cands = (await this.columns(t, ref)).map(c => ({ text: c.name, sub: c.type }));
    } else {
      const al = this.aliases(cm.getValue());
      const cols = (await Promise.all([...new Set(Object.values(al))].slice(0, 6).map(r => this.columns(t, r)))).flat().map(c => ({ text: c.name, sub: c.type }));
      cands = [...(await this.tables(t)).map(o => ({ text: o.name, sub: (o.type || '').toLowerCase() + (o.schema ? ' · ' + o.schema : '') })), ...cols];
    }
    const w = word.toLowerCase(), seen = new Set();
    cands = cands.filter(c => c.text.toLowerCase().startsWith(w) && c.text.toLowerCase() !== w && !seen.has(c.text) && seen.add(c.text)).slice(0, 50);
    if (!cands.length) return this.close();
    this.open(cm, cands, { line: cur.line, ch: cur.ch - word.length });
  },
  open(cm, cands, from) {
    this.close(); this.cm = cm; this.cands = cands; this.from = from; this.i = 0;
    const el = this.el = Object.assign(document.createElement('div'), { className: 'sqlac' });
    const at = cm.cursorCoords(true, 'page');
    Object.assign(el.style, { left: at.left + 'px', top: at.bottom + 2 + 'px' });
    document.body.append(el); this.draw();
    el.addEventListener('mousedown', e => { const r = e.target.closest('[data-ac]'); if (r) { e.preventDefault(); this.i = +r.dataset.ac; this.pick(); } });
    this.keys = { Up: () => this.move(-1), Down: () => this.move(1), Enter: () => this.pick(), Tab: () => this.pick(), Esc: () => this.close() };
    cm.addKeyMap(this.keys);
  },
  draw() { this.el.innerHTML = this.cands.map((c, i) => `<div data-ac="${i}" class="${i === this.i ? 'on' : ''}"><b>${esc(c.text)}</b> <span class="muted tiny">${esc(c.sub || '')}</span></div>`).join(''); this.el.querySelector('.on')?.scrollIntoView({ block: 'nearest' }); },
  move(d) { this.i = (this.i + d + this.cands.length) % this.cands.length; this.draw(); },
  pick() { const c = this.cands[this.i], cm = this.cm, to = cm.getCursor(); this.close(); cm.replaceRange(c.text, this.from, to); cm.focus(); },
  close() { if (this.el) { this.el.remove(); this.el = null; this.cm?.removeKeyMap(this.keys); } },
};

if (typeof SQL !== 'undefined' && SQL.cm) {
  SQL.cm.addKeyMap({ 'Ctrl-Space': cm => SqlAuto.show(cm, false), 'Ctrl-Shift-F': () => SqlFormat.run(), 'Cmd-Shift-F': () => SqlFormat.run() });
  SQL.cm.on('inputRead', (cm, ch) => { if (ch.text.join('') === '.' || SqlAuto.el) SqlAuto.show(cm, true); });
  SQL.cm.on('blur', () => setTimeout(() => SqlAuto.close(), 150));
  $('#sqlFormat')?.addEventListener('click', () => SqlFormat.run());
}
