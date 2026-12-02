'use strict';
// 🧹 Duplicate connections: the same login to the same place saved more than once
// (same protocol, user, host and port — or the same web address). Each group shows
// its copies; keep the one you want, the others go to the 🗑 Recycle bin (Undo too).

// 📤 Export for a teammate: a .json file with the connections — never their passwords or key
// files (those stay on this PC). They import it with File → Import → Connections → Choose a file.
async function shareConnections(list) {
  if (!list.length) return;
  if (!await askYes(`Export ${list.length} connection${list.length > 1 ? 's' : ''} to a file for a teammate?\n\nIncluded: name, folder, host, port, type, username, environment, notes, snippets.\nLeft out: passwords and key files.`)) return;
  const items = list.map(e => ({ name: e.name, project: e.project, host: e.host, port: e.port || 0, protocol: e.protocol, url: e.url, username: e.username, env: e.env, notes: e.notes,
    extra: Object.fromEntries(Object.entries(e.extra || {}).filter(([k]) => !/pass|secret|token|pwd|color/i.test(k))) }));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify({ quietsignal_connections: 1, items }, null, 1)], { type: 'application/json' }));
  a.download = `connections-${list.length}.quietsignal.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  toast(`📤 Saved ${list.length} connection${list.length > 1 ? 's' : ''} (no passwords) — your teammate imports it with File → Import → Connections`);
}

const Dupes = {
  key(e) {
    if (e.host) return [e.protocol || 'ssh', (e.username || '').toLowerCase(), e.host.toLowerCase(), e.port || ''].join('|');
    return e.url ? 'url|' + e.url.trim().toLowerCase().replace(/\/+$/, '') : '';
  },
  groups() {
    const by = {};
    for (const e of S.allEntries || S.entries) { const k = this.key(e); if (k) (by[k] ||= []).push(e); }
    return Object.values(by).filter(g => g.length > 1);
  },
  open() {
    let d = $('#dupesDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'dupesDlg', className: 'standup-dlg' });
      document.body.append(d);
      d.addEventListener('click', async e => {
        const b = e.target.closest('[data-dp]'); if (!b) return;
        if (b.dataset.dp === 'close') return d.close();
        const g = this.groups().find(x => this.key(x[0]) === b.dataset.key); if (!g) return;
        const keep = $(`input[name="dk-${CSS.escape(b.dataset.key)}"]:checked`, d)?.value;
        const rest = g.filter(x => x.id !== keep);
        if (!keep || !await deleteEntries(rest, `Keep “${byId(keep)?.name}”.`)) return;
        setTimeout(() => this.draw(), 800);
      });
    }
    this.draw(); d.showModal();
  },
  draw() {
    const d = $('#dupesDlg'), gs = this.groups();
    // keep by default: the one with a password, then the most recently used
    const best = g => [...g].sort((a, b) => (b.has_password - a.has_password) || (Date.parse(b.last_used || 0) - Date.parse(a.last_used || 0)))[0].id;
    d.innerHTML = `<h3>🧹 Duplicate connections</h3><p class="muted tiny">The same login to the same place, saved more than once. Tick the one to keep; the others go to the 🗑 Recycle bin.</p>
      <div class="dp-list">${gs.length ? gs.map(g => { const k = this.key(g[0]), keep = best(g); return `<div class="dp-group"><div class="dp-head"><b>${esc(g[0].username ? g[0].username + '@' : '')}${esc(g[0].host || g[0].url)}${g[0].port ? ':' + g[0].port : ''}</b> <span class="muted tiny">${g.length} copies</span><span class="spacer"></span><button type="button" data-dp="keep" data-key="${esc(k)}">Keep the ticked one, delete the others</button></div>
        ${g.map(e => `<label class="dp-row"><input type="radio" name="dk-${esc(k)}" value="${e.id}" ${e.id === keep ? 'checked' : ''}> <b>${esc(e.name)}</b> <span class="muted tiny">${esc(e.project || '')}${e.env ? ' · ' + esc(e.env) : ''} · ${e.has_password ? 'password saved' : 'no password'}${e.last_used ? ' · used ' + esc(fmtTime(e.last_used)) : ''}</span></label>`).join('')}</div>`; }).join('') : '<div class="empty">No duplicates — every connection is saved once.</div>'}</div>
      <div class="row"><span class="spacer"></span><button type="button" data-dp="close">Close</button></div>`;
  },
};
