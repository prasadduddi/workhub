'use strict';
// ⚙ Settings: everything that is set once and then left alone — look, you
// and security, where the data is, backups, session logs, programs and the
// desktop window. The ☰ menu keeps only everyday actions.

const Settings = {
  async open() {
    await this.render();
    if (!$('#settingsDlg').open) $('#settingsDlg').showModal();
  },

  async render() {
    const [lock, master, backups, inst] = await Promise.all([
      fetch('/api/lock').then(r => r.json()).catch(() => ({})),
      api('GET', '/api/master').catch(() => ({})),
      api('GET', '/api/backups').catch(() => ({})),
      api('GET', '/api/install').catch(() => ({})),
    ]);
    this.inst = inst;
    const row = (title, desc, ctl) => `<div class="set-row"><div class="set-txt"><b>${title}</b>${desc ? `<div class="muted tiny">${desc}</div>` : ''}</div><div class="set-ctl">${ctl}</div></div>`;
    const btn = (act, label, cls = '') => `<button type="button" class="${cls}" data-set="${act}">${label}</button>`;
    const sw = (act, on) => `<label class="switch small"><input type="checkbox" data-set="${act}" ${on ? 'checked' : ''}><span></span></label>`;
    const sel = (act, val, opts) => `<select data-set="${act}">${opts.map(([v, l]) => `<option value="${v}" ${v === val ? 'selected' : ''}>${l}</option>`).join('')}</select>`;
    const latest = backups.backups?.[0];
    const teamsRows = typeof Teams !== 'undefined' ? await Teams.settingsHTML(row, btn) : [];
    const askRows = typeof Ask !== 'undefined' ? await Ask.settingsHTML(row, btn, sw, sel) : [];
    const ver = $('#appVersion')?.textContent || '';
    // One page per section, chosen on the left: a few related rows each, instead of one long list.
    const sections = [
      ['general', '⚙', 'General', [
        ...(inst.supported ? [inst.installed
          ? row('Installed for easy access', `In <code class="set-path">${esc(inst.target)}</code>${inst.start_menu ? ' · in the Start menu' : ''}`, '')
          : row('Install for easy access', 'Copies QuietSignal to your programs folder and adds it to the Start menu. Your data stays where it is.', btn('install', 'Install', 'primary')),
          row('Start with Windows', 'Opens when you sign in', sw('inst-startup', inst.startup)),
          row('Desktop shortcut', '', sw('inst-desktop', inst.desktop))] : []),
        ...(window.WH_DESKTOP ? [row('Close button keeps QuietSignal running', 'In the tray by the clock — capture, tunnels and transfers carry on', sw('tray', Tray.on()))] : []),
        row('Reopen last session', 'Offer to reopen your SSH, SQL tabs and thread when QuietSignal starts', sw('reopen', !S.settings.no_reopen)),
        row('Check for new versions automatically', 'Asks GitHub about once an hour (sends only “QuietSignal/version”). Off: only when you press ⟳ Check for updates', sw('autoupd', !S.settings.no_update_check)),
        row('Updates', 'Beta: also the test versions released before everyone else (they may have rough edges)', sel('updchan', S.settings.update_channel || '', [['', 'Stable'], ['beta', 'Beta']])),
        row('Download updates in the background', 'Nothing is installed until you choose to', sw('updfetch', !S.settings.no_update_fetch)),
      ]],
      ['notify', '🔔', 'Notifications', [
        row('A notice when…', 'Shown in QuietSignal (🔔 at the top keeps them), and as a Windows notification on Desktop', ''),
        row('…a monitor goes down or comes back', '', sw('notmon', !S.settings.no_notify_monitor)),
        row('…a Jira issue or Azure DevOps work item you track changes status', '', sw('notjira', !S.settings.no_notify_jira)),
        row('…a thread reminder is due', '', sw('notrem', !S.settings.no_notify_reminder)),
        ...(!window.WH_DESKTOP && 'Notification' in window ? [row('Browser notifications', Notification.permission === 'granted' ? 'Allowed — notifications also show outside QuietSignal' : Notification.permission === 'denied' ? 'Blocked in this browser’s site settings' : 'Show them outside QuietSignal too (the browser asks once)', Notification.permission === 'default' ? btn('notallow', 'Allow') : '')] : []),
      ]],
      ['look', '🎨', 'Appearance', [
        row('Theme', '', sel('theme', Theme.pref(), [['auto', 'Follow Windows'], ['light', 'Light'], ['dark', 'Dark']])),
        row('Text size', 'Bigger text for small or high-resolution screens (terminal and editor: A− / A+ there)', sel('uiscale', String(Fonts.ui()), [['1.06', 'Small'], ['1.14', 'Normal'], ['1.22', 'Large'], ['1.32', 'Larger']])),
        row('Menu position', 'Pages on the left, or across the top', sel('menu', document.body.classList.contains('side-top') ? 'top' : 'left', [['left', 'Left'], ['top', 'Top']])),
      ]],
      ['capture', '📥', 'Capture', [
        row('Watch clipboard', 'Hosts, logins and links you copy are saved (also “● Capturing” at the top)', sw('watch', !!S.settings.watch)),
        row('Capture screenshots', 'Pictures you copy go into the capture thread', sw('shots', !S.settings.no_shots)),
        row('Keep clips with no info', 'Also keep copied text in which nothing was recognised', sw('capall', !!S.settings.capture_all)),
        row('Outlook monitoring', 'Capture details from mail sent by chosen senders', btn('mail', 'Open…')),
      ]],
      ['security', '🔒', 'Security', [
        row('Your profile', 'Name, email (where recovery codes are sent), team', btn('profile', 'Edit…')),
        row('PIN lock', lock.enabled ? `On — locks after ${lock.minutes ? lock.minutes + ' idle minutes' : 'start-up and Lock only'}` : 'Off — lock QuietSignal when you step away', btn('pin', lock.enabled ? 'Change…' : 'Set up…')),
        row('Master password', master.on ? 'On' : 'Off — protects your data if the data folder is copied', btn('master', master.on ? 'Change…' : 'Turn on…')),
        row('Show my SSH keys', 'The 🔑 SSH keys window reads your public keys and ~/.ssh/config (read-only) — off: QuietSignal never looks in ~/.ssh', sw('sshkeys', !S.sshKeysOff)),
      ]],
      ['data', '🗂', 'Data & backups', [
        row('Data folder', `<code class="set-path">${esc(S.dataDir || '')}</code>`, btn('dataopen', 'Open') + btn('datacopy', 'Copy path') + btn('dataloc', 'Change…')),
        row('Backups', `${latest ? 'Latest ' + esc(fmtDateTime(latest.when)) : 'None yet'}${backups.copy_to ? ` · also copied to <code class="set-path">${esc(backups.copy_to)}</code>` : ''}`, btn('backups', 'Manage…')),
        row('Save SSH session text', 'What each terminal shows, per server and day, searchable', sw('slog', !!S.settings.session_log) + btn('slogopen', 'Logs…')),
        row('Import data', 'From an older QuietSignal data folder or a file', btn('import', 'Import…')),
      ]],
      ['connections', '🏷', 'Connections', [
        row('Naming rules', 'Name servers and links by what their host name contains (e.g. -BAT- → Batch); this workspace only', btn('namerules', 'Edit…')),
        row('Jump server', typeof Jump !== 'undefined' && Jump.label() ? `🪜 ${esc(Jump.label())} — ${Jump.cfg?.command ? 'runs your ssh command (🪜 at the top: Connect / Disconnect)' : 'every SSH server and database goes through it (not this PC)'}` : 'None — connections go directly. Set one up and every SSH server and database goes through it (ssh -J)', btn('jumpset', typeof Jump !== 'undefined' && Jump.label() ? 'Change…' : 'Set up…')),
        row('Colour words in SSH terminals', 'ERROR, FATAL, …Exception red and WARN yellow as the output arrives — and words of your own', sw('tcolour', !S.settings.no_term_colour) + btn('twords', 'Words…')),
        row('Keep my command history', 'The commands you type in SSH terminals, per server — 🕘 above the terminal finds and sends them again. Kept on this PC; never what you type at a password prompt', sw('cmdhist', !!S.settings.cmd_history_on)),
        row('Server facts on connect', 'After you log in, read the OS, uptime, CPUs, disk and memory once (one read-only command) and show them in the server’s details. Never on PROD', sw('facts', !!S.settings.server_facts)),
        row('Close idle PROD terminals', 'A PROD terminal with no typing for this long disconnects (Enter reconnects)', sel('prodidle', String(S.settings.prod_idle_min || 0), [['0', 'Never'], ['15', 'after 15 minutes'], ['30', 'after 30 minutes'], ['60', 'after an hour']])),
        row('Passwords older than', 'Flagged under Needs you (🔑) so you change them in time', sel('pwmax', String(S.settings.pw_max_days || 90), [['30', '30 days'], ['60', '60 days'], ['90', '90 days'], ['180', '180 days'], ['365', 'a year'], ['-1', 'Never flag']])),
      ]],
      ['jira', '◆', 'Jira', [
        row('Jira', typeof Jira !== 'undefined' && Jira.cfg?.base_url ? `✅ Set up: <code class="set-path">${esc(Jira.cfg.base_url)}</code>` : 'Not set up — your Jira address and a token (or sign in with the browser on Desktop)', btn('jiraset', 'Jira settings…')),
      ]],
      ['ado', '🔷', 'Azure DevOps', [
        row('Azure DevOps', typeof Ado !== 'undefined' && Ado.cfg?.org_url ? `${Ado.signedIn ? '✅ Signed in' + (Ado.cfg.me_name ? ' as ' + esc(Ado.cfg.me_name) : '') : '⚠ Not signed in'} · <code class="set-path">${esc(Ado.cfg.org_url)}</code>` : 'Not set up — your organization and sign in with your company account', btn('adoset', 'Azure DevOps settings…')),
      ]],
      ['ask', '🔎', 'Ask', askRows],
      ['teams', '💬', 'Teams', teamsRows],
      ['programs', '↗', 'Programs', [
        row('Programs for “Open in”', 'PuTTY, FileZilla, SQL Developer, DBeaver…', btn('ext', 'Choose…')),
      ]],
      ['about', 'ℹ', 'About', [
        row('Version', esc(ver.replace(/^Version\s*/, '')) || '—', btn('updcheck', 'Check for updates')),
        row('What’s new & tips', '', btn('whatsnew', 'Open…')),
      ]],
    ];
    if (!sections.some(x => x[0] === this.tab)) this.tab = 'general';
    // three groups: you · your connections and accounts · your data and its safety
    const GROUPS = [['You', ['general', 'look', 'notify']], ['Connections & accounts', ['connections', 'jira', 'ado', 'teams', 'ask', 'programs']], ['Data & safety', ['capture', 'security', 'data', 'about']]];
    const order = GROUPS.flatMap(([, ks]) => ks);
    sections.sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0]));
    const groupOf = k => GROUPS.find(([, ks]) => ks.includes(k))?.[0];
    $('#settingsBody').innerHTML = `<div class="set-layout"><nav class="set-tabs">${sections.map(([k, ic, name], i) => `${groupOf(k) !== groupOf(sections[i - 1]?.[0]) ? `<div class="set-group">${esc(groupOf(k) || '')}</div>` : ''}<button type="button" data-settab="${k}" class="${k === this.tab ? 'on' : ''}"><span class="set-ic">${ic}</span>${name}</button>`).join('')}</nav>
      <div class="set-pane">${sections.map(([k, , name, rows]) => `<section data-setpane="${k}" ${k === this.tab ? '' : 'hidden'}><h4>${name}</h4>${rows.join('')}</section>`).join('')}</div></div>`;
  },
};

$('#settingsBody').addEventListener('click', async e => {
  const tab = e.target.closest('[data-settab]');
  if (tab) { // switch section without asking the server again
    Settings.tab = tab.dataset.settab;
    $$('#settingsBody [data-settab]').forEach(x => x.classList.toggle('on', x === tab));
    $$('#settingsBody [data-setpane]').forEach(x => { x.hidden = x.dataset.setpane !== Settings.tab; });
    return;
  }
  const b = e.target.closest('button[data-set]'); if (!b) return;
  const click = id => $(id).click();
  switch (b.dataset.set) {
    case 'profile': click('#profileBtn'); break;
    case 'pin': Lock.settings(); break;
    case 'master': Master.open(); break;
    case 'dataopen': DataDir.open(); break;
    case 'datacopy': copyText(S.dataDir, 'Data folder path copied'); break;
    case 'dataloc': $('#settingsDlg').close(); click('#dataLocBtn'); break;
    case 'backups': click('#backupBtn'); break;
    case 'slogopen': SessionLogs.open(); break;
    case 'twords': $('#settingsDlg').close(); TermColour.editWords(); break;
    case 'jumpset': $('#settingsDlg').close(); Jump.open(); break;
    case 'import': $('#settingsDlg').close(); click('#importBtn'); break;
    case 'ext': click('#extBtn'); break;
    case 'install': Settings.install(); break;
    case 'mail': $('#settingsDlg').close(); show('inbox'); $('#mailPanel').open = true; break;
    case 'namerules': openNameRules(); break;
    case 'notallow': await Notification.requestPermission().catch(() => {}); Settings.render(); break;
    case 'teams-signin': {
      try {
        const r = await api('POST', '/api/teams/signin');
        if (r.verify) (typeof openExternal === 'function' ? openExternal : u => window.open(u, '_blank'))(r.verify);
        toast(`Enter the code ${r.user_code} on the Microsoft page that opened`);
        Settings.tab = 'teams'; await Settings.render();
        const poll = setInterval(async () => { // until the sign-in is done (or the window is closed)
          const st = await Teams.status(true);
          if (st.pending !== 'waiting' || !$('#settingsDlg').open) { clearInterval(poll); if ($('#settingsDlg').open) Settings.render(); if (st.signed_in) toast(`Signed in to Teams as ${st.user}`); }
        }, 2000);
      } catch (err) { toast(err.message, true); }
      break;
    }
    case 'teams-signout': await api('POST', '/api/teams/signout'); Settings.render(); toast('Signed out of Teams'); break;
    case 'updcheck': $('#settingsDlg').close(); Update.check(true); break;
    case 'whatsnew': $('#settingsDlg').close(); click('#whatsNewBtn'); break;
    case 'jiraset': $('#settingsDlg').close(); Jira.settings(); break;
    case 'adoset': $('#settingsDlg').close(); Ado.settings(); break;
  }
});
Settings.install = async () => {
  const removeOld = !!Settings.inst && !Settings.inst.installed;
  const desktop = $('[data-set="inst-desktop"]')?.checked, startup = $('[data-set="inst-startup"]')?.checked;
  if (removeOld && !await askYes(`Install QuietSignal for easy access?\n\n• Copies it to ${Settings.inst.target}\n• Adds QuietSignal to the Start menu${desktop ? ' and the Desktop' : ''}${startup ? '\n• Starts it when you sign in to Windows' : ''}\n• Restarts QuietSignal from there and deletes the copy in\n  ${Settings.inst.exe}\n\nOpen sessions (SSH, FTP, SQL) close. Your data is not moved.`)) return Settings.render();
  try {
    const r = await api('POST', '/api/install', { desktop, startup, removeold: removeOld });
    if (r.moved) {
      $('#settingsBody').innerHTML = '<p>✅ Installed. QuietSignal is restarting from its new place — a new window opens in a few seconds; you can close this one.</p><p class="muted tiny">Next time, start it from the Start menu: type “QuietSignal”. To pin it: right-click it there → Pin to taskbar.</p>';
      return;
    }
    toast('Shortcuts updated');
  } catch (err) { toast(err.message, true); }
  Settings.render();
};
$('#settingsBody').addEventListener('change', async e => {
  const t = e.target.closest('[data-set]'); if (!t) return;
  switch (t.dataset.set) {
    case 'theme': Theme.set(t.value); break;
    case 'uiscale': Fonts.setUI(+t.value); break;
    case 'menu': if ((t.value === 'top') !== document.body.classList.contains('side-top')) $('#sideFlip').click(); break;
    case 'tcolour': await saveSettings({ no_term_colour: !t.checked }); toast(t.checked ? 'New terminal output is coloured' : 'Terminal output is no longer coloured'); break;
    case 'pwmax': await saveSettings({ pw_max_days: +t.value }); break;
    case 'prodidle': await saveSettings({ prod_idle_min: +t.value }); toast(+t.value ? `Idle PROD terminals close after ${t.value} minutes` : 'Idle PROD terminals stay open'); break;
    case 'cmdhist': await saveSettings({ cmd_history_on: t.checked }); toast(t.checked ? 'Commands you type in SSH terminals are kept — 🕘 above the terminal' : 'Commands are no longer kept (🕘 → Clear all removes the old ones)'); break;
    case 'facts': await saveSettings({ server_facts: t.checked }); toast(t.checked ? 'Server facts are read at your next SSH login (not on PROD)' : 'Server facts are no longer read'); break;
    case 'slog': await saveSettings({ session_log: t.checked }); toast(t.checked ? 'SSH sessions you open from now on are saved' : 'SSH sessions are no longer saved'); break;
    case 'tray': Tray.set(t.checked); break;
    case 'reopen': await saveSettings({ no_reopen: !t.checked }); toast(t.checked ? 'You will be offered to reopen your last session' : 'The last session is no longer offered at start (an update still reopens it)'); break;
    case 'notmon': await saveSettings({ no_notify_monitor: !t.checked }); break;
    case 'notjira': await saveSettings({ no_notify_jira: !t.checked }); break;
    case 'notrem': await saveSettings({ no_notify_reminder: !t.checked }); break;
    case 'updchan': await saveSettings({ update_channel: t.value }); toast(t.value ? 'Beta updates: test versions are offered too' : 'Stable updates only'); Update.check?.(false); break;
    case 'autoupd': await saveSettings({ no_update_check: !t.checked }); toast(t.checked ? 'QuietSignal checks for new versions by itself again' : 'No automatic update checks — press ⟳ Check for updates when you want'); break;
    case 'updfetch': await saveSettings({ no_update_fetch: !t.checked }); toast(t.checked ? 'New versions download in the background — you choose when to install' : 'New versions are no longer downloaded until you ask'); break;
    case 'watch': if ($('#watchToggle').checked !== t.checked) $('#watchToggle').click(); break; // same as ● Capturing at the top
    case 'capall': await saveSettings({ capture_all: t.checked }); break;
    case 'teams-tenant': case 'teams-client':
      await api('PUT', '/api/teams/config', { tenant: $('[data-set="teams-tenant"]').value, client_id: $('[data-set="teams-client"]').value });
      toast('Teams details saved — now Sign in'); Settings.render(); break;
    case 'sshkeys': await saveSettings({ ssh_keys: t.checked }); await poll(); toast(t.checked ? '🔑 SSH keys window on — Tools → My SSH keys' : 'SSH keys window off — ~/.ssh is not read'); break;
    case 'shots': await saveSettings({ no_shots: !t.checked }); toast(t.checked ? 'Copied screenshots go into the capture thread' : 'Screenshots are no longer captured'); break;
    case 'inst-desktop': case 'inst-startup': if (Settings.inst?.installed) Settings.install(); break; // not installed yet: used by Install
  }
});
$('#settingsClose').onclick = () => $('#settingsDlg').close();
// dialogs opened from Settings come back to an up-to-date Settings
for (const id of ['#masterDlg', '#pinDlg', '#profileDlg', '#backupDlg', '#slogDlg'])
  $(id)?.addEventListener('close', () => { if ($('#settingsDlg').open) Settings.render(); });

$('#settingsBody').addEventListener('click', e => { const v = e.target.closest('[data-teamsverify]'); if (v) { e.preventDefault(); (typeof openExternal === 'function' ? openExternal : u => window.open(u, '_blank'))(v.textContent); } });
