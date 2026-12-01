'use strict';
// ▦ Board: the open tickets on the Jira / Azure DevOps tab as columns by state
// (New · Active · Waiting · Done…). Drag a card to another column to change its
// state there — sent when you drop it, like the status list in the details.
// Azure DevOps: pick an iteration (sprint). A click on a card shows its details.

const Board = {
  on(src) { try { return localStorage.getItem('board_' + src) === '1'; } catch { return false; } },
  set(src, v) {
    try { localStorage.setItem('board_' + src, v ? '1' : '0'); } catch { /* ignore */ }
    this.render(src);
  },
  iter: (() => { try { return localStorage.getItem('boardIter') || ''; } catch { return ''; } })(),
  rank: { 'st-new': 0, 'st-active': 1, 'st-wait': 2, 'st-fail': 3, '': 1, 'st-done': 5 },

  cards(src) {
    const q = ($(src === 'jira' ? '#jiraFilter' : '#adoFilter')?.value || '').trim().toLowerCase();
    const list = src === 'jira'
      ? Jira.issues.filter(j => !j.done && !j.error).map(j => ({ key: j.key, sel: 'i:' + j.key, title: j.summary || '', state: j.status || '', who: j.assignee || '', type: j.type || '' }))
      : Ado.items.filter(it => !it.done && !it.error && (!this.iter || it.iteration === this.iter)).map(it => ({ key: '#' + it.id, id: it.id, sel: 'i:' + it.id, title: it.title || '', state: it.state || '', who: it.assigned_to || '', type: it.type || '', icon: Ado.typeIcon(it.type) }));
    return list.filter(c => !q || [c.key, c.title, c.state, c.who].join(' ').toLowerCase().includes(q));
  },

  render(src) {
    const view = $('#view-' + src), el = $(`#${src}Board`); if (!view || !el) return;
    const on = this.on(src);
    $(`#${src}BoardBtn`)?.classList.toggle('active', on);
    $('.jira-layout', view).hidden = on; el.hidden = !on;
    if (!on) return;
    const cards = this.cards(src);
    // columns: every state in use, plus a finished one to drop on (Closed / Done)
    const states = [...new Set(cards.map(c => c.state).filter(Boolean))];
    if (!states.some(s => stCls(s) === 'st-done')) states.push(src === 'ado' ? 'Closed' : 'Done');
    states.sort((a, b) => (this.rank[stCls(a)] ?? 1) - (this.rank[stCls(b)] ?? 1) || a.localeCompare(b));
    const iters = src === 'ado' ? [...new Set(Ado.items.map(it => it.iteration).filter(Boolean))].sort() : [];
    const card = c => `<div class="bcard" draggable="true" data-bsel="${esc(c.sel)}" data-bkey="${esc(c.key)}" title="${esc(c.title)}\nDrag to another column to change its state · click for details">
        <div class="bcard-top">${c.icon ? c.icon + ' ' : ''}<b class="jkey">${esc(c.key)}</b>${c.type ? `<span class="muted tiny">${esc(c.type)}</span>` : ''}</div>
        <div class="bcard-t">${esc(c.title)}</div>${c.who ? `<div class="muted tiny">👤 ${esc(c.who)}</div>` : ''}</div>`;
    el.innerHTML = `${iters.length ? `<div class="board-head"><label class="muted tiny">Iteration <select id="boardIter"><option value="">All</option>${iters.map(i => `<option ${i === this.iter ? 'selected' : ''}>${esc(i)}</option>`).join('')}</select></label></div>` : ''}
      <div class="board-cols">${states.map(s => { const cs = cards.filter(c => c.state === s);
        return `<div class="bcol" data-bstate="${esc(s)}"><div class="bcol-h"><span class="jstat ${stCls(s)}">${esc(s)}</span><span class="n">${cs.length}</span></div><div class="bcol-body">${cs.map(card).join('') || '<div class="muted tiny bempty">Drop here</div>'}</div></div>`; }).join('')}</div>`;
  },

  // dropped on another column: change it there
  async move(src, key, to) {
    const c = this.cards(src).find(x => x.key === key); if (!c || c.state === to) return;
    if (src === 'ado') return Ado.change(c.id, 'state', { state: to }, `${key} is now ${to} in Azure DevOps`);
    const d = await api('GET', `/api/jira/${encodeURIComponent(key)}/detail`).catch(err => ({ error: err.message, transitions: [] }));
    const t = d.transitions.find(x => x.to.toLowerCase() === to.toLowerCase()) || (stCls(to) === 'st-done' && d.transitions.find(x => stCls(x.to) === 'st-done'));
    if (!t) return toast(d.error || `Jira doesn't allow ${key} to go from ${c.state} to ${to} directly — open it and pick a status`, true);
    Jira.change(key, 'transition', { id: t.id }, `${key} is now ${t.to} in Jira`);
  },
};

for (const src of ['jira', 'ado']) {
  $(`#${src}BoardBtn`)?.addEventListener('click', () => Board.set(src, !Board.on(src)));
  const el = $(`#${src}Board`); if (!el) continue;
  el.addEventListener('click', e => {
    const c = e.target.closest('[data-bsel]'); if (!c) return;
    Board.set(src, false); // to the details
    if (src === 'jira') { Jira.sel = c.dataset.bsel; Jira.render(); } else { Ado.sel = c.dataset.bsel; Ado.render(); }
  });
  el.addEventListener('change', e => { if (e.target.id === 'boardIter') { Board.iter = e.target.value; try { localStorage.setItem('boardIter', Board.iter); } catch { /* ignore */ } Board.render(src); } });
  el.addEventListener('dragstart', e => { const c = e.target.closest('[data-bkey]'); if (c) { e.dataTransfer.setData('text/x-bkey', c.dataset.bkey); c.classList.add('dragging'); } });
  el.addEventListener('dragend', e => e.target.closest?.('[data-bkey]')?.classList.remove('dragging'));
  el.addEventListener('dragover', e => { const col = e.target.closest('[data-bstate]'); if (col && e.dataTransfer.types.includes('text/x-bkey')) { e.preventDefault(); $$('.bcol.over', el).forEach(x => x !== col && x.classList.remove('over')); col.classList.add('over'); } });
  el.addEventListener('dragleave', e => { const col = e.target.closest('[data-bstate]'); if (col && !col.contains(e.relatedTarget)) col.classList.remove('over'); });
  el.addEventListener('drop', e => {
    const col = e.target.closest('[data-bstate]'), key = e.dataTransfer.getData('text/x-bkey'); if (!col || !key) return;
    e.preventDefault(); col.classList.remove('over'); Board.move(src, key, col.dataset.bstate);
  });
}
