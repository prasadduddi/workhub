'use strict';
// Jira page: tracked issues as a tree — each issue with its pull requests and
// its "CM-" items (sub-tasks / linked issues). Refreshed every 15 minutes.

const Jira = {
  issues: [], cfg: null, hasToken: false, detail: {}, open: new Set(JSON.parse((() => { try { return localStorage.getItem('jiraOpen') || '[]'; } catch { return '[]'; } })())),
  sel: null,

  async load() {
    const [list, c] = await Promise.all([api('GET', '/api/jira').catch(() => []), api('GET', '/api/jira/config').catch(() => ({}))]);
    this.issues = list || []; this.cfg = c.config || {}; this.hasToken = !!c.has_token;
    if (this.cfg.mode === 'browser') this.session = await api('GET', '/api/jira/browser').catch(() => ({}));
    if (typeof Menubar !== 'undefined') Menubar.applyNav(); // set up or not: shown in the sidebar or not
    this.render();
    if ($('#search').value.trim()) renderBoard(); // main search shows Jira issues too
    else if (typeof Today !== 'undefined') Today.render(Home.on()); // 📅 Today: my Jira issues
    if (typeof Cal !== 'undefined') Cal.render(); // CM windows
    if (typeof Work !== 'undefined' && Work.list.length) Work.renderList(); // "✓ ticket done" marks
  },
  persist() { try { localStorage.setItem('jiraOpen', JSON.stringify([...this.open])); } catch { /* ignore */ } },

  prBadge(s) { return s ? `<span class="prs ${s.toLowerCase()}">${esc(s.toLowerCase())}</span>` : ''; },

  render() {
    const browser = this.cfg?.mode === 'browser', ready = this.cfg?.base_url && (this.hasToken || browser);
    $('#jiraSetupHint').hidden = !!ready;
    $('#jiraSignBtn').hidden = !(browser && this.session?.available && this.session.checked && !this.session.signed_in);
    const q = $('#jiraFilter').value.trim().toLowerCase();
    const list = this.issues.filter(j => !q || [j.key, j.summary, j.status, j.assignee, ...j.prs.map(p => p.name + ' ' + p.repo), ...j.children.map(c => c.key + ' ' + c.summary), ...(j.kids || []).map(c => c.key + ' ' + c.summary)].join(' ').toLowerCase().includes(q));
    const prefix = this.cfg?.child_prefix || 'CM-';
    const node = (cls, key, depth, html, title = '') => `<div class="tnode jn ${cls} ${this.sel === key ? 'sel' : ''}" data-jk="${esc(key)}" style="padding-left:${8 + depth * 16}px" title="${esc(title)}">${html}</div>`;
    // Completed shows only stories and CMs: no sub-tasks or other work items.
    const storyOrCM = j => /^story$/i.test(j.type || '') || j.key.toUpperCase().startsWith(prefix.toUpperCase());
    const issueHTML = j => {
      const k = j.key, open = this.open.has(k) || !!q;
      let h = node('issue', 'i:' + k, 1, `<span class="tw" data-jtog="${esc(k)}">${open ? '▾' : '▸'}</span><span class="jkey">${esc(k)}</span><a class="jext" href="${esc(j.url)}" data-jlink="${esc(j.url)}" title="Open ${esc(k)} in Jira" aria-label="Open in Jira">↗</a> <span class="nm">${esc(j.summary || '')}</span>${j.status ? `<span class="jstat ${stCls(j.status)}">${esc(j.status)}</span>` : ''}${j.error ? '<span class="dot fail" title="' + esc(j.error) + '"></span>' : ''}`, j.error || j.summary);
      if (open) {
        const pOpen = this.open.has('p:' + k), cOpen = this.open.has('c:' + k);
        h += node('folder', 'p:' + k, 2, `<span class="tw" data-jtog="p:${esc(k)}">${j.prs.length ? (pOpen ? '▾' : '▸') : ''}</span>⇄ Pull requests <span class="n">${j.prs.length}</span>`);
        if (pOpen) h += j.prs.map((p, i) => node('pr', `pr:${k}:${i}`, 3, `${this.prBadge(p.status)} <span class="nm">${esc(p.name)}</span><small>${esc(p.repo || '')}</small>`, p.url)).join('');
        h += node('folder', 'c:' + k, 2, `<span class="tw" data-jtog="c:${esc(k)}">${j.children.length ? (cOpen ? '▾' : '▸') : ''}</span>☑ ${esc(prefix)} items <span class="n">${j.children.length}</span>`);
        if (cOpen) h += j.children.map((c, i) => node('child', `ch:${k}:${i}`, 3, `<span class="jkey">${esc(c.key)}</span><a class="jext" href="${esc(c.url)}" data-jlink="${esc(c.url)}" title="Open ${esc(c.key)} in Jira" aria-label="Open in Jira">↗</a> <span class="nm">${esc(c.summary)}</span><span class="jstat ${stCls(c.status)}">${esc(c.status)}</span>`, `${c.relation}: ${c.summary}`)).join('');
        // Child work items (all sub-tasks and children, any key): open unless closed by the user.
        const kids = j.done ? [] : j.kids || [], kOpen = !this.open.has('-k:' + k);
        if (kids.length) {
          h += node('folder', 'k:' + k, 2, `<span class="tw" data-jtog="-k:${esc(k)}">${kOpen ? '▾' : '▸'}</span>🧩 Child work items <span class="n">${kids.length}</span>`);
          if (kOpen) h += kids.map((c, i) => node('child', `kid:${k}:${i}`, 3, `<span class="jkey">${esc(c.key)}</span><a class="jext" href="${esc(c.url)}" data-jlink="${esc(c.url)}" title="Open ${esc(c.key)} in Jira" aria-label="Open in Jira">↗</a> <span class="nm">${esc(c.summary)}</span>${c.type ? `<small>${esc(c.type)}</small>` : ''}<span class="jstat ${stCls(c.status)}">${esc(c.status)}</span>`, `${c.relation}: ${c.summary}`)).join('');
        }
      }
      return h;
    };
    // Two folders: what's in progress, and Completed (newest first) with the same hierarchy inside.
    const active = list.filter(j => !j.done), done = list.filter(j => j.done && storyOrCM(j)).sort((a, b) => (b.resolved || '').localeCompare(a.resolved || ''));
    const folder = (key, label, items, defOpen) => {
      const open = !!q || (defOpen ? !this.open.has('-' + key) : this.open.has(key));
      return node('folder top', key, 0, `<span class="tw" data-jtog="${defOpen ? '-' : ''}${key}">${open ? '▾' : '▸'}</span>${label} <span class="n">${items.length}</span>`) + (open ? items.map(issueHTML).join('') : '');
    };
    $('#jiraTree').innerHTML = active.length || done.length
      ? folder('f:open', '📂 In progress', active, true) + folder('f:done', '✅ Completed', done, false)
      : `<div class="empty">${this.issues.length ? 'No matches.' : `No Jira issues yet — your tickets, their pull requests and CM changes show here.<br>Type a key (PAY-123) or paste a link above.<div class="empty-act">${this.cfg?.base_url ? '<button data-jempty="mine" class="primary">👤 Add my issues</button>' : '<button data-jempty="setup" class="primary">Set up Jira</button>'}</div>`}</div>`;
    this.renderDetail();
    if (typeof Board !== 'undefined') Board.render('jira');
  },

  find(key) {
    if (!key) return null;
    const [kind, k, i] = key.split(':');
    const j = this.issues.find(x => x.key === (kind === 'i' || kind === 'p' || kind === 'c' ? k : k));
    if (!j) return null;
    if (kind === 'pr') return { kind, j, item: j.prs[+i] };
    if (kind === 'ch') return { kind, j, item: j.children[+i] };
    if (kind === 'kid') return { kind: 'ch', j, item: (j.kids || [])[+i] };
    return { kind, j };
  },

  renderDetail() {
    const f = this.find(this.sel), el = $('#jiraDetail');
    if (!f) { // nothing selected: an overview of the open issues
      const open = this.issues.filter(j => !j.done && !j.error);
      el.innerHTML = ticketOverview(open.map(j => ({ sel: 'i:' + j.key, key: j.key, title: j.summary || '', state: j.status || '', changed: j.updated })), 'issue') || '<div class="empty">Select an issue, pull request or item on the left.<br>Double-click opens it in the browser.</div>'; return;
    }
    const j = f.j, d = f.kind === 'i' ? this.detail[j.key] : null, canWrite = this.cfg?.mode !== 'browser';
    if (f.kind === 'i' && !d && canWrite) this.loadDetail(j.key);
    // managing (only when pressed): the statuses it can move to, assign to me, comments
    const status = d?.transitions?.length
      ? `<select id="jiraTrans" title="Move it to another status in Jira"><option value="">${esc(j.status || '')}</option>${d.transitions.map(t => `<option value="${esc(t.id)}">→ ${esc(t.to)}${t.name !== t.to ? ` (${esc(t.name)})` : ''}</option>`).join('')}</select>`
      : `<span class="jstat ${stCls(j.status || '')}">${esc(j.status || '')}</span>`;
    const assign = d && !d.error ? `<button data-ja="assign" data-me="${d.mine ? '' : '1'}" title="${d.mine ? 'Take your name off it in Jira' : 'Assign it to you in Jira'}">${d.mine ? '🙅 Unassign me' : '🙋 Assign to me'}</button>` : '';
    const head = `<div class="ghead"><h3><a class="jkey" href="${esc(j.url)}" data-jlink="${esc(j.url)}" title="Open in Jira">${esc(j.key)}</a></h3>${status}<span class="spacer"></span>${assign}
      <button data-ja="thread" title="${typeof Work !== 'undefined' && Work.byJira(j.key) ? 'Open the task thread linked to this issue' : 'Start a task thread linked to this issue'}">🧵 ${typeof Work !== 'undefined' && Work.byJira(j.key) ? 'Thread' : 'Start thread'}</button><button data-ja="branch" title="A branch name for it: copy it, or create the branch in one of your repositories">⑂ Branch</button><button data-ja="cal" title="Add a change window for it to the Calendar (with a reminder)">📅 Change window…</button><button data-ja="open" data-url="${esc(j.url)}">Open in browser</button><button data-ja="refresh">↻ Refresh</button><button data-ja="remove" title="Stop tracking it in QuietSignal — nothing changes in Jira">Stop tracking</button></div>`;
    const info = `<div class="gsec"><a href="${esc(j.url)}" data-jlink="${esc(j.url)}" class="jsumlink"><b>${esc(j.summary || '')}</b></a><div class="muted tiny">${esc(j.type || '')}${j.assignee ? ' · ' + esc(j.assignee) : ''}${j.fetched ? ' · checked ' + esc(new Date(j.fetched).toLocaleString()) : ''}</div>
      ${j.error ? `<div class="dberr" style="margin-top:6px">⚠ ${esc(j.error)}</div>` : ''}</div>`;
    let body = '';
    if (f.kind === 'pr') body = `<div class="gsec"><h4>Pull request</h4><div class="grow">${this.prBadge(f.item.status)} <a href="${esc(f.item.url)}" target="_blank" rel="noopener">${esc(f.item.name)}</a></div><div class="muted tiny">${esc(f.item.repo || '')}${f.item.author ? ' · ' + esc(f.item.author) : ''}</div></div>`;
    else if (f.kind === 'ch') body = `<div class="gsec"><h4>${esc(f.item.relation)}</h4><div class="grow"><a class="jkey" href="${esc(f.item.url)}" data-jlink="${esc(f.item.url)}">${esc(f.item.key)}</a> <a href="${esc(f.item.url)}" target="_blank" rel="noopener">${esc(f.item.summary)}</a> <span class="jstat ${stCls(f.item.status)}">${esc(f.item.status)}</span></div><div class="muted tiny">${esc(f.item.type || '')}</div></div>`;
    else body = `<div class="gsec"><h4>Pull requests <span class="n">${j.prs.length}</span></h4>${j.prs.map(p => `<div class="grow">${this.prBadge(p.status)} <a href="${esc(p.url)}" target="_blank" rel="noopener">${esc(p.name)}</a> <span class="muted tiny">${esc(p.repo || '')}</span></div>`).join('') || '<div class="muted tiny">None found in Jira\'s development panel or links.</div>'}</div>
      <div class="gsec"><h4>🧩 Child work items <span class="n">${(j.kids || []).length}</span></h4>${(j.kids || []).map(c => `<div class="grow"><a class="jkey" href="${esc(c.url)}" data-jlink="${esc(c.url)}">${esc(c.key)}</a> <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.summary)}</a> ${c.type ? `<span class="muted tiny">${esc(c.type)}</span>` : ''} <span class="jstat ${stCls(c.status)}">${esc(c.status)}</span></div>`).join('') || '<div class="muted tiny">No sub-tasks or child issues.</div>'}</div>
      <div class="gsec"><h4>${esc(this.cfg?.child_prefix || 'CM-')} items <span class="n">${j.children.length}</span></h4>${j.children.map(c => `<div class="grow"><a class="jkey" href="${esc(c.url)}" data-jlink="${esc(c.url)}">${esc(c.key)}</a> <a href="${esc(c.url)}" target="_blank" rel="noopener">${esc(c.summary)}</a> <span class="jstat ${stCls(c.status)}">${esc(c.status)}</span> <span class="muted tiny">${esc(c.relation)}</span></div>`).join('') || '<div class="muted tiny">No sub-tasks or linked issues starting with that prefix.</div>'}</div>`;
    const comments = f.kind !== 'i' ? '' : !canWrite ? '<div class="gsec muted tiny">Status, comments and assigning need a Jira token (Jira settings) — the browser sign-in only reads.</div>'
      : `<div class="gsec"><h4>Comments <span class="n">${d ? d.comments.length : ''}</span></h4>
        ${!d ? '<div class="muted tiny">Loading…</div>' : d.comments.map(c => `<div class="ado-cmt"><div class="muted tiny"><b>${esc(c.by)}</b> · <span title="${esc(whenTitle(c.at))}">${esc(fmtTime(c.at))}</span></div><div class="jcmt">${esc(c.text)}</div></div>`).join('') || '<div class="muted tiny">No comments yet.</div>'}
        ${d?.error ? `<div class="muted tiny">⚠ ${esc(d.error)}</div>` : ''}
        <div class="ado-add"><textarea id="jiraComment" rows="2" placeholder="Add a comment to ${esc(j.key)} in Jira"></textarea><button class="primary" data-ja="comment">Post comment</button></div></div>`;
    const git = f.kind === 'i' ? GitMentions.html(j.key, () => { if (this.find(this.sel)?.j?.key === j.key) this.renderDetail(); }) : '';
    el.innerHTML = head + info + body + git + comments;
  },

  async loadDetail(key) {
    this.detail[key] = { loading: true, comments: [], transitions: [] };
    this.detail[key] = await api('GET', `/api/jira/${encodeURIComponent(key)}/detail`).catch(err => ({ comments: [], transitions: [], error: err.message }));
    if (this.find(this.sel)?.j?.key === key) this.renderDetail();
  },
  // a change in Jira (pressed for this one issue), then what Jira says now
  async change(key, what, body, done) {
    try {
      this.issues = await api('POST', `/api/jira/${encodeURIComponent(key)}/${what}`, body);
      delete this.detail[key]; this.render(); toast(done);
      if (typeof Today !== 'undefined') Today.render(Home.on());
    } catch (err) { toast(err.message, true); }
  },

  async add(ref) {
    if (!ref.trim()) return;
    $('#jiraAddBtn').disabled = true; toast('Fetching from Jira…');
    try {
      this.issues = await api('POST', '/api/jira', { ref });
      const key = (ref.toUpperCase().match(/[A-Z][A-Z0-9_]+-\d+/) || [])[0];
      if (key) { this.open.add(key); this.open.add('p:' + key); this.open.add('c:' + key); this.persist(); this.sel = 'i:' + key; }
      $('#jiraAdd').value = '';
      await this.load();
      const j = this.issues.find(x => x.key === key);
      toast(j?.error ? '⚠ ' + j.error : `${key}: ${j?.prs.length || 0} pull request(s), ${j?.children.length || 0} item(s)`, !!j?.error);
    } catch (err) { toast(err.message, true); }
    $('#jiraAddBtn').disabled = false;
  },

  modeRows() {
    const m = $('#jiraMode').value;
    $('#jiraUserRow').hidden = m === 'server' || m === 'browser';
    $('#jiraTokenRow').hidden = m === 'browser';
    $('#jiraBrowserRow').hidden = m !== 'browser';
    if (m === 'browser') this.showSession();
  },
  showSession() {
    const s = this.session || {}, el = $('#jiraSignState');
    if (!window.WH_DESKTOP && !s.available) { el.textContent = 'Only in QuietSignal-Desktop.exe — the web version needs a token.'; $('#jiraSignIn').disabled = true; return; }
    $('#jiraSignIn').disabled = false;
    el.textContent = s.signed_in ? `✅ Signed in${s.name ? ' as ' + s.name : ''}${s.since ? ' since ' + new Date(s.since).toLocaleString() : ''}` : s.checked ? 'Not signed in' : '';
  },

  // Opens the Jira window and waits (up to 10 minutes) for the login.
  async signIn() {
    const base = (this.cfg?.mode === 'browser' && this.cfg.base_url) || $('#jiraUrl').value.trim();
    if (!base) return toast('Enter the Jira address first', true);
    if ($('#jiraDlg').open && ($('#jiraMode').value !== this.cfg?.mode || $('#jiraUrl').value.trim() !== this.cfg?.base_url))
      await api('PUT', '/api/jira/config', { base_url: $('#jiraUrl').value.trim(), mode: 'browser', user: '', token: '', child_prefix: $('#jiraPrefix').value.trim() || 'CM-' });
    try { await api('POST', '/api/jira/browser', {}); } catch (err) { return toast(err.message, true); }
    $('#jiraSignState').textContent = '⏳ Waiting for you to log in in the Jira window…';
    clearTimeout(this.signTimer);
    const until = Date.now() + 10 * 60e3;
    const poll = async () => {
      const s = await api('GET', '/api/jira/browser?check=1').catch(() => ({}));
      if (s.signed_in) {
        this.session = s; this.showSession();
        await api('POST', '/api/jira/browser', { hide: true }).catch(() => {});
        toast(`Signed in to Jira${s.name ? ' as ' + s.name : ''} — loading your issues…`);
        await api('POST', '/api/jira/refresh', {}).catch(() => {});
        try { const r = await api('POST', '/api/jira/mine'); toast(`Signed in${s.name ? ' as ' + s.name : ''} — ${r.added ? `added ${r.added} of your issues` : 'your issues are up to date'}`); }
        catch (err) { toast('Signed in, but ' + err.message, true); }
        return this.load();
      }
      if (Date.now() < until) this.signTimer = setTimeout(poll, 4000);
      else { $('#jiraSignState').textContent = 'Not signed in yet — press the button again when ready'; }
    };
    this.signTimer = setTimeout(poll, 5000);
  },

  settings() {
    const c = this.cfg || {}, d = $('#jiraDlg');
    $('#jiraUrl').value = c.base_url || ''; $('#jiraMode').value = c.mode || 'cloud'; $('#jiraUser').value = c.user || '';
    $('#jiraToken').value = ''; $('#jiraToken').placeholder = this.hasToken ? '(saved — leave blank to keep)' : 'API token / personal access token';
    $('#jiraPrefix').value = c.child_prefix || 'CM-';
    this.modeRows();
    $('#jiraTestState').textContent = ''; $('#jiraTestState').className = 'muted tiny jira-test';
    $('#confTestState2').textContent = ''; $('#confTestState2').className = 'muted tiny jira-test'; $('#confOwn').hidden = true;
    d.returnValue = '';
    d.showModal();
    // ② Confluence (🔎 Ask): its saved settings
    api('GET', '/api/confluence/config').then(r => {
      const cc = r.config || {};
      this.confHasToken = !!r.has_token; this.confBrowser = !!r.browser;
      $('#confMode').value = cc.mode || 'jira'; $('#confUrl').value = cc.base_url || ''; $('#confUser').value = cc.user || '';
      $('#confToken').value = ''; this.confRows();
    }).catch(() => this.confRows());
  },
  confRows() {
    const m = $('#confMode').value, j = $('#jiraUrl').value.trim().replace(/\/+$/, '');
    $('#confUserRow').hidden = !['cloud', 'basic'].includes(m);
    $('#confTokenRow').hidden = !['cloud', 'server', 'basic'].includes(m);
    $('#confBrowserRow').hidden = m !== 'browser';
    $('#confToken').placeholder = this.confHasToken ? '(saved — leave blank to keep)' : 'API token / personal access token';
    $('#confUrl').placeholder = m === 'jira' ? (j ? `${j}/wiki — right for Atlassian Cloud; on Server / DC type Confluence's address` : '(your Jira address)/wiki') : 'e.g. https://confluence.example.com or https://acme.atlassian.net/wiki';
  },
  confValues() { return { base_url: $('#confUrl').value.trim(), mode: $('#confMode').value, user: $('#confUser').value.trim(), token: $('#confToken').value }; },
  jiraValues() { return { base_url: $('#jiraUrl').value.trim(), mode: $('#jiraMode').value, user: $('#jiraUser').value.trim(), token: $('#jiraToken').value }; },
  // 🔌 Test Confluence: the values in the window ("same as Jira": the Jira values above), before saving
  async confTest() {
    const st = $('#confTestState2'), b = $('#confTest'), same = $('#confMode').value === 'jira';
    st.className = 'muted tiny jira-test'; st.textContent = '⏳ Trying…'; b.disabled = true; $('#confOwn').hidden = true;
    try {
      const r = await api('POST', '/api/confluence/try', { conf: this.confValues(), jira: this.jiraValues() });
      st.className = 'jira-test ok'; st.textContent = `✓ Confluence works${same ? ' with the same sign-in as Jira' : ''} — ${r.base_url}`;
    } catch (err) {
      st.className = 'jira-test err'; st.textContent = '✕ ' + err.message;
      $('#confOwn').hidden = !same; // the same sign-in didn't work: give Confluence its own
    }
    b.disabled = false;
  },
  // "Use different settings for Confluence": its own sign-in, of the same kind as Jira's to start with
  confOwn() {
    const jm = $('#jiraMode').value;
    $('#confMode').value = ['server', 'cloud', 'basic', 'browser'].includes(jm) ? jm : 'server';
    this.confRows(); $('#confOwn').hidden = true;
    $('#confUrl').focus(); $('#confTestState2').textContent = 'Type Confluence’s own address and sign-in, then 🔌 Test Confluence';
  },
  // 🔌 Test: the values in the window, before saving
  async test() {
    const st = $('#jiraTestState'), b = $('#jiraTest');
    st.className = 'muted tiny jira-test'; st.textContent = '⏳ Trying…'; b.disabled = true;
    try {
      const r = await api('POST', '/api/jira/test', { base_url: $('#jiraUrl').value.trim(), mode: $('#jiraMode').value, user: $('#jiraUser').value.trim(), token: $('#jiraToken').value });
      st.className = 'jira-test ok'; st.textContent = `✓ Connected as ${r.display || r.user || 'you'}${r.user && r.display ? ' (' + r.user + ')' : ''} — ${r.base_url}`;
      if (r.base_url !== $('#jiraUrl').value.trim().replace(/\/+$/, '')) $('#jiraUrl').value = r.base_url; // a page link: its site
    } catch (err) { st.className = 'jira-test err'; st.textContent = '✕ ' + err.message; }
    b.disabled = false;
  },
};

$('#jiraAddBtn').onclick = () => Jira.add($('#jiraAdd').value);
$('#jiraAdd').addEventListener('keydown', e => { if (e.key === 'Enter') Jira.add(e.target.value); });
$('#jiraFilter').addEventListener('input', () => Jira.render());
$('#jiraSettings').onclick = () => Jira.settings();
$('#jiraSetupLink').onclick = () => Jira.settings();
$('#jiraMine').onclick = async () => {
  toast('Looking for your issues in Jira…');
  try { const r = await api('POST', '/api/jira/mine'); Jira.issues = r.issues; Jira.open.add('f:open'); Jira.persist(); Jira.render(); toast(r.added ? `Added ${r.added} of your issues (open ones under 📂 In progress, done ones under ✅ Completed)` : 'No new issues assigned to you'); }
  catch (err) { toast(err.message, true); }
};
// Loaded at start too, so the main search finds Jira issues; kept fresh.
Jira.load(); setInterval(() => Jira.load(), 5 * 60 * 1000);
$('#jiraRefreshAll').onclick = async () => { toast('Refreshing from Jira…'); Jira.issues = await api('POST', '/api/jira/refresh', {}).catch(err => (toast(err.message, true), Jira.issues)); Jira.render(); };
$('#jiraMode').onchange = () => Jira.modeRows();
$('#jiraTest').onclick = () => Jira.test();
$('#confTest').onclick = () => Jira.confTest();
$('#confOwn').onclick = () => Jira.confOwn();
$('#confMode').onchange = () => Jira.confRows();
$('#jiraUrl').addEventListener('input', () => Jira.confRows());
$('#confSignIn').onclick = () => Ask.signIn(Jira.confValues());
$('#jiraSignIn').onclick = () => Jira.signIn();
$('#jiraSignBtn').onclick = () => Jira.signIn();
$('#jiraDlg').addEventListener('close', async () => {
  if ($('#jiraDlg').returnValue !== 'save') return;
  await api('PUT', '/api/confluence/config', Jira.confValues()).catch(err => toast(err.message, true)); // ② Confluence, saved with Jira
  await api('PUT', '/api/jira/config', { base_url: $('#jiraUrl').value.trim(), mode: $('#jiraMode').value, user: $('#jiraUser').value.trim(), token: $('#jiraToken').value, child_prefix: $('#jiraPrefix').value.trim() || 'CM-' });
  toast('Jira settings saved — refreshing…');
  setTimeout(() => Jira.load(), 2500);
  Jira.load();
});
// ↗ (and keys in the details) open the ticket in the browser; in the list a click on the key just shows its details.
document.addEventListener('click', e => {
  const a = e.target.closest('[data-jlink]'); if (!a) return;
  e.preventDefault(); e.stopPropagation(); openExternal(a.dataset.jlink);
}, true);
$('#jiraTree').addEventListener('click', e => {
  const tog = e.target.closest('[data-jtog]');
  if (tog && tog.textContent) { const k = tog.dataset.jtog; Jira.open.has(k) ? Jira.open.delete(k) : Jira.open.add(k); Jira.persist(); return Jira.render(); }
  const n = e.target.closest('[data-jk]'); if (!n) return;
  Jira.sel = n.dataset.jk; Jira.render();
});
$('#jiraTree').addEventListener('dblclick', e => {
  const f = Jira.find(e.target.closest('[data-jk]')?.dataset.jk); if (!f) return;
  openExternal(f.item?.url || f.j.url);
});
$('#jiraDetail').addEventListener('click', async e => {
  const ts = e.target.closest('[data-tsel]'); if (ts) { Jira.sel = ts.dataset.tsel; Jira.open.add('f:open'); Jira.open.delete('-f:open'); return Jira.render(); } // from the overview
  const b = e.target.closest('[data-ja]'); if (!b) return;
  const j = Jira.find(Jira.sel)?.j; if (!j) return;
  if (b.dataset.ja === 'open') return openExternal(b.dataset.url);
  if (b.dataset.ja === 'thread') return Work.forJira(j.key, j.summary);
  if (b.dataset.ja === 'assign') return Jira.change(j.key, 'assign', { me: !!b.dataset.me }, b.dataset.me ? `${j.key} is assigned to you in Jira` : `Your name is off ${j.key} in Jira`);
  if (b.dataset.ja === 'comment') { const t = $('#jiraComment').value.trim(); if (!t) return toast('Write the comment first', true); return Jira.change(j.key, 'comment', { text: t }, `Comment added to ${j.key}`); }
  if (b.dataset.ja === 'branch') { const f = Jira.find(Jira.sel), c = f?.kind === 'ch' ? f.item : j; return Branch.menu(b, c.key, c.summary); }
  if (b.dataset.ja === 'cal') { const f = Jira.find(Jira.sel), c = f?.kind === 'ch' ? f.item : j; return Cal.fromTicket({ title: `${c.key} ${c.summary || ''}`.trim(), url: c.url, notes: c === j ? '' : `For ${j.key}` }); }
  if (b.dataset.ja === 'refresh') { Jira.issues = await api('POST', '/api/jira/refresh', { key: j.key }); return Jira.render(); }
  if (b.dataset.ja === 'remove' && await askYes(`Stop tracking ${j.key} in QuietSignal?\n\nNothing changes in Jira — QuietSignal only reads from it.`)) { await api('DELETE', '/api/jira/' + encodeURIComponent(j.key)); Jira.sel = null; return Jira.load(); }
});
$('#jiraTree').addEventListener('click', e => { const b = e.target.closest('[data-jempty]'); if (!b) return; b.dataset.jempty === 'mine' ? $('#jiraMine').click() : Jira.settings(); });
// moving an issue to another status: only when chosen here
$('#jiraDetail').addEventListener('change', e => {
  if (e.target.id !== 'jiraTrans' || !e.target.value) return;
  const j = Jira.find(Jira.sel)?.j, to = e.target.selectedOptions[0].textContent.replace(/^→ /, '').replace(/ \(.*\)$/, '');
  if (j) Jira.change(j.key, 'transition', { id: e.target.value }, `${j.key} is now ${to} in Jira`);
});

