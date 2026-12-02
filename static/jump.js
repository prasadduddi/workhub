'use strict';
// 🪜 The jump server: ⚙ Settings → Connections → Jump server — your ssh command as you
// run it in Git Bash (one text box) and its two passwords. QuietSignal runs it with this
// PC's ssh and types the passwords when ssh asks. The passwords stay on the server side.

const Jump = {
  cfg: null, hasPassword: false,
  async load() { const r = await api('GET', '/api/jump').catch(() => null); this.cfg = r?.jump || {}; this.hasPassword = !!r?.has_password; this.hasPassword2 = !!r?.has_password2; return this.cfg; },
  label() {
    const j = this.cfg || {};
    if (j.command) { const w = j.command.split(/\s+/).filter(x => x && !x.startsWith('-')); return w.length > 1 ? w[w.length - 1] : j.command; } // the destination
    return j.host ? `${j.user ? j.user + '@' : ''}${j.host}${j.port && j.port !== 22 ? ':' + j.port : ''}` : '';
  },
  async open() {
    await this.load();
    let d = $('#jumpDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'jumpDlg', className: 'jump-dlg' });
      d.innerHTML = `<h3>🪜 Jump server</h3>
        <p class="muted tiny">Your ssh command, as you run it in Git Bash — QuietSignal runs it with this PC's ssh (your ~/.ssh/config applies) and types the passwords when ssh asks: the question for the server in the command gets the second password, any other the first.</p>
        <label>Command<textarea id="jumpCmdText" rows="2" spellcheck="false" placeholder="ssh -N -L1522:db-host:1521 user@server"></textarea></label>
        <label>First password<input id="jumpPass" type="password" autocomplete="new-password"></label>
        <label>Second password<input id="jumpPass2" type="password" autocomplete="new-password" placeholder="empty if only one password is asked"></label>
        <label class="check"><input type="checkbox" id="jumpAuto"> Connect when QuietSignal starts — and again by itself when it stops</label>
        <div class="row"><button type="button" id="jumpTest" title="Run it once: the log shows what ssh says; then it is stopped again">🔌 Test</button><button type="button" id="jumpRun" class="primary" title="Run it and keep it running (🪜 at the top: Disconnect)">▶ Connect</button><span id="jumpTestState" class="muted tiny jira-test"></span></div>
        <pre id="jumpLog" class="jump-log" hidden></pre>
        <div class="row"><button type="button" id="jumpRemove" class="danger" title="No jump server any more">Remove</button><span class="spacer"></span><button type="button" id="jumpCancel">Cancel</button><button type="button" id="jumpSave" class="primary">Save</button></div>`;
      document.body.append(d);
      const vals = () => ({ command: $('#jumpCmdText').value.trim().replace(/\s*\n\s*/g, ' '), password: $('#jumpPass').value, password2: $('#jumpPass2').value, auto_start: $('#jumpAuto').checked });
      // run it: the log shows the command and what ssh says, line by line; keep = ▶ Connect
      const run = async keep => {
        const st = $('#jumpTestState'), log = $('#jumpLog');
        if (!vals().command) { st.className = 'jira-test err'; st.textContent = 'Type the command first'; return $('#jumpCmdText').focus(); }
        st.className = 'muted tiny jira-test'; st.textContent = keep ? '⏳ Connecting…' : '⏳ Testing…'; $('#jumpTest').disabled = $('#jumpRun').disabled = true;
        log.hidden = false; log.innerHTML = '';
        const add = l => { const e = document.createElement('div'); e.textContent = l; e.className = l.startsWith('✓') ? 'ok' : l.startsWith('✕') ? 'err' : l.includes('│') ? 'srv' : l.startsWith('$') ? 'cmd' : ''; log.append(e); log.scrollTop = log.scrollHeight; };
        let last = '';
        try {
          const res = await fetch('/api/jump/testlog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...vals(), keep }) });
          if (!res.ok) { const e = await res.json().catch(() => ({})); throw new Error(e.error || res.statusText); }
          const rd = res.body.getReader(), dec = new TextDecoder(); let buf = '';
          for (;;) {
            const { value, done } = await rd.read(); if (done) break;
            buf += dec.decode(value, { stream: true });
            const lines = buf.split('\n'); buf = lines.pop();
            for (const l of lines) { add(l); last = l; }
          }
          if (buf) { add(buf); last = buf; }
        } catch (err) { last = '✕ ' + err.message; add(last); }
        const ok = last.startsWith('✓');
        st.className = 'jira-test ' + (ok ? 'ok' : 'err'); st.textContent = ok ? (keep ? '✓ Connected' : '✓ Works') : last || '✕ No answer';
        $('#jumpTest').disabled = $('#jumpRun').disabled = false;
        if (keep) this.poll();
      };
      $('#jumpTest').onclick = () => run(false);
      $('#jumpRun').onclick = () => run(true);
      $('#jumpSave').onclick = async () => {
        await api('PUT', '/api/jump', vals()).catch(err => toast(err.message, true)); await this.load(); d.close();
        toast(this.cfg.command ? 'Jump server saved' : 'No jump server'); Settings.render?.(); this.poll();
      };
      $('#jumpCancel').onclick = () => d.close();
      $('#jumpRemove').onclick = async () => { if (!await askYes('Remove the jump server?')) return; await api('POST', '/api/jump/disconnect'); await api('PUT', '/api/jump', { host: '', command: '' }); await this.load(); d.close(); toast('No jump server'); Settings.render?.(); this.poll(); };
    }
    const j = this.cfg;
    $('#jumpCmdText').value = j.command || '';
    $('#jumpPass').value = ''; $('#jumpPass').placeholder = this.hasPassword ? '(saved — leave blank to keep)' : '';
    $('#jumpPass2').value = ''; $('#jumpPass2').placeholder = this.hasPassword2 ? '(saved — leave blank to keep)' : 'empty if only one password is asked';
    $('#jumpAuto').checked = !!j.auto_start;
    $('#jumpTestState').textContent = ''; $('#jumpLog').hidden = true; $('#jumpLog').innerHTML = '';
    d.showModal(); (j.command ? $('#jumpPass') : $('#jumpCmdText')).focus();
  },
};
// ---- the 🪜 button at the top: connect / disconnect, and how it is going ----
Object.assign(Jump, {
  st: null,
  async poll() {
    const r = await api('GET', '/api/jump/status').catch(() => null); if (!r) return;
    const was = this.st?.state; this.st = r;
    const b = $('#jumpBtn'); if (!b) return;
    b.hidden = !r.set_up;
    const where = this.label();
    const look = { off: ['○', 'Not connected — click to connect'], connecting: ['⏳', `Connecting${r.step ? ': ' + r.step : ''}…`], connected: ['✓', 'Connected — everything goes through it'], failed: ['✕', `Failed: ${r.error}`] }[r.state] || ['○', ''];
    b.className = 'jumpbtn ' + r.state;
    b.innerHTML = `🪜 <span class="jb-ico">${look[0]}</span><span class="jb-txt">${r.state === 'connecting' && r.step ? esc(r.step) : 'Jump'}</span>`;
    b.title = `Jump server ${where}\n${look[1]}${r.auto_start ? '\nConnects when QuietSignal starts' : ''}`;
    if (was === 'connecting' && r.state === 'connected') toast(`🪜 Jump server connected — ${where}`);
    if (was === 'connecting' && r.state === 'failed') toast(`🪜 Jump server: ${r.error}`, true);
    clearTimeout(this.timer); this.timer = setTimeout(() => this.poll(), r.state === 'connecting' ? 1000 : 10000);
  },
  async connect() { try { await api('POST', '/api/jump/connect'); this.poll(); } catch (err) { toast(err.message, true); } },
  menu(btn) {
    const r = btn.getBoundingClientRect(), s = this.st?.state;
    Tree.showMenu({ clientX: r.left, clientY: r.bottom + 4 }, [`#Jump server ${this.label()}`,
      ...(s === 'failed' ? [[`✕ ${this.st.error}`.slice(0, 160), null]] : []),
      s === 'connected' ? ['⏏ Disconnect', async () => { await api('POST', '/api/jump/disconnect'); this.poll(); }] : [s === 'failed' ? '↻ Try again' : '▶ Connect', () => this.connect()],
      '-', ['⚙ Jump server settings…', () => this.open()]]);
  },
});
document.addEventListener('click', e => { const b = e.target.closest('#jumpBtn'); if (b) setTimeout(() => Jump.menu(b)); });
Jump.load().then(() => Jump.poll());
