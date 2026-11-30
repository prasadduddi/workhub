'use strict';
// 📝 Stand-up notes: Yesterday / Today / Blocked from what you wrote in your
// threads since the last working day, the threads in progress and blocked, and the
// tickets that moved (🔔). Made on this PC — edit it, then copy it into Teams.

const Standup = {
  async open() {
    let r;
    try { r = await api('GET', '/api/work/standup'); } catch (err) { return toast(err.message, true); }
    const since = new Date(r.since);
    const name = l => (l.ticket && !l.title.toUpperCase().includes(l.ticket.toUpperCase()) ? l.ticket + ' ' : '') + l.title;
    const moved = (typeof MsgLog !== 'undefined' ? MsgLog.items : []).filter(x => x.notice && ['jira', 'ado'].includes(x.notice.kind) && x.at >= since).map(x => x.notice.title).reverse();
    const list = (rows, none) => rows.length ? rows.join('\n') : '• ' + none;
    const day = since.toLocaleDateString([], { weekday: 'long' });
    const text = [`Since ${day}:`, list([...r.done.map(l => `• ${name(l)} — ${l.notes.join('; ')}`), ...moved.map(m => `• ${m}`)], 'nothing written down'),
      '', 'Today:', list(r.doing.map(l => `• ${name(l)}`), 'nothing in progress'),
      '', 'Blocked:', list(r.blocked.map(l => `• ${name(l)}`), 'nothing')].join('\n');
    $('#suSince').textContent = since.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' });
    $('#suText').value = text;
    $('#standupDlg').showModal(); $('#suText').focus(); $('#suText').setSelectionRange(0, 0);
  },
};
$('#suCopy').onclick = () => copyText($('#suText').value, 'Stand-up notes copied — paste them into Teams');
$('#suClose').onclick = () => $('#standupDlg').close();
$('#workStandup').onclick = () => Standup.open();
