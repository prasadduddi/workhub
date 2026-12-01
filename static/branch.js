'use strict';
// ⑂ Branch for a ticket (Jira issue or Azure DevOps work item): a branch name made
// from its key and title — copy it, or create the branch in a repository from the
// Git page. Creating it leaves your working files and current branch as they are.

const Branch = {
  name(key, title) {
    const slug = String(title || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').split('-').slice(0, 6).join('-').slice(0, 40).replace(/-+$/, '');
    return `feature/${key}${slug ? '-' + slug : ''}`;
  },
  menu(btn, key, title) {
    const name = this.name(key, title), r = btn.getBoundingClientRect();
    const repos = typeof Git !== 'undefined' ? Git.repos() : [];
    const base = p => p.split(/[\\/]/).filter(Boolean).pop();
    setTimeout(() => Tree.showMenu({ clientX: r.left, clientY: r.bottom + 4 }, [
      [`📋 Copy “${name}”`, () => copyText(name, 'Branch name copied')],
      ...(repos.length ? ['#Create it in', ...repos.map(p => [`⑂ ${base(p)}`, () => this.create(p, name)])]
        : [['⑂ Create it… (add a repository on the Git page first)', () => show('git')]]),
    ]));
  },
  async create(path, name) {
    try {
      const r = await api('POST', '/api/git/branch', { path, name });
      toast(`Created ${r.branch} from ${r.from} — switch to it in your IDE (or git switch ${r.branch})`);
    } catch (err) { toast(err.message, true); }
  },
};

// Ticket keys in text (PAY-123, AB#4101) as chips that open the ticket
// (only projects you track in Jira — so "UTF-8" stays text — and Azure DevOps AB#)
function ticketChips(escaped) {
  const projects = new Set((typeof Jira !== 'undefined' ? Jira.issues : []).map(j => j.key.split('-')[0]));
  return escaped.replace(/\b(AB#\d+|[A-Z][A-Z0-9_]+-\d+)\b/g, k => k.startsWith('AB#') || projects.has(k.split('-')[0]) ? `<button type="button" class="tchip" data-tkt="${k}" title="Open ${k}">${k}</button>` : k);
}
function openTicket(key) {
  const ado = /^AB#(\d+)$/.exec(key);
  if (ado) { show('ado'); Ado.sel = 'i:' + ado[1]; if (!Ado.items.some(x => x.id === +ado[1])) Ado.add(ado[1]); return Ado.render(); }
  show('jira'); Jira.sel = 'i:' + key; Jira.open.add('f:open');
  if (!Jira.issues.some(j => j.key === key)) return Jira.add(key);
  Jira.render();
}
document.addEventListener('click', e => { const t = e.target.closest('[data-tkt]'); if (t) { e.preventDefault(); e.stopPropagation(); openTicket(t.dataset.tkt); } }, true);

// ⎇ the commits and branches in your repositories (Git page) that mention a ticket
const GitMentions = {
  cache: {},
  html(key, redraw) {
    if (typeof Git === 'undefined' || !Git.repos().length) return '';
    const m = this.cache[key];
    if (!m) { this.cache[key] = { loading: true }; api('GET', '/api/git/mentions?key=' + encodeURIComponent(key)).then(r => { this.cache[key] = r; redraw(); }, err => { this.cache[key] = { error: err.message }; redraw(); }); }
    if (!m || m.loading) return '<div class="gsec"><h4>⎇ In your repositories</h4><div class="muted tiny">Looking…</div></div>';
    if (m.error || m.nogit) return '';
    const n = m.repos.reduce((s, r) => s + r.commits.length, 0);
    return `<div class="gsec"><h4>⎇ In your repositories <span class="n">${n} commit${n === 1 ? '' : 's'}</span></h4>${m.repos.map(r => `<div class="gm-repo"><b>${esc(r.name)}</b>
        ${r.branches.map(b => `<span class="ref" title="Branch">⑂ ${esc(b)}</span>`).join(' ')}
        ${r.commits.map(c => `<div class="grow gm-c" data-gitc="${esc(r.repo)}" data-hash="${esc(c.hash)}" title="Show it on the Git page"><span class="h">${esc(c.short)}</span> ${esc(c.subject)} <span class="muted tiny">${esc(c.author)} · ${esc(fmtTime(c.date))}</span></div>`).join('')}</div>`).join('')
      || `<div class="muted tiny">Nothing in your repositories mentions ${esc(key)} yet.</div>`}</div>`;
  },
};
document.addEventListener('click', async e => {
  const c = e.target.closest('[data-gitc]'); if (!c) return;
  show('git'); await Git.open(c.dataset.gitc, ''); Git.show(c.dataset.hash);
});

