'use strict';
// 🗓 Weekly summary: what happened in your threads this week (Monday to now) as
// Markdown for a status mail — done, in progress, blocked, coming up. Edit, copy or
// save as .md. Made here from your own threads; nothing is sent anywhere.

const Weekly = {
  async open() {
    const now = new Date(), mon = new Date(now.getFullYear(), now.getMonth(), now.getDate() - ((now.getDay() + 6) % 7));
    if (!Work.list.length) await Work.loadList();
    const live = Work.list.filter(w => !w.general && new Date(w.updated) >= mon);
    const msgs = {}; // messages written this week, per thread
    await Promise.all(live.map(async w => { try { const f = await api('GET', `/api/work/${w.id}`); msgs[w.id] = (f.posts || []).filter(p => new Date(p.at) >= mon).length; } catch { msgs[w.id] = 0; } }));
    const name = w => `${w.jira && !w.title.toUpperCase().includes(w.jira) ? w.jira + ' ' : ''}${w.title.replace(/^🚨\s*/, 'Incident: ')}`;
    const line = w => `- ${name(w)}${msgs[w.id] ? ` (${msgs[w.id]} update${msgs[w.id] > 1 ? 's' : ''})` : ''}`;
    const open = Work.list.filter(w => !w.general && !w.archived && w.status !== 'done');
    const soon = open.filter(w => { const n = Work.dueDays(w); return n !== null && n >= 0 && n <= 7; }).sort((a, b) => a.due.localeCompare(b.due));
    const sec = (h, list, f = line) => list.length ? [`## ${h}`, ...list.map(f), ''] : [];
    const fmt = d => d.toLocaleDateString([], { day: 'numeric', month: 'short' });
    const md = [`# Week of ${fmt(mon)} – ${fmt(now)}`, '',
      ...sec('✓ Done', live.filter(w => w.status === 'done')),
      ...sec('In progress', open.filter(w => w.status === 'doing' && live.includes(w))),
      ...sec('Blocked / waiting', open.filter(w => w.status === 'blocked')),
      ...sec('Coming up', soon, w => `- ${name(w)} — due ${new Date(w.due + 'T00:00').toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' })}`),
    ].join('\n').trim() + '\n';
    let d = $('#weeklyDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'weeklyDlg', className: 'standup-dlg' });
      d.innerHTML = `<h3>🗓 Weekly summary</h3><p class="muted tiny">From your threads this week (Monday to now). Edit it, then copy it into a mail or Teams. Nothing is sent anywhere.</p>
        <textarea id="weeklyText" rows="18" style="width:100%" spellcheck="true"></textarea>
        <div class="row"><span class="spacer"></span><button type="button" data-wk="md" title="Download it as a Markdown file (.md)">⬇ Save .md</button><button type="button" class="primary" data-wk="copy">📋 Copy</button><button type="button" data-wk="close">Close</button></div>`;
      document.body.append(d);
      d.addEventListener('click', e => {
        const b = e.target.closest('[data-wk]'); if (!b) return;
        if (b.dataset.wk === 'close') d.close();
        if (b.dataset.wk === 'copy') copyText($('#weeklyText').value, 'Weekly summary copied');
        if (b.dataset.wk === 'md') {
          const a = document.createElement('a');
          a.href = URL.createObjectURL(new Blob([$('#weeklyText').value], { type: 'text/markdown' }));
          a.download = `weekly-summary-${Work.ymd(new Date())}.md`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
        }
      });
    }
    $('#weeklyText').value = live.length || soon.length ? md : md + '\n(No thread changed this week yet.)\n';
    d.showModal();
  },
};
