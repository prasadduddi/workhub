'use strict';
// Help: how-to topics with steps, searchable in the Help window (☰ → Help,
// F1) and answered in the chat ("how do I link a thread to Jira?"). Works
// offline: the answers are written here, matched by words in the question.

const HELP_TOPICS = [
  { t: 'Monitor servers (Tomcat, Oracle)', k: 'monitor monitoring up down status health tomcat manager admin port oracle listener database green red alert uptime', v: 'monitor', s: [
    'Connect → Monitor → + Add checks…, tick one or two DEV / TEST servers first, press Add and check.',
    'Tomcat manager / host-manager pages are fetched (a login prompt still counts as up); Tomcat ports and Oracle listeners are checked by connecting. Nothing logs in.',
    'Green = answering, red = not; the strip shows the last checks. You get a pop-up (and a Windows notification) when one goes down or comes back.',
    'PROD, UAT and DR servers are locked out unless you tick “also PROD / UAT”. + Custom… adds any web address or host:port.'] },
  { t: 'Review a pull request', k: 'review code pull request pr merge request mr bitbucket gitlab azure devops ado check diff secrets', v: 'git', s: [
    'Add the repository on the Git page once (+ or Find) — QuietSignal uses that local copy.',
    'Tools → Review a pull request… (or 🔍 Review PR on the Git page), paste the PR / MR link (Bitbucket, GitLab or Azure DevOps), press Review. Azure DevOps pull requests waiting for you open here from the dashboard (👀).',
    'It fetches the pull request with your git login (nothing is posted to Bitbucket or GitLab; your branches and files are not changed) and lists must-fix, should-fix and worth-a-look items with file and line.',
    '🧵 Save as review thread keeps the findings with a checklist; 📋 Copy findings gives text to paste into a comment yourself.'] },
  // ---- Finding things ----
  { t: 'Search for anything', k: 'search find look ctrl k top right box results', v: 'dashboard', s: [
    'Click the search box at the top right (or press Ctrl+K on any page).',
    'Type part of a host, IP, name, user, URL, note or Jira key — typos are fine (“uta” finds UAT).',
    'Results show on the Dashboard, best match first; task threads and Jira issues appear too.',
    'Press ↑/↓ to choose, Enter to connect or open, Shift+Enter for details; Alt+P / Alt+U / Alt+H / Alt+J copy password / user / host / JDBC.'] },
  { t: 'Filter the search (env:prod, type:db…)', k: 'filter filters env type user app port has no is needs db added used date today week stale unsorted narrow prod uat database only', v: 'dashboard', s: [
    'Type filters in the search box, with or without words: env:prod, type:db, type:ssh, user:ops, app:batch, port:1521.',
    'has:password / no:env / has:tunnels / has:commands look for what an entry has or lacks.',
    'is:fail, is:stale (unused 90 days), is:unsorted (new captures), needs:attention (missing details).',
    'db:NAME finds a service name / SID / database; added:today, added:7d, used:week, used:2w, used:never look by date.',
    'Put a minus in front to leave out: -prod, -env:uat.',
    'Click into the search box to see this list and your recent searches.'] },
  { t: 'Save a search in the sidebar', k: 'saved searches save search sidebar star favourite query keep', v: 'dashboard', s: [
    'Type a search, e.g. env:prod app:batch.',
    'Press ☆ next to the search box and give it a name.',
    'It appears under Saved searches in the sidebar with a live count — one click runs it.',
    'Right-click it to rename, change or delete.'] },
  { t: 'See applications × environments', k: 'grid map matrix applications environments overview gaps view layout', v: 'dashboard', s: [
    'On the Dashboard open View ▾ and choose ▤ Grid.',
    'Each row is an application (from naming rules or the host name), each column an environment.',
    'Shaded cells are gaps: no server known for that app in that environment.',
    'Click a server for its details.'] },
  { t: 'Change many entries at once', k: 'bulk many several select tick multiple change env move tag delete retest', v: 'dashboard', s: [
    'On the Dashboard open View ▾ → Layout → ☰ Table.',
    'Tick the rows (or a group’s header box).',
    'Use the bar that appears: Set environment, Move to folder, Add tag, ↻ Re-test, 🔑 Key login or Delete.',
    'Deleting shows Undo for a few seconds.'] },
  { t: 'Fix entries that need attention (⚠)', k: 'attention warning missing password username environment service fix incomplete', v: 'dashboard', s: [
    'Click the ⚠ Need attention tile on the Dashboard (or search needs:attention).',
    'Each entry shows what is missing; click the ⚠ to open Edit and fill it in.',
    'Servers that log in with an SSH key or SSO: tick “Logs in with a key / SSO” in Edit (or ⋯ menu) so they stop being flagged.'] },
  { t: 'Re-test connections', k: 'retest test check status working failed connection all refresh', v: 'dashboard', s: [
    'On the Dashboard press the ↻ Re-test tile — it tries every connection shown (4 at a time) with its saved login.',
    'To test only some, tick them in the Table view and press ↻ Re-test.',
    'Failed ones get a grey ✕; search is:fail to list them.'] },

  // ---- Capturing ----
  { t: 'Capture details from the clipboard', k: 'capture clipboard watch copy paste automatically collect gather hosts passwords', v: 'inbox', s: [
    'Turn on Watch clipboard in the sidebar.',
    'Copy any text with hosts, users, passwords or links (an email, Teams message, wiki page) — QuietSignal files what it recognises.',
    'Click “Saving to …” under the switch to choose the project new captures go to.',
    'Everything captured is listed on the Captured page; copying the same text twice is ignored.'] },
  { t: 'Protect QuietSignal with a master password', k: 'master password protect encrypt data start startup secure copy stolen laptop access recovery code forgot', v: '', s: [
    '⚙ Settings (top right) → 🔐 Master password → type a password (8+ characters) twice and your email → Turn on.',
    'The recovery code is emailed to you (through Outlook) — keep that email; it is the only way in if you forget the password.',
    'From then on QuietSignal asks for the password the first time each new version starts (after an update); your data can\'t be opened without it, even from a copy of the data folder.',
    'Forgot it? On the start screen type the recovery code from the email instead, then choose a new password (a new code is emailed).',
    'Change it or turn it off in the same place (needs the current password). The PIN (🔒 Lock) still locks the open app when you are away.'] },
  { t: 'Team access password', k: 'access password team download first start copy who gave', v: '', s: [
    'A copy of QuietSignal may ask for a team access password the first time it starts on a PC.',
    'Ask the person who gave you QuietSignal for it. It is asked only once per PC.'] },
  { t: 'Change a password on every server', k: 'change update new password rotate expired everywhere all servers user same', v: 'terminal', s: [
    'Right-click a connection of that user (in a tree, or ⋯ on its card) → 🔑 Change … password everywhere. Or ☰ → Change a password everywhere and pick the user.',
    'Type the new password. Every connection that logs in as that user is listed and ticked — untick any that keep the old one.',
    'Change password saves it (the old one stays in history) and, with the box ticked, tests them all.'] },
  { t: 'Install QuietSignal for easy access', k: 'install start menu pin taskbar shortcut desktop startup start with windows where keep location downloads deleted', v: '', s: [
    '⚙ Settings (top right) → This PC → Install (tick Desktop shortcut / Start with Windows first if you want them).',
    'QuietSignal is copied to %LOCALAPPDATA%\\Programs\\QuietSignal, added to the Start menu and restarted from there; the copy you ran (e.g. in Downloads) is deleted. Your data is not moved.',
    'Then type “QuietSignal” in Start — right-click it → Pin to taskbar. The Desktop / Start with Windows switches can be changed any time in the same place.'] },
  { t: 'QuietSignal in the tray (Desktop version)', k: 'tray close window minimise running background quit exit notification area icon clock', v: '', s: [
    'Closing the QuietSignal window (✕) hides it to the tray, next to the clock — it keeps capturing, tunnels stay open, transfers finish.',
    'Click the QuietSignal icon in the tray (or press Ctrl+Alt+W) to open it again.',
    'To stop QuietSignal: right-click the tray icon → Quit QuietSignal, or ☰ → Quit QuietSignal.',
    'Prefer ✕ to quit? ⚙ Settings (top right) → switch off “Close button keeps QuietSignal running”.'] },
  { t: 'Save and search SSH session text', k: 'session log logging history record save terminal output commands what did i run search putty log', v: 'terminal', s: [
    '⚙ Settings (top right) → switch on “Save SSH session text” (Logs… opens them).',
    'Sessions you open from then on are kept per server and day (plain text, in session-logs in your data folder); the terminal says when it is saving.',
    'Search all of them from the same window; click a result to open that day\'s log. Logs older than 180 days are removed.'] },
  { t: 'Back up to OneDrive', k: 'backup onedrive copy cloud restore new laptop lost safe', v: '', s: [
    '⚙ Settings (top right) → 🛟 Backups → Manage… → ☁ Use OneDrive (or Choose folder… for any folder).',
    'Every automatic backup (at start-up and each morning, when something changed) is then copied there too; the newest 30 are kept.',
    'To restore on a new laptop: unzip a backup into an empty folder and choose it with ⚙ Settings (top right) → Data folder → Change…. With a master password it opens with that password; without one only on the same Windows login.'] },
  { t: 'Use threads like Slack', k: 'slack thread reply replies react reaction emoji save later remind reminder unread star switch ctrl+k code block bold italic draft edit', v: 'tasks', s: [
    'Reply: hover a message → 💬, or click “💬 N replies” — the conversation opens on the right (Esc closes).',
    'React: hover → ✅ 👀 👍 or 😀 for more; click a reaction again to remove it.',
    'Format as you type: *bold* _italic_ ~strike~ `code`, ``` around lines for a code block, :tada: for 🎉.',
    'Lists as in Slack: * or - and a space at the start of a line starts bullet points, 1. and a space a numbered list; Shift+Enter adds the next point, Shift+Enter on an empty point ends the list.',
    '↑ in the empty box edits your last message; what you haven\'t sent is kept when you switch threads.',
    '⋯ (or right-click) on a message: pin, 🔖 save for later, ⏰ remind me, copy a link to it.',
    '🔖 Saved above the thread list shows saved messages and reminders; Ctrl+K jumps to any thread; ☆ stars a thread.'] },
  { t: 'Quick note from anywhere', k: 'quick note ctrl+alt+n jot write anywhere', v: 'tasks', s: [
    'Press Ctrl+Alt+N (anywhere in Windows with the Desktop version, or in the QuietSignal window).',
    'Pick the thread (the capture thread is chosen already), type, press Enter.'] },
  { t: 'Watch Outlook for mail (email monitoring)', k: 'email mail outlook monitoring monitor watch senders inbox folder automatically incoming', v: 'inbox', s: [
    'Tools → 📧 Outlook monitoring… (it is at the top of the Captured page, under 📚 Saved).',
    'Switch on “Watch Outlook for mail from these senders”, add senders (bob@client.com, *@vendor.com or part of a name) and, if you like, a project to file into.',
    'Choose the folder (Inbox or e.g. Inbox/Vendors) and how often to check; details in matching mails are captured like copied text.'] },
  { t: 'Add an Outlook email to a thread', k: 'email outlook msg eml drag drop mail message add', v: 'tasks', s: [
    'Drag the email from Outlook onto the thread (or drop a saved .msg / .eml file).',
    'It becomes one message with the subject, sender, recipients, date and text; its attachments are added too.'] },
  { t: 'Record the screen, a window or a meeting', k: 'record recording screen video window capture sound audio microphone mic teams google meet meeting call others voice webm mp4 screencast transcript transcribe text minutes whisper speech', v: 'tasks', s: [
    'Tools → 🔴 Record the screen or a window (or + next to a thread’s message box). Pick 🖥 Entire screen, 🪟 One window or 🎙 Sound only (a Teams meeting).',
    'Tick 🎙 My microphone and/or 🔊 Sound from the computer (what you hear: the others in a call). Press ⏺ Start, then pick the screen or window in the list that opens and press Share.',
    'To record the others in a meeting: if it runs in Chrome or Edge (Google Meet, Teams on the web), pick the meeting’s tab under Chrome Tab and keep “Also share tab audio” on. The Teams app on Windows: pick Entire screen and switch on “Also share system audio”. On a Mac, the Teams app’s sound can’t be shared — join in the browser instead.',
    'If the others’ sound wasn’t shared, QuietSignal says so at once: Try again, or record only your voice. The red bar shows what is recorded: 🎙 you + 🔊 others.',
    '📝 Write a transcript (on by default for Sound only): after ⏹ Stop, the meeting is written down on this PC — who said what, “[01:23] You: …” / “Others: …” — and posted under the recording as a .txt with the same name. The recording is renamed after the topic (Jira keys and the main words; if Ask’s AI answers are switched on, Claude writes the title from the transcript). The first time it asks to download the speech engine and model (about 160 MB) once; on a Mac install it with: brew install whisper-cpp. Use headphones so your microphone doesn’t pick up the others too.',
    'The red bar at the bottom shows the time. ⏹ Stop adds it to the active thread (where screenshots go), named with the Jira key, what was recorded and when; ✕ throws it away.',
    'It plays in the thread; ⬇ downloads it. Up to 300 MB (about half an hour of screen, many hours of sound). Recording a call? Tell the others first.'] },
  { t: 'Compare two files or folders', k: 'compare diff difference files folders side by side merge copy undo redo beyond', v: 'ref', s: [
    'Folders page → ⇆ Compare (or Tools → Compare files or folders…): pick two files or folders — from Folders, anywhere on this PC, or a file on a server (only read).',
    'Or in the Folders list: click one, Ctrl+click the other, then right-click → ⇆ Compare these two (or the button on the right).',
    'Files: the two sides next to each other. Red lines differ (the changed letters darker), grey is where one side has no line, blue lines differ only in spaces or case (when Spaces / Case is on). The strip on the left shows the whole file — click to go there.',
    'Click a line to see it in the box below, left above right. ▲ Prev / ▼ Next (Alt+↑ / Alt+↓) go through the differences; All / Diffs shows every line or only the differences.',
    '➜ in the middle copies a section across; ↶ Undo (Ctrl+Z) and ↷ Redo (Ctrl+Y) take it back or do it again; 💾 Save writes the side you changed.',
    'Folders: red files differ, purple ones are only on one side; double-click a file to compare it.'] },
  { t: 'Find a file attached to a thread', k: 'find search file files attachment attached thread screenshot document log download', v: 'tasks', s: [
    'Type part of its name — or words inside it (text files and Word documents) — in the search at the top.',
    '📎 Files in threads lists them with their thread; click one to open the thread at that message, ⬇ to download it.'] },
  { t: 'SSH keys window / ~/.ssh', k: 'ssh keys key github public .ssh known_hosts config read switched off disabled missing where', v: '', s: [
    'The 🔑 My SSH keys window is switched off in this version, so QuietSignal never reads your ~/.ssh folder.',
    'SSH itself works as usual: QuietSignal\'s terminals, SFTP and tunnels use the password or the key file you set on a connection (Edit → Key file), and remember servers in QuietSignal\'s own data folder — not in ~/.ssh/known_hosts.',
    'To copy your public key for GitHub, open ~/.ssh/id_ed25519.pub (or id_rsa.pub) in a text editor.'] },
  { t: 'Restart QuietSignal', k: 'restart reload relaunch start again stuck frozen slow reset reboot', v: '', s: [
    'File → ↻ Restart QuietSignal (or ☰ → ↻ Restart QuietSignal, or right-click the tray icon → Restart QuietSignal).',
    'What you are typing in Notes is saved first; open SSH, SFTP and SQL tabs reconnect by themselves after the restart.',
    'It asks first when something would be lost: uncommitted SQL changes are rolled back, an unsaved file in Folders is not kept.'] },
  { t: 'Stop or pause clipboard capture', k: 'stop pause capture clipboard watch copy paste interfere interfering windows resume start off', v: '', s: [
    'Click “● Capturing” at the top (beside the search) — it turns into “⏸ Capture off”. Click again to start capturing.',
    'While paused QuietSignal doesn\'t touch the clipboard at all; what you copy meanwhile is not captured later. QuietSignal (tunnels, terminals…) keeps running.',
    'With QuietSignal closed to the tray: right-click its icon → Pause / Resume clipboard capture.'] },
  { t: 'Test a new capture (instead of “Looks right”)', k: 'looks right ok test new capture connect needs attention green dot check', v: 'dashboard', s: [
    'New connections on the Dashboard are marked NEW with a 🔌 Test button.',
    'Test logs in once with the saved details: a green dot means it worked; ⚠ Needs attention (red) means it didn\'t — click it to fix the user, password or host.',
    'Web links have ✓ OK instead: it just stops marking them new.'] },
  { t: 'Add connections by copying (Assistant)', k: 'capture copy paste screenshot ocr picture jdbc add connection ask confirm yes detect assistant', v: '', s: [
    'Open the 💬 Assistant (Ctrl+J, or 💬 next to QuietSignal at the top left).',
    'While it is open, copy server details anywhere: it says “I found an SSH server … Add it?” (or a database, FTP server, link) — Yes creates the connection and says ✅ Connection created.',
    'Or paste into its message box — text, a JDBC URL or a screenshot — and press Send; the text in a picture is read with the OCR built into Windows. (Start with ssh / ftp / sql to open it instead.) clear empties the conversation.',
    'While the Assistant is open nothing you copy is saved without asking; close it and capture works as before.'] },
  { t: 'Where are my UAT or PROD servers?', k: 'uat prod production missing hidden not shown where server database tree search env others', v: 'dashboard', s: [
    'They are hidden by default so you don\'t open one by accident: the switch at the top says Others (everything except UAT and PROD).',
    'Pick UAT or PROD at the top to see them — the number on each button is how many are hidden; All shows every environment.',
    'In search, a note says how many UAT / PROD servers match, with Show UAT / Show PROD.'] },
  { t: 'Make the text bigger', k: 'text font size bigger larger small screen zoom readable scale', v: '', s: [
    '⚙ Settings (top right) → Appearance → Text size: Small, Normal, Large or Larger.',
    'Terminal, editor and SQL have their own A− / A+ (or Ctrl + mouse wheel over them).'] },
  { t: 'Several FTP / SFTP servers at once', k: 'ftp sftp tabs several servers files two connections second', v: 'files', s: [
    'On the Files page each server you open gets its own tab above the server side; opening one that is already open switches to its tab.',
    'Each tab keeps its folder; ✕ on a tab (or ⏏ Disconnect) closes that connection.'] },
  { t: 'My SSH keys (copy for GitHub)', k: 'ssh key keys public github id_rsa id_ed25519 .ssh config missing where create new generate keygen email', v: '', s: [
    'The 🔑 SSH keys window is off by default, so QuietSignal never looks in ~/.ssh.',
    'To use it: ⚙ Settings (top right) → Security → tick “Show my SSH keys”; then Tools → 🔑 My SSH keys (or 🔑 Keys above the SSH servers).',
    'No key yet? Type your email (the one on GitHub) and press ＋ Create key: QuietSignal makes a new ed25519 key in the .ssh folder in your user folder (like ssh-keygen -t ed25519 -C "email", without a passphrase), copies the public half, and you paste it into GitHub → New SSH key. An existing key is never overwritten: if you already have id_ed25519, the new one is id_ed25519_github and the window shows the two lines to add to .ssh\\config.'] },
  { t: 'Colour a connection in the tree', k: 'colour color background highlight tree server row picker mark', v: 'terminal', s: [
    'Right-click the server or database in the SSH, SQL or FTP tree → 🎨 Background colour… and pick a colour.',
    'Right-click → Remove the colour takes it off again.'] },
  { t: 'Naming rules', k: 'naming rules names label host rename bat app', v: '', s: [
    '⚙ Settings (top right) → Connections → Naming rules → Edit… (also View → 🏷 Naming rules…).',
    'Each line: what the host name contains = the name to show, e.g. -BAT- = Batch.'] },
  { t: 'Show only UAT or only PROD', k: 'uat prod production environment switch filter only hide show env all others', v: '', s: [
    'Use the Others · UAT · PROD · All switch beside the search at the top. It applies on every page: lists, server trees, search.',
    'Others (the default) hides UAT and PROD; UAT or PROD shows only that environment (UAT also covers UAT1, UAT2…); All shows everything.',
    'The choice is remembered when QuietSignal restarts.'] },
  { t: 'Copy or resize a picture in a message', k: 'copy picture image screenshot resize size smaller bigger message thread paste outlook word teams', v: 'tasks', s: [
    'Resize: point at the picture\'s bottom-right corner and drag; the size is kept with the message. Right-click → Original size undoes it.',
    'Right-click a picture → 🖼 Copy image. Right-click a message (or ⋯) → 📋 Copy: its text and pictures together — paste into Outlook, Word or Teams.'] },
  { t: 'Attach a script, snippet or file to a thread', k: 'attach file snippet script code copy paste plus + attachment sql shell log view edit download', v: 'tasks', s: [
    'Copy the script (or query, log, config).',
    'In the thread, press + next to the message box → 📋 Attach copied text as a file… — the text is already in, the name is guessed (change it if you like), add a note if you want, then Attach to the thread (Ctrl+Enter).',
    'It shows as a file card: View opens it (edit and Save changes there), Copy copies its text, ⬇ downloads it.',
    '✎ New snippet file… starts empty; 📎 Attach files from this PC… attaches files from disk.'] },
  { t: 'Forward a message to Teams / add messages from Teams', k: 'teams microsoft chat forward send share import add from teams graph', v: 'tasks', s: [
    'Right-click a message (or ⋯) → 💬 Forward to Teams… and enter an email (several, comma-separated, make a group chat).',
    'Without setup Teams opens on that chat with the text typed in — paste pictures with Ctrl+V, then Send.',
    'To bring messages in: select them in Teams, Ctrl+C, then the thread ⋯ → 📥 Add from Teams….',
    'Full connection: ⚙ Settings → Teams — enter the Tenant ID and Client ID IT gives you, then Sign in. Forward then sends directly (pictures too) and Add from Teams lets you pick a chat and tick its messages.'] },
  { t: 'Ask: Confluence, Jira, Azure DevOps and your threads', k: 'ask confluence jira azure devops search question rovo wiki pages issues ai answer sign in browser token', v: 'ask', s: [
    'Open 🔎 Ask in the left menu and type a question in plain words (e.g. how do we restart the batch server?) — Enter.',
    'Confluence pages and Jira issues that match are listed together, best first, with the matching sentences in yellow; click one to open it, or 🧵 post its link in a thread.',
    'Set up Confluence in ⚙ Settings → Ask: “Same as my Jira login” on Atlassian Cloud, a token for Server / Data Center, or 🔑 Sign in with browser in QuietSignal-Desktop (SSO / MFA — the window hides when you are in).',
    'Optional ✨ AI answers (off by default): add your Anthropic API key and switch them on — the best matches are then sent to Anthropic and you get a short answer with numbered links to its sources. Check your company allows this first.'] },
  { t: 'PROD activity log', k: 'prod activity log audit history change review commands sql commit export csv', v: '', s: [
    'Tools → 🛡 PROD activity log lists what was done on PROD servers through QuietSignal: terminals opened, lines typed or pasted, SQL that changes data, commits and rollbacks, captures, commands run on several servers.',
    'Search by server, command or date (2026-11-27); ⬇ Export CSV saves what’s shown (opens in Excel). Kept for a year, on this PC only.',
    'A line typed after a password prompt isn’t kept, and passwords in SQL are hidden. Typed lines are kept as typed — after arrow keys or Tab, what ran may differ.'] },
  { t: 'Run a command on several servers', k: 'run command several servers many multiple all batch parallel df disk', v: '', s: [
    'In SSH, tick the servers (or select a folder’s servers) → ▶ Run command… in the bar at the top.',
    'Type the command and press Enter: it runs on each server at the same time; each output shows in its own box (red: failed or a non-zero exit). 📋 Copy all copies every output.',
    'PROD servers are asked about first, and the run goes to the PROD activity log. A command stops after 60 seconds.'] },
  { t: 'Certificate expiry (Monitor)', k: 'certificate cert ssl tls expiry expires expired https renew', v: '', s: [
    'Every HTTPS check in Monitor (and checks on ports like 443, 8443, 636, 2484) shows 🔒 and the days its certificate has left: amber under 30 days, red under 14 or expired.',
    'You get a notification 30, 14 and 3 days before, and when it has expired. Point at 🔒 to see who issued it and the date.'] },
  { t: 'Presentation mode (showing QuietSignal on a screen)', k: 'presentation present demo screen share blur hide passwords prod meeting teams share', v: '', s: [
    'View → 🎬 Presentation mode: passwords stay hidden (👁 and Show passwords are blocked), PROD servers are hidden, clipboard capture pauses and nothing pops up, text is a step bigger.',
    'View → Blur host names and addresses while presenting (on by default) blurs them in trees, cards, lists and tables. Text inside a terminal or a SQL result isn’t blurred — keep those closed while sharing.',
    'Click 🎬 Presenting at the top (or the menu again) to stop: everything goes back as it was.'] },
  { t: 'Ask: search your own threads and notes', k: 'ask my threads notes own search quietsignal workhub history what did we do', v: '', s: [
    'On the Ask page, tick 🧵 My threads & notes: every message in your threads and your notes is searched (on this PC), next to Confluence and Jira — or on its own.',
    'Click a result to open the thread or note. With ✨ AI answers on, the best matches (yours too) are sent to the AI to write the answer.'] },
  { t: 'Recycle bin (deleted threads, connections, notes)', k: 'recycle bin trash deleted restore undo undelete 30 days', v: '', s: [
    'Deleted threads, connections and notes go to File → 🗑 Recycle bin for 30 days.',
    '↩ Restore puts one back (a thread with its files and pictures); Delete forever / Empty the bin remove them now.'] },
  { t: 'Messages (🔔 at the top)', k: 'message messages history missed toast bottom bell notification list disappeared', v: '', s: [
    'Messages at the bottom stay while the mouse is on them. Click one — or the 🔔 at the top — to see all recent messages and notifications (the red number: new ones you haven’t seen).',
    'Click a message to open what it’s about: the monitor check, the Jira issue, the thread message — or its Undo / Open.',
    'Clear empties the list. Messages from before QuietSignal restarted are kept as text.'] },
  { t: 'Notifications', k: 'notification notify alert monitor down jira status reminder windows pop-up toast', v: '', s: [
    'QuietSignal tells you when a monitor goes down or comes back, a Jira issue you track changes status, or a thread reminder is due — a notice with Open, and on Desktop a Windows notification.',
    '⚙ Settings → General → 🔔 Notifications switches each kind off. The browser version can also show browser notifications (Allow, once).'] },
  { t: 'Copy a support report', k: 'support report help problem error diagnostics send copy', v: '', s: [
    'Help → 📋 Copy a support report… shows the version, what’s switched on and the last errors of each feature, with passwords, tokens, addresses, host names, IPs and emails replaced by <…>.',
    'Check it, press 📋 Copy and paste it where you ask for help.'] },
  { t: 'Workspaces (a demo workspace, separate data)', k: 'workspace workspaces demo test present new open switch close separate data sample client', v: '', s: [
    'File → New workspace…: give it a name (e.g. Demo); tick “Fill it with sample data” for a ready-made demo; choose “Open in this window” or “Open in a new window”.',
    'Each workspace has its own data, key and settings — nothing is shared. A new workspace doesn’t import this PC’s browser bookmarks.',
    'File → Switch workspace ▸ lists them (● = this one); File → Open workspace… also opens a workspace’s data folder from elsewhere.',
    'QuietSignal reopens the last workspace you used. File → Close workspace stops it (its data stays) and Default takes over.',
    'A workspace with sample data has pretend servers that run inside QuietSignal (on this PC only, made-up data) while it is open: Payments app 1 / 2 / PROD and the Batch server (SSH), the Partner file drop (SFTP), Legacy reports (FTP), the Payments DB (PostgreSQL — also through the jump server, and a read-only PROD login), Jira, Confluence, a payments API (API page, Monitor) and a mailbox for ⚙ Settings → Email.',
    'Passwords are in each connection. Try ls, cd, tail -f, grep, systemctl status pay-api or ./bin/restart.sh in a terminal; any SQL on the payments tables (merchants, payments, refunds, settlements, batch_runs).',
    'Only the workspace whose window you are using captures what you copy.'] },
  { t: 'Capture network traffic on a server (like Wireshark)', k: 'capture traffic tcpdump wireshark packets pcap network sniff port filter', v: 'terminal', s: [
    'Right-click a server in the SSH tree (or ⋯ on its card) → 📡 Capture traffic….',
    'Optional: a filter in tcpdump words — port 1521 · host 10.0.0.31 · port 8443 and host 10.0.0.15 — then ▶ Start.',
    'tcpdump needs root: “use sudo” runs it with sudo (the server’s saved password is used if it asks). QuietSignal’s own SSH packets are left out unless you untick it.',
    'Packets come in live; type in “Show only rows with…” to narrow the list; click one to see its bytes. ■ Stop, then ⬇ Save .pcap to open it in Wireshark.'] },
  { t: 'Pin the left menu', k: 'pin lock sidebar left menu keep open stop shrinking collapse', v: '', s: [
    'Click 📌 next to « at the top of the left menu: it stays as it is (full or icons only).',
    'While pinned, the SSH, FTP, SQL and Tasks pages don\'t shrink it, and double-click, Ctrl+B and « don\'t change it. Click 📌 again to unpin.'] },
  { t: 'Keep a local copy of Confluence (for Ask)', k: 'confluence local copy index offline spaces download sync every hour delete rebuild', v: 'ask', s: [
    '⚙ Settings → Ask → Keep a local copy → Choose spaces… → tick the spaces → Save and download.',
    'Ask then searches those pages on your laptop: instantly, offline too, word endings matched. Pages from other spaces still come from the live search when Confluence can be reached.',
    'Changed and new pages are fetched every hour (Fetch changed pages: 15 minutes to once a day); every page is checked once a day, so deleted or moved pages drop out. ↻ Sync now / Rebuild do it at once.',
    'Delete the copy removes the downloaded pages from this laptop. The copy is encrypted and left out of backups.'] },
  { t: 'Sub-threads (a thread under another)', k: 'sub thread child parent tree nest drag drop under move top level search', v: 'tasks', s: [
    'In the thread list, drag a thread onto another: it moves under it (indented). ▾ / ▸ folds the sub-threads.',
    'Drop it on a section heading (Threads, Starred, Done) to make it a top-level thread again — or right-click → ↳ Move thread… (pick the thread to put it under) / ↰ Move to the top level.',
    'Searching inside a thread (🔍) also searches all its sub-threads: their matches are listed under the header; click one to open it.'] },
  { t: 'Open one thread or one connection in its own window', k: 'new window pop out popout single thread connection own window dock', v: 'tasks', s: [
    'A thread: ⧉ Only this thread in its header (⧉ New window opens the Tasks page with the thread list).',
    'A connection: right-click it in the SSH, SQL or FTP tree (or ⋯ on its card) → ⧉ Open in its own window.',
    '⇲ Dock back (or closing the window) puts it back into QuietSignal.'] },
  { t: 'Search inside a thread', k: 'search find inside thread message word ctrl+f highlight yellow only matches next previous', v: 'tasks', s: [
    'Open the thread and type in 🔍 Search this thread in its header (or press Ctrl+F on the Tasks page).',
    'Matching words are marked in yellow; ▲ ▼ (or Enter / Shift+Enter) move between the messages — a match in a reply opens its panel.',
    'Tick “only matches” to hide the other messages; Esc clears the search.'] },
  { t: 'Edit a message in a thread', k: 'edit change correct fix message post typo update rewrite', v: 'tasks', s: [
    'Point at the message: ✎ Edit is the first button on the bar that appears (or ⋯ → ✎ Edit message). It is on every kind of message:',
    'your messages and emails are edited in place; a clipboard capture shows its real text (passwords too) and stays a capture, masked when shown; a server card opens the connection.',
    'Change the text, then Save (Enter) or Cancel (Esc). Edited messages show (edited).',
    'Quick way for your last message: press ↑ in the empty message box.'] },
  { t: 'Add a Word document to a thread', k: 'word docx document import contents paste into thread add format formatting keep markdown md', v: 'tasks', s: [
    'Open the thread and drop the .docx (or a Markdown .md file) on it, or ⋯ (top right) → 📄 Add a Word or Markdown (.md) file to this thread….',
    'Its contents become one message with the formatting kept: headings, bold / italic / underline, highlights, numbered and bullet lists (nested), links, tables (merged cells too), code and pictures. Long documents show their start — “Show the whole document” opens them out.',
    'Colours and fonts are not copied (messages use QuietSignal’s own look); equations and embedded files show as [equation] / [embedded …] — the attached .docx has them.',
    'The document itself is attached to the message too. Older .doc files: save them as .docx in Word first.',
    'To make a new thread from a document instead, use ⤓ Import Word… above the thread list.'] },
  { t: 'Which thread gets my captures', k: 'thread capture default general where clipboard copied goes capture here', v: 'tasks', s: [
    'Copied text that Watch clipboard captures goes to the General thread (marked default on the Tasks page).',
    'To send captures to another thread, open it and press 📥 Capture here; press it again to go back to General.',
    'The sidebar under Watch clipboard shows the current thread; ✕ there stops adding captures to any thread.',
    'Text with no server, URL or login in it is only captured when “Capture everything” is on.'] },
  { t: 'Disconnect from a server', k: 'disconnect close end logout session stop ssh ftp sftp sql all', v: 'terminal', s: [
    'Right-click the connected server (green ● in the tree) → ⏏ Disconnect SSH, ⏏ Disconnect FTP or ⏏ Disconnect (databases).',
    'Or: ✕ on an SSH tab / ⏏ Disconnect all on the SSH tab bar; ⏏ Disconnect next to the server name on the FTP page; ⏏ Disconnect in the SQL window.',
    '☰ → Disconnect all closes every SSH, FTP and database session at once.'] },
  { t: 'Use the server tree with the keyboard', k: 'keyboard keys arrow tree navigate move enter connect fold open', v: 'terminal', s: [
    'Click in the SSH, FTP or SQL tree (or Tab to it).',
    '↑ ↓ move, Home / End jump to the top / bottom.',
    '→ opens a folder or server (again steps into it); ← folds it, or steps out to its folder.',
    'Enter connects to the selected login (or opens / folds a folder).'] },
  { t: 'Reconnect to a recent server', k: 'reconnect recent last used servers terminal empty chips', v: 'terminal', s: [
    'With no session open, the SSH page lists your last used servers under Reconnect — click one to connect.'] },
  { t: 'Several users on one server', k: 'several multiple users logins accounts same server host paste list table each user password', v: 'terminal', s: [
    'Copy or paste the server with its logins in any of these shapes:',
    'one per line: ssh deploy@srv-07 pass Dep#1 (pass with or without “:”);',
    'a server line, then lines like user: deploy password: Dep#1, or deploy / Dep#1;',
    'or a table with Host / User / Password columns (the Host column can be left out under a server line).',
    'Each user becomes its own connection named host-user (e.g. srv-07-deploy). In the SSH and FTP trees they sit under one server row (👤 and the number of users): double-click a user to connect as them, right-click the server to add another login.'] },
  { t: 'Sort new captures (📥)', k: 'unsorted inbox new captures sort suggested folder move', v: 'dashboard', s: [
    'New captures show 📥 with a suggested folder (where similar servers live).',
    'Press ✓ Move there, or Keep where it is, or Edit…',
    'The 📥 New to sort tile lists them all, with “Move all to their suggested folders”.'] },
  { t: 'Hide or show passwords', k: 'password passwords show hide mask eye reveal copy', v: 'dashboard', s: [
    'Passwords are shown as dots everywhere, including inside captured text.',
    'Click 👁 next to one to reveal it, or View ▾ → Passwords → Show passwords for all.',
    'Clicking a password (or Alt+P in the search) copies the real one.'] },

  // ---- Connecting ----
  { t: 'Connect with SSH', k: 'ssh putty terminal connect login server shell open', v: 'terminal', s: [
    'Open SSH in the sidebar and double-click a server in the tree (or search for it and press Enter).',
    'Or type user@host[:port] in Quick connect at the top.',
    'Right-click a server for more: tunnels, copy, Open in PuTTY ↗ (the real one), add to a task thread.'] },
  { t: 'Run commands automatically after login (macros)', k: 'macro macros commands automatically after login run sudo cd startup', v: 'terminal', s: [
    'Edit the server (right-click → Edit…).',
    'Type the commands in “Commands to run after connecting”, one per line (lines starting with # are skipped).',
    'Tick Run macros and Save. They are typed in one by one each time the session connects.'] },
  { t: 'Set up SSH tunnels (for databases)', k: 'tunnel tunnels port forward localhost jump database 1521 pageant', v: 'terminal', s: [
    'Edit the jump server and fill Tunnels like PuTTY: 1522:dbhost:1521 (several separated by commas).',
    'Tick Use tunnels; tick “Start when QuietSignal starts” to keep them open all the time.',
    'Databases saved as localhost:1522 start the tunnel by themselves when you connect.',
    'Right-click the jump server to start, stop or switch tunnels off.'] },
  { t: 'Transfer files (FTP / SFTP)', k: 'ftp sftp files transfer upload download filezilla copy', v: 'files', s: [
    'Open FTP in the sidebar and double-click a server in the tree.',
    'Your PC is on the left, the server on the right: double-click a file to copy it across, or drag it.',
    'New folder is at the top; Rename and Delete are under ⋯ (once connected).'] },
  { t: 'Query a database (Oracle / PostgreSQL)', k: 'sql query database oracle postgres postgresql jdbc tables select run', v: 'sql', s: [
    'Open SQL in the sidebar and double-click the database (or ▸ to connect and see its tables).',
    'Type SQL and press Ctrl+Enter (or ▶ Run); F5 runs everything as a script.',
    'Auto-commit is off: Commit or Rollback when you change data.',
    'A database needs Type oracle/postgres and the service name / database in Edit; the port alone usually fills the type.'] },
  { t: 'Open in the real PuTTY, FileZilla, SQL Developer or DBeaver', k: 'open in putty terminal mac ssh filezilla dbeaver sql developer external program real', v: 'dashboard', s: [
    'Right-click a server (tree or search result) → Open in PuTTY / FileZilla / SQL Developer / DBeaver ↗, or use the buttons in Edit.',
    'If a program isn’t found, ⚙ Settings (top right) → Programs for “Open in” lets you point to it.',
    'On a Mac there is no PuTTY: Open in Terminal ↗ connects in the Mac’s Terminal with ssh. The password is copied — paste it (⌘V) when asked. FileZilla, DBeaver and SQL Developer are found in Applications.'] },

  // ---- Tasks ----
  { t: 'Start a task thread', k: 'task tasks thread threads new start create work item ticket change notes', v: 'tasks', s: [
    'Open Tasks in the sidebar and press + New thread (a Jira key in the name links it).',
    'Write a note and press Enter; Shift+Enter for a new line.',
    'Paste screenshots (Win+Shift+S then Ctrl+V) or drop files into the box.',
    'Set the status (To do, In progress, Blocked, Done) at the top.'] },
  { t: 'Capture into a task thread', k: 'capture here thread task active clipboard collect into', v: 'tasks', s: [
    'Open the thread and press 📥 Capture here.',
    'Everything Watch clipboard catches is now also posted to the thread (passwords hidden).',
    'The sidebar shows which thread; ✕ there stops it.',
    'From anywhere: right-click a server or a capture → 🧵 Add to task thread…'] },
  { t: 'Reply to a post or pin it', k: 'reply replies pin pinned thread post top', v: 'tasks', s: [
    'Hover a post and press 💬 to reply; replies sit under the post.',
    '⋯ → 📌 Pin to the top keeps it in the Pinned bar at the top of the thread; click a pin to jump to it.'] },
  { t: 'Link a thread to Jira', k: 'link jira key thread task cm issue', v: 'tasks', s: [
    'In the thread press ◆ Link Jira… and type the key (e.g. PAY-123) or paste the issue link.',
    'The issue’s status shows beside it, and it is tracked on the Jira page.',
    'On the Jira page, 🧵 Thread / Start thread opens or creates the linked thread; CM reminders offer it too.'] },
  { t: 'Import Word documents as tasks', k: 'import word docx document documents tasks thread convert', v: 'tasks', s: [
    'Open Tasks and press ⤓ Import Word… (or drop .docx files on the thread list).',
    'Each document becomes a thread, one post per heading, keeping lists, links, tables and pictures.',
    'Old .doc files: open in Word and Save As .docx first.'] },
  { t: 'Draw a sketch (threads and notes)', k: 'sketch draw drawing scribble pen handwriting diagram whiteboard picture arrow box marker', v: 'tasks', s: [
    'In a thread: + beside the message box → ✏️ Draw a sketch…. Draw, then Post to the thread — it is posted as a picture.',
    'In Notes: open a note and press ✏️ Sketch (bottom bar). The drawing is kept with the note, in a strip under it; click it to change it, ✕ to remove it.',
    'Tools: ✏️ pen (P), 🖍 marker (M, see-through), ➝ arrow (A), ▭ box (B), 🧽 eraser (E); five colours, three sizes; ↶ Ctrl+Z / ↷ Ctrl+Y. The paper is white in dark mode too.'] },
  { t: 'Azure DevOps work items', k: 'azure devops ado boards work item workitem ticket bug task story tfs vsts state assign comment sign in company account entra', v: 'ado', s: [
    'Left menu → Tickets → 🔷 Azure DevOps tab. First ⚙ Settings…: your organization address (https://dev.azure.com/yourcompany) and project, then 🔑 Sign in with your company account — a code is copied and Microsoft’s page opens; paste the code and sign in as usual.',
    'IT sets this up once: an app in Entra ID (a public client) with the Azure DevOps → user_impersonation permission; put its Application (client) ID in the settings. No app? Choose Azure CLI (run az login once) or a personal access token (Work Items: Read & write).',
    '👤 Add my work items brings your open ones; type a number or paste a link to add any other. Click one for its description, parent, children, pull requests and comments.',
    'Managing: the state list, 🙋 Assign to me, Post comment, + Child and + New change Azure DevOps when you press them — nothing changes by itself. ⋯ → Stop tracking only removes it from QuietSignal. Jira issues can be managed the same way (status, assign, comments).',
    'Also read from Azure DevOps (with a project set): 👀 pull requests waiting for your review on the dashboard, 🔷 the latest run of each pipeline on the Monitor page, and work items on the Ask page (tick 🔷 Azure DevOps). A personal access token needs Code: Read and Build: Read for these.',
    '⑂ Branch (Jira and Azure DevOps): copy a branch name made from the key and title, or create it in one of the repositories on the Git page — from the remote’s main branch; your files and the branch you are on are not changed.',
    'Monitor → a failed pipeline: the failed steps and the end of the log; 📌 Post to a thread. 🔔 says when a pipeline starts failing or passes again, and when a new pull request waits for your review.',
    '📅 Change window… (Jira) or ⋯ → Change window (Azure DevOps) adds a calendar event with the ticket’s name and link and a 30-minute reminder.'] },
  { t: 'Stand-up notes', k: 'standup stand-up daily scrum yesterday today blocked notes teams copy summary', v: 'tasks', s: [
    'Tasks → 📝 next to 🔖 Saved, or Tools → 📝 Stand-up notes….',
    'Since <last working day>: what you wrote in your threads (not captures), and the tickets that moved. Today: threads In progress. Blocked: threads set to Blocked.',
    'Edit the text, then 📋 Copy and paste it into Teams. It is made on this PC — nothing is sent.'] },
  { t: 'Send API requests', k: 'api request rest http get post put json send postman bruno curl headers auth body', v: 'api', s: [
    'Left menu → API. Pick the method, type the address and press Send (Ctrl+Enter); the answer shows below with its status, time and headers — 🔍 Find in answer, Copy, 📌 To thread.',
    'Headers, Auth (basic, bearer token, API key) and Body (JSON, form, text) are the tabs under the address. 💾 Save keeps the request on the left (in folders); History lists what you sent.',
    '⬇ Import brings in Postman or Bruno collections and environments (files or a whole folder).'] },
  { t: 'API environments and {{variables}}', k: 'api environment environments variable variables baseurl token uat prod dev switch', v: 'api', s: [
    'Write {{baseUrl}} (or any {{name}}) in the address, headers or body; the environment chosen at the top right fills it in when you press Send.',
    '⚙ Environments… adds one per place (DEV, UAT, PROD) with its values; switch between them in the list next to it.',
    'A missing variable is named before anything is sent.'] },
  { t: 'Notes', k: 'notes note write text editor find replace wrap language files open extract info sketch', v: 'notes', s: [
    'Left menu → Notes → + New note. Notes are saved as you type; 📝 Notes lists them newest first (Find a note searches the text), 📄 Files opens text files on this PC.',
    'The bar under the editor: Ctrl+F find, Ctrl+H replace, Ctrl+G go to a line; Wrap; the language for colours (JSON, XML, SQL, YAML…); text size A– / A+.',
    'Extract info pulls hosts, URLs and logins out of the note into connections; ✏️ Sketch adds a drawing to it.'] },
  { t: 'Rename a connection', k: 'rename name connection server tree label f2 ssh ftp sftp database', v: 'terminal', s: [
    'Right-click a connection in the SSH, Files or Database tree → ✏️ Rename… — or select it and press F2. Type the new name in the row; Enter keeps it, Esc goes back.',
    'Only the Name changes (host, user, password and folder stay). The tree shows the Name in full, with user@host under it.'] },
  { t: 'The jump server (two passwords on the way in)', k: 'jump server proxyjump ssh -J bastion two passwords database 1522 gitbash tunnel gateway', v: 'terminal', s: [
    '⚙ Settings → Connections → Jump server → Set up…: ① the host / IP the first password is asked for, its user and password; ② only if a second password is asked — a second server: its host / IP, user and password; the same server asking a second time: just the password in ②. Passwords are saved encrypted and never shown again.',
    '🔌 Test logs in with what is typed. “Connect when QuietSignal starts” connects it at start and again by itself when it drops (a notice says when it was lost and when it is back).',
    'Once set up, every SSH server and every database is reached through it — your database can simply be saved as itself (e.g. its IP and port 1521); no ssh -L needed. This PC (localhost) and the jump server itself are connected to directly.',
    'The 🪜 button at the top: ⏳ while connecting (which step), ✓ connected, ✕ failed (hover for why). Click it to connect, disconnect, or open the settings.',
  ] },
  { t: 'Set up Jira and Confluence (and test them)', k: 'jira confluence settings setup test sign in token address sso ask', v: 'jira', s: [
    'Tickets → ◆ Jira → ⚙ Settings… (or ⚙ Settings → Ask → Jira & Confluence settings…) opens one window for both.',
    '① Jira: its address, how you sign in and the token; 🔌 Test Jira says “✓ Connected as …” or what is wrong (e.g. a sign-in page in the way, a wrong address, 401).',
    '② Confluence (for 🔎 Ask): first try “Same sign-in as Jira” with 🔌 Test Confluence. That is right for Atlassian Cloud (Confluence at your site + /wiki). If it fails — usual on Jira Server / Data Center — press “Use different settings for Confluence” and give its own address (e.g. https://confluence.example.com) and token, then test again.',
    'Both are tried with what is typed in the window (blank token: the saved one) and only saved with Save. A pasted page link is cut back to the site’s address.',
  ] },
  { t: 'SQL: names as you type, Format, sort and filter', k: 'sql autocomplete columns tables format beautify sort filter grid toad ctrl space', v: 'sql', s: [
    'Ctrl+Space offers table and view names (and the columns of the tables in your FROM / JOIN). After “alias.” or “table.” the columns of that table are offered by themselves. ↑ ↓ choose, Enter or Tab put it in, Esc closes.',
    '✨ Format (or Ctrl+Shift+F, as in TOAD) lays out the SQL — or the selected part: keywords in capitals, one clause per line, AND / OR and select columns indented.',
    'Results: click a heading to sort (▲, ▼, then as it came — numbers as numbers); type in “Filter rows…” to keep the rows that contain it. Copy / Export CSV still take all rows.',
  ] },
  { t: 'Edit a file on the server', k: 'edit remote file config properties save server text', v: 'files', s: [
    'Files, connected: select one text file → ⋯ → ✎ Edit in QuietSignal. Change it, then 💾 Save to the server (or Ctrl+S).',
    'The old file is kept next to it as <name>.bak. On PROD it asks first. Text files up to 2 MB; download bigger ones.',
  ] },
  { t: 'Copy files between two servers', k: 'copy between servers uat prod transfer drag tab', v: 'files', s: [
    'Connect to both servers in Files (each gets a tab). Open the folder to copy into on the second one.',
    'Go to the first, select files or folders, and drag them onto the second server’s tab — or ⋯ → ⇄ Copy to another server. They go through this PC. PROD asks first.',
  ] },
  { t: 'Start in a folder (FTP / SFTP / SSH)', k: 'start folder default remote directory ftp sftp home initial path', v: 'files', s: [
    'Edit connection → Start in folder: e.g. /data/inbound. Files (FTP and SFTP), the SSH terminal and ↗ Open in FileZilla start there.',
    'Empty: QuietSignal starts in the folder you used last time on that connection, else the server’s home. A folder that isn’t there (any more) is skipped the same way.',
    'Sites imported from FileZilla bring their “Default remote directory” into this field.',
  ] },
  { t: 'A notice when a command finishes', k: 'notify done finished long command deploy bell notification', v: 'terminal', s: [
    'Press 🔔 above the terminal (the tab shows 🔔). Run a long command and go do something else.',
    'When a command that ran 5 seconds or more finishes — the output stops and the prompt is back — a notice says “Finished on …” with the command and how long it took (a Windows notification in the Desktop version). Clicking it brings you to that terminal.',
    '🔔 again switches it off for that terminal.',
  ] },
  { t: 'Reopen a closed terminal', k: 'reopen closed terminal undo ctrl shift t', v: 'terminal', s: [
    'Ctrl+Shift+T reopens the last SSH terminal you closed; it starts in the folder it was in. 🗂 → ↺ Recently closed lists the last ten.',
  ] },
  { t: 'Repeat a command (watch)', k: 'repeat watch every seconds refresh monitor command changed', v: 'terminal', s: [
    'With an SSH terminal open, press 🔁: type the command (e.g. ls -l /opt/batch/in | wc -l), choose how often, ▶ Start.',
    'It runs on that server by itself (not in your terminal). Lines that are new since the run before are marked yellow. ⏹ Stop or ✕ ends it. On PROD it asks once.',
  ] },
  { t: 'Find files on the server', k: 'find files name recent changed modified server files page', v: 'files', s: [
    'Files page, connected to a server: 🔎 Find. Type part of a name, and / or choose “changed in the last hour / 24 h / 7 days”.',
    'It looks under the folder you are in (find, read-only; at most 300). 📂 Show opens a file’s folder with it selected. Needs SSH (SFTP), not plain FTP. PROD asks first.',
  ] },
  { t: 'Links between threads', k: 'link thread mention # hash related', v: 'tasks', s: [
    'In a message, type # and part of another thread’s name (e.g. #refund): the threads that match are offered; pick one to put a link.',
    'Clicking the link opens that thread. The thread linked to shows “🔗 Mentioned in …” at the top.',
    '# followed by a number (#4103) or AB#12 is left alone — those are Azure DevOps items.',
  ] },
  { t: 'Checklists in threads', k: 'checklist tick box todo [ ] ☐ ☑ done', v: 'tasks', s: [
    'Write a list whose items start with ☐ or [ ] (type “- [ ] ” in the message box). Each one becomes a box: click it to tick, click again to untick.',
    '“☑ 2 of 7 done” shows above the list. The thread templates (+ New thread ▾) start with such a checklist.',
  ] },
  { t: 'Terminal: post output, marker, command history', k: 'post output thread marker history commands again pin', v: 'terminal', s: [
    '📌 posts the selected output (or what is on screen if nothing is selected) to a thread you pick. Passwords in it are hidden there.',
    '📍 adds a line with the time to your view of the terminal — nothing is sent to the server.',
    '🕘 lists the commands you typed (⚙ Settings → Connections → Keep my command history; off unless switched on): find one, ▶ types it into the open terminal (PROD asks), 📋 copies. Never what is typed at a password prompt, nor a line with a password in it. 🗑 Clear all empties it.',
  ] },
  { t: 'Server facts', k: 'server facts os uptime disk memory cpu', v: 'terminal', s: [
    '⚙ Settings → Connections → Server facts on connect (off unless switched on): after you log in, one read-only command reads the OS, release, uptime, CPUs, disk / and memory.',
    'They show in the server’s details (🔍 Details → Health), with when they were read. Never on PROD servers.',
  ] },
  { t: 'Import from MobaXterm, SecureCRT, WinSCP', k: 'import mobaxterm securecrt winscp sessions', v: 'terminal', s: [
    'File → Import → Connections looks for them on this PC: MobaXterm.ini, SecureCRT’s Sessions folder, WinSCP.ini. Or 📄 Choose a file: MobaXterm.ini / .mxtsessions, a SecureCRT session .ini, a WinSCP.ini or exported configuration.',
    'WinSCP passwords come along. MobaXterm and SecureCRT keep passwords locked with their master password, so those come without one. Only SSH / SFTP / FTP sessions are taken.',
  ] },
  { t: 'Share connections with a teammate', k: 'share export teammate colleague file connections', v: 'terminal', s: [
    'Select the connections in a tree (Ctrl+click, Ctrl+A), right-click → 📤 Export for a teammate…: a .json file with name, folder, host, port, type, user, environment, notes and snippets — never passwords or key files.',
    'Your teammate: File → Import → Connections → 📄 Choose a file. Connections they already have aren’t added twice.',
  ] },
  { t: 'Coloured words in the terminal', k: 'colour color highlight error warn exception words terminal', v: 'terminal', s: [
    'SSH terminals show ERROR, FATAL, SEVERE, FAILED, …Exception and ORA-00000 in red and WARN in yellow, as the output arrives (written in capitals, so “0 errors” stays plain).',
    'Your own words: ⚙ Settings → Connections → Colour words in SSH terminals → Words…: one per line, any case; start with ~ for yellow.',
    'Switch it off there too. It only changes how the text looks here; nothing is sent to the server.',
  ] },
  { t: 'Two terminals side by side', k: 'split side by side two terminals panes compare uat prod', v: 'terminal', s: [
    'Open two terminals, then press ⫿ above them: the one you are in on the left, the last other one on the right.',
    'Click in a pane to type there (it gets a blue edge). Clicking another tab puts it into that pane. ⫿ again: back to one.',
  ] },
  { t: 'Sets of terminals', k: 'set group morning checks open several terminals saved', v: 'terminal', s: [
    'Open the servers you check together, then 🗂 → 💾 Save the open terminals as a set…, and name it (e.g. Morning checks).',
    '🗂 → ▶ the set opens them all again. If any is PROD, it asks once. 🗂 → Remove a set deletes the set (not the connections).',
  ] },
  { t: 'Snippets: saved commands per server', k: 'snippets commands saved per server restart disk quick', v: 'terminal', s: [
    'Edit connection → More options → ⚡ Snippets: one per line, “Label :: command” (or just the command).',
    'Right-click the server in the SSH tree → ⚡ Snippets → pick one: it is typed into that server’s terminal with Enter (a terminal opens if none is). PROD asks first.',
  ] },
  { t: 'Due dates on threads', k: 'due date deadline thread today tomorrow calendar reminder', v: 'tasks', s: [
    'Right-click a thread (or ⋯ in an open one, or several selected) → 📅 Due date: Today, Tomorrow, Friday, Next Monday, In a week, or a date.',
    'The list shows “due today” / “overdue” in red and “due tomorrow” in orange; 📅 Today shows them under Needs you; the calendar shows them as all-day items.',
    'From 9:00 the day before and on the day, a notice reminds you (🔔). Done threads are left out.',
  ] },
  { t: 'Weekly summary', k: 'weekly summary status report week mail', v: 'tasks', s: [
    'Tools → 🗓 Weekly summary…: the threads you worked on this week (Monday to now) — ✓ Done, In progress, Blocked / waiting, and Coming up (due in the next 7 days).',
    'Edit it in the box, then 📋 Copy or ⬇ Save .md. Nothing is sent anywhere.',
  ] },
  { t: 'Old passwords', k: 'password age old expire change 90 days', v: 'terminal', s: [
    'Edit connection shows when its password was last changed. QuietSignal notes it from 1.26.7 on; a password never changed counts from when it was saved.',
    'Older than the limit (⚙ Settings → Connections, 90 days unless you choose) shows under Needs you. Edit → 🔑 Old passwords… lists them: Edit one, or change it for every login of that user.',
  ] },
  { t: 'Delete a connection', k: 'delete remove connection recycle bin undo restore', v: 'terminal', s: [
    'Right-click it in a tree → Delete (or select it and press Del), or ⋯ → Delete on its card. Several: select them (Ctrl+click) and do the same.',
    'QuietSignal always asks first, listing what will be deleted (name, user@host:port, environment, folder, password saved). No keeps everything.',
    'Deleted connections stay in the 🗑 Recycle bin (File menu) for 30 days; Undo in the message right after brings them back at once.',
  ] },
  { t: 'Find text in an SSH terminal', k: 'find search terminal ssh output scrollback ctrl shift f', v: 'terminal', s: [
    'Press Ctrl+Shift+F in the terminal, or 🔍 above it. Type the text: the newest match is selected.',
    'Enter goes to the next one up (older), Shift+Enter back down, Esc closes. It searches everything the session printed (20,000 lines).',
    'Ctrl+F is left to the shell (in bash and ksh it moves the cursor).',
  ] },
  { t: 'Type into several terminals at once', k: 'type all terminals broadcast same command several servers', v: 'terminal', s: [
    'Open the terminals, then press ⌨ above them: what you type goes to every open SSH terminal (command prompts on this PC are left out).',
    'The terminal gets an orange frame while it is on. Press ⌨ again to stop. If a PROD server is open, it asks first.',
    'For a command with the outputs side by side, use ▶ Run a command on all (right-click several servers) instead.',
  ] },
  { t: 'A terminal that reconnects', k: 'reconnect dropped lost connection vpn network keepalive', v: 'terminal', s: [
    'If the connection is lost (network, VPN, the server restarted), the terminal says so and tries again by itself — 3 times, 5 seconds apart.',
    'Typing exit, or closing the tab, doesn’t reconnect. Enter on a closed terminal reconnects at once.',
  ] },
  { t: '↑ ↓ don’t bring back earlier commands', k: 'arrow keys up down history ksh aix emacs vi set -o', v: 'terminal', s: [
    'QuietSignal sends the arrow keys as they are; the command history belongs to the server’s shell. ksh (AIX, Solaris, some Linux) has none on the arrows unless it is in emacs mode.',
    'Edit connection → tick “↑ ↓ bring back earlier commands (ksh)”, then reconnect. The shell starts with -o emacs.',
    'In vi mode (set -o vi): press Esc, then k / j.',
  ] },
  { t: 'Several threads at once', k: 'select several threads ctrl shift click merge done archive delete move snooze', v: 'tasks', s: [
    'Ctrl+click adds or removes a thread, Shift+click selects a range, Esc clears.',
    'Right-click one of them: ↳ Move threads, 🔀 Merge them into one, Status (Done…), 💤 Snooze, 🗄 Archive, 🗑 Delete (Del).',
    'F2 renames the open thread, Del deletes it (asks first; the Recycle bin keeps it 30 days).',
  ] },
  { t: 'Merge two threads', k: 'merge threads combine join same incident', v: 'tasks', s: [
    'Right-click the thread → 🔀 Merge into another thread…, and pick the one to keep.',
    'Its messages go in by time with the others (each marked “Merged from …”), with its files, tags, ticket link and sub-threads. The empty thread goes to the 🗑 Recycle bin.',
  ] },
  { t: 'Snooze a thread', k: 'snooze later remind hide until tomorrow monday', v: 'tasks', s: [
    'Right-click → 💤 Snooze, or ⋯ → 💤 Snooze in an open thread: for an hour, until 14:00, tomorrow 9:00, Monday 9:00, a week, or a date you type.',
    'It waits under 💤 Snoozed at the bottom of the list, and comes back marked “💤 back” (with a message) when the time comes. ⏰ Wake now brings it back early.',
  ] },
  { t: 'Thread templates', k: 'template new thread incident release change uat defect checklist', v: 'tasks', s: [
    '+ New thread ▾: Incident, Release / change, UAT defect — each starts with its checklist, status and tag.',
    'Make your own: set up a thread the way you like (its first message is the checklist), then ⋯ → 📋 Save as a template….',
  ] },
  { t: 'Create a Jira issue from a thread', k: 'jira create issue new ticket thread', v: 'tasks', s: [
    'Open the thread, ⋯ → ◆ Create a Jira issue…. The summary is the thread’s name; the description is its pinned messages (or the first ones), with passwords hidden.',
    'Edit anything, then ◆ Create in Jira. Nothing goes to Jira before that. The thread is then linked to the new issue, and ⋯ offers ⑂ Branch for it.',
    'Needs Jira set up with a token (Tickets → ◆ Jira → ⚙ Settings).',
  ] },
  { t: 'Runbook variables', k: 'runbook variables placeholders {{ }} date host', v: 'ref', s: [
    'Write {{name}} in a runbook’s commands, e.g. systemctl restart {{service}}. The runbook panel asks for each one at the top and fills it into every step.',
    '{{date}} starts as today and {{host}} as the open SSH tab’s server. Values are remembered for that runbook. ▶ Send waits until they are filled in.',
  ] },
  { t: 'Duplicate connections', k: 'duplicate connections same host user cleanup', v: 'terminal', s: [
    'Edit → 🧹 Find duplicate connections…: connections with the same protocol, user, host and port (or web address).',
    'The one with a saved password (then the most recently used) is ticked to keep; Keep the ticked one deletes the others into the 🗑 Recycle bin.',
  ] },
  { t: 'Rename a thread', k: 'rename thread name title change', v: 'tasks', s: [
    'Right-click the thread in the list → ✏️ Rename…, or open it and use ⋯ → Rename thread….',
    'You can also type over the name at the top of an open thread.',
    'Only the name changes: the status, tags, linked ticket and messages stay.',
  ] },
  { t: 'Where am I? The folder on the SSH tab', k: 'current folder path directory pwd cd prompt tab ssh linux', v: 'terminal', s: [
    'An SSH tab shows the folder the shell is in after the host: user@host:/opt/app/logs. It follows cd a few seconds later, even when the server prompt shows only $.',
    'Hover it for the full path. Next time you connect, the terminal (and Files) start in that folder.',
    'It works on Linux and Solaris servers; on AIX and HP-UX the tab shows only user@host.',
  ] },
  { t: 'Keys in the connection trees', k: 'tree keyboard keys f2 delete del enter arrows type jump find rename', v: 'terminal', s: [
    'Click a connection to select it; double-click or Enter connects. ↑ ↓ move, → ← open and fold folders, Home / End.',
    'F2 renames in the row itself (Enter keeps it, Esc goes back). Del deletes (it asks; deleted connections go to the 🗑 Recycle bin). Type the first letters of a name to jump to it.',
    'Several at once: Ctrl+click adds or removes one, Shift+click selects a range, Ctrl+A all, Esc clears. Right-click one of them for what can be done to all (run a command, find in logs, open terminals, disconnect, move, copy, delete), or drag them onto a folder.',
    'Right-click: ✏️ Rename… and Edit… first, then connect, copy, move and the rest.'] },
  { t: 'Tickets as a board', k: 'board kanban columns sprint iteration drag drop state status jira azure devops', v: 'jira', s: [
    'Tickets → ▦ Board (on the Jira or the Azure DevOps tab): the open ones as columns by state.',
    'Drag a card to another column to change its state there (sent when you drop it). Jira only allows the moves its workflow has — if one isn’t allowed, open the issue and pick a status.',
    'Azure DevOps: pick the iteration (sprint) at the top. Click a card for its details; ▦ Board again goes back to the list.'] },
  { t: 'Incident mode', k: 'incident outage p1 major timeline post-mortem postmortem war room start end', v: 'tasks', s: [
    'Tools → 🚨 Start an incident… → say what is happening. QuietSignal makes a starred thread and sends captures to it.',
    'While it runs, the timeline also gets: the SSH servers you connect to, runbook steps you send and Find in logs searches — each with its time. Write your own notes as usual.',
    '⏹ End incident (in the thread’s red bar, or the 🚨 tile on the dashboard) asks what fixed it and marks the thread Done. 📋 Post-mortem: a draft with the timeline and Impact / Root cause / Fix / Follow-ups to fill in — copy it or save it as a note.'] },
  { t: 'Runbooks you can run', k: 'runbook run steps commands markdown md send terminal ssh checklist procedure', v: 'ref', s: [
    'Write the runbook as a Markdown (.md) file in Folders: text, and each command in a ``` code block.',
    'Open it → ▶ Run steps: a panel at the side lists the steps. ▶ Send types the command into the SSH tab you have open and presses Enter, then ticks the step; 📋 copies it instead.',
    'A PROD tab asks before each step. During an incident, sent steps go on its timeline.'] },
  { t: 'Find an ID in the logs of several servers', k: 'find grep logs search id correlation payment transaction error several servers many', v: 'terminal', s: [
    'Tools → 🔎 Find in logs on several servers… (with servers selected on the dashboard, they are ticked already).',
    'Paste the ID or text, tick the servers (+ DEV / + UAT tick a whole environment) and say where the logs are (e.g. /var/log /opt/*/logs). 🔎 Find runs grep on all of them at once — it only reads.',
    'Results come by server with the ID marked; 📌 Post to a thread keeps them. PROD servers are asked about first.'] },
  { t: 'Tickets in your Git repositories', k: 'git commit commits branch branches ticket key jira azure mentions ahead behind remote', v: 'git', s: [
    'A Jira issue’s or Azure DevOps work item’s details show “⎇ In your repositories”: the commits and branches that mention its key in the repositories on the Git page. Click a commit to see it there.',
    'In the Git history, ticket keys are chips — click one to open the ticket.',
    'Local branches show ↑ commits ahead of and ↓ behind the main branch; remote branches are folded under Remote.'] },
  { t: 'Compare a file between servers', k: 'compare diff config file uat prod servers environments properties sftp', v: 'ref', s: [
    'Tools → ⇆ Compare a file between servers…: choose a server on each side and type the path (typing on one side fills the other).',
    'The files are read over SFTP and shown side by side with the differences marked; nothing on the servers is changed.'] },
  { t: 'Import Markdown (.md) files as threads', k: 'import markdown md file files thread tasks convert readme notes export back', v: 'tasks', s: [
    'Tasks → Import (or drop .md files on the thread list): each file becomes a thread; the first “# ” line is its name.',
    'One post per heading, keeping bold / italic, lists, links, code, quotes and tables. A thread exported as Markdown comes back as it was: posts with their times, 📌 pins and replies, status and Jira key.',
    'Pictures aren’t inside a .md file (only their names), so the name is shown — add the pictures to the thread by pasting them.'] },
  { t: 'Export a thread (Word / Markdown)', k: 'export word markdown md docx handover share copy confluence', v: 'tasks', s: [
    'Open in Word (at the top of a thread) opens the Word copy, always kept up to date.',
    '⋯ → Export as Markdown saves a .md file with screenshots beside it; ⋯ → Copy as Markdown is ready to paste into Jira, Confluence or Teams.'] },

  // ---- Jira ----
  { t: 'Set up Jira', k: 'jira setup token api personal access configure settings connect', v: 'jira', s: [
    'Left menu → Tickets → ◆ Jira tab → ⚙ Settings…: enter your Jira address.',
    'Jira Cloud (…atlassian.net): sign-in type “email + API token” — create the token at id.atlassian.com → Security → API tokens.',
    'Jira Server / Data Center: “personal access token” — your Jira profile → Personal Access Tokens.',
    'Or, in the Desktop version, “Sign in with browser” (no token, SSO works).'] },
  { t: 'Does QuietSignal change anything in Jira?', k: 'jira change edit write update modify safe read only comment transition delete', v: 'jira', s: [
    'Only when you press a button on the Jira page: the status list (move it to another status), 🙋 Assign to me / 🙅 Unassign me, and Post comment.',
    'Everything that runs by itself — refresh, “my issues”, the calendar’s CM windows, Ask — only reads; anything else is refused before it leaves your PC.',
    'Changes need a Jira token (Jira settings); the browser sign-in (Desktop) only reads. “Stop tracking” only removes the issue from QuietSignal.'] },
  { t: 'Sign in to Jira with the browser (Desktop)', k: 'jira browser sign in login sso session desktop', v: 'jira', s: [
    'Use QuietSignal-Desktop.exe. Tickets → ◆ Jira → ⚙ Settings… → Sign-in type “Sign in with browser”.',
    'Press 🔑 Sign in with browser…, log in as usual in the window that opens (tick “Remember me”).',
    'QuietSignal notices, hides the window and loads your issues; it keeps the session alive while it runs.'] },
  { t: 'My Jira issues don’t show', k: 'jira issues stories missing not showing empty fetch tickets assigned mine', v: 'jira', s: [
    'Press 👤 Add my issues on the Jira page: it adds everything assigned to you — open ones under 📂 In progress, done ones under ✅ Completed.',
    'If it shows an error, check Jira settings (address, sign-in) — with browser sign-in, press 🔑 Sign in again.',
    'Other issues: type their keys or paste links in the box at the top of the Jira page.',
    'Each issue lists its 🧩 Child work items (sub-tasks and child issues, any key) and its CM- items; click a key to open the ticket in the browser.',
    'It is checked again every 15 minutes.'] },

  // ---- Calendar ----
  { t: 'Calendar and reminders', k: 'calendar event reminder meeting outlook remind', v: 'cal', s: [
    'Open Calendar: your events, Outlook meetings and CM change windows from Jira.',
    'Click a day (or + New event) to add one, with a reminder and repeat.',
    'Reminders pop up even when QuietSignal is locked.'] },
  { t: 'CM implementation reminders', k: 'cm change window implementation reminder planned start', v: 'cal', s: [
    'CM items under your Jira issues with a planned start/end show on the Calendar.',
    'A reminder pops up before the window starts; it offers the task thread linked to that CM (or its issue).'] },

  // ---- Organising ----
  { t: 'Name servers with rules (Batch, Touchpoint…)', k: 'naming rules label rule name app colour bat tpp', v: 'bookmarks', s: [
    'Bookmarks → Naming rules… (or 🏷 in a server tree).',
    'One rule per line: -BAT- = Batch. Any host containing -BAT- is labelled Batch.',
    'Labels can be searched (app:batch) and drive the Grid rows.'] },
  { t: 'Select, cut, copy, paste and move in Folders', k: 'select several multiple ctrl shift click cut copy paste move delete rename right-click explorer windows', v: 'ref', s: [
    'As in Windows Explorer: click selects one, Ctrl+click adds or removes one, Shift+click selects everything in between, Ctrl+A all.',
    'Right-click the selection: ✂ Cut, 📋 Copy, 📋 Paste (into the folder you right-click), 📂 Move to…, ✎ Rename (F2), 🗑 Delete (Del), and ⇆ Compare these two when two files or two folders are selected.',
    'Keys: Ctrl+C, Ctrl+X, Ctrl+V, Del, F2, Esc. Pasting never replaces a file: a name that is taken becomes “name (2)”. Deleted items are kept in reference-deleted.',
    'Linked folders (🔗) are only shown here: you can copy from them, but move or delete their files in Explorer.'] },
  { t: 'Folders of reference files', k: 'folders files reference json yaml properties link path open default program', v: 'ref', s: [
    'Open Folders: + on a folder adds a sub-folder, a new file or a link to a folder/file anywhere.',
    'Drop files or whole folders in to keep a copy (older copies are kept).',
    'Right-click a file → ↗ Open to open it in its own program (Word, Excel, Notepad…).'] },
  { t: 'Groups', k: 'group groups patterns gather application hidden where gone missing', v: 'groups', s: [
    'Groups is hidden from the menu now — search at the top, ★ saved searches and projects do the same. To show it again: View → Pages in the sidebar → Groups.',
    'Groups gather everything matching some words: servers, links, open windows, notes, captures.',
    'Press + New group and give it patterns (server names, hosts, words).'] },

  // ---- QuietSignal itself ----
  { t: 'Lock QuietSignal with a PIN', k: 'lock pin security forgot reset idle', v: '', s: [
    '⚙ Settings (top right) → 🔒 PIN lock → Set up… to choose a PIN and the idle time (or right-click 🔒 at the bottom of the sidebar).',
    'Ctrl+L locks now. Forgot the PIN: use the recovery code, or have a code emailed to the address in your profile.'] },
  { t: 'Update QuietSignal', k: 'update upgrade new version install check restart later next start', v: '', s: [
    '☰ → Check for updates & install (a green ⬆ button appears at the top when there is one).',
    'Update now tells you QuietSignal will restart; choose ↻ Restart now, or Update at next start to keep working — the new version starts the next time you open QuietSignal.',
    'Your data stays as it is. Until you restart, ☰ (and the ⬆ button) offer ↻ Restart to finish.'] },
  { t: 'Backups and data location', k: 'backup backups restore data location folder move', v: '', s: [
    'QuietSignal backs up at start-up and every morning (when something changed); ⚙ Settings (top right) → Backups shows them.',
    'To restore: quit, unzip a backup into an empty folder, start QuietSignal and pick it with ⚙ Settings (top right) → Data folder → Change…'] },
  { t: 'Menu on the left or at the top', k: 'menu sidebar top left layout move collapse icons room wide', v: '', s: [
    'The ▭ button at the top of the menu (or ⚙ Settings (top right) → Menu position) moves it into a bar across the top; again to move it back.',
    'On SSH, FTP, SQL, Tasks and other tree pages the sidebar shrinks to icons; click that page’s icon again (or ») to bring it back to full size.'] },
  { t: 'Light or dark theme', k: 'theme dark light mode colours', v: '', s: ['⚙ Settings (top right) → Theme: follow Windows, light or dark.'] },
  { t: 'Keyboard shortcuts', k: 'keyboard shortcuts keys hotkey ctrl', v: '', s: [
    'Press ? (when not typing) for the full list of keyboard shortcuts.',
    'Ctrl+K search · Ctrl+J assistant · Ctrl+L lock · Ctrl+B sidebar · F1 help.',
    'Desktop version: Ctrl+Alt+W in any program brings QuietSignal up with the search ready.',
    'In the search: ↑/↓, Enter, Shift+Enter, Alt+P / U / H / J.'] },
];

const HELP_STOP = new Set('how do i can you to the a an of in on for and or my me is are it this that with what where why when does should be get set use using make from into at by please'.split(' '));
const helpWords = t => t.toLowerCase().replace(/[^a-z0-9:+.\- ]/g, ' ').split(/\s+/).filter(w => w && !HELP_STOP.has(w)).map(w => w.replace(/(ing|ed|es|s)$/, ''));

const Help = {
  // Topics ranked for a question; words in the title and keywords count.
  rank(q) {
    const ws = helpWords(q);
    if (!ws.length) return [];
    return HELP_TOPICS.map(h => {
      const title = helpWords(h.t), keys = helpWords(h.k);
      let score = 0;
      for (const w of ws) {
        if (title.includes(w)) score += 3;
        else if (keys.includes(w)) score += 2;
        else if (w.length > 3 && [...title, ...keys].some(x => x.startsWith(w) || w.startsWith(x))) score += 1;
      }
      return { h, score };
    }).filter(x => x.score >= 2).sort((a, b) => b.score - a.score).map(x => x.h);
  },
  stepsHTML(h) { return `<ol class="helpsteps">${h.s.map(x => `<li>${esc(x)}</li>`).join('')}</ol>`; },

  // The chat's answer to a question, or '' when nothing fits.
  answer(q) {
    const r = this.rank(q);
    if (!r.length) return '';
    const h = r[0];
    return `<b>${esc(h.t)}</b>${this.stepsHTML(h)}${h.v ? `<button class="icon" data-helpgo="${h.v}">Show me</button> ` : ''}<button class="icon" data-helpopen="${esc(h.t)}">More help…</button>`
      + (r.length > 1 ? `<div class="muted tiny" style="margin-top:6px">See also: ${r.slice(1, 4).map(x => `<a href="#" data-helpopen="${esc(x.t)}">${esc(x.t)}</a>`).join(' · ')}</div>` : '');
  },

  open(topic = '') {
    $('#helpQ').value = topic;
    this.render(topic);
    if (!$('#helpDlg').open) $('#helpDlg').showModal();
    $('#helpQ').focus();
  },
  // No question: the topics by page — the page you are on first (open), then in the sidebar's order, general ones last
  groupedHTML() {
    const here = $('.view.active')?.id.replace('view-', '') || '';
    const name = v => ({ jira: 'Jira', ado: 'Azure DevOps', '': 'General' })[v] ?? (typeof Menubar !== 'undefined' ? Menubar.label(v) : v);
    const order = typeof PAGE_GROUPS !== 'undefined' ? PAGE_GROUPS.flatMap(g => g[4]).flatMap(v => v === 'tickets' ? ['jira', 'ado'] : [v]) : [];
    const views = [...new Set(HELP_TOPICS.map(h => h.v || ''))].sort((a, b) => (a === here ? -1 : b === here ? 1 : 0) || (a === '' ? 1 : b === '' ? -1 : 0) || (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
    return views.map(v => { const ts = HELP_TOPICS.filter(h => (h.v || '') === v);
      return `<details class="help-group" ${v === here ? 'open' : ''}><summary>${v === here ? '📍 This page — ' : ''}${esc(name(v))} <span class="n">${ts.length}</span></summary>${ts.map(h => `<details class="helptopic"><summary>${esc(h.t)}</summary>${this.stepsHTML(h)}${h.v && h.v !== here ? `<button class="icon" data-helpgo="${h.v}">Show me</button>` : ''}</details>`).join('')}</details>`; }).join('');
  },
  render(q) {
    if (!q.trim()) { $('#helpList').innerHTML = this.groupedHTML(); return; }
    const list = q.trim() ? this.rank(q) : HELP_TOPICS;
    const exact = HELP_TOPICS.find(h => h.t === q);
    const show = exact ? [exact, ...list.filter(h => h !== exact)] : list;
    $('#helpList').innerHTML = show.length ? show.map((h, i) => `<details class="helptopic" ${i === 0 && q.trim() ? 'open' : ''}><summary>${esc(h.t)}</summary>${this.stepsHTML(h)}${h.v ? `<button class="icon" data-helpgo="${h.v}">Show me</button>` : ''}</details>`).join('')
      : '<div class="muted" style="padding:10px">No topic matches — try other words, or ask in the chat (Ctrl+J).</div>';
  },
};

$('#helpQ').addEventListener('input', e => Help.render(e.target.value));
$('#helpClose').onclick = () => $('#helpDlg').close();
document.addEventListener('click', e => {
  const go = e.target.closest('[data-helpgo]');
  if (go) { if ($('#helpDlg').open) $('#helpDlg').close(); show(go.dataset.helpgo); return; }
  const op = e.target.closest('[data-helpopen]');
  if (op) { e.preventDefault(); Help.open(op.dataset.helpopen); }
});
document.addEventListener('keydown', e => { if (e.key === 'F1') { e.preventDefault(); Help.open(); } });
