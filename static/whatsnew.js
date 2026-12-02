'use strict';
// "What's new & tips": opens by itself once when a new version is first
// started, and from ✨ (top of the sidebar) or the ☰ menu any time. Add a release at the
// top of RELEASES for every new version (the window shows the latest 5).

const RELEASES = [
  { v: '1.26.10', title: 'A jump server for every connection (two passwords), Jira and Confluence in one window', items: [
    ['🪜', 'A jump server for every connection', '⚙ Settings → Connections → Jump server: ① its host / IP, user and password, and ② the second one if your way in asks for two passwords (a second server, or the same one asking twice). Once set up, every SSH server and database is reached through it (like ssh -J) — not this PC. 🔌 Test logs in; “Connect when QuietSignal starts” keeps it connected (again by itself after a drop). The 🪜 button at the top connects / disconnects and shows ⏳ which step, ✓ or ✕ why.', 'terminal'],
    ['📝', 'The speech engine is asked about once', 'Answering “Record without transcript” is remembered: 📝 Write a transcript stays off for that kind of recording, so the download isn’t offered at every recording. Tick it when you want one. If an earlier download failed, the question now says why.', 'tasks'],
    ['⇄', 'Tunnels say when they drop', 'A tunnel set to start with QuietSignal reconnects by itself after a drop (as before) — and now a notice says when it was lost, when it is back, and when it stopped because a password was refused.', 'terminal'],
    ['🔌', 'One window for Jira and Confluence, with Test', 'Tickets → ◆ Jira → ⚙ Settings (or ⚙ Settings → Ask → Jira & Confluence settings…): ① set up Jira and press 🔌 Test Jira — it says who you are; ② press 🔌 Test Confluence to try the same sign-in. If that doesn’t work, “Use different settings for Confluence” gives it its own address and sign-in. Nothing is saved until Save.', 'jira'],
    ['◆', 'Jira / Confluence: what went wrong', 'Instead of “invalid character ‘<’”, Check the connection now says Jira / Confluence answered with a web page — where it ended up and the page’s title — and what to change: usually Confluence’s own address (on Jira Server / Data Center it isn’t Jira + /wiki), or a sign-in (SSO) page in the way.', 'jira'],
    ['🔗', 'Paste any Jira or Confluence link as the address', 'A pasted page link (…/secure/Dashboard.jspa, …/browse/PAY-1, …/display/…) is cut back to the site’s address when saved.', 'jira'],
  ] },
  { v: '1.26.9', title: 'A notice when a command finishes, reopen closed terminals, #thread links', items: [
    ['🔔', 'Tell me when it’s done', '🔔 above the terminal: when a command that runs 5 s or more finishes (the prompt is back), a notice “Finished on pay-app-01” — a Windows notification on Desktop. Click it to go to that terminal.', 'terminal'],
    ['↺', 'Reopen a closed terminal', 'Ctrl+Shift+T reopens the last terminal you closed, in the folder it was in; 🗂 → Recently closed lists the last ten.', 'terminal'],
    ['⏱', 'Idle PROD terminals close', '⚙ Settings → Connections → Close idle PROD terminals (off unless chosen): no typing for 15 / 30 / 60 minutes and it disconnects, saying why. Enter reconnects.', 'terminal'],
    ['🔁', 'Repeat a command', '🔁 above the terminal: run a command every 5 s – 1 min on that server (like watch, also where watch isn’t installed); lines that changed are marked. PROD asks once.', 'terminal'],
    ['🎨', 'Tabs coloured by environment', 'PROD red as before; UAT orange, DEV green, TEST / SIT blue, STAGE purple, DR grey — a line along the top of the tab.', 'terminal'],
    ['🔎', 'Find files on the server', 'Files page → 🔎 Find: by name and / or changed in the last hour / day / week, under the folder you are in. 📂 Show opens its folder with it selected.', 'files'],
    ['🔗', '#thread links', 'In a message, type # and part of a thread’s name: pick it to put a link. The link opens that thread, and it shows “🔗 Mentioned in …”. (#4103 and AB#12 stay Azure DevOps numbers.)', 'tasks'],
    ['🪟', 'Windows 7: selections show again', 'On Windows 7 (Chrome / Edge 109) a selected file in Files — and other highlights — didn’t show, because that browser doesn’t know a colour feature QuietSignal uses. QuietSignal now works those colours out itself there.', 'files'],
    ['🗄', 'SQL like TOAD: colours, names, Format', 'Keywords bold blue, strings red, comments green. Ctrl+Space (and typing “alias.”) offers table and column names. ✨ Format or Ctrl+Shift+F lays the SQL out. Click a results heading to sort; type in Filter rows to narrow them.', 'sql'],
    ['✎', 'Edit a file on the server', 'Files → select a text file → ⋯ → ✎ Edit in QuietSignal: Save writes it back and keeps the old one as .bak. PROD asks first.', 'files'],
    ['⇄', 'Copy between servers', 'Open two servers in Files, then drag files onto the other server’s tab (or ⋯ → Copy to another server): copied into the folder that tab is in. PROD asks first.', 'files'],
    ['🏷', 'Rename and move terminal tabs', 'Double-click a terminal tab to name it (“batch tail”); drag tabs to put them in another order.', 'terminal'],
    ['📂', 'Start in folder', 'Edit connection → Start in folder (e.g. /data/inbound): Files (FTP / SFTP), the SSH terminal and Open in FileZilla start there. Empty: the folder you used last time. Sites imported from FileZilla bring their default remote folder.', 'files'],
    ['🗄', 'The SQL page looks like TOAD', 'Courier New in the SQL editor and output (as TOAD for Oracle), and a plain Segoe UI / Tahoma font in the results grid, easier to read across many columns. A− / A+ still change the size.', 'sql'],
    ['📌', 'SQL results to a thread', 'SQL page → 📌 To a thread: the results as a table (the first 100 rows) in a thread you pick.', 'sql'],
  ] },
  { v: '1.26.8', title: 'Checklists you tick, output to a thread, your command history', items: [
    ['☑', 'Checklists you can tick', 'In a thread, list items starting with ☐ (or [ ]) are boxes: click to tick. “2 of 7 done” shows above the list. The thread templates’ checklists work this way.', 'tasks'],
    ['📌', 'Terminal output to a thread', '📌 above the terminal posts the selected output (or what is on screen) to a thread you pick — passwords hidden there.', 'terminal'],
    ['📍', 'A marker line', '📍 above the terminal adds a line with the time to your view (nothing is sent) — to see where you were before a restart.', 'terminal'],
    ['🕘', 'Your command history', '⚙ Settings → Connections → Keep my command history: the commands you type in SSH terminals, per server. 🕘 finds one and ▶ sends it again. Never what you type at a password prompt. Off unless you switch it on.', 'terminal'],
    ['🖥', 'Server facts', '⚙ Settings → Connections → Server facts on connect: OS, uptime, CPUs, disk and memory, read once at login and shown in the server’s details. Never on PROD. Off unless you switch it on.', 'terminal'],
    ['⬇', 'Import from MobaXterm, SecureCRT, WinSCP', 'File → Import → Connections now also finds MobaXterm, SecureCRT and WinSCP sessions (or pick their files). WinSCP passwords come along; MobaXterm and SecureCRT keep theirs locked.', 'terminal'],
    ['📤', 'Share connections with a teammate', 'Select connections in a tree → right-click → 📤 Export for a teammate: a file without passwords or key files. They import it with File → Import → Connections → Choose a file.', 'terminal'],
  ] },
  { v: '1.26.7', title: 'Coloured terminal output, two terminals side by side, due dates', items: [
    ['🎨', 'ERROR in red, WARN in yellow', 'SSH terminals colour ERROR, FATAL, …Exception, ORA-00000 red and WARN yellow as the output arrives — add your own words in ⚙ Settings → Connections (payment IDs, DECLINED, ~timeout for yellow).', 'terminal'],
    ['⫿', 'Two terminals side by side', '⫿ above the terminal: the one you are in and the last other one, side by side (UAT next to PROD). Click a pane to type there; another tab goes into that pane.', 'terminal'],
    ['🗂', 'Sets of terminals', '🗂 above the terminal: save the open terminals as a set (“Morning checks”) and open them all again in one click. PROD asks once.', 'terminal'],
    ['⚡', 'Snippets per server', 'Edit connection → ⚡ Snippets (Label :: command). Right-click the server → ⚡ Snippets types one into its terminal — opening it if needed. PROD asks first.', 'terminal'],
    ['📝', 'The note on connect', 'A connection’s notes show at the top of its terminal when it opens (e.g. “PROD: never restart before 18:00”).', 'terminal'],
    ['📅', 'Due dates on threads', 'Right-click a thread → 📅 Due date: today, tomorrow, Friday… It shows in the list (red when due or late), under Needs you, in the calendar, and as a notice the day before.', 'tasks'],
    ['🗓', 'Weekly summary', 'Tools → 🗓 Weekly summary: your week from your threads (done, in progress, blocked, coming up) as Markdown to copy into a status mail.', 'tasks'],
    ['🔑', 'Old passwords', 'Edit connection shows when the password was changed. Older than 90 days (⚙ Settings → Connections) shows under Needs you; Edit → 🔑 Old passwords lists them.', 'terminal'],
    ['⌨', 'Shortcuts', 'Help → ⌨ Keyboard shortcuts (or ?) now lists F2, Del, Ctrl / Shift+click, Ctrl+Shift+F and the rest.', 'dashboard'],
  ] },
  { v: '1.26.6', title: 'Find in the terminal, type in all, threads you can merge and snooze, and more', items: [
    ['🗑', 'Deleting always asks', 'Deleting connections — from a tree, a card, the bulk bar or the duplicates — now always asks Yes / No first, listing what goes: name, user@host:port, environment, folder, and whether a password is saved.', 'terminal'],
    ['📋', 'Copy host, username, password', 'Edit connection: 📋 beside the host, the username and the password’s 👁 copies it (the password without showing it).', 'terminal'],
    ['🔍', 'Find in the terminal', 'Ctrl+Shift+F (or 🔍 above the terminal) finds text in everything the session printed: Enter for the next one up, Shift+Enter back, Esc closes. Ctrl+F stays the shell’s.', 'terminal'],
    ['⌨', 'Type in all terminals', '⌨ above the terminal: what you type goes to every open SSH terminal at once (PROD asks first). The terminal gets an orange frame; click ⌨ again to stop.', 'terminal'],
    ['🔁', 'Reconnects by itself', 'When a connection is lost (network, VPN, the server went away — not when you type exit), the terminal tries again by itself: 3 times, 5 s apart. Enter still reconnects at once.', 'terminal'],
    ['↑', '↑ ↓ history on ksh servers', 'Edit connection → “↑ ↓ bring back earlier commands (ksh)”: the shell starts in emacs mode, so the arrow keys bring back earlier commands on servers where they didn’t.', 'terminal'],
    ['📂', 'The folder on the tab: click it', 'Click the folder on an SSH tab to copy the path, or open that folder in Files.', 'terminal'],
    ['☑', 'Select several threads', 'Ctrl+click / Shift+click in the thread list, then right-click: move, merge, set the status (e.g. Done), snooze, archive or delete them together. F2 renames, Del deletes (asks).', 'tasks'],
    ['🔀', 'Merge threads', 'Right-click a thread → 🔀 Merge into another thread…: its messages (in time order), files, tags and sub-threads move into the one you pick.', 'tasks'],
    ['💤', 'Snooze a thread', 'Right-click → 💤 Snooze: an hour, until tomorrow, Monday… It waits under 💤 Snoozed and comes back marked “💤 back”.', 'tasks'],
    ['📋', 'Thread templates', '+ New thread ▾: start an Incident, Release / change or UAT defect thread with its checklist — or one you saved (⋯ → Save as a template).', 'tasks'],
    ['◆', 'Create a Jira issue from a thread', '⋯ → ◆ Create a Jira issue…: the thread’s name and first (or pinned) messages, passwords hidden — edit, then Create. The thread is linked to it. Sent only when you press Create.', 'tasks'],
    ['⑂', 'Branch from a thread', 'A thread linked to a ticket: ⋯ → ⑂ Branch for PAY-123… gives the branch name (copy it or create it in a repository).', 'tasks'],
    ['▶', 'Runbook {{variables}}', 'Write {{service}} or {{date}} in a runbook’s commands: the values are asked once at the top and filled into every step (remembered per runbook).', 'ref'],
    ['📝', 'Your own lines on an incident', 'In an incident thread: 📝 Add to timeline puts a line with the time (called the DBA, rolled back). The post-mortem draft can be saved as a .md file.', 'tasks'],
    ['🔎', 'Find in .gz logs too', 'Find in logs also looks inside rotated .gz logs (tick “Also in .gz logs”).', 'terminal'],
    ['🧹', 'Duplicate connections', 'Edit → 🧹 Find duplicate connections…: the same login saved more than once; keep one, the others go to the Recycle bin.', 'terminal'],
    ['✎', 'Change several connections', 'Select several in a tree (Ctrl+click), right-click: Set environment, Add tags, Set the username.', 'terminal'],
    ['↳', 'Move thread', 'Right-click a thread → ↳ Move thread… (was “Put under another thread…”) puts it under the thread you pick.', 'tasks'],
    ['✏️', 'Rename a thread', 'Right-click a thread in the list → ✏️ Rename…, or ⋯ → Rename thread… in an open thread. Only the name changes; its status, tags and linked ticket stay.', 'tasks'],
    ['📂', 'Current folder on the SSH tab', 'An SSH tab now shows the folder the shell is in (user@host:/opt/app/logs), updated a few seconds after a cd — whatever the server prompt shows. Hover it for the full path. Works on Linux and Solaris servers.', 'terminal'],
  ] },
  { v: '1.26.5', title: 'Every connection shows its Name; the tree works like a tree', items: [
    ['🌳', 'The tree works like other trees', 'Right-click → ✏️ Rename… and Edit… come first. F2 renames, Del deletes (asks first; Undo and the 🗑 Recycle bin as usual), Enter connects, arrows move, and typing the first letters of a name jumps to it.', 'terminal'],
    ['✏️', 'Rename in the row', 'F2 (or right-click → Rename…) turns the name into a box in the row itself, like Explorer: Enter keeps it, Esc goes back. The new name shows at once — also after Edit connection → Save.', 'terminal'],
    ['☑', 'Select several connections', 'Ctrl+click adds or removes one, Shift+click selects a range, Ctrl+A all, Esc clears. Right-click them: run a command on all, find in logs, open their terminals, disconnect, move to a folder, copy, delete (Del) — or drag them onto a folder together.', 'terminal'],
    ['⏏', 'Disconnect all, always in view', 'With many SSH tabs, the small ⏏ (Disconnect all) stays at the right end of the tabs.', 'terminal'],
    ['🏷', 'The Name, always', 'A connection whose Name is just its host (e.g. acme-app-01.example.com) now shows that Name too — before, the tree showed the user or a shortened host instead. A connection without a Name still shows its host.', 'terminal'],
  ] },
  { v: '1.26.4', title: 'Your connection names in the trees; Rename', items: [
    ['🏷', 'The Name you gave a connection, in full', 'The SSH, Files and Database trees show each connection’s Name from Edit connection in full (user@host under it). Without a name of its own, a row shows the host as before.', 'terminal'],
    ['✏️', 'Rename a connection', 'Right-click a connection → ✏️ Rename… (or select it and press F2): changes only its Name.', 'terminal'],
    ['🔎', 'The tree filter stays yours', 'The “Filter servers…” box changes only when you type in it — double-clicking a connection to open it leaves every server in the tree.', 'terminal'],
  ] },
  { v: '1.26.3', title: 'A Windows 7 version on the releases page', items: [
    ['🪟', 'Windows 7', 'Each release now also has QuietSignal-web-<version>-win7.exe, the web version for Windows 7 / 8.1 (open it in Chrome 109 or Firefox ESR 115). It doesn’t update itself: download the next …-win7.exe from the releases page. The normal versions never pick it up as their update.', ''],
  ] },
  { v: '1.26.2', title: 'The version in the title bar', items: [
    ['🏷', 'Version in the title bar', 'The window title shows which version you run, e.g. “QuietSignal 1.26.2 — Default” (also in the taskbar and Alt+Tab).', ''],
  ] },
  { v: '1.26.1', title: 'A build for Windows 7', items: [
    ['🪟', 'Windows 7', 'QuietSignal needs Windows 10 or 11. For an old Windows 7 PC there can be a separate web build (…-win7.exe, made on request): it doesn’t update itself (the normal versions wouldn’t start there), and the local Windows terminal isn’t available on Windows 7 — SSH tabs work.', ''],
  ] },
  { v: '1.26.0', title: 'Manage Jira, boards, incidents, runbooks you can run, find in logs', items: [
    ['◆', 'Manage Jira issues', 'Jira page → an issue: the status list moves it, 🙋 Assign to me / 🙅 Unassign me, and comments (read and add) — each sent only when you press it. Refresh and everything else still only reads. Needs a Jira token (the browser sign-in only reads).', 'jira'],
    ['▦', 'Boards', 'Tickets → ▦ Board: open issues / work items as columns by state; drag a card to another column to change it (Azure DevOps: pick the iteration). Click a card for its details.', 'tickets'],
    ['🚨', 'Incident mode', 'Tools → 🚨 Start an incident…: a starred thread that collects captures, the servers you connect to, runbook steps and log searches with their time. ⏹ End incident writes how long it took; 📋 Post-mortem gives a draft to fill in and copy.', 'tasks'],
    ['▶', 'Runbooks you can run', 'Folders → a Markdown (.md) runbook → ▶ Run steps: each ``` code block is a step; ▶ Send types it into the SSH tab you have open and ticks it (PROD asks first).', 'ref'],
    ['🔎', 'Find in logs on several servers', 'Tools → 🔎 Find in logs…: paste an ID, tick servers (or + UAT, + DEV…), say which log folders — grep runs on all at once, results by server, 📌 Post to a thread. PROD asks first; it only reads.', 'terminal'],
    ['⎇', 'Tickets and Git', 'A ticket’s details list the commits and branches in your repositories that mention it; the Git history shows ticket keys as chips that open the ticket; local branches show ↑ahead ↓behind main; remote branches are folded.', 'git'],
    ['⇆', 'Compare a file between servers', 'Tools → ⇆ Compare a file between servers…: pick two servers (UAT and PROD) and the file path — the difference side by side, only read.', 'ref'],
    ['✨', 'Smaller fixes', 'Ask is just “🔎 Ask” (it searches Confluence, Jira, Azure DevOps and your threads). Help has topics for the API page and Notes. Stand-up notes leave out attached files and packet captures. “All connections and links” moved into the search box’s tips (or ↓ in the empty box). The downloads carry their version (QuietSignal-Desktop-1.26.0.exe); Install still puts it in place as QuietSignal-Desktop.exe — coming from 1.25.0 or older, download it once from the releases page.', ''],
  ] },
  { v: '1.25.0', title: 'Pull requests to review, pipelines in Monitor, Ask over Azure DevOps', items: [
    ['📝', 'Stand-up notes', 'Tasks → 📝 (or Tools → Stand-up notes…): what you wrote in your threads since the last working day, what is in progress and blocked, and the tickets that moved — edit and copy into Teams. Made on this PC.', 'tasks'],
    ['⑂', 'A branch for a ticket', 'Jira and Azure DevOps → ⑂ Branch: copy a name like feature/PAY-205-refund-limits, or create it in a repository from the Git page (your files and current branch stay as they are).', 'tickets'],
    ['🔍', 'Review Azure DevOps pull requests here', 'Click a pull request under 👀 on the dashboard: it opens in 🔍 Review PR (Azure DevOps links work there now). ↗ still opens it in the browser.', 'dashboard'],
    ['❌', 'Why a pipeline failed', 'Monitor → a failed pipeline → the failed steps, their errors and the end of the log; 📌 Post to a thread. 🔔 tells you when a pipeline starts failing (and passes again) and when a new pull request waits for your review; Needs you shows both.', 'monitor'],
    ['🔗', 'A thread shows its pull requests', 'Under a thread’s header: the linked ticket’s pull requests with their state. Resolved Azure DevOps items have ✓ Close it.', 'tasks'],
    ['👀', 'Pull requests waiting for you', 'The dashboard lists the Azure DevOps pull requests where you are a reviewer and haven’t voted yet. A work item’s pull requests show their title, state (open, merged…) and repository.', 'dashboard'],
    ['🔷', 'Pipelines in Monitor', 'Monitor shows the latest run of each Azure DevOps pipeline in your project — failed ones first. Click one to open it.', 'monitor'],
    ['🔎', 'Ask searches Azure DevOps too', 'Tick 🔷 Azure DevOps on the Ask page to search work item titles and descriptions together with Confluence and Jira.', 'ask'],
    ['📅', 'Change windows from tickets', 'Jira → 📅 Change window…, or ⋯ on an Azure DevOps work item: a calendar event with the ticket’s name, link and a 30-minute reminder.', 'tickets'],
    ['✓', 'Thread and ticket in step', 'When a thread’s ticket is Done / Resolved / Closed but the thread is not, the thread says so with one click to mark it Done; the list shows “✓ ticket done”.', 'tasks'],
    ['🎫', 'Tickets overview', 'With nothing selected, the Tickets page shows how many are in each state, what is blocked or waiting, and what has not changed for a week.', 'tickets'],
    ['🗓', 'Dashboard: Coming up', 'The next 7 days (change windows, meetings, your events) under Working on; open threads show Blocked / In progress (blocked first); long cards end with “＋ N more”.', 'dashboard'],
    ['✨', 'Smaller fixes', 'Server trees: ✓ and ⇄ tags on the second line, so names have room; a server without a name shows its host’s first part (ftp., www. skipped). Groups: servers by name. Search: “1 host”, and threads found by their name say so. Threads: no repeated “In progress” inside its section. Bookmarks: the folder is in the tooltip. Calendar: next month’s events are no longer greyed out (only what is over is), and an empty day lists what comes next. Jira keys in one column. SQL tree: user@host:port/service under the name. Thread titles on one line.', ''],
  ] },
  { v: '1.24.0', title: 'Azure DevOps work items; everything grouped by what you are doing', items: [
    ['🧭', 'A clearer left menu', 'Four groups by what you are doing: 📅 Today (dashboard, tasks, calendar) · 🎫 Tickets & knowledge (Tickets, Ask, notes) · 🔌 Servers (SSH, FTP, SQL, Monitor) · 🧰 Tools & files (API, Git, folders, bookmarks, captured). Tickets stays hidden until Jira or Azure DevOps is set up.', ''],
    ['📋', 'Dashboard: Needs you · Working on · Recent', 'At the top, only what asks for you, as counts you click: reminders due, monitors down, connections needing attention, captures to sort, tickets changed today. Then your threads, one ticket list (JIRA / ADO) and today’s calendar; recent connections and links last.', 'dashboard'],
    ['🎫', 'Tickets: Jira and Azure DevOps in one place', 'One Tickets page with ◆ Jira and 🔷 Azure DevOps tabs. A thread can link to either (🎫 Link ticket…), and shows its state. States have the same colours everywhere: grey new, blue in progress, amber waiting or blocked, green done.', ''],
    ['🧵', 'A calmer thread header', 'Row one says what the thread is (★ title, status, ticket, Capture here); row two is for working in it (find, order, ⋯). Open in Word and the new-window button moved into ⋯.', 'tasks'],
    ['⚙', 'Settings in three groups', 'You (General, Appearance, Notifications) · Connections & accounts (Jira, Azure DevOps, Teams, Ask…) · Data & safety. Notifications have their own section.', ''],
    ['🖥', 'Server trees: the name first', 'SSH, FTP and SQL trees show the server’s name (App/Picasso, Batch…) first and user@host:port under it in grey. They are grouped by environment unless you choose otherwise — DEV first, PROD last with a red edge.', 'terminal'],
    ['🧵', 'Threads by state', 'The thread list is in sections: ⭐ Starred · In progress · Blocked / waiting · To do · Done (folded). Threads linked to a ticket show JIRA or ADO.', 'tasks'],
    ['🔍', 'Search results in tabs', 'Searching shows tabs with counts — All · Servers · Threads · Tickets · Notes · Files · Captures — and Azure DevOps work items are found too.', 'dashboard'],
    ['📡', 'Monitor by application', 'Above the cards: each application in a row, each environment in a column (✅ up, ❌ down, ⏳ waiting, 🔒 not checked). Click a row to see only that application.', 'monitor'],
    ['📅', 'Week view and “now”', 'Calendar → Week shows the week by the hour (change windows at a glance) with a red line for now; the day panel marks “Now” between what is done and what is next.', 'cal'],
    ['✨', 'Smaller tidy-ups', 'Bookmarks: Check links, Internal only, Show hidden, Sync and Blocked sites under ⋯. Notes: 📝 Notes and 📄 Files tabs with a find box. 🔔 Messages by day, with a filter by kind. Help: the topics of the page you are on first. Tools menu in sections. SSH: Quick connect behind ＋ when tabs are open. Compare’s picker is a small box. What’s new: two lines per item, click for more.', ''],
    ['🗂', 'Details and Captured, easier to read', 'A connection’s details come in parts: Connect (with the copy-ready ssh / JDBC lines), Health (last connected, monitor checks), Notes & links (with bookmarks for the same server). Captured shows a list on the left and the capture on the right (▤ Full shows them all).', ''],
    ['🔷', 'Azure DevOps, like Jira', 'Left menu → Tickets → 🔷 Azure DevOps: your open work items (👤 Add my work items, or a number / link) as a tree with their parent, children and pull requests, refreshed every 15 minutes with a 🔔 notice when one changes state. Click one for its description and comments.', 'ado'],
    ['✍', 'Manage work items', 'Change the state, 🙋 assign to me (or unassign), post a comment, + Child, or + New — each happens in Azure DevOps when you press the button, never by itself. 🧵 starts a task thread for the work item.', 'ado'],
    ['🔑', 'Sign in with your company account', 'Tickets → 🔷 Azure DevOps → ⚙ Settings… → Company account (the default): you get a code and sign in on Microsoft’s page as usual (SSO / MFA); QuietSignal never sees your password. IT registers QuietSignal once in Entra ID. Or use the Azure CLI’s sign-in (az login), or a personal access token.', 'ado'],
  ] },
  { v: '1.23.0', title: 'Sketches in threads and notes; import Markdown; a tidier look', items: [
    ['✏️', 'Draw a sketch', 'In a thread: + (beside the message box) → ✏️ Draw a sketch… — draw with the mouse, a pen or a finger: pen, marker, arrow, box, eraser, five colours, three sizes, undo. It is posted as a picture. In Notes: ✏️ Sketch (bottom bar) keeps drawings with the note, in a strip under it — click one to change it.', 'tasks'],
    ['📝', 'Markdown files in threads, like Word', 'Tasks → Import (or drop on the thread list) now takes .md files too: each becomes a thread, one post per heading — and a thread you exported as Markdown comes back with its posts, times, 📌 and replies. Drop a .md on an open thread (or ⋯ → 📄 Add a Word or Markdown file) to add it as one message, formatting kept and the file attached. Pictures aren’t inside a .md file, so their names are shown.', 'tasks'],
    ['🎨', 'A tidier look', 'Monitor follows light / dark like every other page; links are readable in dark mode; messages at the bottom-right never cover the message box; no blank line above threads without a status; on a smaller laptop screen the top bar and the thread header fit (buttons show their icon, the name is in the tooltip); search boxes say “Search all”, “Search”, “Find in thread” without being cut off.', ''],
    ['🕘', 'One way to show dates', 'Lists say when in the same way everywhere — “10:11” (today), “Yesterday 10:11”, “Mon 10:11”, “13 Nov” — threads, the dashboard, Git, Folders, Captured and search. Hover for the exact date and time. File lists (FTP, Compare) keep the exact time.', ''],
    ['🔌', 'New connection: the basics first', 'The New connection box shows name, project, host, port, type, environment, URL, username and password. Tunnels, commands after login, key file, tags, Extra and notes are under ▸ More options — opened by itself when a connection already uses them.', ''],
    ['✨', 'Easier on the eyes', 'Search tips close with Esc and never stay over another page. Buttons are easier to read in dark mode. Dashboard cards are as tall as what is in them, and the page no longer jumps when “need attention” appears. Calendar: other months’ days are greyed, times are short (“8 PM”). Notes with nothing open says what to do.', ''],
    ['📁', 'Folders work like Explorer', 'Click selects one, Ctrl+click adds or removes one, Shift+click selects a range (Ctrl+click no longer compares by itself). Right-click the selection: Cut, Copy, Paste, Move to…, Rename, Delete — and Compare these two when two files or folders are picked. Ctrl+C / Ctrl+X / Ctrl+V, Del and F2 work too. Pasting never replaces a file: a taken name becomes “name (2)”.', 'ref'],
    ['🧭', 'Tidier everyday screens', 'The assistant (💬) moves the page over instead of covering it; a thread’s whole title shows; Delete buttons look clickable (🗑), and Delete is set apart at the bottom of menus; Git shows changes in plain words (“src/RefundLimits.java — new file”, “Line 1”) without git’s header lines; the shortcut list has two wide columns and a find box; a file in Folders keeps Older copies / Explorer / Rename / Delete under ⋯; Messages (🔔) says what will show there.', ''],
    ['🔴', 'A cleaner Record box', 'Record now shows three cards — Entire screen, One window, Sound only — switches for your microphone and the computer’s sound, and the transcript; Start recording is red. While recording, the bar sits at the top, out of the way of the message box.', 'tasks'],
    ['🧹', 'Small fixes', 'Git: 🔍 Review PR is no longer cut off. FTP: ↻ stays on the line, the command prompt button has a proper icon, New folder is “+ Folder”. Folders: Upload files… is the same size as the other buttons. A recording’s line in a thread no longer breaks the file name in two. SSH tree: a failed login says “⚠ failed 5m” next to the name (hover for why); “disconnected” sits beside it too. The login box shows the server on its own line, never broken. Search tips show only while the search box is empty (they covered the results). The workspace name opens a menu: switch, open, new, rename. In the Jira list a click on the key shows the issue (↗ opens it in Jira). “Reopen what you had open” asks only when SSH or SQL sessions were open.', ''],
  ] },
  { v: '1.22.0', title: 'QuietSignal; meetings recorded with everyone’s voice', items: [
    ['🔑', 'Create an SSH key for GitHub', 'In 🔑 My SSH keys, type your email and press ＋ Create key: a new ed25519 key is made in the .ssh folder in your user folder and copied, ready to paste into GitHub → New SSH key. Existing keys are never overwritten.', ''],
    ['«', 'The « button is back on a narrow menu', 'With the new, longer name, « (hide or show the left menu) could be pushed off the edge when the menu was made narrow. Now the name shortens instead, and « and 📌 always stay in view.', ''],
    ['🔕', 'Now called QuietSignal', 'The app is called QuietSignal everywhere you see it, with a white Q icon. The programs are QuietSignal-Desktop.exe and QuietSignal-web.exe; it opens at quietsignal.localhost (old bookmarks still work). Your data stays where it is; shortcuts are renamed by themselves.', ''],
    ['📝', 'Meeting transcripts, written on this PC', 'Tick 📝 Write a transcript when you record (on by default for Sound only). After ⏹ Stop, QuietSignal writes down who said what — “[01:23] You: …” / “Others: …” — with the open-source whisper.cpp, on this PC: nothing about the meeting is sent anywhere. The recording is renamed after the meeting’s topic (e.g. sound-recording-PAY-301-refund-limits-review-2026-11-28-14-05.webm) and the transcript is posted under it with the same name (.txt). The first time, it asks to download the speech engine and model (about 160 MB) once.', 'tasks'],
    ['⇆', 'Compare looks like a classic compare tool', 'Big toolbar buttons, a framed path bar over each side with its line count and line endings, differences in red (the changed letters darker), grey where a side has no line, blue for space/case-only differences, an overview of both files down the left, the selected line shown left above right, and a status bar. Folders: red files differ, purple ones are only on one side.', 'ref'],
    ['⧉', 'New windows keep what you had open', '⧉ (open in a new window) now takes along what is open on that page: the thread, the note, the API request, the repository, the SFTP folder, the compare (Compare has its own ⧉ now), and your SSH and SQL sessions (SQL carries on with the same session). The window’s title says what it shows.', ''],
    ['🎙', 'Microphone and laptop sound on by default', 'Every recording — screen, window or sound only — starts with your microphone and the laptop’s sound ticked. If a screen or window recording gets no laptop sound, it carries on with your microphone and says so; only Sound only stops to ask, because without it the others aren’t heard.', 'tasks'],
    ['↶', 'Undo in Compare', 'Copied a section across by mistake? ↶ Undo (Ctrl+Z) puts it back, ↷ Redo (Ctrl+Y) does it again — as many steps as you like, until you close the compare.', 'ref'],
    ['•', 'Lists as in Slack', 'In a thread, type * or - and a space at the start of a line for bullet points, 1. and a space for a numbered list. Shift+Enter adds the next point; Shift+Enter on an empty point ends the list.', 'tasks'],
    ['🎙', 'Record the others in a meeting too', 'Sound only now opens the list of browser tabs: pick the Google Meet or Teams tab and keep “Also share tab audio” on to record everyone, not just your microphone. If their sound wasn’t shared, QuietSignal tells you at once (Try again / Record only my voice), and the red bar shows 🎙 you + 🔊 others.', 'tasks'],
  ] },
  { v: '1.21.0', title: 'A new name: QuietSignal; record the screen, a window or a meeting', items: [
    ['⭐', 'A new name: QuietSignal', 'The app is now called QuietSignal everywhere you see it: the window, the sidebar, the icon (a white N), the tray, help and messages. The programs are QuietSignal-Desktop.exe and QuietSignal-web.exe. Your data stays where it is; shortcuts made before are renamed by themselves. Installed with “Install for easy access”? Press Install once more in ⚙ Settings → This PC to move it to its new folder.', ''],
    ['🔗', 'QuietSignal’s address shows its name', 'The page now opens at quietsignal.localhost instead of 127.0.0.1, so sharing your screen, the microphone question and the browser’s address bar show “quietsignal.localhost” — still only on this PC (nothing goes to the network). Old 127.0.0.1 bookmarks still work.', ''],
    ['⏺', 'Screen and sound recording', 'Tools → Record the screen or a window (or + in a thread): pick 🖥 Entire screen, 🪟 One window or 🎙 Sound only (a Teams meeting), with your microphone and/or the computer’s sound. A red bar at the bottom shows the time; ⏹ Stop adds the video or sound to the active thread (where screenshots go) with a name that says what and when, e.g. recording-PAY-301-filezilla-2026-11-28-14-05-33.mp4. It plays in the thread; ⬇ downloads it. Nothing leaves your PC. Recording a call? Tell the others first.', 'tasks'],
  ] },
  { v: '1.20.0', title: 'A demo workspace where everything works; on a Mac: Open in Terminal', items: [
    ['🎬', 'A demo workspace that really works', 'File → New workspace → “Fill it with sample data” now comes with pretend servers that run inside QuietSignal while that workspace is open: SSH servers (UAT and PROD), an SFTP and an FTP server with files, a PostgreSQL payments database, Jira, Confluence, a payments API and a mailbox. Connect, tail logs, run SQL, capture traffic, check email, search Ask — all with made-up data, on this PC only.', ''],
    ['🗄', 'SQL results drawn properly', 'Query results show as a normal table again (the rows were drawn beside the column headings).', ''],
    ['🖥', 'Open in Terminal (Mac)', 'PuTTY is only for Windows, so on a Mac right-click a server → Open in Terminal ↗: the Mac’s Terminal opens and connects with ssh (port, user, key and tunnels from the connection). The password is copied — paste it (⌘V) when asked.', ''],
    ['📂', 'Programs found on a Mac', 'Open in FileZilla, DBeaver and SQL Developer now find these programs in Applications on a Mac.', ''],
  ] },
  { v: '1.19.0', title: 'Message history, certificate warnings, PROD activity log, Ask your own threads, run on several servers', items: [
    ['🔔', 'Message history', 'Missed a message at the bottom? Click it, or the 🔔 at the top: every message and notification is kept there — click one to open what it’s about. A message also stays while the mouse is on it.', ''],
    ['⚡', 'Faster with lots of threads', 'The thread list no longer downloads every message to show the titles (40× smaller with many threads) and appears at once; searching threads asks QuietSignal instead.', ''],
    ['📡', 'Monitor: a control center', 'Monitor is now a control center: one status line (all normal / what’s down), number tiles (up, down, certificates, response time, uptime — click to filter), problems first, and a response-time line for every check.', ''],
    ['🔒', 'Certificate expiry warnings', 'Monitor now shows how many days the certificate of each HTTPS check has left (amber under 30, red under 14) and tells you 30, 14 and 3 days before it expires.', ''],
    ['🛡', 'PROD activity log', 'Tools → PROD activity log: what you did on PROD through QuietSignal — terminals, lines typed or pasted, SQL that changes data, commits, captures. Search it, export it as CSV for a change review. Passwords are never kept.', ''],
    ['🧵', 'Ask your own threads and notes', 'Ask → tick “My threads & notes” to search everything you wrote in QuietSignal, next to Confluence and Jira (on this PC).', ''],
    ['▶', 'Run a command on several servers', 'Select servers in SSH → ▶ Run command…: type it once, see each server’s output side by side. PROD asks first.', ''],
  ] },
  { v: '1.18.0', title: 'Presentation mode, recycle bin, notifications, support report, and more', items: [
    ['🎬', 'Presentation mode', 'View → Presentation mode: passwords stay hidden, PROD is hidden, clipboard capture pauses, text is a step bigger — and host names can be blurred. Click 🎬 Presenting at the top to stop; everything goes back as it was.', ''],
    ['🗑', 'Recycle bin', 'Deleted threads, connections and notes stay in File → Recycle bin for 30 days — Restore puts them back (with their files).', ''],
    ['🔔', 'Notifications', 'A Windows notification (and a notice here) when a monitor goes down or comes back, a tracked Jira issue changes status, or a thread reminder is due. ⚙ Settings → General switches each off.', ''],
    ['📋', 'Support report', 'Help → Copy a support report: version, what’s switched on and the last errors of each feature — with no passwords, addresses, host names or emails — to paste when something doesn’t work.', ''],
    ['📤', 'Copy connections to another workspace', 'Right-click a connection (or select several) → Copy to another workspace…: copies, with their passwords.', ''],
    ['📡', 'Capture traffic: limits and threads', 'Stop a capture after N packets or N minutes, and keep the .pcap in a thread (🧵 To a thread…).', ''],
    ['🧪', 'Beta updates', '⚙ Settings → General → Updates: Beta also offers test versions before everyone else.', ''],
  ] },
  { v: '1.17.1', title: 'Pop-out windows easy to spot', items: [
    ['🎨', 'Light blue pop-out windows', 'Windows opened with the new-window icon now have the same light blue title bar as QuietSignal (Windows 11), and the bar inside them is light blue too.', ''],
  ] },
  { v: '1.17.0', title: 'Workspaces: a demo workspace, separate data, this window or a new one', items: [
    ['🗂', 'Several workspaces', 'File → New workspace / Open workspace / Switch workspace / Close workspace. Each workspace has completely separate data; opening one asks whether to use this window or a new one, and QuietSignal reopens the last workspace next time.', ''],
    ['🎬', 'A demo workspace in one click', 'New workspace → “Fill it with sample data”: made-up servers, databases, bookmarks, threads, notes and calendar entries — to present QuietSignal without showing real work. A new workspace doesn’t import this PC’s browser bookmarks, and only the workspace you are using captures what you copy.', ''],
    ['📋', 'Add from Teams without Allow / Block', 'Add from Teams reads the formatted clipboard through QuietSignal itself.', 'tasks'],
  ] },
  { v: '1.16.3', title: 'Capture traffic on a server, every page in its own window', items: [
    ['📡', 'Capture traffic (tcpdump)', 'Right-click a server → Capture traffic…: tcpdump runs there and the packets come in live, Wireshark-style (protocol, addresses, ports, HTTP lines, DNS names), with each packet’s bytes; filter like “port 1521”, and ⬇ Save .pcap to open it in Wireshark.', ''],
    ['📋', 'No more Allow / Block for the clipboard', 'Attach copied text and the terminal’s right-click paste read the clipboard through QuietSignal itself, so the browser no longer asks.', 'tasks'],
    ['🎨', 'A light blue title bar', 'QuietSignal-Desktop’s title bar is light blue (Windows 11), so the window is easy to spot and drag.', ''],
    ['⧉', 'Open any page in a new window', 'The new-window icon next to the page name at the top opens that page (Dashboard, Notes, Calendar, Ask, Jira, API, Monitor, Git, Folders…) in its own window — or right-click a page in the left menu. SSH, FTP, SQL and Tasks have it beside their tree / thread list.', ''],
  ] },
  { v: '1.16.2', title: 'Threads: oldest first, a one-line message box', items: [
    ['↑', 'Oldest first again', 'Every thread opens oldest first with the message box at the bottom; ↓ Newest first is now only for the thread where you click it.', 'tasks'],
    ['📁', 'Browse remembers its folder', 'Each Browse… button (FTP, Git, backups, Folders, Compare, data folder…) opens where you last chose with that button — the first time at C:\\ — in the Windows Explorer-style chooser with the address bar and Quick access.', ''],
    ['✏', 'One-line message box', 'The message box hint is just “Message …” on one line; the tips (Enter, Shift+Enter, *bold*, :emoji:, paste) are in its tooltip.', 'tasks'],
  ] },
  { v: '1.16.1', title: 'A local copy of Confluence for Ask, search Confluence / Jira, a pinned menu', items: [
    ['☑', 'Confluence, Jira or both', 'Two ticks next to the question on the Ask page: Confluence (on by default), Jira, or both — remembered. Ask also says what it searched, and uses your Jira login for Confluence when Confluence was never set up.', 'ask'],
    ['↕', 'Message box follows the order', 'With ↓ Newest first the message box moves to the top, above the newest message; with ↑ Oldest first it stays at the bottom.', 'tasks'],
    ['📌', 'Pin the left menu', 'The pin next to « keeps the left menu as it is: SSH, FTP, SQL and Tasks no longer shrink it, and double-click, Ctrl+B and « leave it alone until you unpin it.', ''],
    ['🔎', 'Ask at the top', 'An Ask button next to 💬 at the top opens Ask Confluence & Jira from any page.', 'ask'],
    ['📚', 'Local copy of Confluence', '⚙ Settings → Ask → Keep a local copy: pick spaces and QuietSignal downloads their pages (encrypted, not in backups). 🔎 Ask then searches them instantly — offline too — matching word endings (restart ≈ restarting) and scoring the best passage of each page; AI answers use those passages. Changed pages are fetched every hour (you can change it); once a day every page is checked, so deleted pages drop out.', 'ask'],
  ] },
  { v: '1.16.0', title: 'Ask Confluence & Jira, sub-threads, newest first, new windows per page, colours in viewers, a tidier Dashboard', items: [
    ['🔎', 'Ask Confluence & Jira', 'The new Ask page (left menu) searches Confluence pages and Jira issues together from a question in plain words, best matches first with the matching sentences in yellow. Confluence signs in like Jira — the same login on Atlassian Cloud, a token, or 🔑 Sign in with browser in QuietSignal-Desktop (⚙ Settings → Ask). Optional ✨ AI answers (off by default) write a short answer with links to the sources, using your own Anthropic API key.', 'ask'],
    ['⧉', 'New window next to each tree', 'SSH, FTP and SQL trees and the thread list have ⧉ New window: that whole page in its own window. A thread still has ⧉ Only this thread.', ''],
    ['🌿', 'Sub-threads', 'Drag a thread onto another in the thread list to put it under it (▾ folds it; drop on a section heading to move it back, or right-click). Searching inside a thread also finds matching messages in all its sub-threads.', 'tasks'],
    ['↕', 'Newest first', 'The ↑ Oldest first / ↓ Newest first button in a thread’s header switches the order of the messages.', 'tasks'],
    ['⧉', 'Only this thread / one connection in its own window', '⧉ Only this thread opens just the thread (no thread list) — ⧉ New window still opens the Tasks page. Right-click a connection → ⧉ Open in its own window for just that terminal, SQL or FTP.', ''],
    ['🎨', 'Colours in viewers and editors', 'Thread files (View), new snippets and the API request body are code editors with colours for their language; the API answer is coloured too.', ''],
    ['🧹', 'Tidier Dashboard', 'Empty boxes are gone (one line says what will show there), boxes grow with what they list, attention buttons sit on the Today line, and bookmarks are tidy rows instead of cards in columns.', 'dashboard'],
    ['🔠', 'Bigger text', 'Every Text size is one step bigger; a size you picked moves up with it.', ''],
  ] },
  { v: '1.15.9', title: 'Slack-style threads, questions in QuietSignal’s own boxes', items: [
    ['🔤', 'Threads look like Slack', 'Threads use Lato — the font Slack uses — at 15px with Slack’s line spacing, names in heavy black, small grey times and Slack-style `code`. The font comes with QuietSignal, so it looks the same on every PC; Settings → Text size still applies.', 'tasks'],
    ['🪟', 'No more “127.0.0.1 says”', 'Every question — delete?, rename, new folder, the ⚠ PROD warnings — now opens in QuietSignal’s own box titled QuietSignal (Enter = OK, Esc = Cancel) instead of the browser’s pop-up with the address on top.', ''],
  ] },
  { v: '1.15.8', title: 'Search inside a thread, words in yellow, tidier trees and dialogs', items: [
    ['📄', 'Attach scripts and snippets as files', 'The + next to the message box: “Attach copied text as a file” puts what you copied (a script, query, log) in a window — the name is guessed (.sh, .sql, .py, .json…) — and attaches it to the thread as a file instead of message text. Files show as a card with View (edit and save there), Copy and Download. “Attach files from this PC” too.', 'tasks'],
    ['💬', 'Forward to Teams, add from Teams', 'Right-click a message → 💬 Forward to Teams…: Teams opens on the chat with the text typed in (pictures: Ctrl+V). Thread ⋯ → 📥 Add from Teams… adds the messages you copied in Teams. With ⚙ Settings → Teams (an app IT registers), it sends directly with pictures and lets you pick chat messages to bring in.', 'tasks'],
    ['🔍', 'Search inside a thread', 'Each thread has a 🔍 search box (Ctrl+F on the Tasks page): matching words are marked in yellow, ▲ ▼ or Enter / Shift+Enter move between the messages (a reply opens its panel), “only matches” hides the rest, Esc clears.', 'tasks'],
    ['🟨', 'Search words in yellow', 'The search at the top now marks every matching word in yellow in the results — connections, notes, files, captures and threads.', 'dashboard'],
    ['🌳', 'Trees: hostname-username-sid', 'In the SSH, SQL and FTP trees each connection is shown as host-user (and -service for databases); a name you gave it is in the grey text next to it.', ''],
    ['🪟', 'Edit connection fits the screen', 'The Edit connection window is wider with fields three to a row, so it fits a laptop screen with Save always in view.', ''],
    ['➕', 'File → + New', 'The new items (connection, thread, note, API request) are grouped under File → + New.', ''],
  ] },
  { v: '1.15.7', title: 'Add connections by copying — the Assistant asks first', items: [
    ['💬', 'The Assistant asks before saving what you copy', 'Open the 💬 Assistant (Ctrl+J). While it is open, anything you copy is offered there instead of being saved by itself: “I found an SSH server ops@app-01:22 — Add it?” (or an Oracle/Postgres database from a JDBC URL, an FTP/SFTP server, a link). Yes creates it and says ✅ Connection created. Paste server details, a JDBC URL or a screenshot into its message box and press Send — text in pictures is read with the OCR built into Windows. Type clear to empty the conversation. Close the Assistant and capture works as before.', ''],
    ['🔐', 'No more “Session expired”', 'Open QuietSignal tabs and bookmarks stay signed in after an update, a restart, closing the browser or a reboot, and localhost links work too.', ''],
    ['🔑', 'SSH keys window: your choice', 'The 🔑 My SSH keys window is off by default (QuietSignal doesn\'t look in ~/.ssh); ⚙ Settings → Security → Show my SSH keys turns it on.', ''],
    ['🔒', 'UAT and PROD hidden until you pick them', 'The switch at the top is now Others · UAT · PROD · All. Others (the default) hides UAT and PROD servers and databases everywhere — lists, server trees, search; the UAT / PROD buttons show how many are hidden. Pick them to see them; All shows everything.', ''],
    ['📋', 'Copy text and pictures; resize pictures', 'In threads, 📋 Copy (right-click or ⋯) copies a message\'s text and pictures together; right-click a picture → 🖼 Copy image. Drag a picture\'s bottom-right corner to make it bigger or smaller.', 'tasks'],
    ['🔎', 'Clearer task results in search', 'Threads found by a search are full width and show the messages that matched — who, when and a few lines with your words highlighted; click one to open the thread right there.', 'dashboard'],
    ['📅', 'The Dashboard fills the screen', 'The overview stretches to your monitor: cards share the width and grow to the bottom, listing more on a big screen.', 'dashboard'],
    ['💬', 'Assistant: next to Capturing, below the search', 'The 💬 button is at the top next to ● Capturing; the Assistant opens below the search bar and can be resized by its left edge.', ''],
    ['🎨', 'Colour a connection in the trees', 'Right-click a server or database in the SSH / SQL / FTP tree → 🎨 Background colour… to pick a colour for its row.', ''],
    ['↔', 'Resizable file columns', 'On the Files page, drag a column heading\'s right edge (Name, Type, Size) to resize it; double-click it for the default widths.', 'files'],
    ['🧵', 'New thread asks in QuietSignal', '+ New thread asks for the name in QuietSignal\'s own box, next to where you clicked.', 'tasks'],
    ['⚙', 'Naming rules in Settings; ✨ at the bottom left', 'Naming rules moved to ⚙ Settings → Connections. ✨ What\'s new is at the bottom left, after the version. The left menu now slides open and closed.', ''],
    ['↔', 'Double-click the left menu', 'Double-click empty space in the left menu to switch between the full menu and the narrow icon rail.', ''],
  ] },
  { v: '1.15.6', title: 'Lighter menu and Settings, bigger text, safer search, FTP tabs', items: [
    ['🔒', 'UAT and PROD stay out of search', 'With All at the top, searching leaves UAT and PROD servers out — pick UAT or PROD (or type env:prod) to see them. A note says how many matched, with Show UAT / Show PROD.', 'dashboard'],
    ['🔠', 'Bigger text', 'Everything is a little larger by default; ⚙ Settings → Appearance → Text size: Small, Normal, Large or Larger. Terminal, editor and SQL start at 14 px (A− / A+ there as before).', ''],
    ['🗂', 'FTP in tabs', 'On the Files page each server opens in its own tab, like SQL — opening one that is already open switches to it, and each tab keeps its folder. ✕ on a tab disconnects it.', 'files'],
    ['☰', 'Left menu', 'Lighter and compact: all pages fit without scrolling, the active page is clearly marked, no page counts or duplicate buttons (search, ☰ and the layout switch are at the top / in View). 💬 and ✨ sit next to the title; capture is one line saying where copies go.', ''],
    ['⚙', 'Settings in sections', 'General, Appearance, Capture, Security, Data & backups, Programs and About — one short page each. Capture now has Watch clipboard, screenshots, “keep clips with no info” and Outlook monitoring together.', ''],
    ['🗂', 'Groups hidden', 'Groups is out of the menu (search, ★ saved searches and projects do its job). Your groups still label tabs; View → Pages in the sidebar shows the page again.', ''],
  ] },
  { v: '1.15.5', title: 'A calmer Dashboard, Active thread, Settings at the top', items: [
    ['📅', 'Dashboard: what you use', 'The Dashboard now shows your recent connections, recent links, open threads, reminders and Jira issues, your ★ pinned items and what needs doing — not every saved connection and bookmark. “All connections and links” opens the full list (▴ Back to the overview returns); searching works as before.', 'dashboard'],
    ['🟢', 'The thread you work in says Active', 'In the thread list, the thread you\'re capturing into shows ● Active. Threads that are just “To do” no longer show a badge; In progress, Blocked and Done still do.', 'tasks'],
    ['⚙', 'Settings at the top right', 'The ⚙ next to the search opens Settings from any page (or Ctrl+,).', ''],
    ['📧', 'Outlook monitoring in the Tools menu', 'Tools → 📧 Outlook monitoring… opens the mail watcher (it lives at the top of the Captured page).', 'inbox'],
  ] },
  { v: '1.15.4', title: 'Edit on every message', items: [
    ['✎', 'Edit clipboard captures and server cards too', '✎ Edit is now on every message, first on its bar: your messages and emails are edited in place; a clipboard capture opens its real text (passwords included) and stays a capture — still masked when shown; a server card opens the connection to edit.', 'tasks'],
  ] },
  { v: '1.15.3', title: 'Edit a message: first and easy to find', items: [
    ['✎', 'Edit comes first', 'Point at a message: ✎ Edit is now the first button, with its name on it. It is also the first item in the message\'s ⋯ menu. (↑ in the empty box still edits your last message.) Menus near the right edge no longer run off the screen.', 'tasks'],
  ] },
  { v: '1.15.2', title: 'QuietSignal no longer reads ~/.ssh', items: [
    ['🔑', 'SSH keys window switched off', 'The 🔑 My SSH keys window — the only part of QuietSignal that looked in ~/.ssh — is switched off and gone from the menus, so QuietSignal never reads your ~/.ssh folder. SSH terminals, SFTP, tunnels, log tailing and git work as before (QuietSignal\'s own SSH uses only the key file you set on a connection and keeps its known hosts in its own data folder).', ''],
  ] },
  { v: '1.15.1', title: 'Restart QuietSignal from the menu', items: [
    ['↻', 'Restart QuietSignal', 'File → ↻ Restart QuietSignal (also in ☰, the command palette and the tray icon\'s menu): QuietSignal saves what you are typing, starts again and reconnects the SSH, SFTP and SQL tabs that were open. It asks first only when something would be lost (uncommitted SQL changes, an unsaved file in Folders).', ''],
  ] },
  { v: '1.15.0', title: 'Word documents into threads, UAT / PROD switch, capture on/off', items: [
    ['📄', 'Word documents into a thread', 'Drop a .docx on an open thread (or ⋯ → 📄 Add a Word document to this thread…): its contents become a message with the formatting kept — headings, bold / italic, lists, links, tables and pictures — and the document is attached. ⤓ Import Word… still makes a new thread from a document.', 'tasks'],
    ['📎', 'Search finds files in threads', 'The search at the top now also lists files attached to task threads (screenshots, documents, logs, email attachments) by name, and by the words inside text files and Word documents. Click one to open its thread at that message; ⬇ downloads it.', ''],
    ['🔀', 'All · UAT · PROD switch', 'Beside the search: pick UAT or PROD to see only that environment\'s connections, databases and bookmarks everywhere in QuietSignal (UAT also covers UAT1, UAT2…). All shows everything again; your choice is remembered.', ''],
    ['🔌', 'Test a new capture', 'New connections on the Dashboard (SSH, SFTP/FTP, databases) have 🔌 Test instead of “Looks right”: it logs in once with the saved details. Green dot when it works; a red ⚠ Needs attention when it doesn\'t — click it to fix the entry.', 'dashboard'],
    ['⏸', 'Pause capture from the top bar', '“● Capturing” at the top: click it to pause clipboard capture (e.g. when copy and paste in Windows misbehaves) and again to resume — QuietSignal keeps running. While paused the clipboard isn\'t touched at all, and what you copied meanwhile isn\'t captured on resume. Also in the tray icon\'s right-click menu.', ''],
    ['🧹', 'Tidier Dashboard', 'Smaller one-line tiles; Recently captured as a neat list (a few items per capture, “type?” as a small menu); new captures marked NEW with ✓ OK on their cards; while searching only the results show.', 'dashboard'],
  ] },
  { v: '1.14.0', title: 'Server monitor, pull request reviews', items: [
    ['🟢', 'Monitor: are the servers up?', 'Connect → Monitor → + Add checks…: pick Tomcat manager / admin pages and ports and Oracle listeners from your connections (or + Custom… for any address). Green when they answer, red when not, with a short history; you get a pop-up when one goes down or comes back, and the menu shows how many are down. Nothing logs in. PROD, UAT and DR servers are never checked unless you switch that on.', 'monitor'],
    ['🔍', 'Review a pull request', 'Tools → Review a pull request… (or 🔍 Review PR on the Git page): paste a Bitbucket pull request or GitLab merge request link. QuietSignal fetches it into your local copy with your normal git login — nothing is posted back — and checks what it adds: passwords and keys, SQL that changes every row, swallowed errors, debug output, hard-coded IPs, TODOs, switched-off tests, and whether tests changed. Save it as a review thread with a checklist.', 'git'],
  ] },
  { v: '1.13.0', title: 'Import connections, command palette, compare across servers', items: [
    ['⬇', 'Import from DBeaver, PuTTY, FileZilla, SQL Developer', 'File → Import → Connections…: finds them on this PC (or pick a file, e.g. a PuTTY .reg export). Folders, types, service names, environments, users and — where the program keeps them readably — passwords come along; PuTTY port forwards become tunnels. Tick what to bring in; connections you already have only get what they’re missing. Those programs are only read, never changed.', 'terminal'],
    ['⌘', 'Command palette (Ctrl+Shift+P or Ctrl+P)', 'Type to run any menu action, open any page, connect to any server or database, open a thread or an API request. Enter runs it; what you use most comes first.', ''],
    ['🖥', 'Compare files across servers', 'Right-click a server → ⇆ Compare a file with another server…, or 🖥 Server file… in ⇆ Compare: the same config file on UAT and PROD side by side. Read-only over SFTP; password=, secret=, token= values are hidden (a changed value still shows as a difference).', 'ref'],
  ] },
  { v: '1.12.3', title: 'Tabs in their own window', items: [
    ['⧉', 'Pop out a tab', '⧉ on an SSH or SQL tab, ⧉ New window on a thread, or View → Open this page in a new window: it opens in its own window without the sidebar and menus. SQL tabs keep their session (nothing is lost, even uncommitted changes); SSH terminals reconnect with the same login. ⇲ Dock back to QuietSignal — or just closing that window — puts it back; the ⧉ chips at the top of QuietSignal dock them back too.', 'terminal'],
    ['📌', 'Install from the Tools menu', 'Tools → Install for easy access… opens Settings at This PC with the Install button ready (Windows).', ''],
  ] },
  { v: '1.12.2', title: 'Menu bar, grouped pages, recording dot', items: [
    ['☰', 'Menu bar', 'File · Edit · View · Connect · Tools · Help across the top (Alt+F, Alt+E…): new items, import, backups, lock; search, passwords, settings; pages, sidebar, theme; quick connect, recent, reopen, disconnect all; compare, tail a log, SSH keys; help, shortcuts, updates.', ''],
    ['📋', 'Pages in groups', 'The sidebar holds only pages, in three coloured groups — 📋 My work, 🔌 Connect, 📚 Saved — that fold. Hide pages you don’t use: View → Pages in the sidebar (they stay in View → Go to).', ''],
    ['🔴', 'Recording dot', '“Capturing here” shows a pulsing red dot, like a recorder, on the thread’s button and in the thread list.', 'tasks'],
  ] },
  { v: '1.12.1', title: 'API requests, Compare, Today, PROD safety and more', items: [
    ['🌐', 'API page (like Postman)', 'Send HTTP requests from QuietSignal: method, URL, headers, Basic / Bearer / API-key auth and a JSON / XML / text / form body. {{variables}} per environment (DEV, UAT, PROD — ⚙ Environments…, also filled from a saved connection). Answers pretty-printed with search; save requests in folders; History; Copy as curl (secrets stay as {{variables}}); 📌 send request + answer to a thread. Ctrl+Enter sends, Ctrl+S saves.', 'api'],
    ['⬇', 'Import Postman and Bruno collections', 'API page → ⬇ Import: Postman collection and environment files (v2.0 / v2.1), a Bruno collection folder (requests, sub-folders, environments, collection auth and headers) or Bruno’s JSON export. Folders, headers, auth (also inherited), bodies and {{variables}} come along; scripts and tests are listed, not run. Importing again updates the same requests. Right-click a folder → ⬆ Export as Postman collection (Bruno imports it too); ⚙ Environments → ⬆ Export.', 'api'],
    ['⇆', 'Compare files and folders (Folders page)', 'Ctrl+click a second file or folder, right-click → ⇆ Select for compare, or the ⇆ button (also for files and folders anywhere on this PC). Files side by side with the changed characters marked, a map of the differences, ▲▼ / Alt+↑↓ to move between them, ignore whitespace / case, only differences; copy a change → or ← and save. Folders as one tree: ≠ different, ◀ only left, ▶ only right; double-click to compare a file, → / ← copies it across (asks first; the old copy is kept).', 'ref'],
    ['📅', 'Today on the Dashboard', 'Recent connections (one click connects), open threads (unread first), reminders due today and your open Jira issues — above the tiles.', 'dashboard'],
    ['⚠', 'PROD safety', 'Connections in PROD get a red frame (SSH terminal and SQL editor) and a confirm step: before opening a PROD terminal, before pasting several lines into it, before every SQL statement that changes data (read-only queries once per tab) and before Commit.', 'sql'],
    ['↺', 'Reopen your last session', 'After an update QuietSignal reopens your SSH terminals, SQL tabs, thread and page by itself; after a normal start it offers to (Reopen). Settings → Reopen last session.', 'terminal'],
    ['🔑', 'My SSH keys (copy for GitHub)', '☰ → My SSH keys (or 🔑 Keys on the SSH page): the public keys in your .ssh folder (and PuTTY .ppk) with their fingerprints and 📋 Copy for GitHub, plus the hosts in .ssh/config. QuietSignal only reads that folder — it never changes it, and private keys are never read.', ''],
    ['⌨', '? for shortcuts', 'Press ? (when not typing) for every keyboard shortcut on one sheet.', ''],
    ['𝐁', 'Ctrl+B / I / U in messages', 'Bold, italic and underline (Ctrl+Shift+X strikethrough) in thread messages; Ctrl+B still hides the sidebar elsewhere.', 'tasks'],
  ] },
  { v: '1.11.1', title: 'Follow a log on several servers at once', items: [
    ['📜', 'Tail a log on all servers', 'Right-click a folder, environment or group → 📜 Tail a log on all N servers…: the same file followed on every server in one window, each line tagged with its server in its own colour. Click a server chip to hide / show its lines (double-click: only that one); its dot shows connected or ✕ failed. Servers without a saved login ask once for all of them.', 'terminal'],
  ] },
  { v: '1.11.0', title: 'SQL snippets, a live log viewer, move messages', items: [
    ['➡', 'Move or copy a message', 'A message’s ⋯ (or right-click) → ➡ Move to another thread… or ⧉ Copy to another thread…. Its replies and pictures go with it; it lands at the end of that thread marked “↪ Moved from …”. Undo is on the notice.', 'tasks'],
    ['📌', 'SQL snippets', 'SQL page → 📌 Snippets (next to History): ＋ Save current statement keeps the selection or the query at the cursor under a name, for this connection or all. Click one to put it in the editor (selected, so Run runs just it); double-click to put it in and run. ⋯ renames, updates, shares or deletes.', 'sql'],
    ['🔎', 'Search your SQL history', 'The History tab has a search box: every word must match.', 'sql'],
    ['📜', 'Tail a log', 'Right-click an SSH server → 📜 Tail a log…: type a path or Find logs changed in the last 3 days, then follow it live in a window you can move and resize while you work. Filter lines (-word leaves out), highlight words (ERROR, WARN, ORA-…), pause, copy, and 📌 send the selected lines (or the last 20) to the capture thread. Only tail and find run on the server.', 'terminal'],
  ] },
  { v: '1.10.3', title: 'Updates download quietly, install when you say', items: [
    ['⬇', 'Background download', 'QuietSignal checks for a new version after it starts and every hour and downloads it quietly. Nothing is installed: the ⬆ pill in the sidebar says “downloaded — install”, and installing is then a quick restart (now or next start). No more pop-up on start.', 'dashboard'],
    ['⚙', 'Your choice', 'Settings → Download updates in the background switches it off.', 'dashboard'],
  ] },
  { v: '1.10.2', title: 'Tree with + / − boxes', items: [
    ['⊞', '[+] / [−] to open and close', 'Folders, environments, groups and servers open and close with Windows-style [+] / [−] boxes, like a tree view. The ⊟ Fold button is gone.', 'terminal'],
  ] },
  { v: '1.10.1', title: 'Live connection status, duplicate folders, FileZilla-style lists', items: [
    ['●', 'Status that is true right now', 'In the SSH / FTP / SQL trees the dot is the state now: ● connected, dashed ◌ “disconnected” when a session dropped (its tab is still open), ○ not connected. It changes the moment a session ends; a dead network is noticed within about a minute.', 'terminal'],
    ['⏏', 'Disconnect all on a host', 'Right-click a server (or any connection on it) → ⏏ Disconnect all on this host: closes its SSH terminals, FTP session, SQL connections and running tunnels in one go. Other hosts stay connected. Folders, environments and groups have ⏏ Disconnect all in … too (next to Duplicate), for just the connections inside.', 'terminal'],
    ['📋', 'Copy and Copy all', 'Right-click a connection → Copy puts host, port, username and password (and service / database) on the clipboard in one go; Copy all copies every detail.', 'terminal'],
    ['⏏', 'Disconnect always in the menu', '⏏ Disconnect and ⏏ Disconnect all are always in the right-click menu — greyed out when nothing is connected.', 'terminal'],
    ['⊞', 'Fold / Unfold', '⊟ Fold collapses the tree; it then reads ⊞ Unfold and puts the folders back exactly as they were.', 'terminal'],
    ['✓', 'When it last worked', 'After the name: ✓ 3h = last connected fine 3 hours ago; ✕ = the last try failed (hover for the reason and when it last worked).', 'terminal'],
    ['🗂', 'FTP lists like FileZilla', 'Segoe UI 9pt, compact rows, ruled column headers, Windows-blue selection. The hint text between the panes is gone — the ➜ arrows light up when there is something to copy.', 'files'],
    ['⧉', 'Duplicate folders and groups', 'Right-click a folder, environment or group in the SSH / FTP / SQL tree → Duplicate N connections… Pick the folder for the copies (sub-folders and environments are kept) and, if you like, change host names on the way: uat01→sit02.', 'terminal'],
    ['🖥', 'Duplicate a server', 'Right-click a server with several logins → Duplicate server… copies every login.', 'terminal'],
    ['✎', 'Duplicate one connection', 'Right-click → Duplicate names it “… (copy)” (then “(copy 2)”…), shows that in the trees, and opens the copy so you can change the host or user straight away.', 'terminal'],
  ] },
  { v: '1.10.0', title: 'Find by date and database, see why it matched', items: [
    ['📅', 'Search by date', 'added:today, added:yesterday, added:7d, added:2w, used:week, used:month, used:never — e.g. “added:today type:db” for what you pasted this morning.', 'dashboard'],
    ['🗄', 'db: filter', 'db:ordsvc finds connections by service name, SID or database.', 'dashboard'],
    ['✂', 'Snipping Tool screenshots reach your thread', 'Snips from Snipping Tool / Win+Shift+S are posted to the active thread even when the tool also puts text on the clipboard; snips saved to Pictures\\Screenshots are picked up too (once, not twice). QuietSignal now waits for the copy to finish and holds the clipboard only for a moment, so copy and paste in other programs is never blocked.', 'tasks'],
    ['🐘', 'SQL tree like DBeaver', 'Database connections show an Oracle (O) or PostgreSQL (🐘) icon, a short name like “UAT01 - app_user” (environment from the host name, then the user) and the address in grey italics. Names you set yourself are kept.', 'sql'],
    ['🗄', 'Pasted databases default to PostgreSQL', '“database: x” is saved as PostgreSQL; Oracle when the text says oracle or gives a service name / SID. Change Type on the connection if needed.', 'sql'],
    ['🔎', 'Why it matched', 'When your words aren’t in a card’s host or name, a line under it shows where they were found (user, project, database, tag, notes…).', 'dashboard'],
  ] },
  { v: '1.9.9', title: 'Search everything, recent captures, copy-ready strings', items: [
    ['🔎', 'One search for everything', 'The search at the top right now also finds 📝 Notes, 📁 Folders files (names and text, with a snippet) and 📋 Captured text, under connections, threads and Jira. Click a result to open it.', 'dashboard'],
    ['🕘', 'Recently captured', 'The dashboard shows your last few captures (7 days) and what each became. A host saved without a type asks “Is it Oracle / Postgres / SSH?” — one click files it, e.g. into SQL.', 'dashboard'],
    ['🗄', 'Pasted databases land in SQL', '“app DB: host, database: x, username/password: y” is now saved as a database (Oracle unless it says postgres/pg) with user and password both filled.', 'sql'],
    ['📋', 'Copy-ready connection strings', 'A connection’s details start with Copy-ready lines: JDBC, host:port/service and sqlplus for Oracle, psql for PostgreSQL, ssh / sftp for servers.', 'dashboard'],
    ['✅', 'Jira Completed: stories and CMs only', 'The ✅ Completed folder lists only stories and CM issues (with their CM items and PRs); sub-tasks and other work items are left out. In progress is unchanged.', 'jira'],
  ] },
  { v: '1.9.8', title: 'Threads like Slack, smarter capture', items: [
    ['💬', 'Replies in a side panel', 'Hover a message → 💬 (or click “💬 3 replies”) to open the conversation on the right; the main thread stays tidy. Esc closes it.', 'tasks'],
    ['😀', 'Reactions, Save, Remind me', 'Hover a message for ✅ 👀 👍 and more reactions, 🔖 Save for later and ⋯ → ⏰ Remind me (20 min … next Monday). 🔖 Saved above the thread list shows both.', 'tasks'],
    ['✍', 'Type like Slack', '*bold* _italic_ ~strike~ `code`, ``` for a code block (with a Copy button) and :tada: style emoji. Your unsent text is kept per thread; ↑ in an empty box edits your last message.', 'tasks'],
    ['🔴', 'Unread, Starred, Ctrl+K', 'Threads with new messages are bold with a count and a red “New” line; ⭐ Starred / Threads / Done sections; Ctrl+K on the Tasks page jumps to any thread.', 'tasks'],
    ['🔗', 'Previews and links', 'Jira keys and links in a message show a small card; ⋯ → Copy link to this message opens QuietSignal right there.', 'tasks'],
    ['📸', 'Screenshots captured', 'A screenshot you copy (Win+Shift+S) goes into the capture thread as a picture — switch it off in ⚙ Settings.', 'tasks'],
    ['🎯', 'Captures find their thread', 'Copied text that mentions a Jira key (PAY-123) goes to the thread linked to it, and every capture shows where it came from (“from Outlook — RE: …”).', 'tasks'],
    ['📝', 'Quick note: Ctrl+Alt+N', 'From anywhere (Desktop version), jot a note into a thread without switching to QuietSignal.', 'tasks'],
    ['✉', 'Drop emails on a thread', 'Drag a message from Outlook (or an .eml) onto a thread: subject, sender, date, text and attachments become one message.', 'tasks'],
    ['🖱', 'Right-click everywhere', 'Cards, table rows, bookmarks, captures, threads and messages all have a right-click menu — the same as their ⋯.', ''],
  ] },
  { v: '1.9.7', title: 'Settings in one place', items: [
    ['📌', 'Install for easy access', '⚙ Settings → This PC → Install copies QuietSignal to your own programs folder (safe from Downloads clean-ups and accidental deletes), adds it to the Start menu — and, if you tick them, the Desktop and Start with Windows — then restarts it from there. Your data is not moved.', ''],
    ['↔', 'Calendar gets the room', 'Calendar now shrinks the sidebar like SSH and Tasks, and clicking the current page\'s icon again switches the sidebar on every page.', 'cal'],
    ['⚙', 'Settings', 'Theme, menu position, profile, PIN lock, master password, data folder, backups, session logs, “Open in” programs and the tray switch are now in ☰ → ⚙ Settings. The ☰ menu keeps only everyday actions.', ''],
  ] },
  { v: '1.9.6', title: 'General thread, thread formatting, PuTTY look, transfers, disconnect', items: [
    ['🧵', 'General thread', 'Tasks has a General thread (marked default): whatever Watch clipboard captures goes there when no other thread has 📥 Capture here on. Turning Capture here off in a thread sends captures back to General; ✕ in the sidebar stops thread captures.', 'tasks'],
    ['𝐁', 'Bold, italic and lists in threads', 'A small bar above the thread box: B, I, U, S, bulleted and numbered lists, clear formatting — also for replies and edited posts (Ctrl+B / Ctrl+I / Ctrl+U work too).', 'tasks'],
    ['🗄', 'Archive a thread', 'Thread ⋯ → Archive hides it from the list (Show archived brings it back). It still turns up in search.', 'tasks'],
    ['🖥', 'SSH looks like PuTTY', 'The terminal uses PuTTY\'s Courier New font, its colours on black and a steady block cursor.', 'terminal'],
    ['📝', 'Session logs', '⚙ Settings: switch on “Save SSH session text” and what each terminal shows is kept per server and day, plain text, searchable (“what did I run on that server last Tuesday?”). Off unless you turn it on; kept 180 days.', 'terminal'],
    ['☁', 'Backups to OneDrive', '⚙ Settings → 🛟 Backups → ☁ Use OneDrive (or Choose folder…) copies every automatic backup there too, newest 30 kept. With a master password on, a backup opens on any PC with that password — e.g. a new laptop.', ''],
    ['🔽', 'Keeps running in the tray (Desktop)', 'Closing the QuietSignal window now hides it to the tray (next to the clock) — clipboard capture, tunnels and transfers carry on. Click the icon to open it again; right-click → Quit QuietSignal to stop. Switch it off in ⚙ Settings.', ''],
    ['⇅', 'Transfers panel', 'Under the FTP panes: every upload and download with progress and speed, Cancel, Retry for failed ones, Show to find a downloaded file in This PC, and Clear finished.', 'files'],
    ['☰', 'Bookmarks as a table', 'Bookmarks → ☰ Table shows every link in full: name, app, URL, user, environment, folder, how often and when you last opened it. Drag a column edge to resize, click a heading to sort, click a row to open. ▦ Tiles switches back.', ''],
    ['▭', 'Wider bookmark tiles', 'In ▦ Tiles view, drag the ▭ slider to make the tiles wider and see more of each name.', ''],
    ['⏏', 'Disconnect SSH, FTP and SQL', 'Right-click a connected server (green ●) → ⏏ Disconnect SSH / FTP. FTP has a ⏏ Disconnect button next to the server name, SSH a ⏏ Disconnect all on the tab bar, and ☰ → Disconnect all closes every session (command prompts on this PC stay).', 'terminal'],
  ] },
  { v: '1.9.5', title: 'Attachments download, data folder shown, more login lists', items: [
    ['📁', 'Where your data is', '☰ shows your data folder — click to open it in Explorer, or copy its path. Data location… shows the current folder before you change it.', ''],
    ['⬇', 'Click an attachment to download it', 'In task threads, clicking a 📎 file saves it to your Downloads folder instead of opening a browser tab (older posts too).', 'work'],
    ['👥', 'More login lists understood', 'A server followed by user/password lines (no spaces around the slash), even with blank lines between them, now makes one connection per user.', 'terminal'],
    ['📎', 'Attachments kept as normal files', 'Files you drop into threads or Properties are saved as they are in the attachments folder of your data (no longer encrypted). Files added before stay readable.', 'work'],
  ] },
  { v: '1.9.4', title: 'Master password, change a password everywhere, tidier screens', items: [
    ['🗂', 'One server, its users underneath', 'In the SSH and FTP trees, a server with several logins shows once (with 👤 and the number of users); its users are listed under it. Double-click a user to connect as them; right-click the server to add another login.', 'terminal'],
    ['🧹', 'Tidier dashboard and trees', 'The dashboard shows only tiles you can act on (Need attention, New to sort, Captured today, Re-test) with the counts in one line. Cards are about half the height: the host isn’t repeated, Open in / Details / Edit appear when you point at a connection, and where it was captured from is in Details. The server tree is wider on big screens (drag its edge to resize) and users under a server take one line.', ''],
    ['🔐', 'Master password', '☰ → 🔐 Master password… : QuietSignal then asks for it the first time each new version starts, and your saved connections and passwords can\'t be opened without it — not even from a copy of the data folder. The recovery code is emailed to you, in case you forget the password.', ''],
    ['🔑', 'Change a password everywhere', 'When a user’s password changes, right-click any of their connections → 🔑 Change … password everywhere (or ☰ menu). Every connection that logs in as that user is listed — untick any to leave alone — and can be re-tested straight after. Old passwords stay in each connection’s history.', 'terminal'],
    ['🟥', 'PROD terminals stand out', 'A terminal on a PROD server has a red tab with a PROD badge and a thin red frame. Commands set to run after connecting ask first on PROD.', 'terminal'],
    ['✂', 'Shorter names in the trees', 'Tree rows no longer repeat the host: “Batch” with ops@acme-bat-01… underneath. The dashboard hides “Captured today” when there is nothing new.', 'terminal'],
    ['⌨', 'Keyboard in the server trees', 'Click the SSH, FTP or SQL tree, then ↑ ↓ to move, → ← to open and fold, Enter to connect.', 'terminal'],
    ['⚡', 'Reconnect in one click', 'With no session open, the SSH page shows your last used servers — click one to connect.', 'terminal'],
    ['🌲', 'Cleaner trees', 'No 🖥 on every row; a folder whose servers are all in one environment shows its badge on the folder line instead of an extra level; the tree buttons say what they do (🏷 Names, + New, ⊟ Fold).', 'terminal'],
    ['📁', 'FTP remembers your folder', 'This PC opens where you were last time, and the ➜ / ← buttons say what they will copy.', 'files'],
    ['🎨', 'Calmer colours', 'PROD cards keep their red badge with a softer edge, “No password or key” on its own is plain text, and the folded sidebar has lines between Find, Connect and Tools.', ''],
    ['↻', 'Restart now or at next start', 'Update now tells you QuietSignal will restart and asks: ↻ Restart now, or Update at next start — the new version is installed and starts the next time you open QuietSignal, so you can finish what you are doing.', ''],
  ] },
  { v: '1.9.3', title: 'Several users on one server', items: [
    ['👥', 'Paste a server with several logins', 'Copy or paste a server with a list of users and passwords — one “ssh user@host pass …” per line, a server line then “user: … password: …” or “user / password” lines, or a Host / User / Password table. Each user becomes its own connection in SSH and FTP; double-click connects as that user.', 'terminal'],
    ['🏷', 'Connections named host-user', 'Logins are named like srv-07.uat.acme.local-deploy (databases host-user / service), so several users on one server stay apart. Names you typed yourself are kept.', 'terminal'],
  ] },
  { v: '1.9.1', title: 'Jira issues fix, Help', items: [
    ['👤', 'All your Jira issues', 'Jira → 👤 Add my issues (and the automatic check every 15 minutes) now adds everything assigned to you — open issues under 📂 In progress, done ones under ✅ Completed. Fixed: with “Sign in with browser” on Jira Cloud no issues were found.', 'jira'],
    ['↔', 'Click again to toggle the sidebar', 'On SSH, FTP, SQL, Tasks and the other tree pages, clicking the page’s icon again switches the sidebar between icons only and full size.', ''],
    ['🧩', 'Child work items under each Jira issue', 'Every sub-task and child issue (an epic’s stories) is listed under its issue on the Jira page — any key, not only CM- — with its type and status.', 'jira'],
    ['🔒', 'Jira is read-only for QuietSignal', 'QuietSignal only reads from Jira; any request that could change something is refused before it leaves your PC. “Remove” is now “Stop tracking” (it never touched Jira).', 'jira'],
    ['🔗', 'Jira keys are links', 'Click an issue’s key (in the Jira tree, on its page, in search results, CM and child items) to open the ticket in the browser.', 'jira'],
    ['⇡', 'Steadier menu at the top', 'With the menu at the top, switching pages no longer moves the icons.', ''],
    ['❓', 'Help', 'F1 or ☰ → Help: how-to topics with steps and a Show me button. Or ask the assistant (Ctrl+J) “how do I …?” — it answers with the steps.', ''],
  ] },
  { v: '1.9', title: 'Task threads, smarter search, tidier layout', items: [
    ['🧵', 'Tasks: a thread per task (replaces work items)', 'Tasks in the sidebar: one thread per ticket or change. Post notes, paste screenshots (Win+Shift+S, Ctrl+V), drop files. Press 📥 Capture here and everything the clipboard watcher catches lands in the thread too. Right-click any server or capture → Add to task thread. Your old work items are threads now, with their page as the first post; the Word copy is kept up to date.', 'tasks'],
    ['🔎', 'Search at the top right, everywhere', 'One search box sits at the top right of every page (Ctrl+K from anywhere). Typing shows the results on the dashboard; keys, filters and recent searches drop down under it.', 'dashboard'],
    ['⇡', 'Menu at the top or on the left', 'The ▭ button at the top of the menu (or ☰ → Menu at the top) moves the menu into a bar across the top of the window — and back. Remembered.', ''],
    ['↗', 'Open Folders files in their program', 'Folders: right-click a file → Open, or ↗ Open on the file — it opens in its default program (Word, Excel, Notepad…).', 'ref'],
    ['↔', 'More room when connecting', 'Pages with their own list on the left (SSH, FTP, SQL, Tasks, Folders, Jira, Groups, Notes, Git) shrink the sidebar to icons — whether you click them or open a connection — so the tree and the window get the space. Dashboard, Bookmarks, Captured and Calendar bring it back; » expands it any time.', 'terminal'],
    ['🛡', 'QuietSignal’s own link is never captured', 'Copying QuietSignal’s sign-in link (127.0.0.1…?t=…) is ignored, and old captures of it are cleaned up; repeated old captures of the same text are merged.', 'inbox'],
    ['◆', 'Threads linked to Jira', 'In a thread: ◆ Link Jira… (a key in the thread name links it automatically). The issue’s status shows beside it and it is tracked on the Jira page. On the Jira page, 🧵 Thread / Start thread opens or creates the linked thread; a CM reminder offers its thread too.', 'tasks'],
    ['⤓', 'Import Word documents as tasks', 'Tasks → ⤓ Import Word… (or drop .docx files on the thread list): each document becomes a thread — one post per heading (at the top heading level it uses) — keeping lists, links, tables and pictures. Word copies made by QuietSignal come back as their separate posts, replies and pins.', 'tasks'],
    ['⬇', 'Markdown export', 'A thread’s ⋯ menu: Export as Markdown saves a .md file (screenshots in a folder beside it) next to the Word copy; Copy as Markdown is ready to paste into Jira, Confluence or Teams.', 'tasks'],
    ['💬', 'Replies and pins in threads', 'Hover a post: 💬 replies to it (replies sit indented under the post; long ones fold to the last two). ⋯ → 📌 Pin to the top keeps key posts, servers or screenshots in a bar at the top of the thread — click one to jump to it.', 'tasks'],
    ['🔎', 'Threads in the main search', 'Searching the dashboard also finds task threads — by title or anything posted in them — with a short preview (passwords hidden). Click one to open it.', 'dashboard'],
    ['🔑', 'Key / SSO logins', 'Edit a server and tick “Logs in with a key / SSO” (or use ⋯ / the Table bulk bar): it stops being flagged for a missing password.', 'dashboard'],
    ['📋', 'No duplicate captures', 'Copying the same text again no longer adds another capture.', 'inbox'],
    ['🌓', 'Light or dark', '☰ → Theme: follow Windows, light or dark.', ''],
    ['💬', 'Ask moved to the top', 'The assistant button now sits at the top of the sidebar instead of floating over the page.', ''],
    ['🔒', 'Passwords hidden in captured text too', 'The Captured page, Groups and Details now mask passwords inside the text you captured (password:, pwd=, -pw, user:pass@, “user / password”). 👁 shows one; Show passwords shows all.', 'inbox'],
    ['⋯', 'Delete is tucked away, with Undo', 'Cards have a ⋯ menu (copy, duplicate, move, delete) instead of a red Delete button. After deleting, Undo puts it back.', 'dashboard'],
    ['🎛', 'One View menu', 'Dashboard: the search box has the full width; filters, grouping, layout, card size and passwords are under View ▾.', 'dashboard'],
    ['📝', 'Notes and a clearer sidebar', 'Notepad++ is now Notes, Folders has its own icon, and the sidebar links sit under Find, Connect and Tools.', ''],
    ['🧹', 'Tidier sidebar', 'Updates, programs, backups, data location and Quit are in ☰ at the top; ✨ opens this window any time (it now opens by itself only once per new version). Capture options fold under “Saving to …”.', ''],
    ['▤', 'Applications × environments grid', 'Dashboard → ▤ Grid: one row per application, one column per environment (DEV, UAT, PROD…). Click a server for details; empty cells show where no server is known.', 'dashboard'],
    ['★', 'Saved searches', 'Type a search (e.g. env:prod app:batch), press ☆ Save search: it stays in the sidebar with a live count. Right-click to rename, change or delete.', 'dashboard'],
    ['📥', 'New captures to sort', 'Newly captured servers are marked 📥 with a suggested folder (where their neighbours live). One click moves them, or keep them where they are. The 📥 tile lists them all.', 'dashboard'],
    ['⌨', 'Ctrl+Alt+W from anywhere (Desktop version)', 'Press Ctrl+Alt+W in any program: QuietSignal comes to the front with the search box ready — type, Enter, connected.', 'dashboard'],
    ['✍', 'Forgiving search and recent searches', 'Small typos still find things (“uta” → UAT, “jenkns” → Jenkins). Your last searches appear under the search box, one click to run again.', 'dashboard'],
    ['☑', 'Change many at once', 'Table view: tick rows (or a whole group), then set the environment, move to a folder, add a tag, re-test or delete them together.', 'dashboard'],
    ['↻', 'Re-test connections, spot old ones', 'The ↻ tile re-tests every connection shown and updates ✓/✗. Entries untouched for 90 days show 💤 (search is:stale).', 'dashboard'],
    ['📋', 'See what a capture came from', 'Details now shows the text each entry was read from, so you can check it.', 'dashboard'],
    ['🌲', 'Roomier server trees', 'The SSH, FTP and SQL trees start wider, the filter box has its own row, and hovering a server shows its full name.', 'terminal'],
    ['🔎', 'Smarter search', 'Best match first (exact host or IP on top). Naming-rule labels are searched too (“batch uat”), and acmebat01 finds acme-bat-01. Filters: env:prod type:db user:ops app:batch port:1521 has:password no:env is:fail -word.', 'dashboard'],
    ['⌨', 'Search from the keyboard', 'In the search box: ↑/↓ choose a result, Enter connects or opens it, Shift+Enter shows details, Alt+P / Alt+U / Alt+H / Alt+J copy password, user, host, JDBC or URL.', 'dashboard'],
    ['⚠', 'Needs attention', 'Connections missing a user, password, environment or service name, or whose last login failed, show a ⚠ — click it to fill in. The ⚠ tile on the dashboard lists them all (needs:attention).', 'dashboard'],
  ] },
  { v: '1.8', title: 'Jira browser sign-in, macros, Open in', items: [
    ['🔑', 'Jira: Sign in with browser (Desktop version)', 'Jira settings → Sign-in type “Sign in with browser”: log in to Jira in a small window with your normal login (SSO too) — no token needed. QuietSignal keeps the session alive and signs in again by itself when it can.', 'jira'],
    ['▶', 'Run macros', 'Edit an SSH connection → “Commands to run after connecting” (one per line) and tick Run macros: they are typed in one by one each time the session connects.', 'terminal'],
    ['↗', 'Open in the real programs from more places', 'Right-click a search result or a connection in the tree: Open in PuTTY / FileZilla for servers, SQL Developer (Oracle) or DBeaver for databases. The Edit dialog has the same buttons.', 'dashboard'],
    ['☰', 'Menu at the top of the sidebar', '☰ next to QuietSignal: Check for updates & install, profile, lock, programs, backups… — and a green “⬆ install” button appears there when a new version is out.', ''],
    ['➕', '+ on every folder', 'In Folders, each folder has its own + : add a sub-folder, a new file, or a link to a folder or file path right there.', 'ref'],
  ] },
  { v: '1.7', title: 'Folders, naming rules, grouping and more', items: [
    ['📁', 'Folders (replaces Properties)', 'Your own folder tree of JSON, YAML, properties… files. + adds folders; drop files or whole folders in. Files are plain files that every version keeps; older copies and deleted items are kept too.', 'ref'],
    ['🔗', 'Link to a path', 'In Folders, “Link to a path…” shows a folder or file from anywhere (even a network share) without copying it.', 'ref'],
    ['🏷', 'Naming rules', 'Bookmarks → Naming rules…: e.g. “-BAT- = Batch” names every server and link whose host contains -BAT-. Per workspace.', 'bookmarks'],
    ['🗂', 'Group servers', 'PuTTY, FileZilla and SQL trees: the Group by box (Env, App, Domain, Type, My groups, User). Or tell the chat “group putty by app”.', 'terminal'],
    ['🔀', 'Tunnels without PuTTY', 'Copy an “ssh -N -L1522:dbhost:1521 user@jump” command and QuietSignal sets up the tunnel on the jump server. Set it up or switch it off in PuTTY → right-click the jump server → Edit (Tunnels, Use tunnels, Start when QuietSignal starts). Running tunnels show ⇄ in green; SQL Developer, DBeaver etc. can use localhost:PORT too.', 'terminal'],
    ['🎨', 'Colours per name', 'Each naming-rule label (Batch, Touchpoint, App/Picasso, Configuration Manager…) has its own colour in the trees, cards and bookmarks.', 'terminal'],
    ['🛢', 'Databases from the port', 'Type a port and QuietSignal knows the database: 1521–1529 is Oracle, 5432–5439 PostgreSQL. Database results show a SQL button and a ready-to-copy JDBC string.', 'dashboard'],
    ['🔎', 'Details pop-up', 'Click any search result (a tile or a table row) to see every detail with its own Copy button, plus Copy all. ▦ Cards / ☰ Table at the top switch between tiles and a grid.', 'dashboard'],
    ['🕑', 'When and where from', 'Every item shows when it was captured and where from — copied, pasted, Outlook, Chrome or Edge bookmark, screenshot or typed in. Captured again? The password that already connected is kept; the new one is listed under Other passwords.', 'dashboard'],
    ['↗', 'Open in PuTTY, FileZilla, SQL Developer, DBeaver', 'Open a saved server in the real PuTTY (with password and tunnels) or FileZilla, a PostgreSQL or Oracle database in DBeaver (connects straight away) or SQL Developer (password copied, ready to paste). On tiles (Open in ↗), in Details and on right-click. Set where the programs are with ↗ Programs….', 'dashboard'],
    ['✅', 'Completed Jira issues', 'The Jira page has 📂 In progress and ✅ Completed folders. Issues assigned to you that are done are added to Completed automatically (or with “Add my completed”), with their pull requests and CM- items.', 'jira'],
    ['🔎', 'Search finds Jira too', 'The main search also shows matching Jira issues — by key, summary, status, pull request or CM- item. Click one to open it on the Jira page.', 'dashboard'],
    ['📋', 'Copy all details', 'Right-click a server → Copy all details, or Copy all in the details pop-up, puts every field on the clipboard.', 'terminal'],
    ['🔒', 'PIN lock', '🔒 Lock in the left menu (or Ctrl+L) locks QuietSignal; set a PIN by right-clicking it or clicking it the first time. QuietSignal starts locked and locks itself after the minutes you choose. Change PIN anytime; Forgot PIN emails a code to your profile email, or use the recovery code shown when you set it.', ''],
    ['📅', 'Calendar', 'A Calendar page with your own events (reminders, repeats like every weekday), your Outlook meetings (classic Outlook on Windows) and CM implementation windows from Jira. You get a reminder before each CM window starts — choose how early with “CM reminder”.', 'cal'],
    ['⟳', 'Updates', 'QuietSignal checks for a newer version when it starts and asks before updating — your data stays as it is. ⟳ Check for updates in the left menu, or tell the chat “check for updates”.', ''],
    ['👤', 'Your profile', '👤 in the left menu: your name, email, phone, work ID, team and role — kept only on this PC. “Forgot PIN” can email a code to that address (through your Outlook), and “Copy my details” copies them for forms.', ''],
    ['👁', 'Passwords hidden', 'Passwords show as •••••••• — click 👁 next to one to see it, or 👁 Show passwords on the dashboard for all. Copying still copies the real password.', 'dashboard'],
    ['🧩', 'Jenkins job names', 'Jenkins links show their job (Folder › job #build), so identical “Dashboard [Jenkins]” bookmarks are easy to tell apart.', 'bookmarks'],
    ['🛟', 'Automatic backups', 'A dated zip of your data when QuietSignal starts and every morning — only if something changed. Kept next to your data folder; the newest 30 are kept. See 🛟 Backups… in the left menu.', ''],
    ['★', 'Most used first', 'Things you open, connect to or find by searching most often — and most recently — come first everywhere, with a “★ Most used” section in the server trees. A sort or grouping you choose still wins.', 'dashboard'],
    ['🖱', 'Ctrl+Click → new Chrome window', 'Desktop version: a click opens a new tab in your Chrome; Ctrl+Click opens a new Chrome window.', ''],
  ] },
  { v: '1.6', title: 'Jira and SSH tunnels', items: [
    ['◆', 'Jira page', 'Add an issue (PAY-123 or a link): its pull requests and CM- items appear under it.', 'jira'],
    ['⟳', 'SQL Reconnect / Disconnect', 'In the SQL toolbar and on right-click of a connection.', 'sql'],
    ['➜', 'FileZilla arrows', 'Upload/Download are now arrow buttons between the panes.', 'files'],
  ] },
  { v: '1.5', title: 'Desktop icon', items: [
    ['W', 'Taskbar icon', 'QuietSignal has its own icon, so it is easy to find on the taskbar.', ''],
  ] },
];

const TIPS = [
  ['Ctrl+L', 'Lock QuietSignal (after you set a PIN).'],
  ['Ctrl+K', 'Search everything — servers, links, notes, files.'],
  ['Ctrl+J', 'Open the chat and ask in plain English: “show prod servers”, “group putty by env”, “add jira PAY-123”.'],
  ['Ctrl+B', 'Hide or show the left menu to get more room.'],
  ['Copy anything', 'With “Watch clipboard” on, copied hosts, logins, JDBC strings and ssh commands are captured and organised automatically.'],
  ['Double-click', 'A server in the PuTTY/FileZilla/SQL tree connects straight away; right-click shows everything else.'],
  ['Drag', 'Drag servers onto folders in the trees, and files onto folders in Folders.'],
  ['Workspaces', 'Each customer can have its own workspace — data, groups, naming rules and hidden links never mix.'],
  ['Older copies', 'Every save in Folders keeps the previous version — “Older copies” brings it back.'],
];

const WhatsNew = {
  latest: RELEASES[0].v,

  html() {
    const rel = (r, open) => `<details class="wn-rel" ${open ? 'open' : ''}><summary><b>Version ${esc(r.v)}</b> — ${esc(r.title)}</summary>
      ${r.items.map(([icon, t, d, view]) => `<div class="wn-item"><span class="wn-ic">${icon}</span><div><b>${esc(t)}</b><div class="muted wn-d" title="Click for all of it">${esc(d)}</div></div>
        ${view ? `<button class="icon" data-wngo="${view}">Show me</button>` : ''}</div>`).join('')}</details>`;
    return `<div class="wn-tabs"><button data-wntab="new" class="active">✨ What's new</button><button data-wntab="tips">💡 Tips</button></div>
      <div data-wnpane="new">${RELEASES.slice(0, 5).map((r, i) => rel(r, i === 0)).join('')}</div>
      <div data-wnpane="tips" hidden>${TIPS.map(([k, t]) => `<div class="wn-item"><kbd>${esc(k)}</kbd><div>${esc(t)}</div></div>`).join('')}</div>`;
  },

  open(tab = 'new') {
    const d = $('#whatsNewDlg');
    $('#whatsNewBody').innerHTML = this.html();
    this.tab(tab);
    if (!d.open) d.showModal();
  },

  tab(t) {
    $$('#whatsNewBody [data-wntab]').forEach(b => b.classList.toggle('active', b.dataset.wntab === t));
    $$('#whatsNewBody [data-wnpane]').forEach(p => (p.hidden = p.dataset.wnpane !== t));
  },

  close() { $('#whatsNewDlg').close(); },

  // At start-up: only the first time this version runs (remembered on this PC).
  async startup() {
    const r = await api('GET', '/api/tips').catch(() => null);
    if (!r || r.hidden === this.latest) return;
    await api('POST', '/api/tips', { hidden: this.latest }).catch(() => {}); // seen
    this.open();
  },
};

$('#whatsNewBtn').onclick = () => WhatsNew.open();
$('#whatsNewTop').onclick = () => WhatsNew.open();
$('#whatsNewClose').onclick = () => WhatsNew.close();
$('#whatsNewDlg').addEventListener('cancel', e => { e.preventDefault(); WhatsNew.close(); }); // Esc
$('#whatsNewBody').addEventListener('click', e => {
  const t = e.target.closest('[data-wntab]'); if (t) return WhatsNew.tab(t.dataset.wntab);
  const go = e.target.closest('[data-wngo]'); if (go) { WhatsNew.close(); show(go.dataset.wngo); }
});
setTimeout(() => WhatsNew.startup(), 900);
// each description shows two lines; a click shows all of it
document.addEventListener('click', e => { const d = e.target.closest('.wn-d'); if (d) d.classList.toggle('full'); });

