'use strict';
// ? — the keyboard shortcut sheet (press ? anywhere you are not typing).
// Only shortcuts that really exist in QuietSignal are listed here.

const Keys = {
  GROUPS: [
    ['Everywhere', [
      ['?', 'This list'], ['Ctrl+K', 'Search everything'], ['Ctrl+Shift+P · Ctrl+P', 'Command palette: any action, page, server, thread'], ['Ctrl+J', 'Assistant'], ['F1', 'Help'],
      ['Ctrl+L', 'Lock (with a PIN set)'], ['Ctrl+B', 'Hide / show the sidebar'], ['Ctrl+Alt+N', 'Quick note into the capture thread'],
      ['Ctrl+Alt+W', 'Bring QuietSignal up from any program (Desktop version)'], ['Esc', 'Close a menu or dialog']]],
    ['Search box', [
      ['↑ ↓', 'Choose a result'], ['Enter', 'Connect / open it'], ['Shift+Enter', 'Its details'],
      ['Alt+P · Alt+U', 'Copy password · username'], ['Alt+H · Alt+J', 'Copy host · JDBC / URL']]],
    ['Server trees (SSH · FTP · SQL)', [
      ['↑ ↓', 'Move'], ['→ ←', 'Open / close a folder'], ['Enter', 'Connect'], ['F2', 'Rename (in the row: Enter keeps, Esc goes back)'], ['Del', 'Delete (asks)'],
      ['Ctrl+click', 'Select several (add / remove one)'], ['Shift+click', 'Select a range'], ['Ctrl+A', 'Select all'], ['Esc', 'Clear the selection'],
      ['Type letters', 'Jump to the name'], ['Right-click', 'Snippets, Copy, Duplicate, Disconnect all, Tail a log… (several: their own menu)']]],
    ['SSH terminal', [
      ['Select text', 'Copies it'], ['Right-click', 'Pastes'], ['Enter (after disconnect)', 'Reconnects'],
      ['Ctrl+Shift+F', 'Find in the output (Enter older · Shift+Enter newer · Esc)'], ['Ctrl+wheel', 'Text size'],
      ['⌨ (button)', 'Type into all open terminals'], ['⫿ (button)', 'Two terminals side by side']]],
    ['SQL', [
      ['Ctrl+Enter', 'Run the statement at the cursor (or the selection)'], ['F5', 'Run everything as a script'],
      ['Ctrl+/', 'Comment / uncomment'], ['Ctrl+D', 'Duplicate the line'], ['Double-click a cell', 'Copy it']]],
    ['Tasks (threads)', [
      ['Enter', 'Post'], ['Shift+Enter', 'New line'], ['↑ (empty box)', 'Edit your last message'], ['Ctrl+K', 'Jump to a thread'], ['Ctrl+V', 'Paste a screenshot'],
      ['Ctrl+F', 'Find in the thread'], ['F2 (thread list)', 'Rename the thread'], ['Del (thread list)', 'Delete (asks)'],
      ['Ctrl+click · Shift+click', 'Select several threads (then right-click)'], ['Esc (thread list)', 'Clear the selection']]],
    ['API', [['Ctrl+Enter', 'Send'], ['Ctrl+S', 'Save the request']]],
  ],

  open() {
    let d = $('#keysDlg');
    if (!d) {
      d = Object.assign(document.createElement('dialog'), { id: 'keysDlg', className: 'keysdlg' });
      d.innerHTML = `<div class="keys-head"><h3>⌨ Keyboard shortcuts</h3><input type="search" class="kfind" placeholder="Find a shortcut, e.g. copy, thread, run" aria-label="Find a shortcut"><span class="spacer"></span><button class="icon" data-kclose>✕</button></div>
        <div class="keys-grid">${this.GROUPS.map(([g, rows]) => `<section><h4>${esc(g)}</h4>${rows.map(([k, t]) => `<div class="krow"><span class="kk">${k.split(' · ').map(x => x.split(/(?<=\S)\+(?=\S)/).map(p => `<kbd>${esc(p)}</kbd>`).join('+')).join(' · ')}</span><span>${esc(t)}</span></div>`).join('')}</section>`).join('')}</div>
        <p class="muted tiny"><kbd>Esc</kbd> closes this list.</p>`;
      document.body.append(d);
      d.addEventListener('click', e => { if (e.target === d || e.target.closest('[data-kclose]')) d.close(); });
      d.querySelector('.kfind').addEventListener('input', e => { // only the rows (and sections) that match
        const q = e.target.value.trim().toLowerCase();
        d.querySelectorAll('.keys-grid section').forEach(sec => {
          let any = false;
          sec.querySelectorAll('.krow').forEach(r => { const hit = !q || r.textContent.toLowerCase().includes(q) || sec.querySelector('h4').textContent.toLowerCase().includes(q); r.hidden = !hit; any ||= hit; });
          sec.hidden = !any;
        });
      });
    }
    if (d.open) return d.close();
    d.querySelector('.kfind').value = ''; d.querySelector('.kfind').dispatchEvent(new Event('input'));
    d.showModal(); d.querySelector('.kfind').focus();
  },
};

// ? only when not typing somewhere (boxes, editors, terminals).
document.addEventListener('keydown', e => {
  if (e.key !== '?' || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], .CodeMirror, .xterm, .termhost')) return;
  e.preventDefault();
  Keys.open();
});
