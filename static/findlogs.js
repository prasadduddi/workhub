'use strict';
// 🔎 Find an ID in the logs of several servers: paste a payment / correlation ID,
// pick the servers (an environment, a selection, or tick them) and the log folders;
// grep runs on each at once (▶ Run on several servers underneath) — reading only.
// Results by server; 📌 Post to a thread. PROD servers are asked about first.

const FindLogs = {
  paths() { try { return localStorage.getItem('findLogsPaths') || '/var/log'; } catch { return '/var/log'; } },
  servers() { return S.entries.filter(e => canSSH(e) && e.host).sort((a, b) => (TREE_ENV_ORDER[a.env || 'No environment'] ?? 5) - (TREE_ENV_ORDER[b.env || 'No environment'] ?? 5) || rowName(a).localeCompare(rowName(b))); },
  open(preset) {
    let d = $('#findLogsDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'findLogsDlg', className: 'findlogs-dlg' });
      d.innerHTML = `<h3>🔎 Find in logs on several servers</h3>
        <div class="fl-row"><label>ID or text<input id="flId" placeholder="e.g. a payment ID, correlation ID or error code" autocomplete="off"></label>
          <label>Log folders / files<input id="flPaths" title="Folders or files on the servers, separated by spaces — * works (e.g. /var/log /opt/*/logs)"></label>
          <label class="check" title="Rotated logs (app.log.3.gz…) are compressed: look inside them too (zgrep). Slower on servers with many old logs."><input type="checkbox" id="flGz"> Also in .gz logs</label></div>
        <div class="fl-pick"><div class="row"><input id="flFilter" type="search" placeholder="Filter servers…" style="flex:1"><span class="fl-envs"></span><button type="button" data-fl="none">None</button></div>
          <div class="fl-list"></div></div>
        <div class="row"><span class="muted tiny" id="flCount"></span><span class="spacer"></span><button type="button" class="primary" data-fl="run">🔎 Find</button></div>
        <div class="fl-out"></div>
        <div class="row end"><button type="button" data-fl="post" hidden>📌 Post to a thread</button><button type="button" data-fl="close">Close</button></div>`;
      document.body.append(d);
      d.addEventListener('click', e => {
        const b = e.target.closest('[data-fl]'); if (!b) return;
        const a = b.dataset.fl;
        if (a === 'close') d.close();
        if (a === 'run') this.run();
        if (a === 'none') { this.picked.clear(); this.drawList(); }
        if (a === 'env') { this.servers().filter(x => (x.env || '') === b.dataset.env).forEach(x => this.picked.add(x.id)); this.drawList(); }
        if (a === 'post') this.post(e);
      });
      d.addEventListener('change', e => { if (e.target.dataset.flid) { e.target.checked ? this.picked.add(e.target.dataset.flid) : this.picked.delete(e.target.dataset.flid); this.drawList(); } });
      $('#flFilter').addEventListener('input', () => this.drawList());
      $('#flId').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); this.run(); } });
    }
    this.picked = new Set((preset || []).filter(e => canSSH(e)).map(e => e.id));
    $('#flPaths').value = this.paths(); $('#flGz').checked = this.gz();
    $('#flFilter').value = '';
    const envs = [...new Set(this.servers().map(e => e.env || ''))].filter(Boolean);
    $('.fl-envs', d).innerHTML = envs.map(v => `<button type="button" data-fl="env" data-env="${esc(v)}" title="Tick every ${esc(v)} server">+ ${esc(v)}</button>`).join('');
    $('.fl-out', d).innerHTML = ''; $('[data-fl=post]', d).hidden = true; this.last = null;
    this.drawList();
    if (!d.open) d.showModal();
    $('#flId').focus();
  },
  drawList() {
    const q = $('#flFilter').value.trim().toLowerCase();
    const list = this.servers().filter(e => !q || [rowName(e), e.host, e.env, e.username].join(' ').toLowerCase().includes(q) || this.picked.has(e.id));
    $('#findLogsDlg .fl-list').innerHTML = list.map(e => `<label class="fl-srv"><input type="checkbox" data-flid="${e.id}" ${this.picked.has(e.id) ? 'checked' : ''}> ${e.env ? `<span class="badge ${esc(e.env)}">${esc(e.env)}</span>` : ''} <b>${esc(rowName(e))}</b> <span class="muted tiny">${esc((e.username ? e.username + '@' : '') + e.host)}</span></label>`).join('') || '<div class="muted tiny">No SSH servers match.</div>';
    $('#flCount').textContent = this.picked.size ? `${this.picked.size} server${this.picked.size > 1 ? 's' : ''} ticked` : 'Tick the servers to look on';
  },
  // grep for the text as it is (not a pattern), at most 20 lines per file and 200 per server;
  // with gz, also the rotated .gz logs (zgrep, at most 50 files, 100 lines) — servers without zgrep skip it
  command(id, paths, gz) {
    const q = s => `'${s.replace(/'/g, `'\\''`)}'`;
    return `grep -rIn -m 20 -F -- ${q(id)} ${paths} 2>/dev/null | head -n 200`
      + (gz ? `; find ${paths} -type f -name '*.gz' 2>/dev/null | head -n 50 | xargs zgrep -n -F -- ${q(id)} /dev/null 2>/dev/null | head -n 100` : '');
  },
  gz() { try { return localStorage.getItem('findLogsGz') !== '0'; } catch { return true; } },
  async run() {
    const id = $('#flId').value.trim(), paths = $('#flPaths').value.trim() || '/var/log';
    if (!id) return $('#flId').focus();
    const list = [...this.picked].map(byId).filter(Boolean);
    if (!list.length) return toast('Tick the servers to look on', true);
    try { localStorage.setItem('findLogsPaths', paths); } catch { /* ignore */ }
    const prod = list.filter(isProd);
    if (prod.length && !await askYes(`⚠ PROD — look in the logs of ${prod.length} production server${prod.length > 1 ? 's' : ''}? (grep only reads)\n\n${prod.map(e => '• ' + rowName(e)).join('\n')}`)) return;
    try { localStorage.setItem('findLogsGz', $('#flGz').checked ? '1' : '0'); } catch { /* ignore */ }
    const out = $('#findLogsDlg .fl-out'), cmd = this.command(id, paths, $('#flGz').checked);
    out.innerHTML = `<div class="muted">🔎 Looking on ${list.length} server${list.length > 1 ? 's' : ''}…</div>`;
    let r;
    try { r = await api('POST', '/api/multirun', { ids: list.map(e => e.id), command: cmd, prod_ok: prod.length > 0, timeout: 120 }); }
    catch (err) { out.innerHTML = `<div class="ask-err">${esc(err.message)}</div>`; return; }
    this.last = { id, paths, results: r.results };
    if (typeof Incident !== 'undefined') Incident.note(`🔎 Looked for <b>${esc(id)}</b> in ${esc(paths)} on ${list.length} server${list.length > 1 ? 's' : ''}: found on ${r.results.filter(x => x.output.trim()).length}`);
    const mark = s => esc(s).split(esc(id)).join(`<mark>${esc(id)}</mark>`);
    const found = r.results.filter(x => x.output.trim()), none = r.results.filter(x => !x.output.trim());
    out.innerHTML = `<div class="muted tiny">Found on ${found.length} of ${r.results.length}.</div>` + found.map(x => { const lines = x.output.trim().split('\n');
      return `<details class="fl-res" open><summary><b>${esc(x.name)}</b> <span class="muted tiny">${esc(x.host)}</span> — ${lines.length}${lines.length >= 200 ? '+' : ''} line${lines.length > 1 ? 's' : ''}</summary><pre>${lines.map(mark).join('\n')}</pre></details>`; }).join('')
      + (none.length ? `<div class="muted tiny fl-none">Not found on: ${none.map(x => esc(x.name) + (x.err ? ` (⚠ ${esc(x.err)})` : '')).join(', ')}</div>` : '');
    $('#findLogsDlg [data-fl=post]').hidden = !found.length;
  },
  post(e) {
    const l = this.last; if (!l) return;
    const found = l.results.filter(x => x.output.trim());
    const html = `<p>🔎 <b>${esc(l.id)}</b> in the logs (${esc(l.paths)}) — found on ${found.length} of ${l.results.length} servers</p>`
      + found.map(x => `<p><b>${esc(x.name)}</b> (${esc(x.host)})</p><pre>${esc(x.output.trim().split('\n').slice(0, 30).join('\n'))}</pre>`).join('');
    Work.pick(e, async tid => { await api('POST', `/api/work/${tid}/posts`, { kind: 'note', html }); toast('Posted in the thread'); });
  },
};
