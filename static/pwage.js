'use strict';
// 🔑 Password age: when each saved password was last changed. Older than the limit
// (⚙ Settings → Connections, 90 days unless changed) shows under Needs you; the list
// opens each one to change it, or changes it everywhere for that user.

const PwAge = {
  max() { const v = S.settings?.pw_max_days; return v > 0 ? v : v < 0 ? Infinity : 90; },
  // days since the password changed; a password never changed since it was saved counts from then
  age(e) {
    if (!e.has_password) return null;
    const t = e.pw_changed || (!(e.prev_passwords || []).length ? e.created : null);
    return t ? Math.floor((Date.now() - Date.parse(t)) / 864e5) : null;
  },
  old() { return (S.allEntries || S.entries || []).filter(e => isConn(e) && !e.hidden && (this.age(e) ?? -1) > this.max()).sort((a, b) => this.age(b) - this.age(a)); },
  open() {
    let d = $('#pwAgeDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'pwAgeDlg', className: 'standup-dlg' });
      document.body.append(d);
      d.addEventListener('click', e => {
        const b = e.target.closest('[data-pa]'); if (!b) return;
        if (b.dataset.pa === 'close') return d.close();
        const x = byId(b.dataset.id); if (!x) return;
        d.close();
        if (b.dataset.pa === 'edit') openEntryDialog(x);
        if (b.dataset.pa === 'all') PwAll.open(x.username || '');
      });
    }
    const list = this.old();
    d.innerHTML = `<h3>🔑 Passwords older than ${this.max()} days</h3><p class="muted tiny">Change the limit in ⚙ Settings → Connections. “For every login of this user” changes it on all connections that log in as that user.</p>
      <div class="dp-list">${list.length ? list.map(e => `<div class="dp-row"><b>${esc(rowName(e))}</b> <span class="muted tiny">${esc((e.username ? e.username + '@' : '') + (e.host || e.url || ''))}${e.env ? ' · ' + esc(e.env) : ''}</span>
        <span class="tdue late">${this.age(e)} days</span> <button type="button" class="icon" data-pa="edit" data-id="${e.id}">Edit…</button>${e.username ? `<button type="button" class="icon" data-pa="all" data-id="${e.id}">For every login of ${esc(e.username)}…</button>` : ''}</div>`).join('') : '<div class="empty">✅ No old passwords.</div>'}</div>
      <div class="row"><span class="spacer"></span><button type="button" data-pa="close">Close</button></div>`;
    d.showModal();
  },
};
