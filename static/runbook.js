'use strict';
// ▶ Runbooks you can run: a Markdown file in Folders shows as steps — its text,
// and each ```code``` block as a command. ▶ Send types it into the SSH tab you
// have open (with Enter) and ticks the step; a PROD tab asks first. The panel
// stays at the side so the terminal is in view. During an incident, sent steps
// go on its timeline.

const Runbook = {
  // the steps of a Markdown runbook: { text } paragraphs and { cmd } code blocks
  parse(md) {
    const steps = [], lines = md.replace(/\r\n/g, '\n').split('\n');
    let code = null, text = [];
    const flush = () => { const t = text.join('\n').trim(); if (t) steps.push({ text: t }); text = []; };
    for (const l of lines) {
      if (/^\s*```/.test(l)) {
        if (code === null) { flush(); code = []; } else { const c = code.join('\n').trim(); if (c) steps.push({ cmd: c }); code = null; }
        continue;
      }
      if (code !== null) code.push(l); else text.push(l);
    }
    if (code !== null && code.join('').trim()) steps.push({ cmd: code.join('\n').trim() });
    flush();
    return steps;
  },
  // {{name}} in a command is asked once at the top and filled into every step (remembered per runbook);
  // {{date}} starts as today and {{host}} as the open SSH tab's server
  vars() { return [...new Set(this.steps.filter(s => s.cmd).flatMap(s => [...s.cmd.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map(m => m[1])))]; },
  fill(cmd) { return cmd.replace(/\{\{\s*([\w.-]+)\s*\}\}/g, (m, k) => this.vals[k] || m); },
  saveVals() { try { localStorage.setItem('rbvars:' + this.name, JSON.stringify(this.vals)); } catch { /* ignore */ } },
  open(name, md) {
    this.name = name; this.steps = this.parse(md); this.done = new Set();
    this.vals = (() => { try { return JSON.parse(localStorage.getItem('rbvars:' + name) || '{}'); } catch { return {}; } })();
    if (this.vars().includes('date') && !this.vals.date) this.vals.date = new Date().toISOString().slice(0, 10);
    if (this.vars().includes('host') && !this.vals.host && Term.active && !Term.active.local) this.vals.host = Term.active.entry.host;
    if (!this.steps.some(s => s.cmd)) return toast('No commands in it — put each command in a ``` code block', true);
    let d = $('#runbookDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'runbookDlg', className: 'runbook-dlg' });
      document.body.append(d);
      d.addEventListener('click', e => {
        const b = e.target.closest('[data-rb]'); if (!b) return;
        if (b.dataset.rb === 'close') d.close();
        if (b.dataset.rb === 'send') this.send(+b.dataset.i);
        if (b.dataset.rb === 'tick') { const i = +b.dataset.i; this.done.has(i) ? this.done.delete(i) : this.done.add(i); this.draw(); }
        if (b.dataset.rb === 'copy') copyText(this.fill(this.steps[+b.dataset.i].cmd), 'Command copied');
      });
      d.addEventListener('input', e => { // a value typed: every step shows it at once (the box keeps the cursor)
        const v = e.target.closest('[data-rbv]'); if (!v) return;
        this.vals[v.dataset.rbv] = v.value.trim(); this.saveVals();
        $$('.rb-step pre', d).forEach(pre => { pre.textContent = this.fill(this.steps[+pre.dataset.i].cmd); });
      });
    }
    this.draw();
    if (!d.open) d.show(); // not modal: the terminal stays usable
    if (typeof show === 'function' && Term.tabs.length) show('terminal');
  },
  target() { const t = Term.active; return t && !t.closed ? t : null; },
  draw() {
    const d = $('#runbookDlg'), t = this.target(), n = this.steps.filter(s => s.cmd).length;
    let k = 0;
    d.innerHTML = `<div class="rb-head"><b>▶ ${esc(this.name)}</b><span class="muted tiny">${this.done.size} of ${n} done</span><span class="spacer"></span><button type="button" class="icon" data-rb="close" title="Close">✕</button></div>
      <div class="muted tiny rb-to">${t ? `Sends to <b>${esc(t.local ? 'this PC' : rowName(t.entry))}</b>${!t.local && isProd(t.entry) ? ' <span class="badge PROD">PROD</span>' : ''} — the SSH tab you have open` : '⚠ Open an SSH tab first (SSH page) — the steps go to the tab you have open'}</div>
      ${this.vars().length ? `<div class="rb-vars">${this.vars().map(k => `<label>${esc(k)}<input data-rbv="${esc(k)}" value="${esc(this.vals[k] || '')}" placeholder="{{${esc(k)}}}" autocomplete="off" spellcheck="false"></label>`).join('')}</div>` : ''}
      <div class="rb-steps">${this.steps.map((s, i) => s.cmd
        ? `<div class="rb-step ${this.done.has(i) ? 'done' : ''}"><button type="button" class="icon rb-tick" data-rb="tick" data-i="${i}" title="Tick / untick">${this.done.has(i) ? '☑' : '☐'}</button><span class="rb-n">${++k}</span>
            <pre data-i="${i}">${esc(this.fill(s.cmd))}</pre><span class="rb-acts"><button type="button" class="primary" data-rb="send" data-i="${i}" ${t ? '' : 'disabled'} title="Type it into the open SSH tab and press Enter">▶ Send</button><button type="button" class="icon" data-rb="copy" data-i="${i}" title="Copy">📋</button></span></div>`
        : `<div class="rb-text">${esc(s.text).replace(/^#{1,6}\s*(.+)$/gm, '<b>$1</b>')}</div>`).join('')}</div>`; // Markdown headings in bold
  },
  async send(i) {
    const t = this.target(), s = this.steps[i];
    if (!t) return toast('Open an SSH tab first', true);
    const cmd = this.fill(s.cmd), left = [...cmd.matchAll(/\{\{\s*([\w.-]+)\s*\}\}/g)].map(m => m[1]);
    if (left.length) { $(`#runbookDlg [data-rbv="${left[0]}"]`)?.focus(); return toast(`Fill in ${left.map(k => '{{' + k + '}}').join(', ')} at the top first`, true); }
    if (!t.local && isProd(t.entry) && !await askYes(`⚠ ${rowName(t.entry)} is a PRODUCTION server.\n\nSend this step to it now?\n\n${cmd}`)) return;
    for (const line of cmd.split('\n')) t.ws.send(JSON.stringify({ t: 'd', d: line + '\r' }));
    this.done.add(i); this.draw(); t.term.focus();
    if (typeof Incident !== 'undefined') Incident.note(`▶ Runbook “${esc(this.name)}” step on ${esc(t.local ? 'this PC' : rowName(t.entry))}: <code>${esc(cmd.split('\n')[0])}${cmd.includes('\n') ? ' …' : ''}</code>`);
  },
};
