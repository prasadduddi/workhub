'use strict';
// 🔷 Azure DevOps page, like Jira: the work items you track (by number or link,
// or "my work items") as a tree — each with its parent, children and pull
// requests — and the details on the right. Unlike Jira, work items can be
// managed from here: change the state, assign to me, comment, create one.
// Every change is a button press; the 15-minute refresh only reads.
// Sign-in (Azure DevOps settings…): the company account by default.

const Ado = {
  items: [], cfg: null, signedIn: false, sel: null, detail: {}, types: null,
  open: new Set((() => { try { return JSON.parse(localStorage.getItem('adoOpen') || '[]'); } catch { return []; } })()),
  persist() { try { localStorage.setItem('adoOpen', JSON.stringify([...this.open])); } catch { /* ignore */ } },

  async load() {
    const [list, c] = await Promise.all([api('GET', '/api/ado').catch(() => []), api('GET', '/api/ado/config').catch(() => ({}))]);
    this.items = list || []; this.cfg = c.config || {}; this.signedIn = !!c.signed_in;
    if (typeof Menubar !== 'undefined') Menubar.applyNav(); // set up or not: shown in the sidebar or not
    this.render();
    if (typeof Today !== 'undefined' && $('#view-dashboard')?.classList.contains('active') && !$('#search').value.trim()) Today.render(Home.on()); // 🎫 My tickets
    this.loadReviews();
    if (typeof Work !== 'undefined' && Work.list.length) Work.renderList(); // "✓ ticket closed" marks
  },

  ready() { return !!(this.cfg?.org_url && this.signedIn); },
  prBadge(p) { return `<span class="prs ${esc(p.status === 'draft' ? '' : p.status || 'open')}">${esc(p.status || 'PR')}</span>`; },
  // 👀 pull requests waiting for my review (the dashboard shows them)
  reviews: [],
  async loadReviews() {
    if (!this.ready()) { this.reviews = []; return; }
    const r = await api('GET', '/api/ado/reviews').catch(() => null);
    if (!r) return;
    this.reviews = r.reviews || [];
    // the pipelines too (when a project is set): failed ones are a ❌ tile on the dashboard
    this.pipes = this.cfg?.project ? ((await api('GET', '/api/ado/pipelines').catch(() => null))?.pipelines || []) : [];
    if (typeof Today !== 'undefined' && $('#view-dashboard')?.classList.contains('active') && !$('#search').value.trim()) Today.render(Home.on());
  },
  stateCls(it) { return it.done ? 'done' : /^(new|to do|proposed)$/i.test(it.state || '') ? 'new' : 'active'; },
  typeIcon(t) { return ({ bug: '🐞', task: '☑', 'user story': '📘', 'product backlog item': '📘', feature: '🏆', epic: '👑', issue: '❗', requirement: '📘' })[(t || '').toLowerCase()] || '🔷'; },

  render() {
    $('#adoSetupHint').hidden = this.ready();
    $('#adoSetupHint').innerHTML = !this.cfg?.org_url ? 'First, <a href="#" data-adoset>set up Azure DevOps</a>: your organization address and sign in with your company account.'
      : 'Not signed in — <a href="#" data-adoset>sign in to Azure DevOps</a> with your company account.';
    const q = $('#adoFilter').value.trim().toLowerCase();
    const list = this.items.filter(it => !q || [it.id, it.title, it.state, it.type, it.assigned_to, it.tags, it.parent?.title, ...(it.children || []).map(c => c.id + ' ' + c.title)].join(' ').toLowerCase().includes(q));
    const node = (cls, key, depth, html, title = '') => `<div class="tnode jn ${cls} ${this.sel === key ? 'sel' : ''}" data-ak="${esc(key)}" style="padding-left:${8 + depth * 16}px" title="${esc(title)}">${html}</div>`;
    const ref = (r, key, depth, rel) => node('child', key, depth, `${this.typeIcon(r.type)} <span class="jkey">#${r.id}</span><a class="jext" href="${esc(r.url || '')}" data-adolink="${esc(r.url || '')}" title="Open #${r.id} in Azure DevOps" aria-label="Open in Azure DevOps">↗</a> <span class="nm">${esc(r.title || '')}</span>${rel ? `<small>${esc(rel)}</small>` : ''}${r.state ? `<span class="jstat ${stCls(r.state)}">${esc(r.state)}</span>` : ''}`, r.title);
    const itemHTML = it => {
      const k = String(it.id), open = this.open.has(k) || !!q, kids = it.children || [];
      const has = !!(it.parent || kids.length || (it.prs || []).length);
      let h = node('issue', 'i:' + k, 1, `<span class="tw" data-atog="${k}">${has ? (open ? '▾' : '▸') : ''}</span>${this.typeIcon(it.type)} <span class="jkey">#${it.id}</span><a class="jext" href="${esc(it.url)}" data-adolink="${esc(it.url)}" title="Open #${it.id} in Azure DevOps" aria-label="Open in Azure DevOps">↗</a> <span class="nm">${esc(it.title || (it.error ? '⚠ ' + it.error : ''))}</span>${it.state ? `<span class="jstat ${stCls(it.state)}">${esc(it.state)}</span>` : ''}`, it.title);
      if (open && has) {
        if (it.parent) h += ref(it.parent, `p:${k}`, 2, 'parent');
        h += kids.map((c, i) => ref(c, `c:${k}:${i}`, 2, 'child')).join('');
        h += (it.prs || []).map((p, i) => node('pr', `pr:${k}:${i}`, 2, `${this.prBadge(p)} <span class="nm">${esc(p.name)}</span>${p.repo ? `<small>${esc(p.repo)}</small>` : ''}`, p.url)).join('');
      }
      return h;
    };
    const active = list.filter(it => !it.done), done = list.filter(it => it.done);
    const folder = (key, label, arr, defOpen) => {
      const open = !!q || (defOpen ? !this.open.has('-' + key) : this.open.has(key));
      return node('folder top', key, 0, `<span class="tw" data-atog="${defOpen ? '-' : ''}${key}">${open ? '▾' : '▸'}</span>${label} <span class="n">${arr.length}</span>`) + (open ? arr.map(itemHTML).join('') : '');
    };
    $('#adoTree').innerHTML = active.length || done.length
      ? folder('f:open', '📂 Open', active, true) + folder('f:done', '✅ Closed', done, false)
      : `<div class="empty">${this.items.length ? 'No matches.' : `No work items yet — your Azure DevOps tickets, their parent, children and pull requests show here.<div class="empty-act">${this.ready() ? '<button data-aempty="mine" class="primary">👤 Add my work items</button>' : '<button data-aempty="setup" class="primary">Set up Azure DevOps</button>'}</div>`}</div>`;
    this.renderDetail();
    if (typeof Board !== 'undefined') Board.render('ado');
  },

  find(key) {
    if (!key) return null;
    const [kind, k, i] = key.split(':'), it = this.items.find(x => String(x.id) === k);
    if (!it) return null;
    if (kind === 'p') return { kind: 'ref', it, ref: it.parent };
    if (kind === 'c') return { kind: 'ref', it, ref: it.children[+i] };
    if (kind === 'pr') return { kind: 'pr', it, pr: it.prs[+i] };
    return { kind: 'item', it };
  },

  renderDetail() {
    const f = this.find(this.sel), el = $('#adoDetail');
    if (!f) { // nothing selected: an overview of the open work items
      const open = this.items.filter(it => !it.done && !it.error);
      el.innerHTML = ticketOverview(open.map(it => ({ sel: 'i:' + it.id, key: '#' + it.id, title: it.title || '', state: it.state || '', changed: it.changed })), 'work item') || '<div class="empty">Select a work item on the left.<br>Double-click opens it in Azure DevOps.</div>'; return;
    }
    if (f.kind === 'ref') {
      const tracked = this.items.some(x => x.id === f.ref.id);
      el.innerHTML = `<div class="ghead"><h3>${this.typeIcon(f.ref.type)} #${f.ref.id}</h3><span class="jstat ${stCls(f.ref.state || '')}">${esc(f.ref.state || '')}</span><span class="spacer"></span>
        ${tracked ? '' : `<button class="primary" data-aa="track" data-id="${f.ref.id}">+ Track it here</button>`}<button data-aa="open" data-url="${esc(f.ref.url || '')}">↗ Open in Azure DevOps</button></div>
        <div class="gsec"><b>${esc(f.ref.title || '')}</b><div class="muted tiny">${esc(f.ref.type || '')} · ${f.ref === f.it.parent ? 'parent of' : 'child of'} #${f.it.id}</div></div>`;
      return;
    }
    if (f.kind === 'pr') {
      el.innerHTML = `<div class="ghead"><h3>⇄ ${esc(f.pr.name)}</h3><span class="spacer"></span><button data-aa="open" data-url="${esc(f.pr.url)}">↗ Open in Azure DevOps</button></div><div class="gsec muted">Linked to #${f.it.id} ${esc(f.it.title)}</div>`;
      return;
    }
    const it = f.it, d = this.detail[it.id], mine = it.assigned_id && this.cfg?.me && it.assigned_id.toLowerCase() === this.cfg.me.toLowerCase();
    const states = d?.states?.length ? d.states : [it.state];
    const thread = typeof Work !== 'undefined' && Work.list.find(w => w.ado === it.id || w.title.startsWith(`AB#${it.id} `));
    el.innerHTML = `<div class="ghead"><h3>${this.typeIcon(it.type)} <a class="jkey" href="${esc(it.url)}" data-adolink="${esc(it.url)}" title="Open in Azure DevOps">#${it.id}</a></h3>
        <select id="adoState" title="Change the state in Azure DevOps">${states.map(s => `<option ${s === it.state ? 'selected' : ''}>${esc(s)}</option>`).join('')}</select>
        ${/^resolved$/i.test(it.state || '') && states.some(s => /^closed$/i.test(s)) ? '<button data-aa="close" title="Resolved usually waits to be closed — set it to Closed in Azure DevOps">✓ Close it</button>' : ''}
        <span class="spacer"></span>
        <button data-aa="thread" title="${thread ? 'Open the task thread for this work item' : 'Start a task thread for this work item'}">🧵 ${thread ? 'Thread' : 'Start thread'}</button>
        <button data-aa="assign" data-me="${mine ? '' : '1'}" title="${mine ? 'Take your name off it (unassigned) in Azure DevOps' : 'Assign it to you in Azure DevOps'}">${mine ? '🙅 Unassign me' : '🙋 Assign to me'}</button>
        <button data-aa="child" title="Create a work item under this one">+ Child</button>
        <button data-aa="branch" title="A branch name for it: copy it, or create the branch in one of your repositories">⑂ Branch</button>
        <button data-aa="open" data-url="${esc(it.url)}">↗ Open</button><button class="icon" data-aa="more" title="More" aria-label="More">⋯</button></div>
      <div class="gsec"><b class="ado-title">${esc(it.title || '')}</b>
        <div class="muted tiny">${esc(it.type || '')}${it.assigned_to ? ' · 👤 ' + esc(it.assigned_to) : ' · not assigned'}${it.priority ? ' · priority ' + it.priority : ''}${it.iteration ? ' · ' + esc(it.iteration) : ''}${it.area && it.area !== it.project ? ' · ' + esc(it.area) : ''}${it.changed ? ` · changed <span title="${esc(whenTitle(it.changed))}">${esc(fmtTime(it.changed))}</span>` : ''}</div>
        ${it.tags ? `<div class="ado-tags">${it.tags.split(';').map(t => `<span class="badge">${esc(t.trim())}</span>`).join('')}</div>` : ''}
        ${it.error ? `<div class="dberr" style="margin-top:6px">⚠ ${esc(it.error)}</div>` : ''}</div>
      ${it.description ? `<div class="gsec"><h4>Description</h4><div class="ado-desc tbody">${sanitizeHTML(it.description)}</div></div>` : ''}
      ${it.parent || (it.children || []).length ? `<div class="gsec"><h4>Related</h4>${it.parent ? `<div class="grow">⬆ Parent ${this.typeIcon(it.parent.type)} <a href="#" data-adolink="${esc(it.parent.url || '')}">#${it.parent.id} ${esc(it.parent.title || '')}</a> <span class="jstat ${stCls(it.parent.state || '')}">${esc(it.parent.state || '')}</span></div>` : ''}
        ${(it.children || []).map(c => `<div class="grow">⬇ ${this.typeIcon(c.type)} <a href="#" data-adolink="${esc(c.url || '')}">#${c.id} ${esc(c.title || '')}</a> <span class="jstat ${stCls(c.state || '')}">${esc(c.state || '')}</span></div>`).join('')}</div>` : ''}
      ${(it.prs || []).length ? `<div class="gsec"><h4>Pull requests <span class="n">${it.prs.length}</span></h4>${it.prs.map(p => `<div class="grow">${this.prBadge(p)} <a href="#" data-adolink="${esc(p.url)}">${esc(p.name)}</a>${p.repo || p.by ? ` <span class="muted tiny">${esc([p.repo, p.by].filter(Boolean).join(' · '))}</span>` : ''}</div>`).join('')}</div>` : ''}
      ${GitMentions.html('AB#' + it.id, () => { if (this.find(this.sel)?.it?.id === it.id) this.renderDetail(); })}
      <div class="gsec"><h4>Comments <span class="n">${d ? d.comments.length : ''}</span></h4>
        ${!d ? '<div class="muted tiny">Loading…</div>' : d.comments.map(c => `<div class="ado-cmt"><div class="muted tiny"><b>${esc(c.by)}</b> · <span title="${esc(whenTitle(c.at))}">${esc(fmtTime(c.at))}</span></div><div class="tbody">${sanitizeHTML(c.html)}</div></div>`).join('') || '<div class="muted tiny">No comments yet.</div>'}
        ${d?.error ? `<div class="muted tiny">⚠ ${esc(d.error)}</div>` : ''}
        <div class="ado-add"><textarea id="adoComment" rows="2" placeholder="Add a comment to #${it.id} in Azure DevOps"></textarea><button class="primary" data-aa="comment">Post comment</button></div></div>`;
    if (!d) this.loadDetail(it.id);
  },

  async loadDetail(id) {
    this.detail[id] = await api('GET', `/api/ado/${id}/detail`).catch(err => ({ comments: [], states: [], error: err.message }));
    if (this.find(this.sel)?.it?.id === id) this.renderDetail();
  },

  // a change in Azure DevOps (pressed for this one work item), then what it says now
  async change(id, what, body, done) {
    try {
      const r = await api('POST', `/api/ado/${id}/${what}`, body);
      this.items = r.items; delete this.detail[id];
      this.render(); toast(done);
    } catch (err) { toast(err.message, true); this.render(); }
  },

  async add(ref) {
    if (!ref.trim()) return;
    $('#adoAddBtn').disabled = true; toast('Fetching from Azure DevOps…');
    try {
      this.items = await api('POST', '/api/ado', { ref });
      const id = +(ref.match(/(\d+)\s*$/) || ref.match(/(\d+)/) || [])[1];
      if (id) { this.open.add(String(id)); this.persist(); this.sel = 'i:' + id; }
      $('#adoAdd').value = '';
      this.render();
      const it = this.items.find(x => x.id === id);
      toast(it?.error ? '⚠ ' + it.error : `#${id} ${it?.title || ''}`, !!it?.error);
    } catch (err) { toast(err.message, true); }
    $('#adoAddBtn').disabled = false;
  },

  async newItem(parent) {
    if (!this.ready()) return this.settings();
    if (!this.cfg.project) { toast('Set the project in Azure DevOps settings first — new work items go there', true); return this.settings(); }
    if (!this.types) this.types = await api('GET', '/api/ado/types').catch(err => (toast(err.message, true), null));
    const types = this.types?.length ? this.types : ['Task', 'Bug', 'User Story'];
    const d = Object.assign(document.createElement('dialog'), { className: 'adonew' });
    d.innerHTML = `<form method="dialog"><h3>New work item${parent ? ` under #${parent.id}` : ''} in ${esc(this.cfg.project)}</h3>
      <label>Type<select name="type">${types.map(t => `<option ${t === (parent ? 'Task' : 'Bug') ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
      <label>Title<input name="title" required maxlength="255" placeholder="What needs doing"></label>
      <label>Description<textarea name="desc" rows="4" placeholder="Optional — steps, what you saw, links"></textarea></label>
      <label class="check"><input type="checkbox" name="me" checked> Assign it to me</label>
      <div class="row end"><button value="cancel" formnovalidate>Cancel</button><button value="ok" class="primary">Create in Azure DevOps</button></div></form>`;
    document.body.append(d);
    d.addEventListener('close', async () => {
      const f = d.querySelector('form'), v = d.returnValue === 'ok' && { type: f.type.value, title: f.title.value.trim(), description: esc(f.desc.value.trim()).replace(/\n/g, '<br>'), parent: parent?.id || 0, assign_me: f.me.checked };
      d.remove();
      if (!v?.title) return;
      try {
        const r = await api('POST', '/api/ado/new', v);
        this.items = r.items; this.sel = 'i:' + r.item.id; if (parent) this.open.add(String(parent.id)); this.persist(); this.render();
        toast(`Created #${r.item.id} ${r.item.title}`);
      } catch (err) { toast(err.message, true); }
    });
    d.showModal(); d.querySelector('[name=title]').focus();
  },

  // ---- settings and sign-in ----
  async settings() {
    const c = this.cfg || {}, d = $('#adoDlg');
    $('#adoOrg').value = c.org_url || ''; $('#adoProject').value = c.project || '';
    $$('#adoDlg [name=adomode]').forEach(r => { r.checked = r.value === (c.mode || 'company'); });
    $('#adoTenant').value = c.tenant || ''; $('#adoClient').value = c.client_id || '';
    $('#adoToken').value = ''; $('#adoToken').placeholder = c.mode === 'pat' && this.signedIn ? '(saved — leave blank to keep)' : 'Personal access token';
    const t = await api('GET', '/api/teams/status').catch(() => ({}));
    $('#adoUseTeams').hidden = !(t.client_id && !c.client_id);
    $('#adoUseTeams').onclick = e => { e.preventDefault(); $('#adoTenant').value = t.tenant || ''; $('#adoClient').value = t.client_id || ''; $('#adoUseTeams').hidden = true; };
    this.modeRows(); this.showStatus();
    d.returnValue = ''; d.showModal();
  },
  mode() { return $('#adoDlg [name=adomode]:checked')?.value || 'company'; },
  modeRows() { const m = this.mode(); $('#adoCompanyRow').hidden = m !== 'company'; $('#adoCliRow').hidden = m !== 'azcli'; $('#adoPatRow').hidden = m !== 'pat'; },
  async showStatus() {
    const s = await api('GET', '/api/ado/status').catch(() => ({}));
    $('#adoSignState').innerHTML = s.pending === 'waiting' ? `⏳ Go to <a href="#" data-adolink="${esc(s.verify)}">${esc(s.verify)}</a> and enter the code <b class="mono">${esc(s.user_code)}</b> — sign in with your company account.`
      : s.pending?.startsWith('error') ? `⚠ ${esc(s.pending.slice(7))}` : s.signed_in && s.mode === this.mode() ? `✅ Signed in${s.user ? ' as ' + esc(s.user) : ''}` : 'Not signed in';
    $('#adoSignOut').hidden = !(s.signed_in && s.mode === this.mode()); // only for the sign-in in use
    return s;
  },
  values() { return { org_url: $('#adoOrg').value.trim(), project: $('#adoProject').value.trim(), mode: this.mode(), tenant: $('#adoTenant').value.trim(), client_id: $('#adoClient').value.trim(), token: $('#adoToken').value }; },
  async save(quiet) {
    try { const r = await api('PUT', '/api/ado/config', this.values()); if (!quiet) toast(r.me ? `Azure DevOps: signed in as ${r.me} — loading your work items…` : 'Azure DevOps settings saved'); return true; }
    catch (err) { toast(err.message, true); return false; }
  },
  // company sign-in: save, then Microsoft's code; QuietSignal waits for you to finish on Microsoft's page
  async signIn() {
    if (!$('#adoOrg').value.trim()) return toast('Enter your organization address first, e.g. https://dev.azure.com/yourcompany', true);
    if (!await this.save(true)) return;
    let r; try { r = await api('POST', '/api/ado/signin'); } catch (err) { return toast(err.message, true); }
    copyText(r.user_code, `Code ${r.user_code} copied — paste it on Microsoft's page`);
    openExternal(r.verify);
    await this.showStatus();
    clearTimeout(this.signTimer);
    const poll = async () => {
      const s = await this.showStatus();
      if (s.pending === 'waiting') { this.signTimer = setTimeout(poll, 3000); return; }
      if (s.pending === 'done') { toast(`Signed in to Azure DevOps${s.user ? ' as ' + s.user : ''} — loading your work items…`); setTimeout(() => this.load(), 2500); this.load(); }
    };
    this.signTimer = setTimeout(poll, 3000);
  },
};

$('#adoAddBtn').onclick = () => Ado.add($('#adoAdd').value);
$('#adoAdd').addEventListener('keydown', e => { if (e.key === 'Enter') Ado.add(e.target.value); });
$('#adoFilter').addEventListener('input', () => Ado.render());
$('#adoSettings').onclick = () => Ado.settings();
$('#adoNew').onclick = () => Ado.newItem();
$('#view-ado').addEventListener('click', e => { if (e.target.closest('[data-adoset]')) { e.preventDefault(); Ado.settings(); } });
$('#adoMine').onclick = async () => {
  if (!Ado.ready()) return Ado.settings();
  toast('Looking for your work items in Azure DevOps…');
  try { const r = await api('POST', '/api/ado/mine'); Ado.items = r.items; Ado.render(); toast(r.added ? `Added ${r.added} of your open work items` : 'Your open work items are all here'); }
  catch (err) { toast(err.message, true); }
};
$('#adoRefreshAll').onclick = async () => { toast('Refreshing from Azure DevOps…'); Ado.items = await api('POST', '/api/ado/refresh', {}).catch(err => (toast(err.message, true), Ado.items)); Ado.detail = {}; Ado.render(); };
$$('#adoDlg [name=adomode]').forEach(r => { r.onchange = () => { Ado.modeRows(); Ado.showStatus(); }; });
$('#adoSignIn').onclick = () => Ado.signIn();
$('#adoSignOut').onclick = async () => { await api('POST', '/api/ado/signout'); await Ado.showStatus(); Ado.load(); toast('Signed out of Azure DevOps'); };
$('#adoDlg').addEventListener('close', async () => {
  clearTimeout(Ado.signTimer);
  if ($('#adoDlg').returnValue !== 'save') return;
  if (await Ado.save()) Ado.load();
});
// ↗ and links open Azure DevOps in the browser
document.addEventListener('click', e => {
  const a = e.target.closest('[data-adolink]'); if (!a) return;
  e.preventDefault(); e.stopPropagation(); if (a.dataset.adolink) openExternal(a.dataset.adolink);
}, true);
$('#adoTree').addEventListener('click', e => {
  const tog = e.target.closest('[data-atog]');
  if (tog && tog.textContent) { const k = tog.dataset.atog; Ado.open.has(k) ? Ado.open.delete(k) : Ado.open.add(k); Ado.persist(); return Ado.render(); }
  const n = e.target.closest('[data-ak]'); if (!n) return;
  Ado.sel = n.dataset.ak; Ado.render();
});
$('#adoTree').addEventListener('dblclick', e => {
  const f = Ado.find(e.target.closest('[data-ak]')?.dataset.ak); if (!f) return;
  openExternal(f.ref?.url || f.pr?.url || f.it.url);
});
$('#adoDetail').addEventListener('change', e => {
  if (e.target.id !== 'adoState') return;
  const it = Ado.find(Ado.sel)?.it; if (!it || e.target.value === it.state) return;
  Ado.change(it.id, 'state', { state: e.target.value }, `#${it.id} is now ${e.target.value} in Azure DevOps`);
});
$('#adoDetail').addEventListener('click', async e => {
  const ts = e.target.closest('[data-tsel]'); if (ts) { Ado.sel = ts.dataset.tsel; return Ado.render(); } // from the overview
  const b = e.target.closest('[data-aa]'); if (!b) return;
  const f = Ado.find(Ado.sel), it = f?.it; if (!it) return;
  const a = b.dataset.aa;
  if (a === 'open') return openExternal(b.dataset.url);
  if (a === 'track') { await Ado.add(b.dataset.id); return; }
  if (a === 'assign') return Ado.change(it.id, 'assign', { me: !!b.dataset.me }, b.dataset.me ? `#${it.id} assigned to you` : `#${it.id} is no longer assigned to you`);
  if (a === 'child') return Ado.newItem(it);
  if (a === 'close') return Ado.change(it.id, 'state', { state: 'Closed' }, `#${it.id} is now Closed in Azure DevOps`);
  if (a === 'branch') return Branch.menu(b, `AB#${it.id}`, it.title);
  if (a === 'comment') {
    const t = $('#adoComment').value.trim(); if (!t) return toast('Write the comment first', true);
    return Ado.change(it.id, 'comment', { html: esc(t).replace(/\n/g, '<br>') }, `Comment added to #${it.id}`);
  }
  if (a === 'thread') {
    const w = Work.list.find(x => x.ado === it.id || x.title.startsWith(`AB#${it.id} `));
    if (w) { show('tasks'); return Work.open(w.id); }
    const n = await api('POST', '/api/work', { title: `AB#${it.id} ${it.title}`, status: 'doing', tags: [`AB#${it.id}`], ado: it.id });
    await Work.loadList(); show('tasks'); await Work.open(n.id); toast(`Started a thread for #${it.id}`);
    return;
  }
  if (a === 'more') {
    const r = b.getBoundingClientRect();
    setTimeout(() => Tree.showMenu({ clientX: r.right - 240, clientY: r.bottom + 4 }, [
      ['↻ Refresh from Azure DevOps', async () => { Ado.items = await api('POST', '/api/ado/refresh', { id: it.id }); delete Ado.detail[it.id]; Ado.render(); }],
      ['📅 Change window… (add to the Calendar)', () => Cal.fromTicket({ title: `AB#${it.id} ${it.title || ''}`.trim(), url: it.url })],
      ['📋 Copy link', () => copyText(it.url, 'Link copied')],
      ['📋 Copy “AB#' + it.id + '” (links commits and PRs to it)', () => copyText(`AB#${it.id}`, `AB#${it.id} copied`)],
      '-',
      ['🗑 Stop tracking here', async () => {
        if (!await askYes(`Stop tracking #${it.id} in QuietSignal?\n\nNothing changes in Azure DevOps.`)) return;
        await api('DELETE', '/api/ado/' + it.id); Ado.sel = null; Ado.load();
      }],
    ]));
  }
});
// kept fresh while open; loaded at start so notices can open it
Ado.load(); setInterval(() => Ado.load(), 5 * 60 * 1000);
$('#adoTree').addEventListener('click', e => { const b = e.target.closest('[data-aempty]'); if (!b) return; b.dataset.aempty === 'mine' ? $('#adoMine').click() : Ado.settings(); });

