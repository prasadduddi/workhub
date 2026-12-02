'use strict';
// 🚨 Incident mode: one thread with a running timeline. Starting one makes the
// thread (starred, In progress) and sends captures there; while it runs, the
// servers you connect to, runbook steps you send and log searches are added with
// their time. ⏹ End writes how long it took; 📋 Post-mortem gives a draft
// (timeline, impact, cause, fix, follow-ups) to edit and copy. Nothing is sent anywhere.

const Incident = {
  cur() { try { return JSON.parse(localStorage.getItem('incident') || 'null'); } catch { return null; } },
  setCur(v) { try { v ? localStorage.setItem('incident', JSON.stringify(v)) : localStorage.removeItem('incident'); } catch { /* ignore */ } },
  hm(d) { return new Date(d).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); },
  mins(from, to = Date.now()) { const m = Math.max(0, Math.round((to - new Date(from)) / 6e4)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; },

  async start() {
    if (this.cur()) { show('tasks'); return Work.open(this.cur().id); }
    const what = await askText('🚨 Start an incident — what is happening? (e.g. Refunds failing on PROD)');
    if (!what?.trim()) return;
    const at = new Date().toISOString();
    try {
      const w = await api('POST', '/api/work', { title: '🚨 ' + what.trim(), status: 'doing', tags: ['incident'] });
      this.setCur({ id: w.id, at, title: what.trim() });
      await api('POST', `/api/work/${w.id}/posts`, { kind: 'note', html: `<p>🚨 <b>Incident started</b> ${this.hm(at)} — ${esc(what.trim())}</p>` });
      await Work.loadList(); show('tasks'); await Work.open(w.id);
      if (!Work.current.starred) await Work.star(Work.current, true);
      await Work.setCapture(true); // captures land in the incident
      toast('🚨 Incident started — captures, connections and runbook steps go into its timeline');
    } catch (err) { toast(err.message, true); }
  },
  // a line on the timeline (only while an incident runs)
  note(html) {
    const c = this.cur(); if (!c) return;
    api('POST', `/api/work/${c.id}/posts`, { kind: 'note', html: `<p>${html}</p>` }).then(() => { if (Work.current?.id === c.id) Work.open(c.id); }, () => {});
  },
  async end() {
    const c = this.cur(); if (!c) return;
    const fix = await askText('⏹ End the incident — what fixed it? (optional)');
    if (fix === null) return;
    const now = new Date();
    try {
      await api('POST', `/api/work/${c.id}/posts`, { kind: 'note', html: `<p>✅ <b>Incident ended</b> ${this.hm(now)} — after ${this.mins(c.at, now)}${fix.trim() ? '. Fix: ' + esc(fix.trim()) : ''}</p>` });
      this.setCur(null);
      const w = Work.list.find(x => x.id === c.id) || (await api('GET', `/api/work/${c.id}`));
      await api('POST', '/api/work', { id: c.id, title: w.title, status: 'done', tags: w.tags || ['incident'], jira: w.jira || '' });
      if (S.settings.active_thread === c.id) await saveSettings({ active_thread: '' }); // captures back to General
      await Work.loadList(); if (Work.current?.id === c.id) await Work.open(c.id);
      toast(`Incident ended after ${this.mins(c.at, now)} — 📋 Post-mortem in the thread's bar`);
    } catch (err) { toast(err.message, true); }
  },
  // 📝 a line of your own on the timeline, with the time
  async addLine(id) {
    const what = (await askText('📝 Add to the timeline (e.g. Called the DBA, rolled back to 4.2.0)', '', 'Add'))?.trim();
    if (!what) return;
    try { await api('POST', `/api/work/${id}/posts`, { kind: 'note', html: `<p>📝 <b>${this.hm(new Date())}</b> — ${esc(what)}</p>` }); if (Work.current?.id === id) await Work.open(id); }
    catch (err) { toast(err.message, true); }
  },
  // 📋 a post-mortem draft from the thread: the timeline (what was written, connected, found), then the parts to fill in
  async postmortem(id) {
    let w;
    try { w = await api('GET', `/api/work/${id}`); } catch (err) { return toast(err.message, true); }
    const text = p => (p.text || (p.html || '').replace(/<(br|\/p|\/div|\/li)>/gi, ' ').replace(/<[^>]*>/g, '')).replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    const posts = (w.posts || []).filter(p => !p.parent);
    const first = posts[0]?.at, last = posts.at(-1)?.at;
    const line = p => `- ${this.hm(p.at)} ${p.kind === 'capture' ? '📋 ' : ''}${text(p).slice(0, 240)}`;
    const md = [`# ${w.title.replace(/^🚨\s*/, 'Incident: ')}`, '',
      `- Started: ${first ? new Date(first).toLocaleString() : '?'}`, `- Ended: ${last && w.status === 'done' ? new Date(last).toLocaleString() : 'still open'}`,
      first && last && w.status === 'done' ? `- Duration: ${this.mins(first, new Date(last))}` : '', w.jira ? `- Ticket: ${w.jira}` : '', '',
      '## Impact', '- Who / what was affected, and for how long:', '', '## Timeline', ...posts.map(line), '',
      '## Root cause', '- ', '', '## Fix', '- ', '', '## Follow-ups', '- [ ] '].filter((l, i, a) => l !== '' || a[i - 1] !== '').join('\n');
    let d = $('#pmDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'pmDlg', className: 'standup-dlg' });
      d.innerHTML = `<h3>📋 Post-mortem draft</h3><p class="muted tiny">From the incident's timeline — fill in impact, cause and fix, then copy (Markdown). Nothing is sent anywhere.</p>
        <textarea id="pmText" rows="20" spellcheck="true"></textarea>
        <div class="row"><span class="spacer"></span><button type="button" data-pm="note">📝 Save as a note</button><button type="button" data-pm="md" title="Download it as a Markdown file (.md)">⬇ Save .md</button><button type="button" class="primary" data-pm="copy">📋 Copy</button><button type="button" data-pm="close">Close</button></div>`;
      document.body.append(d);
      d.addEventListener('click', async e => {
        const b = e.target.closest('[data-pm]'); if (!b) return;
        if (b.dataset.pm === 'close') d.close();
        if (b.dataset.pm === 'copy') copyText($('#pmText').value, 'Post-mortem copied');
        if (b.dataset.pm === 'md') {
          const t = $('#pmText').value, a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([t], { type: 'text/markdown' }));
          a.download = (t.split('\n')[0].replace(/^#\s*/, '') || 'post-mortem').replace(/[^\w.-]+/g, '_').slice(0, 60) + '-post-mortem.md';
          a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
        if (b.dataset.pm === 'note') { try { await api('POST', '/api/notes', { title: $('#pmText').value.split('\n')[0].replace(/^#\s*/, '') + ' — post-mortem', body: $('#pmText').value }); toast('Saved as a note'); } catch (err) { toast(err.message, true); } }
      });
    }
    $('#pmText').value = md; d.showModal();
  },
  // the bar in an incident's thread
  barHTML(w) {
    if (!(w.tags || []).includes('incident')) return '';
    const c = this.cur(), running = c?.id === w.id;
    return `<div class="incbar ${running ? 'on' : ''}">🚨 ${running ? `<b>Incident running</b> since ${this.hm(c.at)} (${this.mins(c.at)}) — captures, connections, runbook steps and log searches are added here` : '<b>Incident</b>'}
      <span class="spacer"></span><button data-inc="add" title="Add a line to the timeline with the time (e.g. called the DBA, rolled back)">📝 Add to timeline</button>${running ? '<button data-inc="end">⏹ End incident</button>' : ''}<button data-inc="pm">📋 Post-mortem</button></div>`;
  },
};
document.addEventListener('click', e => {
  const b = e.target.closest('[data-inc]'); if (!b) return;
  if (b.dataset.inc === 'end') Incident.end();
  if (b.dataset.inc === 'pm' && Work.current) Incident.postmortem(Work.current.id);
  if (b.dataset.inc === 'add' && Work.current) Incident.addLine(Work.current.id);
  if (b.dataset.inc === 'go') { const c = Incident.cur(); if (c) { show('tasks'); Work.open(c.id); } }
});
