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
