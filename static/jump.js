'use strict';
// 🪜 The jump server: set up once in ⚙ Settings → Connections → Jump server — ① and, if
// your way in has two logins, ② (each with its address and password). Then every SSH
// server and database is reached through it (ssh -J), except this PC (localhost).
// The passwords stay on the server side (never in the page).

const Jump = {
  cfg: null, hasPassword: false,
  async load() { const r = await api('GET', '/api/jump').catch(() => null); this.cfg = r?.jump || {}; this.hasPassword = !!r?.has_password; this.hasPassword2 = !!r?.has_password2; return this.cfg; },
  label() {
    const j = this.cfg || {};
    return j.host ? `${j.user ? j.user + '@' : ''}${j.host}${j.port && j.port !== 22 ? ':' + j.port : ''}${this.hasPassword2 ? ' (+ second password)' : ''}` : '';
  },
  async open() {
    await this.load();
    let d = $('#jumpDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'jumpDlg', className: 'jump-dlg' });
      d.innerHTML = `<h3>🪜 Jump server</h3>
        <p class="muted tiny">Once set up, every SSH server and every database is reached through it (like ssh -J) — except this PC (localhost). The passwords are saved encrypted and never shown again.</p>
        <div class="jc-step"><b>① Jump server</b> <span class="muted tiny">— the first password</span></div>
        <label>Host / IP<input id="jumpHost" placeholder="the host the first password is asked for" spellcheck="false" autocomplete="off"></label>
        <label>Port<input id="jumpPort" type="number" min="1" max="65535" placeholder="22"></label>
        <label>Username<input id="jumpUser" autocomplete="off" spellcheck="false"></label>
        <label>Password<input id="jumpPass" type="password" autocomplete="new-password"></label>
        <div class="jc-step"><b>② Second password</b> <span class="muted tiny">— asked right after the first (same username)</span></div>
        <label>Second password<input id="jumpPass2" type="password" autocomplete="new-password" placeholder="empty if only one password is asked"></label>
        <details id="jumpMore"><summary class="muted tiny">Second server: <span id="jumpHost2Sum">—</span> (entered once)</summary>
          <label>Its host / IP<input id="jumpHost2" placeholder="the host in the second password prompt (user@HOST's password)" spellcheck="false" autocomplete="off"></label>
          <label>Its port<input id="jumpPort2" type="number" min="1" max="65535" placeholder="22"></label>
          <div class="muted tiny">Leave the host empty if the jump server itself asks the second password.</div>
        </details>
        <div class="jc-step"><b>Run it as your ssh command</b> <span class="muted tiny">— like in Git Bash; your ~/.ssh/config applies. Leave Forward empty to use QuietSignal's own SSH instead</span></div>
        <label>Forward (-L)<input id="jumpFwd" placeholder="local port:database host:port, e.g. 1522:db-host:1521" spellcheck="false" autocomplete="off"></label>
        <label>Through (-J)<input id="jumpVia" placeholder="optional — empty: your ~/.ssh/config decides" spellcheck="false" autocomplete="off"></label>
        <div class="jump-cmd" id="jumpCmdRow" hidden>Test runs: <code id="jumpCmd"></code></div>
        <label class="check"><input type="checkbox" id="jumpAuto"> Connect when QuietSignal starts — and again by itself when the connection drops</label>
        <div class="row"><button type="button" id="jumpTest">🔌 Test</button><span id="jumpTestState" class="muted tiny jira-test"></span></div>
        <pre id="jumpLog" class="jump-log" hidden></pre>
        <div class="row"><button type="button" id="jumpRemove" class="danger" title="No jump server any more: connections go directly again">Remove</button><span class="spacer"></span><button type="button" id="jumpCancel">Cancel</button><button type="button" id="jumpSave" class="primary">Save</button></div>`;
      document.body.append(d);
      const vals = () => ({ host: $('#jumpHost').value.trim(), port: +$('#jumpPort').value || 0, user: $('#jumpUser').value.trim(), password: $('#jumpPass').value,
        host2: $('#jumpHost2').value.trim(), port2: +$('#jumpPort2').value || 0, password2: $('#jumpPass2').value, auto_start: $('#jumpAuto').checked,
        forward: $('#jumpFwd').value.trim(), via: $('#jumpVia').value.trim() });
      // the exact command (as QuietSignal's server builds it), shown as you type
      const cmdShow = () => {
        const v = vals(), on = !!v.forward;
        $('#jumpCmdRow').hidden = !on;
        $('#jumpMore').hidden = on; // with the command, the second password answers the question for Host / IP
        if (on) $('#jumpCmd').textContent = ['ssh', '-N', ...(v.via ? ['-J', v.via] : []), ...(v.port && v.port !== 22 ? ['-p', v.port] : []), '-L' + v.forward, (v.user ? v.user + '@' : '') + v.host].join(' ');
      };
      for (const id of ['jumpHost', 'jumpPort', 'jumpUser', 'jumpFwd', 'jumpVia']) $('#' + id).addEventListener('input', cmdShow);
      this.cmdShow = cmdShow;
      // 🔌 Test: what happens, line by line as the servers answer — like a terminal
      $('#jumpTest').onclick = async () => {
        const st = $('#jumpTestState'), log = $('#jumpLog');
        st.className = 'muted tiny jira-test'; st.textContent = '⏳ Logging in…'; $('#jumpTest').disabled = true;
        log.hidden = false; log.innerHTML = '';
        const add = l => { const d = document.createElement('div'); d.textContent = l; d.className = l.startsWith('✓') ? 'ok' : l.startsWith('✕') ? 'err' : l.includes('│') ? 'srv' : ''; log.append(d); log.scrollTop = log.scrollHeight; };
        let last = '';
        try {
          const res = await fetch('/api/jump/testlog', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(vals()) });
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
        st.className = 'jira-test ' + (ok ? 'ok' : 'err'); st.textContent = ok ? '✓ Works' : last || '✕ No answer';
        $('#jumpTest').disabled = false;
      };
      $('#jumpSave').onclick = async () => {
        await api('PUT', '/api/jump', vals()).catch(err => toast(err.message, true)); await this.load(); d.close();
        toast(this.cfg.host ? `Jump server: ${this.label()}` : 'No jump server'); Settings.render?.(); this.poll();
        if (this.cfg.host && this.cfg.auto_start && this.st?.state !== 'connected') this.connect();
      };
      $('#jumpCancel').onclick = () => d.close();
      $('#jumpRemove').onclick = async () => { if (!await askYes('Remove the jump server? SSH servers and databases are then connected to directly.')) return; await api('PUT', '/api/jump', { host: '' }); await this.load(); d.close(); toast('No jump server'); Settings.render?.(); };
    }
    const j = this.cfg;
    $('#jumpHost').value = j.host || ''; $('#jumpPort').value = j.port || ''; $('#jumpUser').value = j.user || '';
    $('#jumpPass').value = ''; $('#jumpPass').placeholder = this.hasPassword ? '(saved — leave blank to keep)' : '';
    $('#jumpAuto').checked = !!j.auto_start;
    $('#jumpFwd').value = j.forward || ''; $('#jumpVia').value = j.via || '';
    $('#jumpHost2').value = j.host2 || ''; $('#jumpPort2').value = j.port2 || '';
    $('#jumpHost2Sum').textContent = j.host2 ? j.host2 + (j.port2 && j.port2 !== 22 ? ':' + j.port2 : '') : 'not set';
    $('#jumpMore').open = !j.host2 && !!this.hasPassword2; // shown when a second password exists but no address yet
    $('#jumpPass2').value = ''; $('#jumpPass2').placeholder = this.hasPassword2 ? '(saved — leave blank to keep)' : '';
    $('#jumpTestState').textContent = ''; $('#jumpLog').hidden = true; $('#jumpLog').innerHTML = '';
    this.cmdShow?.();
    d.showModal(); (j.host ? $('#jumpPass') : $('#jumpHost')).focus();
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
