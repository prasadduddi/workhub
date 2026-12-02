"""QuietSignal browser smoke test: drives the real page against the demo (made-up
data, tools/demolab) and checks the main flows. Run it with tools/uitest/run.sh
(or ./build.sh check). Prints one line per check and exits 1 if any failed.

Only test data is used: the demo's pretend servers, Jira and files.
"""
import glob, json, os, sys, time, traceback

from playwright.sync_api import Page, sync_playwright

# The fixed pauses (wait_for_timeout) were set for a slow PC; a fast one needs less.
# UITEST_PAUSE scales every one of them (default 0.5; 1 = as written). Waits for
# something to appear (wait_for_function / _selector) are not affected.
PAUSE = float(os.environ.get("UITEST_PAUSE", "0.5"))
_pause = Page.wait_for_timeout
Page.wait_for_timeout = lambda self, ms: _pause(self, ms * PAUSE)

URL, SIM = sys.argv[1], sys.argv[2]
results = []


# UITEST_SHARD="2/2": only that part of the checks, in their order (run.sh runs the parts at the same
# time, each against its own demo). Checks that depend on each other sit next to each other.
_k, _n = (int(x) for x in os.environ.get("UITEST_SHARD", "1/1").split("/"))
_total = open(__file__, encoding="utf-8").read().count("\n    @check(")
SHARD = {"n": 0, "from": (_k - 1) * _total // _n, "to": _k * _total // _n, "cur": 1}
# Parts of equal time, from how long each check took last time (run.sh keeps dist/uitest-times.json);
# a new check goes with the one before it.
try:
    _times = json.load(open(os.environ.get("UITEST_TIMES", ""), encoding="utf-8")) if _n > 1 else None
except (OSError, ValueError):
    _times = None
PART = {}
if _times:
    _sum, _acc = sum(t for _, t in _times) or 1, 0.0
    for _name, _t in _times:
        PART[_name] = min(_n, int((_acc + _t / 2) * _n / _sum) + 1); _acc += _t
TIMES_OUT = []  # [name, seconds] of this run, in order
JIRA = os.environ.get("UITEST_JIRA", "47990")  # this demo's pretend Jira

BEFORE = []  # run before every check (closes dialogs that open by themselves, e.g. What's new)


class Skip(Exception):
    pass


def check(name):
    def wrap(fn):
        t = time.time()
        only = [x for x in os.environ.get("UITEST_ONLY", "").split("|") if x]  # UITEST_ONLY="find|thread" runs just those (while working on them)
        if only and not any(x in name for x in only):
            return fn
        idx = SHARD["n"]; SHARD["n"] += 1
        if PART:
            SHARD["cur"] = PART.get(name, SHARD["cur"])
            if SHARD["cur"] != _k:
                return fn
        elif not (SHARD["from"] <= idx < SHARD["to"]):  # another part runs it (run.sh starts the parts at the same time)
            return fn
        try:
            for f in BEFORE:
                f()
            fn()
            results.append((name, True, ""))
            TIMES_OUT.append([name, round(time.time() - t, 1)])
            print(f"  ✓ {name}  ({time.time() - t:.1f}s)")
        except Skip as e:
            print(f"  – {name}: skipped ({e})")
        except Exception as e:  # keep going: report every failure
            msg = str(e).splitlines()[0][:200] if str(e) else type(e).__name__
            results.append((name, False, msg))
            print(f"  ✗ {name}: {msg}")
            if os.environ.get("UITEST_TRACE"):
                traceback.print_exc()
        return fn
    return wrap


def fake_media():  # a pretend screen (a canvas) and pretend sounds stand in for the browser's picker and the microphone
    ev("""(() => { const fake = (video, audio) => { const tr = [];
              if (video) { const c = Object.assign(document.createElement('canvas'), { width: 320, height: 200 }), x = c.getContext('2d');
                setInterval(() => { x.fillStyle = '#' + Math.floor(Math.random() * 4095).toString(16).padStart(3, '0'); x.fillRect(0, 0, 320, 200); }, 50);
                tr.push(...c.captureStream(15).getVideoTracks()); }
              if (audio) { const a = new AudioContext(), o = a.createOscillator(), d = a.createMediaStreamDestination(); o.connect(d); o.start(); tr.push(...d.stream.getAudioTracks()); }
              return new MediaStream(tr); };
            window.__rec = [];
            navigator.mediaDevices.getDisplayMedia = async o => (__rec.push(['screen', !!o.audio, o.video.displaySurface]), fake(true, !!o.audio && !window.__noSys));
            navigator.mediaDevices.getUserMedia = async () => (__rec.push(['mic']), fake(false, true)); })(); 0""")


def settle_side():  # the left menu slides open / closed: wait until it has (clicks while it slides are ignored)
    pg.wait_for_function("!document.body.classList.contains('side-anim')", timeout=3000)


def expect(cond, what):
    if not cond:
        raise AssertionError(what)


def chromium():
    exe = os.environ.get("UITEST_CHROMIUM")
    if exe:
        return exe
    found = glob.glob(os.path.expanduser("~/Library/Caches/ms-playwright/chromium-*/chrome-mac*/*.app/Contents/MacOS/*")) + \
        glob.glob(os.path.expanduser("~/.cache/ms-playwright/chromium-*/chrome-linux*/chrome"))
    return found[0] if found else None


with sync_playwright() as p:
    exe = chromium()
    b = p.chromium.launch(executable_path=exe) if exe else p.chromium.launch()
    ctx = b.new_context(viewport={"width": 1400, "height": 900}, accept_downloads=True)
    pg = ctx.new_page()
    errors = []
    pg.on("pageerror", lambda e: errors.append(str(e) + " @ " + " ".join(l.strip() for l in (e.stack or "").split("\n")[1:3])))  # where in the page's code
    native = []  # the browser's own pop-ups ("127.0.0.1 says") — there should be none
    pg.on("dialog", lambda d: (native.append(d.type + ": " + d.message[:80]), d.accept()))
    # QuietSignal's own yes/no box (askYes) replaces the browser's confirm(): OK it like the browser's was,
    # unless a check sets window.__askManual to answer it itself
    pg.add_init_script("""new MutationObserver(() => { if (window.__askManual) return;
        for (const d of document.querySelectorAll('dialog.askyes[open]')) d.querySelector('[data-ask=ok]')?.click(); })
        .observe(document, { childList: true, subtree: true });""")
    pg.goto(URL)
    pg.wait_for_function("typeof S !== 'undefined' && S.entries.length > 0", timeout=20000)
    pg.evaluate("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
    ev = pg.evaluate
    ssh_off = lambda: bool(ev("S.sshOff"))
    ssh_keys_off = lambda: bool(ev("S.sshKeysOff"))
    close_dialogs = lambda: ev("document.querySelectorAll('dialog[open]').forEach(d => d.close())")
    try:  # What's new opens a moment after a first start: wait for it (not a fixed 9 s), then close it
        pg.wait_for_function("document.querySelector('#whatsNewDlg')?.open", timeout=4000)
    except Exception:
        pass
    pg.wait_for_timeout(300)
    BEFORE.append(lambda: (close_dialogs(), pg.keyboard.press("Escape"),  # nothing left over from the check before
                           ev("(() => { const m = document.querySelector('#ctxMenu'); if (m) m.hidden = true; if (typeof Recorder !== 'undefined' && Recorder.rec) { Recorder.rec.discard = true; Recorder.stop(); } })()")))
    ev("EnvSwitch.set('ALL')")  # most checks use the lab servers (UAT); the default (Others) is checked on its own

    @check("page loads without errors")
    def _():
        expect(not errors, f"errors: {errors[:3]}")

    @check("every page opens")
    def _():
        for v in ["dashboard", "tasks", "notes", "cal", "jira", "terminal", "files", "sql", "api", "git", "ref", "bookmarks", "groups", "inbox"]:
            ev(f"show('{v}')")
            expect(ev("document.querySelector('.view.active').id") == "view-" + v, f"{v} did not open")
        expect(not errors, f"errors: {errors[:3]}")

    @check("menu bar: every menu opens")
    def _():
        for m in ["File", "Edit", "View", "Connect", "Tools", "Help"]:
            pg.click(f"#menubar [data-menu={m}]")
            expect(pg.is_visible("#ctxMenu") and len(pg.query_selector_all("#ctxMenu button")) > 2, f"{m} menu empty")
            pg.keyboard.press("Escape")

    @check("sidebar groups fold and pages hide")
    def _():
        names = ev("[...document.querySelectorAll('#nav .navgroup')].map(g => g.dataset.grp)")
        expect(names == ["Today", "Tickets & knowledge", "Servers", "Tools & files"], f"groups: {names}")
        ev("show('dashboard')")
        pg.click("#nav .navgrp[data-grp='Tools & files']")
        expect(not pg.is_visible("#nav [data-view=bookmarks]"), "fold Tools & files")
        pg.click("#nav .navgrp[data-grp='Tools & files']")
        expect(pg.is_visible("#nav [data-view=bookmarks]"), "unfold Tools & files")
        # Tickets: out of the way while neither Jira nor Azure DevOps is set up, until shown on purpose
        ev("window._adoCfg = Ado.cfg; window._jiraCfg = Jira.cfg; Ado.cfg = { org_url: '' }; Jira.cfg = { base_url: '' }; Menubar.applyNav(); 0")
        expect(not pg.is_visible("#nav [data-view=tickets]"), "Tickets shown while nothing is set up")
        ev("Menubar.togglePage('tickets')")
        expect(pg.is_visible("#nav [data-view=tickets]"), "Tickets can't be shown on purpose")
        ev("Menubar.store('navShown', []); Ado.cfg = _adoCfg; Jira.cfg = _jiraCfg; Menubar.applyNav(); 0")
        # one Tickets entry: Jira and Azure DevOps as tabs
        pg.click("#nav [data-view=tickets]"); pg.wait_for_timeout(400)
        cur = ev("document.querySelector('.view.active').id")
        expect(cur in ("view-jira", "view-ado") and pg.is_visible(f"#{cur} .tk-tabs"), f"Tickets opened {cur}")
        pg.click("#view-jira .tk-tabs [data-tk=ado]" if cur == "view-jira" else "#view-ado .tk-tabs [data-tk=jira]"); pg.wait_for_timeout(300)
        other = ev("document.querySelector('.view.active').id")
        expect(other != cur and ev("document.querySelector('#nav [data-view=tickets]').classList.contains('active')"), "the tab didn't switch, or Tickets isn't marked in the menu")
        ev("show('dashboard')")

    @check("search finds connections, threads and notes")
    def _():
        ev("show('dashboard')")
        pg.fill("#search", "acme"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(500)
        expect(ev("filtered().length") > 0, "no connections for 'acme'")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input")

    @check("command palette runs a page")
    def _():
        pg.keyboard.press("Control+Shift+P"); pg.wait_for_timeout(200)
        pg.fill("#palIn", "go sql"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('.view.active').id") == "view-sql", "palette did not open SQL")

    @check("Open in ↗: Terminal on a Mac, PuTTY on Windows (the right OS)")
    def _():
        pg.wait_for_function("!!S.os", timeout=5000)
        labels = ev("External.items(S.entries.find(e => e.port === 2222)).map(x => x[0])")
        mac = ev("S.os") == "darwin"
        expect(any("Terminal" in l for l in labels) == mac and any("PuTTY" in l for l in labels) == (not mac), f"menu on {ev('S.os')}: {labels}")
        if mac:  # click it without really opening Terminal: catch the request
            ev("""window._realApi = api; window._ext = null; api = (m, u, b) => u === '/api/external/open' ? (window._ext = b, Promise.resolve({ program: 'Terminal' })) : _realApi(m, u, b); 0""")
            try:
                ev("External.items(S.entries.find(e => e.port === 2222)).find(x => /Terminal/.test(x[0]))[1](); 0")
                pg.wait_for_function("!!window._ext", timeout=5000)
                expect(ev("_ext.tool") == "terminal", f"sent {ev('_ext')}")
            finally:
                ev("api = _realApi; 0")

    @check("SSH: connect to the lab server, then the tree shows it live")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        ev("show('terminal')")
        ev("Term.open(S.entries.find(e => e.port === 2222))")
        pg.wait_for_function("Term.tabs.some(t => !t.closed)", timeout=15000)
        pg.wait_for_timeout(800)
        expect(pg.query_selector("#view-terminal .tree-host .dot.live"), "no live dot in the tree")

    @check("pop out an SSH tab and dock it back")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        with ctx.expect_page() as pw:
            pg.click("#termTabs [data-pop]")
        w = pw.value
        w.wait_for_function("typeof Term !== 'undefined' && Term.tabs.some(t => !t.closed)", timeout=15000)
        expect(ev("Term.tabs.length") == 0, "main window kept the tab")
        w.click("#popDock")
        pg.wait_for_function("Term.tabs.some(t => !t.local)", timeout=15000)
        expect(w.is_closed(), "pop-out window stayed open")
        ev("Term.tabs.slice().forEach(t => Term.close(t))")

    @check("log viewer follows a file on the lab server")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        ev("LogView.open(S.entries.find(e => e.port === 2222))"); pg.wait_for_timeout(400)
        pg.fill("#logPanel .lp-path", "app/logs/application.log"); pg.click("#logPanel [data-lp=follow]")
        pg.wait_for_function("LogView.lines.length > 50", timeout=15000)
        pg.click("#logPanel [data-lp=close]")

    @check("SSH switched off: nothing connects, ~/.ssh isn't read")
    def _():
        if not ssh_off():
            raise Skip("SSH is on")
        lab = "S.entries.find(e => e.port === 2222)"
        ev("show('terminal')"); ev(f"Term.open({lab})"); pg.wait_for_timeout(400)
        expect(ev("Term.tabs.filter(t => !t.local).length") == 0, "an SSH tab opened")
        expect(pg.is_visible("#view-terminal .sshoff-note"), "no notice on the SSH page")
        ev(f"Remote.connect({lab})"); pg.wait_for_timeout(400)
        expect(not ev("Remote.sid"), "SFTP connected")
        ev(f"LogView.open({lab})"); pg.wait_for_timeout(300)
        expect(not pg.is_visible("#logPanel"), "log viewer opened")
        expect(ev("api('GET', '/api/sshkeys').then(r => r.off === true && r.keys.length === 0)"), "SSH keys were read")
        err = ev(f"api('POST', '/api/compare/remote', {{ id: {lab}.id, path: 'x' }}).then(() => '', e => e.message)")
        expect("switched off" in err, f"remote compare: {err!r}")
        err = ev(f"api('POST', '/api/tunnels/' + {lab}.id + '/start').then(() => '', e => e.message)")
        expect("switched off" in err or err, f"tunnel started: {err!r}")
        r = ev(f"api('POST', '/api/test', {{ id: {lab}.id, host: '127.0.0.1', port: 2222, username: 'deploy', protocol: 'ssh' }})")
        expect(not r["ok"] and "switched off" in r["message"], f"SSH test: {r}")
        expect(ev(f"api('GET', '/api/entries').then(l => l.find(e => e.port === 2222).status || '')") != "fail", "the switched-off test marked the entry failed")

    @check("Files: each server in its own tab; opening an open one switches to it")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        a, b = "S.entries.find(e => e.port === 2222)", "S.entries.find(e => e.port === 2223)"
        ev(f"Remote.connect({a})"); pg.wait_for_function("Remote.tabs.length === 1 && Remote.items.length > 0", timeout=15000)
        first_path = ev("Remote.path")
        ev(f"Remote.connect({b})"); pg.wait_for_function("Remote.tabs.length === 2 && Remote.tab === Remote.tabs[1]", timeout=15000)
        expect(pg.locator("#ftpTabs .ftab").count() == 2, "two tabs not shown")
        ev(f"Remote.connect({a})"); pg.wait_for_timeout(500)
        expect(ev("Remote.tabs.length") == 2 and ev("Remote.tab === Remote.tabs[0]"), "the open server got a new tab instead of switching")
        expect(ev("Remote.path") == first_path, "the tab lost its folder")
        pg.click("#ftpTabs [data-fx='1']"); pg.wait_for_timeout(300)
        expect(ev("Remote.tabs.length") == 1, "✕ didn't close the tab")
        ev("disconnectAll()"); pg.wait_for_timeout(300)
        expect(ev("Remote.tabs.length") == 0 and not ev("Remote.sid"), "Disconnect all left FTP open")

    @check("💬 Assistant: details or a screenshot + Send → 'I found … Add it?' → Yes creates it, with a message; clear")
    def _():
        ev("Chat.toggle(true)"); pg.wait_for_timeout(300)
        expect("anything you copy" in pg.inner_text("#chatLog"), "the Assistant doesn't say it asks first")
        n0 = ev("S.entries.length")
        pg.fill("#chatText", "Host: smoke-app-09.dev.acme.local  user: deploy  port 22\njdbc:oracle:thin:@smoke-ora-09.dev.acme.local:1521/SMK\nalso 10.0.0.9")
        expect(pg.locator("#chatLog .asq").count() == 0, "recognised before Send")
        pg.click("#chatSend")
        pg.wait_for_function("document.querySelectorAll('#chatLog .asq').length >= 3", timeout=10000)
        txt = pg.inner_text("#chatLog")
        expect("an SSH server" in txt and "an Oracle database" in txt, f"questions: {txt[-400:]}")
        pg.locator("#chatLog .asq", has_text="smoke-app-09").locator("[data-asyes]").click()
        pg.wait_for_function("/Connection created/.test(document.querySelector('#chatLog').textContent)", timeout=10000)
        pg.wait_for_function(f"S.entries.length === {n0} + 1", timeout=10000)
        e = ev("S.entries.find(e => e.host === 'smoke-app-09.dev.acme.local')")
        expect(e and e["username"] == "deploy" and not e.get("unsorted"), f"created: {e}")
        pg.locator("#chatLog .asq", has_text="10.0.0.9").locator("[data-asno]").click(); pg.wait_for_timeout(200)
        expect("Not added" in pg.locator("#chatLog .asq", has_text="10.0.0.9").inner_text(), "No didn't answer")
        pg.fill("#chatText", "find picasso"); pg.click("#chatSend"); pg.wait_for_timeout(500)  # a command stays a command
        expect(pg.locator("#chatLog .asq").count() == 3, "a command was taken for details")
        if ev("AsstCapture.ocr"):  # a pasted screenshot waits, then is read with the system's OCR on Send
            ev("""(async () => { const c = Object.assign(document.createElement('canvas'), { width: 900, height: 120 }); const x = c.getContext('2d');
                x.fillStyle = '#fff'; x.fillRect(0, 0, 900, 120); x.fillStyle = '#000'; x.font = '26px Arial';
                x.fillText('jdbc:oracle:thin:@shot-ora-77.uat.acme.local:1521/SHOT', 20, 70);
                const blob = await new Promise(r => c.toBlob(r, 'image/png')); const dt = new DataTransfer(); dt.items.add(new File([blob], 'shot.png', { type: 'image/png' }));
                document.querySelector('#chatText').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()""")
            pg.wait_for_selector("#asImg", timeout=5000)
            expect(not pg.locator("#chatLog", has_text="shot-ora-77").count(), "read before Send")
            pg.click("#chatSend")
            pg.wait_for_function("/shot-ora-77/.test(document.querySelector('#chatLog').textContent)", timeout=20000)
            expect("In your screenshot" in pg.inner_text("#chatLog") and not pg.query_selector("#asImg"), "screenshot not read on Send")
        pg.fill("#chatText", "clear"); pg.click("#chatSend"); pg.wait_for_timeout(200)
        expect(ev("document.querySelector('#chatLog').children.length") == 0, "clear left the conversation")
        ev("Chat.toggle(false)")

    @check("double-click on empty space in the left menu toggles its size")
    def _():
        was = ev("document.body.classList.contains('side-collapsed')")
        empty = """(() => { const s = document.querySelector('.side'), r = s.getBoundingClientRect();
            for (let y = r.bottom - 10; y > r.top + 40; y -= 6) for (const x of [r.left + 12, r.left + r.width / 2])
              if (document.elementFromPoint(x, y) === s) return [x, y];
            return null; })()"""
        for step, want in (("first", not was), ("second", was)):
            pt = ev(empty)
            expect(pt, f"no empty space found in the menu ({step} double-click)")
            pg.mouse.dblclick(pt[0], pt[1]); settle_side()
            expect(ev("document.body.classList.contains('side-collapsed')") == want, f"the {step} double-click didn't toggle the menu")
        # (a page entry is not empty space: clicking the page you are on already toggles the menu, so it's left out here)
        if ev("document.body.classList.contains('side-collapsed')"):
            pg.click("#sideToggle"); settle_side()  # leave the menu open for the next checks

    @check("Files: columns resize by dragging a heading's edge (kept); a drag doesn't sort")
    def _():
        ev("show('files')"); pg.wait_for_function("document.querySelectorAll('#localPane .fhead span').length === 4", timeout=10000)
        sort0 = ev("JSON.stringify(Local.sortBy)")
        type_w = pg.locator("#localPane .fhead span").nth(1).bounding_box()["width"]
        g = pg.locator("#localPane .fhead .fgrip[data-fcol='1']").bounding_box()
        pg.mouse.move(g["x"] + 4, g["y"] + g["height"] / 2); pg.mouse.down(); pg.mouse.move(g["x"] + 84, g["y"] + g["height"] / 2, steps=5); pg.mouse.up(); pg.wait_for_timeout(200)
        new_w = pg.locator("#localPane .fhead span").nth(1).bounding_box()["width"]
        expect(abs(new_w - (type_w + 80)) < 12, f"Type column {type_w} → {new_w}, wanted +80")
        expect(abs(pg.locator("#localPane .frow .ty").first.bounding_box()["width"] - new_w) < 4, "rows don't follow the heading")
        expect(ev("JSON.stringify(Local.sortBy)") == sort0, "the drag also sorted")
        expect(ev("store.get('fcols.localPane', null)") is not None, "width not remembered")
        pg.locator("#localPane .fhead .fgrip[data-fcol='1']").dblclick(); pg.wait_for_timeout(200)
        expect(abs(pg.locator("#localPane .fhead span").nth(1).bounding_box()["width"] - type_w) < 6, "double-click didn't restore the default")

    @check("✨ What's new sits after the version (bottom left); naming rules live in Settings → Connections")
    def _():
        expect(ev("document.querySelector('#whatsNewTop')?.parentElement?.classList.contains('ver-row')"), "✨ isn't after the version")
        pg.click("#whatsNewTop"); pg.wait_for_timeout(400)
        expect(ev("document.querySelector('#whatsNewDlg').open"), "✨ didn't open What's new")
        close_dialogs()
        ev("show('terminal')"); pg.wait_for_timeout(200)
        expect(not pg.query_selector("#view-terminal [data-tool=rules]"), "🏷 Names still on the tree")
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=connections]")
        pg.click("#settingsBody [data-set=namerules]"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('#nameRulesDlg').open"), "Settings → Connections → Naming rules didn't open")
        close_dialogs()

    @check("🎨 a connection's background colour in the tree (kept by the edit dialog, removable)")
    def _():
        ev("show('terminal')"); pg.wait_for_timeout(300)
        eid = ev("S.entries.find(e => e.port === 2222).id")
        node = pg.locator(f"#view-terminal .tnode.item[data-id='{eid}']").first
        node.click(button="right"); pg.wait_for_timeout(300)
        expect("Background colour" in pg.inner_text("#ctxMenu"), "no Background colour in the menu")
        pg.keyboard.press("Escape")
        ev(f"setEntryColor(byId('{eid}'), '#4caf50')"); pg.wait_for_timeout(600)
        row = pg.locator(f"#view-terminal .tnode.item[data-id='{eid}']").first
        expect("tinted" in (row.get_attribute("class") or "") and "#4caf50" in (row.get_attribute("style") or ""), "row not tinted")
        ev(f"openEntryDialog(byId('{eid}'))"); pg.wait_for_timeout(300)
        expect("color" not in ev("document.querySelector('#entryForm').extra.value"), "colour shown as a field")
        body = ev("entryFormBody()")
        expect((body.get("extra") or {}).get("color") == "#4caf50", "the edit dialog would drop the colour")
        close_dialogs()
        ev(f"setEntryColor(byId('{eid}'), '')"); pg.wait_for_timeout(600)
        expect("tinted" not in (pg.locator(f"#view-terminal .tnode.item[data-id='{eid}']").first.get_attribute("class") or ""), "colour not removed")

    @check("the left menu slides when it opens and closes")
    def _():
        ev("show('dashboard')")
        pg.click("#sideToggle")
        tr = ev("getComputedStyle(document.querySelector('.side')).transitionProperty")
        expect("width" in tr, f"no slide: transition {tr}")
        settle_side()
        expect(ev("getComputedStyle(document.querySelector('.side')).transitionProperty") in ("all", "none") or not ev("document.body.classList.contains('side-anim')"), "still animating afterwards")
        pg.click("#sideToggle"); settle_side()

    @check("💬 Assistant starts below the search bar and resizes by its left edge (remembered)")
    def _():
        ev("Chat.toggle(true)"); pg.wait_for_timeout(300)
        chat, srch = pg.locator("#chat").bounding_box(), pg.locator("#search").bounding_box()
        expect(chat["y"] >= srch["y"] + srch["height"], f"Assistant covers the search: chat top {chat['y']} vs search bottom {srch['y'] + srch['height']}")
        pg.click("#search"); expect(ev("document.activeElement.id") == "search", "the search can't be used with the Assistant open")
        g = pg.locator("#chat .chat-grip").bounding_box()
        pg.mouse.move(g["x"] + 4, g["y"] + 200); pg.mouse.down(); pg.mouse.move(g["x"] - 116, g["y"] + 200, steps=5); pg.mouse.up(); pg.wait_for_timeout(200)
        w = pg.locator("#chat").bounding_box()["width"]
        expect(abs(w - (chat["width"] + 120)) < 12, f"resize: {chat['width']} → {w}")
        expect(abs(ev("store.get('chatW', 0)") - w) < 3, "width not remembered")
        pg.locator("#chat .chat-grip").dblclick(); pg.wait_for_timeout(200)
        ev("Chat.toggle(false)")

    @check("threads: open one with a screenshot")
    def _():
        ev("show('tasks')")
        pg.wait_for_function("Work.list.length > 3", timeout=10000)
        ev("Work.open(Work.list.find(w => w.images > 0).id)")
        pg.wait_for_function("[...document.querySelectorAll('#taskMain img')].some(i => i.complete && i.naturalWidth > 0)", timeout=10000)

    @check("🔍 search inside a thread: marks, counts, Enter moves, only matches, Esc clears")
    def _():
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('Incident')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
        pg.keyboard.press("Control+f"); pg.wait_for_timeout(100)
        expect(ev("document.activeElement.id") == "tfindIn", "Ctrl+F didn't go to the thread search")
        pg.keyboard.type("deadlock"); pg.wait_for_function("document.querySelectorAll('#taskMain mark.tfind').length > 0", timeout=3000)
        n = ev("Work.find.ids.length")
        expect(n >= 1, f"no matches")
        expect(pg.inner_text("#tfindN").strip() == f"1 / {n}", f"counter: {pg.inner_text('#tfindN')!r}")
        if n > 1:
            pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
            expect(pg.inner_text("#tfindN").strip() == f"2 / {n}", "Enter didn't move to the next match")
        total = pg.locator("#tposts .tmsg").count()
        pg.check("#tfindOnly"); pg.wait_for_timeout(200)
        visible = ev("[...document.querySelectorAll('#tposts .tmsg')].filter(m => m.offsetParent).length")
        expect(visible < total or visible == n, f"only matches: {visible} of {total} shown")
        pg.uncheck("#tfindOnly")
        pg.focus("#tfindIn"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        expect(pg.locator("#taskMain mark.tfind").count() == 0 and ev("Work.find.q") == "", "Esc didn't clear")

    @check("Teams without setup: Forward opens a Teams chat link with the text; Add from Teams adds what was copied")
    def _():
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL.split("/?")[0])
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('PAY-205')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
        ev("window._opened = []; window.openExternal = u => _opened.push(u); 0")
        msg = pg.locator("#tposts .tmsg.k-note").first
        msg.click(button="right"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu button:has-text('Forward to Teams')"); pg.wait_for_selector(".askbox")
        pg.keyboard.type("bob@acme.example.com"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1500)
        opened = ev("_opened")
        expect(opened and opened[0].startswith("https://teams.microsoft.com/l/chat/0/0?users=bob%40acme.example.com&message="), f"opened: {opened}")
        expect(ev("Teams.recent()[0]") == "bob@acme.example.com", "recipient not remembered")
        n = ev("Work.current.posts.length")
        # what was copied in Teams, as QuietSignal's own clipboard read returns it (never the real clipboard in a test)
        pg.route("**/api/clipboard/html", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({"html": "<p><b>Bob</b>: restarted app-01</p>", "text": "Bob: restarted app-01"})))
        ev("window._clipAsked2 = 0; const r2 = navigator.clipboard.read.bind(navigator.clipboard); navigator.clipboard.read = () => (window._clipAsked2++, r2()); 0")
        ev("Teams.addFrom()"); pg.wait_for_function(f"Work.current.posts.length === {n} + 1", timeout=5000)
        pg.unroute("**/api/clipboard/html")
        expect(ev("window._clipAsked2") == 0, "Add from Teams asked the browser for the clipboard (Allow / Block box)")
        last = ev("Work.current.posts[Work.current.posts.length - 1]")
        expect(last["from"] == "Teams" and "restarted app-01" in last["html"], f"added: {last}")

    @check("⚙ Settings → Teams: tenant and client saved; sign-in asks for them first")
    def _():
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=teams]"); pg.wait_for_timeout(300)
        expect("For IT" in pg.inner_text("#settingsBody") and pg.is_visible("[data-set='teams-tenant']"), "no Teams section")
        pg.fill("[data-set='teams-tenant']", "contoso.example"); pg.dispatch_event("[data-set='teams-tenant']", "change"); pg.wait_for_timeout(500)
        expect(ev("api('GET', '/api/teams/status').then(s => s.tenant)") == "contoso.example", "tenant not saved")
        r = ev("api('POST', '/api/teams/signin').then(() => 'ok', e => e.message)")
        expect("Client ID" in r, f"sign-in without client: {r}")
        ev("api('PUT', '/api/teams/config', { tenant: '', client_id: '' })")
        close_dialogs()

    @check("+ Attach: copied script saved as a file on the thread (card, View, edit, Copy), not as message text")
    def _():
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL.split("/?")[0])
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('PAY-205')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
        script = "#!/bin/bash\n# restart batch\ncd /opt/batch && ./stop.sh\n./start.sh\n"
        # the text comes from QuietSignal's own clipboard read (no browser Allow / Block box): give it the script
        ev(f"window._clipAsked = 0; const r = navigator.clipboard.readText.bind(navigator.clipboard); navigator.clipboard.readText = () => (window._clipAsked++, r()); window.clipText = async () => {script!r}; 0")
        expect(isinstance(ev("api('GET', '/api/clipboard/text').then(r => typeof r.text)"), str), "no native clipboard read")
        n = ev("Work.current.posts.length")
        pg.click("#tplus"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu button:has-text('Attach copied text')"); pg.wait_for_selector("#snipDlg[open]")
        expect(pg.input_value("#snipText") == script.replace("\\n", "\n"), f"clipboard not pasted: {pg.input_value('#snipText')!r}")
        expect(ev("window._clipAsked") == 0, "the page asked the browser for the clipboard (Allow / Block box)")
        name = pg.input_value("#snipName")
        expect(name.startswith("script-") and name.endswith(".sh"), f"name: {name}")
        pg.fill("#snipNote", "restart script")
        pg.click("[data-snip=save]"); pg.wait_for_function(f"Work.current.posts.length === {n} + 1", timeout=5000)
        last = ev("Work.current.posts[Work.current.posts.length - 1]")
        expect("/api/props/files/" in last["html"] and name in last["html"] and "stop.sh" not in last["html"], f"post: {last['html'][:200]}")
        card = pg.locator(f"#tposts [data-post='{last['id']}'] .tatt")
        expect(card.count() == 1 and card.locator("[data-att=view]").count() == 1, "no attachment card")
        card.locator("[data-att=view]").click(); pg.wait_for_selector("#attView[open]")
        expect("./start.sh" in pg.input_value("#attView textarea.av-text"), "viewer text")
        expect(ev("document.querySelector('#attView textarea.av-text').cm.getOption('mode')") == "text/x-sh", "viewer not coloured as a shell script")
        expect(pg.locator("#attView .CodeMirror .cm-comment").count() >= 1, "no highlighted comment in the viewer")
        ev("document.querySelector('#attView textarea.av-text').cm.setValue('echo changed\\n')"); pg.wait_for_timeout(100)
        pg.click("#attView [data-av=save]"); pg.wait_for_timeout(400)
        pg.click("#attView [data-av=close]")
        card.locator("[data-att=copy]").click(); pg.wait_for_timeout(400)
        expect(ev("navigator.clipboard.readText()") == "echo changed\n", "Copy didn't give the saved text")
        expect(ev("guessSnippetName('SELECT * FROM dual')").endswith(".sql") and ev("guessSnippetName('{\"a\": 1}')").endswith(".json"), "name guessing")

    @check("threads use the bundled Lato (Slack's type): 15px body, black names, fonts load")
    def _():
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('Incident')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
        st = ev("""(async () => { await document.fonts.ready; const b = document.querySelector('#tposts .tbody'), n = document.querySelector('#tposts .tname');
            const scale = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--ui-scale')) || 1;
            return { fam: getComputedStyle(b).fontFamily, px: parseFloat(getComputedStyle(b).fontSize) / scale, w: getComputedStyle(n).fontWeight,
              ok: document.fonts.check('900 15px "WH Lato"') && document.fonts.check('15px "WH Lato"'),
              loaded: [...document.fonts].filter(f => f.family.includes('WH Lato') && f.status === 'loaded').length }; })()""")
        expect(st["fam"].startswith('"WH Lato"') and abs(st["px"] - 15) < 0.2 and st["w"] == "900", f"style: {st}")
        expect(st["loaded"] >= 2, f"Lato not loaded: {st}")

    @check("thread order: oldest first by default; newest first only for the thread where it was chosen")
    def _():
        ev("localStorage.setItem('threadOrder', 'desc'); localStorage.removeItem('threadNewest'); 0")  # an old all-threads choice is cleared
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('Incident')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(500)
        first = lambda: ev("document.querySelector('#tposts .tmsg')?.dataset.post")
        old = first(); pg.click("#torder"); pg.wait_for_timeout(300)
        expect("Newest" in pg.inner_text("#torder") and first() != old, "newest first didn't change the order")
        other = ev(f"Work.list.find(w => w.id !== '{tid}' && w.title.startsWith('PAY-201')).id")
        ev(f"Work.open('{other}')"); pg.wait_for_timeout(500)
        expect("Oldest" in pg.inner_text("#torder"), "another thread should stay oldest first")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(500)
        expect("Newest" in pg.inner_text("#torder"), "the thread should keep its own newest first")
        top = ev("[...Work.current.posts].filter(p => !p.parent).sort((a, b) => new Date(b.at) - new Date(a.at))[0].id")
        expect(first() == top, "the newest message isn't at the top")
        y = lambda sel: ev(f"document.querySelector('{sel}').getBoundingClientRect().top")
        expect(y("#taskMain .tcompose") < y("#tposts"), "newest first: the message box should be above the messages")
        pg.click("#torder"); pg.wait_for_timeout(300)
        expect("Oldest" in pg.inner_text("#torder") and first() == old, "back to oldest first")
        expect(y("#taskMain .tcompose") > y("#tposts"), "oldest first: the message box should be below the messages")

    @check("sub-threads: drag a thread onto another; searching the parent finds messages in its sub-threads")
    def _():
        ev("show('tasks')")
        par = ev("Work.list.find(w => w.title.startsWith('PAY-201')).id")
        kid = ev("Work.list.find(w => w.title.startsWith('Incident')).id")
        src = pg.locator(f"#workList [data-work='{kid}']"); dst = pg.locator(f"#workList [data-work='{par}']")
        src.drag_to(dst); pg.wait_for_timeout(800)
        expect(ev(f"Work.list.find(w => w.id === '{kid}').parent") == par, "drop didn't make it a sub-thread")
        expect(ev(f"document.querySelector('#workList [data-work=\"{kid}\"]').classList.contains('sub')"), "not indented under its thread")
        ev(f"Work.open('{par}')"); pg.wait_for_timeout(500)
        pg.fill("#tfindIn", "deadlock"); pg.dispatch_event("#tfindIn", "input")
        pg.wait_for_selector("#tfindSub:not([hidden]) .tfs-row", timeout=5000)
        expect("sub-thread" in pg.inner_text("#tfindN") and pg.locator("#tfindSub mark.tfind").count() > 0, f"counter: {pg.inner_text('#tfindN')}")
        pg.locator("#tfindSub .tfs-row").first.click(); pg.wait_for_timeout(700)
        expect(ev("Work.current.id") == kid and ev("Work.find.q") == "deadlock", "clicking a sub-thread match didn't open it there")
        # a loop is refused; back to the top level
        r = ev(f"api('POST', '/api/work/{par}/parent', {{ parent: '{kid}' }}).then(() => 'ok', e => e.message)")
        expect("itself" in r, f"a loop was allowed: {r}")
        ev(f"Work.setParent('{kid}', '')"); pg.wait_for_timeout(500)
        expect(not ev(f"Work.list.find(w => w.id === '{kid}').parent"), "back to the top level failed")

    @check("⧉ Only this thread: its own window without the thread list; connections: Open in its own window")
    def _():
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.title.startsWith('PAY-205')).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(500)
        expect(pg.is_visible("#workPop") and pg.locator("[data-tact=popout]").count() == 0, "⧉ New window should be over the thread list, not in the thread")
        pg.click("#taskMain [data-tact=more]"); pg.wait_for_timeout(300)
        with ctx.expect_page() as pw:
            pg.click("#ctxMenu button:has-text('Open this thread in a new window')")
        w = pw.value
        w.wait_for_function("typeof Work !== 'undefined' && Work.current", timeout=15000); w.wait_for_timeout(500)
        expect(w.evaluate("document.body.classList.contains('pop-single') && !document.querySelector('.tasks-side').offsetParent"), "thread list still shown")
        expect(w.evaluate(f"Work.current.id") == tid, "wrong thread")
        w.click("#popDock"); pg.wait_for_timeout(800)
        expect(w.is_closed() and pg.locator("#popChips .popchip").count() == 0, "didn't dock back")
        e = ev("S.entries.find(e => canSSH(e))?.id")
        if e:
            ev(f"show('terminal'); Tree.menu({{ clientX: 300, clientY: 300 }}, document.querySelector('#view-terminal [data-id=\"{e}\"]') || {{ dataset: {{ id: '{e}' }} }}, 'ssh')"); pg.wait_for_timeout(300)
            expect(pg.locator("#ctxMenu button:has-text('Open in its own window')").count() == 1, "no 'Open in its own window' on a connection")
            pg.keyboard.press("Escape")

    @check("move a message to another thread and back")
    def _():
        ev("show('tasks')")
        src = ev("Work.list.find(w => w.title.startsWith('PAY-205')).id")
        dst = ev("Work.list.find(w => w.title.startsWith('OPS-77')).id")
        ev(f"Work.open('{src}')"); pg.wait_for_timeout(500)
        pid = ev("Work.current.posts.find(p => !p.parent).id")
        moved = ev(f"api('POST', '/api/work/{src}/posts/{pid}/move', {{ to: '{dst}' }})")
        expect("Moved from" in moved["via"], "no 'Moved from' label")
        ev(f"api('POST', '/api/work/{dst}/posts/{moved['id']}/move', {{ to: '{src}' }})")

    @check("✎ Edit is the first thing on a message (hover bar and ⋯ menu)")
    def _():
        ev("show('tasks')")
        ev("Work.open(Work.list.find(w => w.title.startsWith('PAY-205')).id)"); pg.wait_for_timeout(500)
        msg = pg.locator("#tposts .tmsg.k-note").first
        msg.hover(); pg.wait_for_timeout(200)
        first = msg.locator(".thover button").first
        expect(first.is_visible() and "Edit" in first.inner_text(), f"first hover button: {first.inner_text()!r}")
        msg.locator(".thover [data-pact=more]").click(); pg.wait_for_timeout(200)
        expect(pg.locator("#ctxMenu button").first.inner_text().startswith("✎ Edit"), "⋯ menu doesn't start with Edit")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(100)
        msg.hover(); first.click(); pg.wait_for_timeout(200)
        expect(ev("!!document.querySelector('#tposts .tbody.editing')"), "Edit didn't start editing")
        pg.click("#tposts [data-pact=cancel]")

    @check("✎ Edit on a clipboard capture: real text, still a capture; on a server card: the connection")
    def _():
        ev("show('tasks')")
        find = lambda test: ev(f"""(async () => {{ for (const w of Work.list) {{ const d = await api('GET', '/api/work/' + w.id);
                    if (d.posts.some(p => {test})) return w.id; }} return ''; }})()""")
        tid = find("p.kind === 'capture' && !p.html")
        expect(tid, "no demo thread with a clipboard capture")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(500)
        cap = pg.locator("#tposts .tmsg.k-capture").first
        cap.scroll_into_view_if_needed(); cap.hover(); pg.wait_for_timeout(200)
        first = cap.locator(".thover button").first
        expect("Edit" in first.inner_text(), f"capture's first button: {first.inner_text()!r}")
        pid = cap.get_attribute("data-post")
        raw = ev(f"Work.current.posts.find(p => p.id === '{pid}').text")
        first.click(); pg.wait_for_timeout(200)
        expect(pg.inner_text(f"#tposts [data-post='{pid}'] .tbody").strip() == raw.strip(), "edit box doesn't hold the real text")
        pg.evaluate(f"(() => {{ const pre = document.querySelector(\"#tposts [data-post='{pid}'] .tedit-pre\"); pre.textContent += '\\nchecked by smoke'; }})()")
        pg.click(f"#tposts [data-post='{pid}'] [data-pact=save-edit]"); pg.wait_for_timeout(400)
        saved = ev(f"api('GET', '/api/work/{tid}').then(d => d.posts.find(p => p.id === '{pid}'))")
        expect(saved["kind"] == "capture" and saved["text"].endswith("checked by smoke") and not saved.get("html"), f"saved: {saved}")
        expect(saved["text"].startswith(raw.rstrip()), "the original text (passwords included) was changed")
        eid = find("p.kind === 'entry'")
        if not eid:  # the demo has no server card in a thread: post one
            eid = tid
            ev(f"api('POST', '/api/work/{tid}/posts', {{ kind: 'entry', ref: S.entries.find(e => e.port === 2222).id }})")
        ev(f"Work.open('{eid}')"); pg.wait_for_timeout(500)
        card = pg.locator("#tposts .tmsg.k-entry").first
        card.scroll_into_view_if_needed(); card.hover(); pg.wait_for_timeout(200)
        card.locator(".thover button").first.click(); pg.wait_for_timeout(400)
        expect(ev("!!document.querySelector('dialog[open]')"), "the connection didn't open for editing")
        close_dialogs()

    @check("pictures in messages: drag the corner to resize; right-click → Copy image; ⋯ → 📋 Copy (text + picture)")
    def _():
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL.split("/?")[0])
        ev("show('tasks')")
        tid = ev("Work.list.find(w => w.images > 0).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
        img = pg.locator("#tposts .tmsg.k-note .tbody img").first
        img.scroll_into_view_if_needed(); pg.wait_for_function("[...document.querySelectorAll('#tposts .tbody img')].some(i => i.complete && i.naturalWidth > 0)", timeout=10000)
        pid = img.evaluate("i => i.closest('[data-post]').dataset.post")
        b = img.bounding_box()
        pg.mouse.move(b["x"] + b["width"] - 6, b["y"] + b["height"] - 6); pg.mouse.down()
        pg.mouse.move(b["x"] + b["width"] - 120, b["y"] + b["height"] - 6, steps=5); pg.mouse.up(); pg.wait_for_timeout(600)
        html = ev(f"api('GET', '/api/work/{tid}').then(d => d.posts.find(p => p.id === '{pid}').html)")
        import re
        m = re.search(r'width="(\d+)"', html)
        expect(m and abs(int(m.group(1)) - (b["width"] - 114)) < 12, f"resized width not saved: {m and m.group(1)} vs {b['width'] - 114}")
        img = pg.locator(f"#tposts [data-post='{pid}'] .tbody img").first
        img.click(button="right"); pg.wait_for_timeout(300)
        menu = pg.inner_text("#ctxMenu")
        expect("Copy image" in menu and "Original size" in menu and "📋 Copy" in menu and "Copy text" not in menu, f"menu: {menu[:200]}")
        pg.click("#ctxMenu button:has-text('Original size')"); pg.wait_for_timeout(600)
        expect("width=" not in ev(f"api('GET', '/api/work/{tid}').then(d => d.posts.find(p => p.id === '{pid}').html)"), "Original size kept the width")
        ev(f"(() => {{ const el = document.querySelector(\"#tposts [data-post='{pid}']\"); copyPost(Work.current.posts.find(p => p.id === '{pid}'), el); }})()"); pg.wait_for_timeout(1500)
        types = ev("navigator.clipboard.read().then(items => items.flatMap(i => i.types))")
        expect("image/png" in types and ("text/html" in types or "text/plain" in types), f"clipboard: {types}")

    @check("add a Word document to a thread, formatting kept")
    def _():
        import io, zipfile
        W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"'
        doc = (f'<?xml version="1.0"?><w:document {W}><w:body>'
               '<w:p><w:pPr><w:pStyle w:val="Heading1"/></w:pPr><w:r><w:t>Cutover steps</w:t></w:r></w:p>'
               '<w:p><w:r><w:rPr><w:b/></w:rPr><w:t>Stop</w:t></w:r><w:r><w:t xml:space="preserve"> the batch</w:t></w:r></w:p>'
               '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>srv-01</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>ops</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
               '</w:body></w:document>')
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("word/document.xml", doc)
        ev("show('tasks')")
        ev("Work.open(Work.list.find(w => w.title.startsWith('PAY-205')).id)"); pg.wait_for_timeout(500)
        n = ev("Work.current.posts.length")
        pg.click("#taskMain [data-tact=more]")
        with pg.expect_file_chooser() as fc:
            pg.click("#ctxMenu button:has-text('Add a Word or Markdown')")
        fc.value.set_files(files=[{"name": "Cutover plan.docx", "mimeType": "application/vnd.openxmlformats-officedocument.wordprocessingml.document", "buffer": buf.getvalue()}])
        pg.wait_for_function(f"Work.current.posts.length === {n + 1}", timeout=10000)
        last = pg.locator("#tposts .tmsg").last
        expect(last.locator("h1", has_text="Cutover steps").count() == 1, "heading lost")
        expect(last.locator("b", has_text="Stop").count() == 1, "bold lost")
        expect(last.locator("table td", has_text="srv-01").count() == 1, "table lost")
        expect(last.locator("a", has_text="Cutover plan.docx").count() == 1, "document not attached")

    @check("search lists files attached to threads")
    def _():
        ev("show('dashboard')")
        ev("() => { const s = document.querySelector('#search'); s.value = 'cert-check'; s.dispatchEvent(new Event('input', { bubbles: true })); }")
        pg.wait_for_selector("#board .card.tcard[data-tpost]", timeout=10000)
        expect("cert-check.png" in pg.inner_text("#board"), "file not listed")
        pg.click("#board .card.tcard[data-tpost]")
        pg.wait_for_function("document.querySelector('#view-tasks').classList.contains('active') && Work.current?.title.startsWith('OPS-77')", timeout=10000)
        ev("() => { const s = document.querySelector('#search'); s.value = ''; s.dispatchEvent(new Event('input', { bubbles: true })); }")

    @check("UAT / PROD switch filters everywhere")
    def _():
        total = ev("S.entries.length")
        pg.click("#envSwitch [data-envsw=PROD]")
        pg.wait_for_timeout(300)
        envs = ev("[...new Set(S.entries.map(e => e.env))]")
        expect(envs == ["PROD"] and ev("S.entries.length") < total, f"PROD only expected, got {envs}")
        pg.click("#envSwitch [data-envsw=UAT]")
        pg.wait_for_timeout(300)
        expect(all(e.upper().startswith("UAT") for e in ev("S.entries.map(e => e.env)")), "UAT only expected")
        pg.click("#envSwitch [data-envsw=ALL]")
        pg.wait_for_timeout(300)
        expect(ev("S.entries.length") == total, "All should show everything again")

    @check("search: thread results full width, with the matching messages (who, when, highlighted) that open the thread there")
    def _():
        ev("show('dashboard')"); pg.wait_for_function("!document.body.classList.contains('side-anim')", timeout=3000); pg.wait_for_timeout(100)
        pg.fill("#search", "deadlock"); pg.dispatch_event("#search", "input")
        pg.wait_for_selector("#board .tresult .thit", timeout=10000); pg.wait_for_timeout(300)  # drawn again when the matches arrive
        card = pg.locator("#board .tresult").first
        expect(card.bounding_box()["width"] > 700, "the thread card is still narrow")
        hit = card.locator(".thit").first
        expect(hit.locator("mark").count() > 0, "the search word isn't highlighted")
        tid, pid = hit.get_attribute("data-thread"), hit.get_attribute("data-tpost")
        hit.click(); pg.wait_for_timeout(600)
        expect(ev("Work.current?.id") == tid, "didn't open that thread")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input"); ev("show('dashboard')")

    @check("💬 Assistant button sits next to ● Capturing")
    def _():
        expect(ev("document.querySelector('#capBtn').previousElementSibling?.id === 'chatFab' || document.querySelector('#capBtn').nextElementSibling?.id === 'chatFab'"), "💬 isn't next to Capturing")
        pg.click("#chatFab"); pg.wait_for_timeout(200)
        expect(not ev("document.querySelector('#chat').hidden"), "💬 didn't open the Assistant")
        pg.click("#chatFab"); pg.wait_for_timeout(200)

    @check("+ New thread asks in QuietSignal's own box, right of the click (not the browser's prompt)")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(300); pg.wait_for_function("!document.body.classList.contains('side-anim')", timeout=3000); pg.wait_for_timeout(100)  # the menu has finished sliding
        n = ev("Work.list.length")
        b = pg.locator("#workNew").bounding_box()
        pg.mouse.click(b["x"] + 20, b["y"] + 10); pg.wait_for_selector(".askbox", timeout=3000)
        box = pg.locator(".askbox").bounding_box()
        expect(box["x"] >= b["x"] + 20 and abs(box["y"] - (b["y"] - 2)) < 40, f"box not right of the click: {box} vs click {b['x'] + 20},{b['y'] + 10}")
        pg.keyboard.type("SMOKE-1 thread from the box"); pg.keyboard.press("Enter")
        pg.wait_for_function(f"Work.list.length === {n} + 1", timeout=5000)
        pg.wait_for_function("Work.current?.title === 'SMOKE-1 thread from the box'", timeout=5000)  # it opens a moment later
        pg.click("#workNew"); pg.wait_for_selector(".askbox"); pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        expect(not pg.query_selector(".askbox") and ev("Work.list.length") == n + 1, "Esc didn't cancel")

    @check("✏️ Rename a thread: right-click → Rename… and ⋯ → Rename thread…; status and ticket stay")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(300)
        w = ev("Work.list.find(w => w.title === 'SMOKE-1 thread from the box')")
        expect(w, "no SMOKE-1 thread to rename")
        ev(f"Work.open('{w['id']}')"); pg.wait_for_timeout(500)
        pg.click(f"#workList [data-work='{w['id']}']", button="right"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Rename…')"); pg.wait_for_selector("dialog.askbox[open]")
        pg.fill("dialog.askbox[open] input", "SMOKE-1 renamed thread"); pg.keyboard.press("Enter")
        pg.wait_for_function(f"Work.list.find(w => w.id === '{w['id']}')?.title === 'SMOKE-1 renamed thread'", timeout=5000)
        pg.wait_for_function(f"(document.querySelector(\"#workList [data-work='{w['id']}']\")?.textContent || '').includes('SMOKE-1 renamed thread')", timeout=5000)  # else "the list doesn't show the new name"
        expect(pg.input_value("#workTitle") == "SMOKE-1 renamed thread", "the open thread's name didn't change")
        after = ev(f"Work.list.find(w => w.id === '{w['id']}')")
        expect(after["status"] == w["status"] and after.get("jira") == w.get("jira"), f"rename changed more than the name: {after}")
        # the ⋯ menu has it too; put the old name back
        pg.click("#taskMain [data-tact=more]"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Rename thread…')"); pg.wait_for_selector("dialog.askbox[open]")
        pg.fill("dialog.askbox[open] input", "SMOKE-1 thread from the box"); pg.keyboard.press("Enter")
        pg.wait_for_function(f"Work.list.find(w => w.id === '{w['id']}')?.title === 'SMOKE-1 thread from the box'", timeout=5000)

    @check("threads: templates, Ctrl/Shift+click several (their menu, Done), F2 / Del, 💤 snooze and back, 🔀 merge")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(300)
        mk = lambda t, msg: ev(f"(async () => {{ const w = await api('POST', '/api/work', {{ title: {json.dumps(t)} }}); await api('POST', `/api/work/${{w.id}}/posts`, {{ kind: 'note', html: {json.dumps('<p>' + msg + '</p>')} }}); return w.id; }})()")
        A, B, C = mk("SMK merge A", "from A"), mk("SMK merge B", "from B"), mk("SMK merge C", "from C")
        ev("Work.loadList()"); pg.wait_for_timeout(400)
        # 📋 + New thread ▾ → a template: name asked, checklist posted, tags set
        pg.click("#workNewTpl"); pg.wait_for_timeout(200)
        m = pg.inner_text("#ctxMenu")
        expect(all(x in m for x in ("Incident", "Release / change", "UAT defect")), f"templates: {m!r}")
        pg.click("#ctxMenu button:has-text('UAT defect')"); pg.wait_for_selector("dialog.askbox[open]")
        expect(pg.input_value("dialog.askbox[open] input") == "UAT defect: ", "the template's name start isn't filled in")
        pg.keyboard.type("SMK refund screen"); pg.keyboard.press("Enter")
        pg.wait_for_function("Work.current?.title === 'UAT defect: SMK refund screen'", timeout=5000)
        cur = ev("Work.current")
        expect("defect" in (cur.get("tags") or []) and "Steps to reproduce" in "".join(p.get("html", "") for p in cur.get("posts", [])), f"template not applied: {cur.get('tags')}")
        T = cur["id"]
        # several: Ctrl+click, Shift+click; their menu; Status → Done
        pg.click(f"#workList [data-work='{A}']"); pg.wait_for_timeout(300)
        pg.click(f"#workList [data-work='{B}']", modifiers=["ControlOrMeta"])
        expect(sorted(ev("[...Work.multi]")) == sorted([A, B]), f"Ctrl+click: {ev('[...Work.multi]')}")
        expect(pg.locator("#workList .tli.msel").count() == 2, "not shown selected")
        pg.click(f"#workList [data-work='{B}']", button="right"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("2 threads selected" in m and "Merge them into one" in m and "Delete 2 threads" in m, f"menu for several: {m!r}")
        pg.hover("#ctxMenu .ctxsub-btn:has-text('Status')"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu .ctxsub-menu button:has-text('✓ Done')")
        pg.wait_for_function(f"['{A}', '{B}'].every(id => Work.list.find(w => w.id === id)?.status === 'done')", timeout=5000)
        expect(ev("Work.multi.size") == 0, "selection not cleared after Done")
        # F2 renames, Del asks (No keeps it)
        ev(f"Work.open('{C}')"); pg.wait_for_timeout(400)
        pg.locator("#workList").focus(); pg.keyboard.press("F2"); pg.wait_for_selector("dialog.askbox[open]")
        expect(pg.input_value("dialog.askbox[open] input") == "SMK merge C", "F2 didn't ask for the name")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        ev("window.__askManual = true")
        try:
            pg.locator("#workList").focus(); pg.keyboard.press("Delete"); pg.wait_for_selector("dialog.askyes[open]", timeout=5000)
            expect("SMK merge C" in pg.inner_text("dialog.askyes[open]"), "Del didn't ask about this thread")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_timeout(300)
        finally:
            ev("window.__askManual = false")
        expect(ev(f"!!Work.list.find(w => w.id === '{C}')"), "Del deleted without asking")
        # 💤 snooze: out of the list into 💤 Snoozed (folded); when the time comes it's back, marked
        ev(f"Work.snooze([Work.list.find(w => w.id === '{A}')], new Date(Date.now() + 36e5))"); pg.wait_for_timeout(500)
        expect(pg.locator("#workList [data-sec=snoozed]").count() == 1 and pg.locator(f"#workList [data-work='{A}']").count() == 0, "snoozed thread still in the list")
        ev(f"api('POST', '/api/work/{A}/snooze', {{ until: new Date(Date.now() - 1000).toISOString() }})"); ev("Work.collapsed.delete('done'); Work.loadList()"); pg.wait_for_timeout(500)  # A is Done by now: open that section
        expect(ev(f"Work.list.find(w => w.id === '{A}').woke") and "back" in pg.inner_text(f"#workList [data-work='{A}']"), "not back from snooze")
        # 🔀 merge A into B: A's message moves, A goes to the bin
        ev(f"Work.mergeAsk(Work.list.find(w => w.id === '{A}'), {{ clientX: 300, clientY: 200 }})"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Other thread')"); pg.wait_for_selector("dialog.askbox[open]")  # B is Done: not in the short list
        pg.keyboard.type("SMK merge B"); pg.keyboard.press("Enter")
        pg.wait_for_function(f"Work.current?.id === '{B}' && !Work.list.some(w => w.id === '{A}')", timeout=8000)
        texts = ev("Work.current.posts.map(p => p.html).join('')")
        expect("from A" in texts and "from B" in texts, f"messages not merged: {texts[:200]}")
        expect("Merged from" in ev("Work.current.posts.map(p => p.via || '').join(' ')"), "no 'Merged from'")
        # 📋 save as a template, then it's offered
        ev("window._tplBefore = JSON.stringify(S.settings.thread_templates || []); 0")
        ev("(Work.saveTemplate(Work.current), 0)"); pg.wait_for_selector("dialog.askbox[open]")  # not awaited: it waits for the box
        pg.fill("dialog.askbox[open] input", "SMK checklist"); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
        pg.click("#workNewTpl"); pg.wait_for_timeout(200)
        expect("SMK checklist" in pg.inner_text("#ctxMenu"), "saved template not offered")
        ev("document.querySelector('#ctxMenu').hidden = true; saveSettings({ thread_templates: JSON.parse(window._tplBefore) })")
        for i in (B, C, T):
            ev(f"api('DELETE', '/api/work/{i}')")
        ev("Work.current = null; Work.loadList()"); pg.wait_for_timeout(300)

    @check("thread ⋯ → ◆ Create a Jira issue (pretend Jira): linked to the thread; then ⑂ Branch for it")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(300)
        T = ev("(async () => { const w = await api('POST', '/api/work', { title: 'SMK settlement file late' }); await api('POST', `/api/work/${w.id}/posts`, { kind: 'note', html: '<p>File arrived 07:40, SLA 07:00</p>' }); await Work.loadList(); await Work.open(w.id); return w.id; })()")
        pg.click("#taskMain [data-tact=more]"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Create a Jira issue')"); pg.wait_for_selector("#jcDlg[open]")
        expect(pg.input_value("#jcSum") == "SMK settlement file late" and "07:40" in pg.input_value("#jcDesc"), "not filled from the thread")
        pg.fill("#jcProj", "pay"); pg.fill("#jcType", "Bug"); pg.click("#jcDlg [data-jc=go]")
        pg.wait_for_function(f"/^PAY-9\\d\\d$/.test(Work.list.find(w => w.id === '{T}')?.jira || '')", timeout=10000)
        key = ev(f"Work.list.find(w => w.id === '{T}').jira")
        expect(not pg.is_visible("#jcDlg"), "dialog stayed open")
        pg.click("#taskMain [data-tact=more]"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect(f"Branch for {key}" in m and "Create a Jira issue" not in m, f"menu after linking: {m!r}")
        pg.click(f"#ctxMenu button:has-text('Branch for {key}')"); pg.wait_for_timeout(300)
        expect(f"feature/{key}-smk-settlement-file-late" in pg.inner_text("#ctxMenu"), f"branch name: {pg.inner_text('#ctxMenu')!r}")
        ev("document.querySelector('#ctxMenu').hidden = true; 0")
        ev(f"api('DELETE', '/api/work/{T}')"); ev("Work.current = null; Work.loadList()")
        ev(f"api('DELETE', '/api/jira/{key}').then(() => Jira.load())")  # stop tracking it: later checks count the tickets

    @check("File → + New ▸ holds the new items (connection, thread, note, API request)")
    def _():
        pg.click("#menubar [data-menu=File]"); pg.wait_for_timeout(200)
        top = ev("[...document.querySelectorAll('#ctxMenu > button, #ctxMenu > .ctxsub > .ctxsub-btn')].map(b => b.textContent.trim())")
        expect(not any(t.startswith("+ New ") for t in top) and any(t.startswith("+ New") for t in top), f"File menu: {top}")
        pg.hover("#ctxMenu .ctxsub-btn:has-text('+ New')"); pg.wait_for_timeout(200)
        sub = pg.inner_text("#ctxMenu .ctxsub:has(.ctxsub-btn:has-text('+ New')) .ctxsub-menu")
        expect(all(x in sub for x in ["Connection", "Thread", "Note", "API request"]), f"+ New ▸: {sub}")
        pg.click("#ctxMenu .ctxsub-menu button:has-text('Connection')"); pg.wait_for_timeout(300)
        expect(ev("!!document.querySelector('dialog[open]')"), "New → Connection didn't open the dialog")
        close_dialogs()

    @check("server trees: the name first; host and user on the row (user@host under the Name, else host-username-sid)")
    def _():
        ev("show('terminal')"); pg.wait_for_timeout(300)
        e = ev("S.entries.find(x => canSSH(x) && !canDB(x) && x.username && x.host && !x.host.startsWith('127.'))")
        row = pg.locator(f"#view-terminal .tnode.item[data-id='{e['id']}']").first
        t = row.inner_text()
        expect(e['host'] in t and e['username'] in t, f"SSH row: {t!r}")
        ev("show('files')"); pg.wait_for_timeout(300)
        f = ev("S.entries.find(x => canFiles(x) && isFTP(x) && x.username && x.host)") or ev("S.entries.find(x => canFiles(x) && x.username && x.host && !x.host.startsWith('127.'))")
        row = pg.locator(f"#view-files .tnode.item[data-id='{f['id']}']").first
        t = row.inner_text()
        expect(f['host'] in t and f['username'] in t, f"FTP row: {t!r}")
        ev("show('sql')"); pg.wait_for_timeout(300)
        d = ev("S.entries.find(x => canDB(x) && x.username && dbService(x))")
        if d:
            want = d['name'] if ev(f"!!givenName(byId('{d['id']}'))") else f"{d['host']}-{d['username']}-" + ev(f"dbService(byId('{d['id']}')).name") # the Name from Edit connection, in full
            row = pg.locator(f"#view-sql .tnode.item[data-id='{d['id']}'] .nm").first
            expect(row.inner_text().strip().startswith(want), f"DB row: {row.inner_text()!r}, want {want}")
        ev("show('dashboard')")

    @check("search highlights every matching word in yellow (cards, notes, files, threads)")
    def _():
        ev("show('dashboard')"); ev("EnvSwitch.set('ALL')")
        pg.fill("#search", "picasso"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(800)
        marks = ev("[...document.querySelectorAll('#board mark')].map(m => m.textContent.toLowerCase())")
        expect(len(marks) >= 3 and all("picasso" in m for m in marks), f"marks: {marks[:5]}")
        expect(pg.evaluate("getComputedStyle(document.querySelector('#board mark')).backgroundColor") not in ("rgba(0, 0, 0, 0)", "transparent"), "marks not coloured")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input")

    @check("capture button at the top pauses and resumes clipboard capture")
    def _():
        was = ev("!!S.settings.watch")
        pg.click("#capBtn"); pg.wait_for_timeout(500)
        expect(ev("!!S.settings.watch") == (not was), "capture not switched")
        expect(("Capture off" in pg.inner_text("#capBtn")) == was, "button label wrong")
        expect(ev("api('GET', '/api/settings').then(s => !!s.watch)") == (not was), "not saved")
        pg.click("#capBtn"); pg.wait_for_timeout(500)
        expect(ev("!!S.settings.watch") == was, "capture not switched back")

    @check("new capture: Test tries the connection, failure shows Needs attention")
    def _():
        ev("show('dashboard')"); ev("Home.set(true)")  # the cards are in the full list
        if ssh_off():  # new SSH captures just get ✓ OK; a new database is tested instead
            sid = ev("(S.entries.find(e => e.unsorted && canSSH(e) && !canDB(e) && !suggestPlace(e)) || {}).id")
            if sid:
                pg.wait_for_selector(f"#board [data-act=accept][data-id='{sid}']", timeout=5000)
                expect(not pg.query_selector(f"#board [data-act=trytest][data-id='{sid}']"), "Test offered for SSH while SSH is off")
            eid = ev("(S.entries.find(e => e.unsorted && canDB(e) && !suggestPlace(e)) || {}).id")
            if not eid:
                raise Skip("no new database capture in the demo")
        else:
            eid = ev("(S.entries.find(e => e.unsorted && canSSH(e) && !suggestPlace(e)) || {}).id")
        expect(eid, "no new SSH capture in the demo")
        btn = f"#board [data-act=trytest][data-id='{eid}']"
        pg.wait_for_selector(btn, timeout=5000)
        pg.click(btn)
        pg.wait_for_function(f"(e => e && !e.unsorted && e.status)(byId('{eid}'))", timeout=30000)
        st = ev(f"byId('{eid}').status")
        if st == "fail":
            pg.wait_for_selector(f"#board .warnchip.fail[data-id='{eid}']", timeout=5000)
        else:
            expect(st == "ok", f"status {st}")
        ev("Home.set(false)")

    @check("Dashboard overview: recent connections and links, pinned, full list one click away")
    def _():
        ev("Home.set(false)"); ev("show('dashboard')")
        ev("""async () => { const l = S.entries.find(e => e.url && !isConn(e)); await api('POST', '/api/entries/' + l.id + '/opened'); await poll(); }""")
        pg.wait_for_timeout(600)
        expect(pg.is_visible("#today [data-tlink]"), "no Recent links")
        expect(pg.locator("#board .card").count() == 0, "the full list is on the overview")
        expect(not pg.is_visible("#viewBtn"), "View button on the overview")
        expect(pg.locator("#board [data-homeall]").count() == 0, "All connections still under Recently captured")
        pg.focus("#search"); pg.wait_for_timeout(200)
        pg.click("#searchHint [data-homeall='1']"); pg.wait_for_timeout(300)
        expect(pg.locator("#board .card").count() > 10 and pg.inner_html("#today") == "", "full list didn't open from the search tips")
        pg.click("[data-homeall='0']"); pg.wait_for_timeout(300)
        expect(pg.locator("#board .card").count() == 0, "didn't go back to the overview")
        pg.fill("#search", "picasso"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(400)
        expect(pg.locator("#board .card").count() > 0, "search shows no results")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input")

    @check("Tools → Outlook monitoring opens the mail panel")
    def _():
        pg.click("#menubar [data-menu=Tools]"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu button:has-text('Outlook monitoring')"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('.view.active').id") == "view-inbox" and ev("$('#mailPanel').open"), "mail panel not shown")
        expect(pg.is_visible("label.switch:has(#mailOn)"), "the Watch Outlook switch isn't visible")

    @check("⚙ at the top right opens Settings (both layouts) and Ctrl+, too")
    def _():
        try:
            for top in (False, True):
                ev(f"applySideTop({'true' if top else 'false'})"); pg.wait_for_timeout(300)
                expect(pg.is_visible("#settingsTop"), f"⚙ not visible (menu {'top' if top else 'left'})")
                box = pg.locator("#settingsTop").bounding_box()
                expect(box["x"] + box["width"] <= 1400, "⚙ is cut off at the right")
                pg.click("#settingsTop"); pg.wait_for_timeout(300)
                expect(ev("!!document.querySelector('dialog[open]')"), "Settings didn't open")
                close_dialogs()
        finally:
            ev("applySideTop(false)"); pg.wait_for_timeout(200)
        ev("document.activeElement && document.activeElement.blur()")
        pg.keyboard.press("Control+Comma"); pg.wait_for_timeout(300)
        expect(ev("!!document.querySelector('dialog[open]')"), "Ctrl+, didn't open Settings")
        close_dialogs()

    @check("Settings: sections on the left, each with its controls; Watch clipboard there too")
    def _():
        pg.click("#settingsTop"); pg.wait_for_timeout(500)
        tabs = ev("[...document.querySelectorAll('#settingsBody [data-settab]')].map(b => b.dataset.settab)")
        expect(tabs[:3] == ["general", "look", "notify"] and "capture" in tabs and "data" in tabs and "jira" in tabs and "ado" in tabs, f"tabs: {tabs}")
        groups = ev("[...document.querySelectorAll('#settingsBody .set-group')].map(g => g.textContent)")
        expect(groups == ["You", "Connections & accounts", "Data & safety"], f"groups: {groups}")
        for t in tabs:
            pg.click(f"[data-settab={t}]"); pg.wait_for_timeout(100)
            n = ev(f"document.querySelectorAll('#settingsBody [data-setpane={t}]:not([hidden]) .set-row').length")
            expect(n > 0, f"section {t} is empty")
        pg.click("[data-settab=capture]")
        was = ev("!!S.settings.watch")
        pg.click("#settingsBody label.switch:has([data-set=watch])"); pg.wait_for_timeout(500)
        expect(ev("!!S.settings.watch") == (not was), "Watch clipboard in Settings didn't switch capture")
        pg.click("#settingsBody label.switch:has([data-set=watch])"); pg.wait_for_timeout(500)
        close_dialogs()

    @check("left menu: fits, no page counts, no duplicate search; the rail can be expanded again")
    def _():
        expect(not pg.is_visible("#nav .navsearch"), "🔍 beside Dashboard is back")
        expect(not pg.is_visible("#nav .ng-n"), "page counts shown")
        expect(not pg.is_visible("#mainMenuBtn") and not pg.is_visible("#sideFlip"), "☰ / layout switch shown on the left")
        expect(not pg.is_visible("#nav [data-view=groups]"), "Groups still in the menu")
        expect(ev("show('groups'), document.querySelector('.view.active').id") == "view-groups", "Groups page no longer opens")
        ev("show('dashboard')")
        # at the narrowest width, the long app name must not push « (and 📌) out of the menu
        old_w = ev("document.documentElement.style.getPropertyValue('--side-w')")
        ev("document.documentElement.style.setProperty('--side-w', '170px')"); pg.wait_for_timeout(200)
        out = ev("""(() => { const s = document.querySelector('.side').getBoundingClientRect();
          return ['#sideToggle', '#sidePin'].filter(q => { const r = document.querySelector(q).getBoundingClientRect(); return r.width < 10 || r.right > s.right - 2; }) })()""")
        ev(f"document.documentElement.style.setProperty('--side-w', {old_w!r} || '')")
        expect(not out, f"cut off at the menu's edge: {out}")
        pg.click("#sideToggle"); settle_side()
        expect(pg.is_visible("#sideToggle"), "» not visible on the rail")
        pg.click("#sideToggle"); settle_side()
        expect(not ev("document.body.classList.contains('side-collapsed')"), "menu didn't expand again")

    @check("Others (default) hides UAT and PROD everywhere — trees, full list, search — until picked at the top")
    def _():
        ev("show('dashboard')"); ev("EnvSwitch.set('')")
        envs = ev("S.entries.map(e => (e.env || '').toUpperCase())")
        expect(envs and not any(e.startswith("UAT") or e.startswith("PROD") for e in envs), f"UAT/PROD listed: {set(envs)}")
        expect(pg.inner_text("#envSwitch [data-envsw=PROD] .envn").strip().isdigit(), "no hidden count on PROD")
        ev("show('terminal')"); pg.wait_for_timeout(300)
        expect(not pg.locator("#view-terminal .tree-host", has_text="prod.acme.local").count(), "PROD servers in the SSH tree")
        ev("show('dashboard')")
        pg.fill("#search", "acme"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(500)
        envs = ev("filtered().map(e => (e.env || '').toUpperCase())")
        expect(not any(e.startswith("UAT") or e.startswith("PROD") for e in envs), f"UAT/PROD in results: {set(envs)}")
        expect(pg.is_visible("#board .guard-note"), "no note about hidden UAT/PROD results")
        pg.click("#board [data-guardenv=PROD]"); pg.wait_for_timeout(400)
        envs = ev("filtered().map(e => (e.env || '').toUpperCase())")
        expect(envs and all(e.startswith("PROD") for e in envs), f"PROD picked, results: {set(envs)}")
        ev("EnvSwitch.set('')")
        pg.fill("#search", "acme env:prod"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(400)
        expect(pg.is_visible("#board .guard-note"), "env:prod typed: no way to show them")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input")
        ev("EnvSwitch.set('ALL')")

    @check("text size: bigger by default, Settings → Appearance changes it")
    def _():
        expect(float(ev("parseFloat(getComputedStyle(document.body).fontSize)")) > 15.5, "default text not bigger")
        expect(abs(float(ev("Fonts.ui()")) - 1.14) < 0.001, f"Normal should be 1.14: {ev('Fonts.ui()')}")
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=look]")
        pg.select_option("#settingsBody select[data-set=uiscale]", "1.32"); pg.wait_for_timeout(300)
        expect(float(ev("parseFloat(getComputedStyle(document.body).fontSize)")) > 18, "Larger didn't apply")
        pg.select_option("#settingsBody select[data-set=uiscale]", "1.14"); pg.wait_for_timeout(200)
        # someone who had picked the old "Normal" (1.08) moves up to the new one, once
        ev("store.set('uiScale', 1.08); store.set('uiScaleV2', false)")
        expect(abs(float(ev("Fonts.ui()")) - 1.14) < 0.001 and abs(float(ev("Fonts.ui()")) - 1.14) < 0.001, "old Normal not moved up")
        close_dialogs()

    @check("thread list: the capture thread says Active; no 'To do' badges")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(400)
        act = ev("Work.active()")
        expect(act, "no capture thread")
        expect("Active" in pg.inner_text(f"#workList [data-work='{act}'] .tli-top"), "capture thread isn't Active")
        expect(pg.locator("#workList .wstatus.todo").count() == 0, "To do badges shown")
        expect(pg.locator("#workList .wstatus.active").count() == 1, "more than one Active")

    @check("SQL snippets save and insert (stand-in session)")
    def _():
        ev("""() => { const e = S.entries.find(x => canDB(x)); const t = { sid: 'smoke', entry: e, kind: 'oracle', info: { user: 'x' }, sql: '', out: '', result: null, objects: [] };
               SQL.tabs.push(t); show('sql'); SQL.activate(t); SQL.cm.setValue('select 42 from dual'); }""")
        n = ev("api('GET', '/api/snippets').then(l => l.length)")
        ev("api('POST', '/api/snippets', { name: 'smoke test', sql: 'select 42 from dual', conn: '' })")
        ev("SQL.showOut('snip')"); pg.wait_for_timeout(500)
        expect(ev("Snippets.list.length") == n + 1, "snippet not saved")
        sid = ev("Snippets.list.find(s => s.name === 'smoke test').id")
        ev(f"api('DELETE', '/api/snippets/{sid}')")
        ev("SQL.tabs = SQL.tabs.filter(t => t.sid !== 'smoke'); SQL.activate(SQL.tabs[0] || null)")

    @check("API page: send a request through QuietSignal")
    def _():
        ev("show('api')"); pg.wait_for_timeout(400)
        ev("Api.edit(Api.blank(), true)")
        pg.fill("#apiURL", f"http://127.0.0.1:{JIRA}/rest/api/2/serverInfo")
        pg.click("#apiSend")
        pg.wait_for_function("Api.resp && Api.resp.status > 0", timeout=15000)
        pg.wait_for_timeout(300)
        expect(ev("document.querySelector('#apiResp').classList.contains('cm-s-wh')") and "cm-property" in ev("highlightHTML('{\"a\": 1}', 'application/json')"), "answer not coloured")
        ev("$('#apiBodyType').value = 'json'; $('#apiBodyType').dispatchEvent(new Event('change')); Api.dirty = false; $('#apiBody').value = '{\"id\": 4711}'; 0")
        expect(ev("$('#apiBody').cm.getOption('mode')") == "application/json" and ev("$('#apiBody').value") == '{"id": 4711}', "body editor")
        expect(not ev("Api.dirty"), "setting the body from code counted as an edit")

    @check("compare two folders and two files")
    def _():
        d = os.path.join(SIM, "data", "reference", "smoke")
        os.makedirs(os.path.join(d, "A"), exist_ok=True); os.makedirs(os.path.join(d, "B"), exist_ok=True)
        open(os.path.join(d, "A", "x.properties"), "w").write("a=1\nb=2\n")
        open(os.path.join(d, "B", "x.properties"), "w").write("a=1\nb=3\n")
        ev("Compare.st = null")
        ev("Compare.open(Compare.ref('smoke/A'), Compare.ref('smoke/B'))")
        pg.wait_for_function("Compare.st && Compare.st.entries", timeout=10000)
        expect(ev("Compare.st.entries.find(e => e.rel === 'x.properties').status") == "diff", "files should differ")
        ev("Compare.openFiles(Compare.ref('smoke/A/x.properties'), Compare.ref('smoke/B/x.properties'))")
        pg.wait_for_function("Compare.st.mode === 'file'", timeout=10000)
        expect(ev("Compare.st.file.blocks.length") == 1, "one difference expected")
        # the two-pane look: toolbar, path bars, red difference, overview, the line box, the status bar
        for sel in ["#cmpDlg .cmp-tb", "#cmpDlg .cmp-path", "#cmpDlg tr.cr.chg", "#cmpDlg .cmp-map .mk.d", "#cmpDlg .cmp-line", "#cmpDlg .cmp-status"]:
            expect(pg.query_selector(sel), f"missing {sel}")
        expect("1 difference section" in pg.inner_text("#cmpDlg .cmp-status"), pg.inner_text("#cmpDlg .cmp-status"))
        pg.click("#cmpDlg tr.cr.chg td.tx >> nth=0")
        expect("b=2" in pg.inner_text("#cmpDlg .cmp-line") and "b=3" in pg.inner_text("#cmpDlg .cmp-line"), "the selected line, left above right")
        # copy across, then ↶ Undo and ↷ Redo (button and Ctrl+Z / Ctrl+Y)
        expect(ev("document.querySelector('#cmpDlg [data-cact=undo]').disabled"), "nothing to undo yet")
        pg.click("#cmpDlg [data-cto=b]")
        expect(ev("Compare.st.file.blocks.length") == 0 and ev("Compare.st.file.B[1]") == "b=2" and ev("Compare.st.file.dirtyB"), "copied to the right")
        pg.click("#cmpDlg [data-cact=undo]")
        expect(ev("Compare.st.file.blocks.length") == 1 and ev("Compare.st.file.B[1]") == "b=3" and not ev("Compare.st.file.dirtyB"), "undo puts it back")
        pg.click("#cmpDlg [data-cact=redo]")
        expect(ev("Compare.st.file.B[1]") == "b=2", "redo copies it again")
        pg.click("#cmpDlg .cmp-status"); pg.keyboard.press("Control+z")
        expect(ev("Compare.st.file.B[1]") == "b=3", "Ctrl+Z undoes")
        pg.keyboard.press("Control+y")
        expect(ev("Compare.st.file.B[1]") == "b=2", "Ctrl+Y redoes")
        ev("Compare.undo(false); 0")  # leave it unchanged, so closing doesn't ask
        close_dialogs()

    @check("compare a file on two servers (read-only)")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        lab = os.path.join(os.environ.get("UITEST_LAB", SIM), "lab")  # the pretend servers' files (shared by the parts of the test)
        for n, v in (("acme-app-01", "1"), ("acme-bat-01", "2")):
            os.makedirs(os.path.join(lab, n, "conf"), exist_ok=True)
            open(os.path.join(lab, n, "conf", "smoke.properties"), "w").write(f"x={v}\npassword=p{v}\n")
        ev("Compare.st = null")  # not the previous check's result
        ev("""Compare.openFiles(Compare.remote(S.entries.find(e => e.port === 2222), 'conf/smoke.properties'),
                            Compare.remote(S.entries.find(e => e.port === 2223), 'conf/smoke.properties'))""")
        pg.wait_for_function("Compare.st && Compare.st.mode === 'file'", timeout=15000)
        expect(not pg.query_selector("#cmpDlg [data-cto]"), "copy buttons must be off for servers")
        expect("p1" not in pg.inner_text("#cmpDlg .cmp-files"), "password should be hidden")
        close_dialogs()

    @check("import connections from a PuTTY .reg file")
    def _():
        reg = ('Windows Registry Editor Version 5.00\r\n\r\n[HKEY_CURRENT_USER\\Software\\SimonTatham\\PuTTY\\Sessions\\smoke%20jump]\r\n'
               '"HostName"="smoke-jump.example.com"\r\n"UserName"="ops"\r\n"PortNumber"=dword:00000016\r\n"Protocol"="ssh"\r\n')
        import base64
        r = ev(f"api('POST', '/api/import/conns/read', {{ name: 'x.reg', content: '{base64.b64encode(reg.encode()).decode()}' }})")
        expect(r["source"] == "putty" and r["items"][0]["host"] == "smoke-jump.example.com", f"read: {r}")

    @check("SSH keys window: off by default (~/.ssh not read, hidden); Settings → Security turns it on")
    def _():
        expect(ev("S.sshKeysOff"), "the SSH keys window is on by default")
        expect(ev("api('GET', '/api/sshkeys').then(r => r.off === true && !r.keys.length && !r.hosts.length)"), "~/.ssh was read")
        ev("show('terminal')"); pg.wait_for_timeout(200)
        expect(not pg.is_visible("#view-terminal [data-tool=sshkeys]"), "🔑 Keys button shown while off")
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=security]")
        pg.click("#settingsBody label.switch:has([data-set=sshkeys])"); pg.wait_for_timeout(800)
        expect(not ev("S.sshKeysOff"), "ticking didn't turn it on")
        close_dialogs()
        expect(pg.is_visible("#view-terminal [data-tool=sshkeys]"), "🔑 Keys button not shown when on")
        pg.click("#menubar [data-menu=Tools]"); pg.wait_for_timeout(200)
        expect("SSH keys" in pg.inner_text("#ctxMenu"), "SSH keys not in the Tools menu when on")
        pg.keyboard.press("Escape")

    @check("SSH keys window lists keys; ＋ Create key makes a new one for GitHub")
    def _():
        if ssh_keys_off():
            raise Skip("the SSH keys window is off in Settings")
        ev("SSHKeys.open()"); pg.wait_for_timeout(600)
        expect(pg.is_visible("#sshKeysDlg"), "keys window")
        # ＋ Create key (the demo's home folder is made up): a new ed25519 key, listed and copied for GitHub
        before = ev("SSHKeys.data.keys.length")
        pg.fill("#skEmail", "jdoe@example.com"); pg.click("#sshKeysDlg [data-skmake]"); pg.wait_for_timeout(1000)
        keys = ev("SSHKeys.data.keys.map(k => k.type + ' ' + k.comment)")
        expect(len(keys) == before + 1 and "ssh-ed25519 jdoe@example.com" in keys, f"new key not listed: {keys}")
        expect("Made" in pg.inner_text("#sshKeysDlg .sk-how") and "GitHub" in pg.inner_text("#sshKeysDlg .sk-how"), "no 'made and copied' note")
        close_dialogs()

    @check("? shortcut sheet")
    def _():
        ev("document.activeElement && document.activeElement.blur()")
        pg.keyboard.press("?"); pg.wait_for_timeout(200)
        expect(ev("!!document.getElementById('keysDlg')?.open"), "sheet did not open")
        close_dialogs()

    @check("questions are QuietSignal boxes titled QuietSignal, never the browser's “127.0.0.1 says”")
    def _():
        ev("window.__askManual = true; window._ans = 'pending'; askYes('Delete the thing?').then(v => _ans = v); 0")
        pg.wait_for_selector("dialog.askyes[open]")
        expect("QuietSignal" in pg.inner_text("dialog.askyes .ask-head") and "127.0.0.1" not in pg.inner_text("dialog.askyes"), "no QuietSignal title")
        expect("danger" in pg.get_attribute("dialog.askyes [data-ask=ok]", "class"), "Delete question should have the delete-style OK")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        expect(ev("_ans") is False, f"Esc should answer no: {ev('_ans')}")
        ev("askYes('Go on?').then(v => _ans = v); 0"); pg.wait_for_selector("dialog.askyes[open]")
        pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        expect(ev("_ans") is True, "Enter should answer yes")
        ev("askText('Name?', 'abc').then(v => _ans = v); 0"); pg.wait_for_selector("dialog.askbox[open]")
        expect("QuietSignal" in pg.inner_text("dialog.askbox .ask-head"), "question box title")
        pg.keyboard.type("xyz"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        expect(ev("_ans") == "xyz", f"askText answer: {ev('_ans')}")
        ev("window.__askManual = false")
        expect(not native, f"browser pop-ups appeared: {native[:3]}")

    @check("dashboard: Needs you · Working on · Recent (no empty boxes; Jira and Azure DevOps in one ticket list); bookmarks as rows")
    def _():
        ev("show('dashboard'); Home.set(false)"); pg.wait_for_timeout(800)
        heads = ev("[...document.querySelectorAll('#today .home-h')].map(h => h.textContent)")
        expect(heads[:2] == ["Needs you", "Working on"], f"sections: {heads}")
        expect(pg.locator("#today .needs .need").count() >= 1 and pg.locator("#stats .stat").count() == 0, "nothing under Needs you (the demo has connections that need attention)")
        expect(pg.locator("#today .tsrc.jira").count() >= 1 and pg.locator("#today .tsrc.ado").count() >= 1, "My tickets doesn't list Jira and Azure DevOps together")
        pg.locator("#today [data-tado]").first.click(); pg.wait_for_timeout(500)
        expect(ev("document.querySelector('.view.active').id") == "view-ado", "an Azure DevOps ticket doesn't open its page")
        ev("show('dashboard')"); pg.wait_for_timeout(400)
        boxes = ev("[...document.querySelectorAll('#today .tcardx')].map(c => c.querySelectorAll('.tc-row').length)")
        expect(all(n > 0 for n in boxes), f"an empty box is shown: {boxes}")
        ev("Home.set(true)"); pg.wait_for_timeout(600)
        rows = pg.locator("#board .linkrows .linkrow").count()
        expect(rows >= 3, f"bookmarks not shown as rows ({rows})")
        expect(pg.locator("#board .card .host").filter(has_text="www.bbc.co.uk").count() == 0, "a bookmark is still a card")
        ev("Home.set(false)")

    @check("⧉ New window in each tree area opens that whole page (SSH, FTP, SQL, Tasks)")
    def _():
        for view in ("terminal", "files", "sql"):
            ev(f"show('{view}')"); pg.wait_for_timeout(300)
            b = pg.locator(f"#view-{view} .tree-tools [data-tool=popout]")
            expect(b.count() == 1 and b.is_visible(), f"no ⧉ New window in the {view} tree")
        ev("show('files')"); pg.wait_for_timeout(300)
        with ctx.expect_page() as pw:
            pg.click("#view-files .tree-tools [data-tool=popout]")
        w = pw.value
        w.wait_for_function("document.body.classList.contains('popout') && document.querySelector('#view-files').classList.contains('active')", timeout=15000)
        expect(not w.evaluate("document.body.classList.contains('pop-single')"), "whole FTP page expected")
        w.wait_for_timeout(800)
        expect(w.evaluate("!!document.querySelector('#view-files .tree-host').offsetParent && document.querySelectorAll('#view-files .tree .tnode.item').length > 0"), "no connections in the FTP window")
        expect(w.evaluate("document.querySelector('#view-files .tree-main').getBoundingClientRect().width > innerWidth * 0.5"), "the FTP panes are squeezed")
        w.click("#popDock"); pg.wait_for_timeout(800)
        expect(w.is_closed(), "didn't dock back")
        ev("show('tasks')"); pg.wait_for_timeout(300)
        with ctx.expect_page() as pw:
            pg.click("#workPop")
        w = pw.value
        w.wait_for_function("document.body.classList.contains('popout') && document.querySelector('#view-tasks').classList.contains('active')", timeout=15000)
        expect(w.evaluate("!!document.querySelector('.tasks-side').offsetParent"), "the whole Tasks page should keep its thread list")
        w.click("#popDock"); pg.wait_for_timeout(800)

    @check("new windows open centred the first time, then where that kind of window was when docked back")
    def _():
        ev("localStorage.removeItem('wh-popwin:page:files')")
        p = ev("Popout.place('page', 'files')")
        cx = ev("screen.availLeft + screen.availWidth / 2"); cy = ev("screen.availTop + screen.availHeight / 2")
        expect(abs(p["x"] + p["w"] / 2 - cx) <= 2 and abs(p["y"] + p["h"] / 2 - cy) <= 2, f"not centred: {p}")
        ev("show('files')"); pg.wait_for_timeout(300)
        with ctx.expect_page() as pw:
            pg.click("#view-files .tree-tools [data-tool=popout]")
        w = pw.value; w.wait_for_function("document.body.classList.contains('popout')", timeout=15000)
        w.evaluate("Popout.savePlace = function () { localStorage.setItem(this.posKey(this.me.kind, this.me.id), JSON.stringify({ x: 40, y: 60, w: 900, h: 640 })); }; 0")  # headless windows can't be moved: pretend it was
        w.click("#popDock"); pg.wait_for_timeout(600)
        got = ev("Popout.place('page', 'files')")
        expect(got == {"x": 40, "y": 60, "w": 900, "h": 640}, f"position not kept: {got}")
        ev("localStorage.removeItem('wh-popwin:page:files')")

    @check("🔎 Ask: Confluence pages and Jira issues together, words in yellow; ⚙ Settings → Ask has the Confluence sign-in")
    def _():
        ev("show('ask')"); pg.wait_for_timeout(500)
        expect(pg.is_visible("#askQ") and pg.is_hidden("#askAIWrap"), "Ask page / AI should be off by default")
        expect(pg.is_checked("#askInConf") and not pg.is_checked("#askInJira"), "default should be Confluence only")
        pg.check("#askInJira")
        pg.fill("#askQ", "how do we restart the batch server?"); pg.press("#askQ", "Enter")
        pg.wait_for_selector("#askOut .ask-row", timeout=15000)
        srcs = ev("[...document.querySelectorAll('#askOut .ask-src')].map(x => x.textContent)")
        expect(any("Confluence" in x for x in srcs) and any("Jira" in x for x in srcs), f"sources: {srcs}")
        expect("restart runbook" in pg.inner_text("#askOut").lower() and pg.locator("#askOut mark.tfind").count() > 0, "runbook / marks missing")
        expect(pg.locator("#askOut .ask-err").count() == 0, pg.inner_text("#askOut")[:200])
        srch = pg.inner_text("#askOut .ask-srcs")
        expect("Confluence" in srch and "Jira" in srch, f"searched: {srch}")
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=ask]"); pg.wait_for_timeout(400)
        expect(pg.locator("#settingsBody [data-set=conf-open]").count() == 1 and "AI answers" in pg.inner_text("#settingsBody"), "no Ask settings (Confluence: the Jira & Confluence window)")
        ev("document.querySelector('#confTestState').textContent = ''; 0")  # the earlier "✓ connected" isn't this test's answer
        pg.click("#settingsBody [data-set=conf-test]"); pg.wait_for_function("/connected|✕|rror/.test(document.querySelector('#confTestState').textContent)", timeout=8000)
        expect("connected" in pg.inner_text("#confTestState"), f"test: {pg.inner_text('#confTestState')}")
        expect(ev("api('GET', '/api/ask/config').then(c => c.ai)") is False, "AI must be off by default")
        close_dialogs()

    @check("📚 Confluence local copy: pick spaces in Settings, it downloads, Ask searches it (word endings), every hour by default")
    def _():
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=ask]"); pg.wait_for_timeout(500)
        expect(pg.input_value("#settingsBody select[data-set=ci-every]") == "60", "should fetch changes every hour by default")
        pg.click("#settingsBody [data-set=ci-pick]"); pg.wait_for_selector("dialog.ci-pick[open] .ci-list input", timeout=10000)
        pg.check("dialog.ci-pick input[value=OPS]"); pg.check("dialog.ci-pick input[value=PAY]")
        pg.click("dialog.ci-pick [data-ci=ok]")
        pg.wait_for_function("api('GET', '/api/confindex').then(x => !x.running && x.pages >= 5)", timeout=20000)
        ix = ev("api('GET', '/api/confindex')")
        expect(ix["on"] and sorted(ix["spaces"]) == ["OPS", "PAY"] and ix["per_space"].get("OPS", 0) >= 3, f"index: {ix}")
        pg.select_option("#settingsBody select[data-set=ci-every]", "120"); pg.wait_for_timeout(400)
        expect(ev("api('GET', '/api/confindex').then(x => x.every)") == 120, "interval not saved")
        close_dialogs()
        ev("show('ask')"); pg.wait_for_timeout(300)
        ev("$('#askInJira').checked = false; localStorage.setItem('askSources', '[\"confluence\"]'); 0")
        pg.fill("#askQ", "restart payment after outage"); pg.press("#askQ", "Enter")
        pg.wait_for_function("document.querySelector('#askOut').innerText.includes('local copy')", timeout=15000)  # the new results, not the last search's
        txt = pg.inner_text("#askOut")
        expect("Restarting payment services after an outage" in txt and "local copy" in txt, txt[:300])
        expect(pg.locator("#askOut .ask-src.jira").count() == 0, "Jira searched while only Confluence is ticked")
        pg.click("#askInConf"); pg.wait_for_timeout(200)
        expect(pg.is_checked("#askInConf"), "unticking both should be refused")
        ev("api('PUT', '/api/confindex', { on: false, spaces: [], every: 60 }).then(() => api('DELETE', '/api/confindex'))")

    @check("📌 pinned left menu stays as it is; 🔎 Ask button at the top next to 💬")
    def _():
        ev("show('dashboard')"); pg.wait_for_timeout(300)
        if ev("document.body.classList.contains('side-collapsed')"): ev("toggleSide()"); pg.wait_for_timeout(400)
        coll = lambda: ev("document.body.classList.contains('side-collapsed')")
        expect(not coll(), "menu should be full size to start")
        pg.click("#sidePin"); pg.wait_for_timeout(200)
        expect(ev("document.body.classList.contains('side-pinned')") and pg.get_attribute("#sidePin", "aria-pressed") == "true", "pin didn't take")
        ev("show('terminal')"); pg.wait_for_timeout(500)
        expect(not coll(), "pinned menu shrank on the SSH page")
        ev("toggleSide()"); pg.wait_for_timeout(300)
        expect(not coll(), "Ctrl+B / « changed a pinned menu")
        pg.reload(); pg.wait_for_function("typeof S !== 'undefined' && S.entries.length > 0", timeout=20000); pg.wait_for_timeout(1500); close_dialogs()
        expect(ev("document.body.classList.contains('side-pinned')"), "pin not kept after a restart")
        pg.click("#sidePin"); pg.wait_for_timeout(200)
        ev("show('terminal')"); pg.wait_for_timeout(500)
        expect(coll(), "unpinned: the SSH page should shrink the menu again")
        ev("show('dashboard')"); pg.wait_for_timeout(400)
        expect(pg.locator("#gsearch #askTop + #chatFab").count() == 1, "Ask button not right before the chat button")
        pg.click("#askTop"); pg.wait_for_timeout(400)
        expect(ev("document.querySelector('#view-ask').classList.contains('active') && document.activeElement.id === 'askQ'"), "Ask button didn't open Ask")
        ev("EnvSwitch.set('ALL')")

    @check("⧉ every page opens in its own window (top bar icon, left-menu right-click) and docks back")
    def _():
        views = ev("[...document.querySelectorAll('#nav button[data-view]')].map(b => b.dataset.view).filter(v => !['terminal', 'files', 'sql', 'tasks', 'groups'].includes(v))")
        own = ['api', 'git', 'ref', 'notes']  # beside their own list
        expect(len(views) >= 8, f"pages: {views}")
        bad = []
        for v in views:
            ev(f"show('{v}')"); pg.wait_for_timeout(250)
            v = ev("document.querySelector('.view.active').id.replace('view-', '')")  # Tickets → its Jira or Azure DevOps tab
            sel = f"#view-{v} [data-pagepop={v}]" if v in own else "#pagePop"
            if not pg.is_visible(sel):
                bad.append(v + ": no icon"); continue
            if v in own and pg.is_visible("#pagePop"):
                bad.append(v + ": icon twice")
            with ctx.expect_page() as pw:
                pg.click(sel)
            w = pw.value
            errs = []; w.on("pageerror", lambda e: errs.append(str(e)))
            try:
                w.wait_for_function(f"document.body.classList.contains('popout') && document.querySelector('#view-{v}')?.classList.contains('active')", timeout=15000)
            except Exception:
                bad.append(v + ": didn't open")
            if errs: bad.append(v + ": " + errs[0][:80])
            w.click("#popDock"); pg.wait_for_timeout(500)
        expect(not bad, f"pages: {bad}")
        ev("show('notes')"); pg.wait_for_timeout(200)
        pg.click("#nav button[data-view=cal]", button="right"); pg.wait_for_timeout(300)
        expect(pg.locator("#ctxMenu button:has-text('Open in a new window')").count() == 1, "no left-menu right-click option")
        pg.keyboard.press("Escape")
        ev("show('terminal')"); pg.wait_for_timeout(200)
        expect(not pg.is_visible("#pagePop"), "SSH has its icon by the tree, not in the top bar")
        ev("show('dashboard')")

    @check("📡 Capture traffic on a server: live packets Wireshark-style, filter, bytes, stop, .pcap")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        e = ev("S.entries.find(e => e.port === 2222)")
        ev(f"show('terminal'); Tree.menu({{ clientX: 300, clientY: 300 }}, {{ dataset: {{ id: '{e['id']}' }} }}, 'ssh')"); pg.wait_for_timeout(300)
        expect(pg.locator("#ctxMenu button:has-text('Capture traffic')").count() == 1, "no Capture traffic on a server")
        pg.keyboard.press("Escape")
        ev(f"Pcap.open(S.entries.find(e => e.id === '{e['id']}'))"); pg.wait_for_selector("#pcapDlg[open]")
        pg.uncheck("#pcapDlg [data-pc=sudo]")
        pg.fill("#pcapDlg [data-pc=filter]", "port 1521"); pg.click("#pcapDlg [data-pc=start]")
        pg.wait_for_function("document.querySelectorAll('#pcapDlg tbody tr').length >= 4", timeout=15000)
        protos = ev("[...document.querySelectorAll('#pcapDlg tbody tr td:nth-child(5)')].map(td => td.textContent)")
        expect(set(protos) == {"TNS"}, f"filter port 1521: {set(protos)}")
        info = pg.inner_text("#pcapDlg tbody tr:first-child td:last-child")
        expect("1521" in info and "PSH" in info, f"info: {info}")
        pg.click("#pcapDlg tbody tr:first-child"); pg.wait_for_timeout(500)
        ascii = ev("document.querySelector('#pcapDlg .pc-hex').textContent.split('\\n').filter(l => /^[0-9a-f]{4}  /.test(l)).map(l => l.slice(56)).join('')")
        expect("SELECT status FROM refunds" in ascii, f"packet bytes not shown: {ascii[:120]!r}")
        pg.click("#pcapDlg [data-pc=stop]"); pg.wait_for_function("!Pcap.running", timeout=10000)
        expect("Stopped" in pg.inner_text("#pcapDlg .pc-status"), pg.inner_text("#pcapDlg .pc-status"))
        head = ev("fetch(`/api/pcap/${Pcap.id}/file`).then(r => r.arrayBuffer()).then(b => [...new Uint8Array(b.slice(0, 4))])")
        expect(head == [0xd4, 0xc3, 0xb2, 0xa1], f"not a pcap: {head}")
        pg.fill("#pcapDlg [data-pc=find]", "nothing-matches-this"); pg.wait_for_timeout(200)
        expect(pg.locator("#pcapDlg tbody tr").count() == 0, "row filter")
        # 🧵 into a thread
        tid = ev("Work.list.find(w => w.title.startsWith('PAY-205')).id")
        pg.click("#pcapDlg [data-pc=thread]"); pg.wait_for_selector(".ws-box[open]")
        pg.check(f".ws-box input[value='{tid}']"); pg.click(".ws-box [data-ws=ok]"); pg.wait_for_timeout(800)
        posts = ev(f"api('GET', '/api/work/{tid}').then(w => w.posts.map(p => p.html || ''))")
        expect(any("Capture on" in p and ".pcap" in p for p in posts), "the capture isn't in the thread")
        # stop by itself after N packets
        pg.fill("#pcapDlg [data-pc=find]", "")
        pg.fill("#pcapDlg [data-pc=maxp]", "7"); pg.fill("#pcapDlg [data-pc=filter]", ""); pg.click("#pcapDlg [data-pc=start]")
        pg.wait_for_function("!Pcap.running && Pcap.rows.length > 0", timeout=20000)
        expect(ev("Pcap.rows.length") == 7 and "after 7 packets" in pg.inner_text("#pcapDlg .pc-status"), f"{ev('Pcap.rows.length')} / {pg.inner_text('#pcapDlg .pc-status')}")
        close_dialogs()

    @check("🗂 workspaces: File menu; a new workspace with sample data opens separately; listed to switch to")
    def _():
        pg.click("#menubar .mb[data-menu=File]"); pg.wait_for_timeout(300)
        labels = pg.inner_text("#ctxMenu")
        expect(all(x in labels for x in ("New workspace", "Open workspace", "Switch workspace", "Close workspace")), labels[:300])
        pg.keyboard.press("Escape")
        ev("window._realOpen = window.open; window.open = (u) => { window._wsURL = u; return {}; }; 0")  # catch the new window's address
        wsn = "Smoke Demo " + str(int(time.time()) % 100000)  # a fresh name each run
        ev(f"Workspaces.go({{ name: '{wsn}', create: true, sample: true }}, 'new')")
        pg.wait_for_function("!!window._wsURL", timeout=30000)
        ev("window.open = window._realOpen; 0")  # later checks open real windows
        u = ev("window._wsURL")
        expect(":%d/" % ev("+location.port") not in u, f"same port as this workspace: {u}")
        w = ctx.new_page(); w.goto(u)
        w.wait_for_function("typeof S !== 'undefined' && S.settings && S.entries.length > 0", timeout=20000)
        w.evaluate("EnvSwitch.set('ALL')"); w.wait_for_timeout(800)  # sample servers are mostly UAT / PROD
        expect(w.evaluate("S.settings.workspace") == wsn and w.evaluate("S.entries.length") >= 12, f"not the sample workspace: {w.evaluate('S.settings.workspace')} / {w.evaluate('S.entries.length')}")
        expect(w.evaluate("S.entries.every(e => !e.host || e.host.endsWith('.example.com') || ['127.0.0.1', 'localhost'].includes(e.host))"), "sample data isn't made up")
        # its pretend servers work: a terminal on pay-app-01, SQL on the payments DB, the FTP folder
        w.evaluate("show('terminal'); Term.open(S.allEntries.find(e => e.name === 'Payments app 1'))")
        termText = "Term.tabs.map(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) s += b.getLine(i).translateToString(true) + '\\n'; return s; }).join('')"
        w.wait_for_function(f"/deploy@pay-app-01/.test({termText})", timeout=20000)
        w.keyboard.type("cd /opt/payments && ls\n"); w.wait_for_function(f"/releases/.test({termText})", timeout=10000)
        # the shell's current folder shows on the tab (followed every few seconds, Linux servers)
        w.wait_for_function("(document.querySelector('#termTabs .tab .tdir')?.textContent || '').includes('/opt/payments')", timeout=30000)  # followed every 3 s: slower when the machine is busy
        w.evaluate("show('sql'); SQL.open(S.allEntries.find(e => e.name === 'Payments DB'))")
        w.wait_for_function("SQL.active && SQL.active.sid", timeout=20000)
        w.evaluate("SQL.cm.setValue('SELECT status, count(*) FROM payments GROUP BY status ORDER BY 2 DESC'); SQL.run(false)")
        w.wait_for_function("/SETTLED/.test(document.querySelector('#sqlRes').textContent)", timeout=15000)
        expect(w.evaluate("getComputedStyle(document.querySelector('#sqlRes table.grid')).display") == "table", "the results' rows are drawn beside the headings")
        expect(w.evaluate("S.entries.some(e => e.name === 'Payments DB')"), "the demo database is hidden until UAT is picked")
        w.evaluate("Remote.connect(S.allEntries.find(e => e.name === 'Legacy reports (FTP)'))")
        w.wait_for_function("Remote.items && Remote.items.some(i => i.name === 'reports')", timeout=15000)
        expect(not ev("S.entries.some(e => (e.host || '').endsWith('.acme.example.com'))"), "data leaked into this workspace")
        ev("Workspaces.load()"); pg.wait_for_timeout(500)
        names = ev("Workspaces.list.map(w => w.name)")
        expect(wsn in names, f"not listed: {names}")
        expect(any(it[0].startswith(wsn) for it in ev("Workspaces.menuItems()")), "not in Switch workspace")
        # 📤 copy a connection into that workspace (with its password)
        src = ev("S.allEntries.find(e => e.port === 2222)")
        r = ev(f"api('POST', '/api/workspaces/copy', {{ to: '{wsn}', ids: ['{src['id']}'] }})")
        expect(r.get("copied") == 1, f"copy: {r}")
        w.evaluate("poll()")
        w.wait_for_function(f"(S.allEntries || []).some(e => e.port === 2222 && e.host === {json.dumps(src['host'])})", timeout=10000)
        got = w.evaluate(f"S.allEntries.find(e => e.port === 2222 && e.host === {json.dumps(src['host'])})")
        expect(got.get("has_password"), f"the copy didn't arrive with its password: {got}")
        w.evaluate("api('POST', '/api/quit').catch(() => {})"); w.close()

    @check("📋 Help → support report: shown first, no secrets or addresses")
    def _():
        ev("SupportReport.open()"); pg.wait_for_selector(".support-dlg[open] .support-text")
        t = pg.inner_text(".support-dlg .support-text")
        expect("QuietSignal support report" in t and "Version:" in t and "Jira:" in t, t[:200])
        tok = ev("new URLSearchParams(location.search).get('t') || ''")
        expect("127.0.0.1" not in t and "acme.local" not in t and (not tok or tok not in t), "the report shows an address or the sign-in key")
        pg.click(".support-dlg [data-sr=close]")

    @check("🗑 recycle bin: a deleted note and connection can be put back; Delete forever; Empty")
    def _():
        nid = ev("api('POST', '/api/notes', { title: 'Bin test note', body: 'x' }).then(n => n.id)")
        ev(f"api('DELETE', '/api/notes/{nid}')")
        ev("RecycleBin.open()"); pg.wait_for_selector("#binDlg[open] .bin-row")
        expect("Bin test note" in pg.inner_text("#binDlg .bin-list") and "30 days left" in pg.inner_text("#binDlg .bin-list"), pg.inner_text("#binDlg .bin-list")[:200])
        pg.locator("#binDlg .bin-row", has_text="Bin test note").locator("[data-bin=restore]").click(); pg.wait_for_timeout(600)
        expect(ev("api('GET', '/api/notes').then(l => l.some(n => n.title === 'Bin test note'))"), "note not restored")
        ev(f"api('DELETE', '/api/notes/{nid}')"); ev("RecycleBin.draw()"); pg.wait_for_timeout(400)
        ev("window.__askManual = false")
        pg.locator("#binDlg .bin-row", has_text="Bin test note").locator("[data-bin=forever]").click(); pg.wait_for_timeout(700)
        expect("Bin test note" not in pg.inner_text("#binDlg .bin-list"), "Delete forever")
        close_dialogs()

    @check("🧵 thread list is small (no message text) and finds a thread by a word in a message")
    def _():
        wid = ev("api('POST', '/api/work', { title: 'Speed test thread' }).then(w => w.id)")
        try:
            ev(f"api('POST', '/api/work/{wid}/posts', {{ kind: 'note', html: '<p>the quokkaline job hung again</p>' }})")
            expect(ev("api('GET', '/api/work').then(l => l.every(w => !('search' in w)))"), "the list still carries the messages' text")
            ev("show('tasks'); Work.loadList(); 0"); pg.wait_for_timeout(500)
            pg.fill("#workSearch", "quokkaline")
            pg.wait_for_function("[...document.querySelectorAll('[data-work]')].some(e => e.textContent.includes('Speed test thread'))", timeout=5000)
            expect(ev("document.querySelectorAll('.tli[data-work]').length") == 1, "other threads shown too")
            pg.fill("#workSearch", "")
            # the main search: found by the message, with the message shown
            pg.fill("#search", "quokkaline"); ev("show('dashboard'); 0")
            pg.wait_for_function("document.querySelector('#view-dashboard').innerText.includes('quokkaline job hung')", timeout=8000)
            expect("Speed test thread" in pg.inner_text("#view-dashboard"), "not in the main search")
            pg.fill("#search", "")
        finally:
            ev(f"api('DELETE', '/api/work/{wid}').catch(() => 0)"); ev("Work.loadList(); 0")

    @check("🔔 messages: the bottom message stays on hover, opens the list; a notification opens what it's about")
    def _():
        ev("window.__mlAct = 0; toast('Saved test-msg-77', false, () => window.__mlAct = 1, 'Open'); 0")
        pg.hover("#toast"); pg.wait_for_timeout(3000)
        expect(ev("document.querySelector('#toast').className.includes('show')"), "the message went away while the mouse was on it")
        pg.click("#toast", position={"x": 8, "y": 8}); pg.wait_for_selector("#msgLogDlg[open]")
        expect("Saved test-msg-77" in pg.inner_text("#msgLogDlg .msglog-list"), pg.inner_text("#msgLogDlg .msglog-list")[:200])
        pg.locator("#msgLogDlg .msglog-row", has_text="test-msg-77").click(); pg.wait_for_timeout(300)
        expect(ev("window.__mlAct") == 1, "clicking it didn't do its action")
        ev("MsgLog.add({ notice: { n: 990001, kind: 'monitor', title: '🔴 Down — Test check', body: 'refused', view: 'monitor', ref: 'none' } }); show('dashboard'); 0")
        expect(pg.inner_text("#bellTop .bell-n") == "1", "the bell doesn't count it")
        pg.click("#bellTop"); pg.wait_for_selector("#msgLogDlg[open]")
        expect(pg.inner_text("#bellTop .bell-n") == "" and ev("document.querySelector('#bellTop .bell-n').hidden"), "seen: the count stays")
        pg.locator("#msgLogDlg .msglog-row", has_text="Down — Test check").click(); pg.wait_for_timeout(500)
        expect(ev("document.querySelector('#view-monitor').classList.contains('active')"), "the notification didn't open Monitor")
        expect(not ev("document.querySelector('#msgLogDlg').open"), "the list stayed open")

    @check("🔒 Monitor shows a certificate's days left (amber / red)")
    def _():
        soon = ev("new Date(Date.now() + 10.5 * 864e5).toISOString()")
        later = ev("new Date(Date.now() + 200 * 864e5).toISOString()")
        import json as _json
        body = _json.dumps({"on": True, "interval": 60, "allow_prod": False, "checks": [
            {"id": "c1", "name": "Payments console", "kind": "http", "target": "https://pay.example.com/", "host": "pay.example.com", "up": True, "ms": 40, "detail": "200 OK", "at": later, "hist": [True],
             "cert_expires": soon, "cert_subject": "pay.example.com", "cert_issuer": "Acme CA"},
            {"id": "c2", "name": "Portal", "kind": "http", "target": "https://portal.example.com/", "host": "portal.example.com", "up": True, "ms": 40, "detail": "200 OK", "at": later, "hist": [True],
             "cert_expires": later}]})
        pg.route("**/api/monitor", lambda r: r.fulfill(status=200, content_type="application/json", body=body))
        try:
            ev("show('monitor'); Monitor.load(); 0"); pg.wait_for_selector("#monList .cert-chip")
            chips = ev("[...document.querySelectorAll('#monList .cert-chip')].map(c => c.className + '|' + c.textContent)")
            expect(any("bad" in c and "10 days" in c for c in chips) and any(" ok" in c for c in chips), str(chips))
            # control center: the banner, the tiles, the filters
            expect("Certificates need attention" in pg.inner_text("#monHero .mon-headline"), pg.inner_text("#monHero")[:200])
            expect(pg.locator("#monHero .mon-kpi").count() == 6, "the number tiles")
            pg.click("#monHero .mon-kpi.warn[data-monf=certs]"); pg.wait_for_timeout(200)
            expect(pg.locator("#monList .mon-row").count() == 2, "certificates filter")
            pg.click("#monSeg [data-monf=problems]"); pg.wait_for_timeout(200)
            expect(pg.locator("#monList .mon-row").count() == 1 and "Payments console" in pg.inner_text("#monList"), "problems: the expiring certificate")
            pg.fill("#monQ", "nothing-like-this"); pg.wait_for_timeout(200)
            expect("Nothing matches" in pg.inner_text("#monList"), "search")
            pg.fill("#monQ", ""); pg.click("#monSeg [data-monf=all]")
        finally:
            pg.unroute("**/api/monitor")

    @check("▶ run a command on several servers (PROD asked) and 🛡 the PROD activity log has it")
    def _():
        pid = ev("""api('POST', '/api/entries', { name: 'LAB prod copy', project: 'Lab', host: '127.0.0.1', port: 2222, protocol: 'ssh', env: 'PROD',
            username: 'deploy', password: 'Demo#2026' }).then(e => e.id)""")
        try:
            ev("poll()"); pg.wait_for_function(f"!!byId('{pid}')", timeout=8000)
            lab = ev("S.allEntries.find(e => e.port === 2222 && e.env === 'UAT').id")
            ev(f"MultiRun.open([byId('{lab}'), byId('{pid}')])"); pg.wait_for_selector("#multiRunDlg[open]")
            expect("PROD" in pg.inner_text("#multiRunDlg .mr-servers"), "PROD not marked")
            pg.fill("#mrCmd", "echo multi-$((6*7))"); pg.click("#multiRunDlg [data-mr=run]")
            pg.wait_for_function("document.querySelectorAll('#multiRunDlg .mr-card').length === 2", timeout=20000)
            outs = pg.inner_text("#multiRunDlg .mr-out")
            expect(outs.count("multi-42") == 2, outs[:300])
            close_dialogs()
            ev("ProdLog.open()"); pg.wait_for_selector("#prodLogDlg[open] table.prodlog")
            txt = pg.inner_text("#prodLogDlg .prodlog-list")
            expect("echo multi-$((6*7))" in txt and "LAB prod copy" in txt and "on several servers" in txt, txt[:300])
            pg.fill("#prodLogQ", "nothing-like-this-xyz"); pg.wait_for_timeout(700)
            expect("Nothing matches" in pg.inner_text("#prodLogDlg .prodlog-list"), "search")
            close_dialogs()
        finally:
            ev(f"api('DELETE', '/api/entries/{pid}').catch(() => 0)")
            ev("poll()"); pg.wait_for_function(f"!byId('{pid}')", timeout=8000)  # gone from the page too (later checks count PROD)

    @check("🔎 Ask: My threads & notes finds a note and opens it")
    def _():
        nid = ev("api('POST', '/api/notes', { title: 'Zebrafrost runbook', body: 'restart the zebrafrost batch after the lock clears' }).then(n => n.id)")
        try:
            show_view = "show('ask')"
            ev(show_view)
            ev("$('#askInConf').checked = false; $('#askInJira').checked = false; $('#askInMine').checked = true; 0")
            ev("Ask.run('zebrafrost batch'); 0")
            pg.wait_for_function("document.querySelector('#askOut')?.innerText.includes('Zebrafrost runbook')", timeout=10000)
            out = pg.inner_text("#askOut")
            expect("📝 Note" in out and "My threads & notes" in out, out[:300])
            pg.click("#askOut .ask-title"); pg.wait_for_timeout(800)
            expect(ev("document.querySelector('#view-notes').classList.contains('active')"), "the note didn't open")
        finally:
            ev("$('#askInConf').checked = true; $('#askInMine').checked = false; localStorage.setItem('askSources', '[\"confluence\"]'); 0")
            ev(f"api('DELETE', '/api/notes/{nid}').catch(() => 0)")

    @check("🎬 presentation mode: passwords stay hidden, no PROD, capture paused, blur; off puts it back")
    def _():
        ev("EnvSwitch.set('ALL')"); pg.wait_for_timeout(300)
        prod_before = ev("S.entries.filter(e => (e.env || '').toUpperCase() === 'PROD').length")
        watch_before = ev("!!S.settings.watch")
        ev("Presenting.toggle(true)"); pg.wait_for_timeout(700)
        expect(ev("document.body.classList.contains('presenting')") and pg.is_visible("#presPill"), "not presenting")
        expect(ev("S.entries.filter(e => (e.env || '').toUpperCase() === 'PROD').length") == 0, "PROD still shown")
        expect(ev("!S.settings.watch"), "capture not paused")
        expect(ev("document.body.classList.contains('pres-blur')"), "blur not on")
        ev("show('dashboard'); Home.set(true)"); pg.wait_for_timeout(500)
        if ev("!!document.querySelector('#board [data-eye]')"):
            ev("document.querySelector('#board [data-eye]').click()"); pg.wait_for_timeout(200)
            expect(ev("[...document.querySelectorAll('#board .pwv')].every(v => v.textContent === PW_MASK)"), "a password was shown")
        ev("Home.set(false)")
        pg.click("#presPill"); pg.wait_for_timeout(700)
        expect(not ev("document.body.classList.contains('presenting')"), "still presenting")
        expect(ev("S.entries.filter(e => (e.env || '').toUpperCase() === 'PROD').length") == prod_before, "PROD not back")
        expect(ev("!!S.settings.watch") == watch_before, "capture not as before")

    @check("🔔 notifications: a notice with Open; quiet while presenting; switches in Settings")
    def _():
        ev("Notices.last = 0")
        body = json.dumps({"notices": [{"n": 1, "kind": "monitor", "title": "🔴 Down — App port", "body": "connection refused", "view": "monitor"}], "last": 1, "native": False})
        pg.route("**/api/notifications*", lambda r: r.fulfill(status=200, content_type="application/json", body=body))
        ev("Presenting.toggle(true)"); pg.wait_for_timeout(400)
        ev("Notices.poll()"); pg.wait_for_timeout(500)
        expect("Down — App port" not in (pg.inner_text("#toast") if pg.is_visible("#toast") else ""), "a notification popped up while presenting")
        ev("Presenting.toggle(false)"); pg.wait_for_timeout(400)
        ev("Notices.last = 0; Notices.poll()"); pg.wait_for_timeout(500)
        expect("Down — App port" in pg.inner_text("#toast"), "no notice")
        pg.click("#toast button:has-text('Open')"); pg.wait_for_timeout(400)
        expect(ev("document.querySelector('#view-monitor').classList.contains('active')"), "Open didn't go to Monitor")
        pg.unroute("**/api/notifications*")
        pg.click("#settingsTop"); pg.wait_for_timeout(400); pg.click("[data-settab=notify]"); pg.wait_for_timeout(300)
        for k in ("notmon", "notjira", "notrem", "autoupd"):
            expect(pg.locator(f"#settingsBody [data-set={k}]").count() == 1, f"no switch {k}")
        pg.click("[data-settab=general]"); pg.wait_for_timeout(300)  # the update switches stay under General
        pg.click("#settingsBody label:has([data-set=autoupd])"); pg.wait_for_timeout(400)
        expect(ev("$('#settingsDlg').open"), "the update switch closed Settings (it was the Check-for-updates button)")
        pg.click("#settingsBody label:has([data-set=autoupd])"); pg.wait_for_timeout(300)
        close_dialogs()

    @check("⏺ record the screen (with sound) and 🎙 sound only: named and posted to the active thread")
    def _():
        fake_media()  # a pretend screen and pretend sounds stand in for the browser's picker and the microphone
        ev("show('tasks')"); pg.wait_for_selector("#tplus")
        ev("Recorder.last = null; 0")
        pg.click("#tplus"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu button:has-text('Record the screen')"); pg.wait_for_selector("dialog.recask[open]")
        pg.check("dialog.recask [name=reck][value=window]")
        expect(ev("document.querySelector('dialog.recask [data-snd=mic]').checked && document.querySelector('dialog.recask [data-snd=sys]').checked"), "microphone and laptop sound should be on by default")
        pg.click("dialog.recask [data-rec=ok]")
        pg.wait_for_selector("#recBar", timeout=5000); pg.wait_for_timeout(1500)
        expect("Recording a window" in pg.inner_text("#recBar"), pg.inner_text("#recBar"))
        pg.click("#recBar [data-recbar=stop]")
        pg.wait_for_function("!!Recorder.last", timeout=10000)
        d = ev("Recorder.last")
        expect(ev("__rec")[0] == ["screen", True, "window"], f"asked for {ev('__rec')}")
        expect(d["name"].startswith("recording-") and d["name"].endswith((".mp4", ".webm")) and d["size"] > 0, f"saved {d}")
        expect(not pg.query_selector("#recBar"), "the bar stays after Stop")
        ev(f"Work.open('{d['thread']}')"); pg.wait_for_selector(f".tbody video[src='/api/props/files/{d['id']}']", timeout=5000)
        expect(ev(f"document.querySelector(\".tbody video[src='/api/props/files/{d['id']}']\").controls"), "no player controls")
        expect(d["name"] in pg.inner_text("#tposts"), "the name isn't in the post")
        # sound only (a Teams meeting): the microphone and the computer's sound, an audio player
        ev("Recorder.last = null; __rec.length = 0; Recorder.start('audio'); 0"); pg.wait_for_selector("dialog.recask[open]")
        expect(ev("document.querySelector('dialog.recask [data-snd=mic]').checked && document.querySelector('dialog.recask [data-snd=sys]').checked"), "sound only starts with both sounds")
        pg.click("dialog.recask [data-rec=ok]"); pg.wait_for_selector("#recBar", timeout=5000); pg.wait_for_timeout(1200)
        expect("Recording sound" in pg.inner_text("#recBar"), pg.inner_text("#recBar"))
        pg.click("#recBar [data-recbar=stop]"); pg.wait_for_function("!!Recorder.last", timeout=10000)
        d = ev("Recorder.last")
        expect(sorted(x[0] for x in ev("__rec")) == ["mic", "screen"] and ["screen", True, "browser"] in ev("__rec"), f"asked for {ev('__rec')}")
        expect(d["name"].startswith("sound-recording-"), f"saved {d}")
        ev(f"Work.open('{d['thread']}')"); pg.wait_for_selector(f".tbody audio[src='/api/props/files/{d['id']}']", timeout=5000)
        # the others' sound not shared (no "Also share tab audio"): said at once, then only my voice if I choose so
        ev("window.__noSys = true; window.__askManual = true; Recorder.last = null; Recorder.start('audio'); 0"); pg.wait_for_selector("dialog.recask[open]")
        try:
            pg.click("dialog.recask [data-rec=ok]"); pg.wait_for_selector("dialog.askyes[open]:has(.ask-msg)", timeout=5000)
            expect("won’t be heard" in pg.inner_text("dialog.askyes:has(.ask-msg)") and "tab audio" in pg.inner_text("dialog.askyes:has(.ask-msg)"), pg.inner_text("dialog.askyes:has(.ask-msg)"))
            pg.click("dialog.askyes:has(.ask-msg) [data-ask=no]"); pg.wait_for_selector("#recBar", timeout=5000)
            bar = pg.inner_text("#recBar")
            expect("🎙 you" in bar and "others" not in bar, bar)
            pg.click("#recBar [data-recbar=stop]"); pg.wait_for_function("!!Recorder.last", timeout=10000)
        finally:
            ev("window.__noSys = false; window.__askManual = false; 0")
        # ✕ throws it away (asks first): nothing is saved
        ev("Recorder.last = null; Recorder.start('monitor'); 0"); pg.wait_for_selector("dialog.recask[open]")
        pg.click("dialog.recask [data-rec=ok]"); pg.wait_for_selector("#recBar", timeout=5000)
        pg.click("#recBar [data-recbar=discard]"); pg.wait_for_function("!document.querySelector('#recBar')", timeout=5000); pg.wait_for_timeout(500)
        expect(ev("Recorder.last") is None, "a discarded recording was saved")

    @check("📝 a meeting's transcript: each side's sound goes with the recording as WAV; the thread says how it went")
    def _():
        fake_media()  # its own: "⏺ record the screen" may run in another part
        # the speech engine "ready"; catch what the page sends
        ev("""window._realApi2 = api; api = (m, u, b) => u === '/api/speech' && m === 'GET' ? Promise.resolve({ ready: true, setup: {}, models: [], done: [], pending: 1 }) : _realApi2(m, u, b);
            window._realFetch = window.fetch; window._sent = null;
            window.fetch = async (u, o) => { if (u === '/api/recording') { window._sent = {}; for (const [k, v] of o.body.entries()) window._sent[k] = v instanceof Blob ? { size: v.size, head: new TextDecoder().decode(await v.slice(0, 16).arrayBuffer()) } : v; } return _realFetch(u, o); }; 0""")
        try:
            ev("Recorder.last = null; Recorder.start('audio'); 0"); pg.wait_for_selector("dialog.recask[open]")
            expect(ev("document.querySelector('dialog.recask [data-snd=txt]').checked"), "sound only: transcript should be ticked")
            pg.click("dialog.recask [data-rec=ok]"); pg.wait_for_selector("#recBar", timeout=5000); pg.wait_for_timeout(1500)
            pg.click("#recBar [data-recbar=stop]"); pg.wait_for_function("!!Recorder.last && !!window._sent", timeout=10000)
            sent = ev("_sent")
            expect(sent.get("transcribe") == "1" and sent["you"]["head"].startswith("RIFF") and "WAVE" in sent["you"]["head"] and sent["you"]["size"] > 16000
                   and sent["others"]["size"] > 16000, f"sent {sent}")
            d = ev("Recorder.last")
            expect(d.get("transcribing"), f"saved {d}")
            ev(f"Work.open('{d['thread']}')")
            # no engine on the test PC: the reply under the recording says so (on a PC with it, the transcript)
            pg.wait_for_function(f"_realApi2('GET', '/api/work/{d['thread']}').then(w => (w.posts || []).some(p => p.parent && /transcript couldn’t be written|Transcript:/.test(p.html || '')))", timeout=15000)
        finally:
            ev("api = _realApi2; window.fetch = _realFetch; 0")

    @check("• Slack lists in a thread: “* ” / “- ” starts bullets, “1. ” numbers, Shift+Enter next bullet, twice ends the list")
    def _():
        ev("show('tasks')"); pg.wait_for_selector("#tbox")
        ev("$('#tbox').innerHTML = ''; 0"); pg.click("#tbox")
        pg.keyboard.type("* first"); pg.keyboard.press("Shift+Enter"); pg.keyboard.type("second")
        expect(ev("[...document.querySelectorAll('#tbox ul > li')].map(l => l.textContent.replace(/\u200B/g, ''))") == ["first", "second"], ev("$('#tbox').innerHTML"))
        pg.keyboard.press("Shift+Enter"); pg.keyboard.press("Shift+Enter"); pg.keyboard.type("after")
        expect(ev("$('#tbox').querySelectorAll('li').length") == 2 and "after" in ev("$('#tbox').innerText") and not ev("[...$('#tbox').querySelectorAll('li')].some(l => l.textContent.includes('after'))"), ev("$('#tbox').innerHTML"))
        pg.keyboard.press("Shift+Enter"); pg.keyboard.type("1. one")
        expect(ev("[...document.querySelectorAll('#tbox ol > li')].map(l => l.textContent.replace(/\u200B/g, ''))") == ["one"], ev("$('#tbox').innerHTML"))
        ev("$('#tbox').innerHTML = ''; 0"); pg.click("#tbox"); pg.keyboard.type("a - b and 2*3 *bold*")
        expect(not ev("$('#tbox').querySelector('ul, ol')") and ev("!!$('#tbox b')"), "only at the start of a line: " + ev("$('#tbox').innerHTML"))
        ev("$('#tbox').innerHTML = ''; Drafts.set(Work.current.id, ''); 0")

    @check("⧉ a page in its own window keeps what was open: the thread, the compare")
    def _():
        for x in ctx.pages:  # a window an earlier check left open would be reused (no new window)
            if x != pg:
                x.close()
        ev("show('tasks')"); pg.wait_for_selector("#workPop")
        tid = ev("Work.list.find(w => !w.general && !w.archived).id")
        ev(f"Work.open('{tid}')"); pg.wait_for_function(f"Work.current && Work.current.id === '{tid}'", timeout=5000)
        with ctx.expect_page(timeout=8000) as pop:
            pg.click("#workPop")
        w = pop.value
        try:
            w.wait_for_function(f"typeof Work !== 'undefined' && Work.current && Work.current.id === '{tid}'", timeout=20000)
        finally:
            w.close()
        pg.wait_for_timeout(500)
        d = os.path.join(SIM, "data", "reference", "smoke")
        for x, v in (("A", "2"), ("B", "3")):  # made here too: "compare two folders" may run in the other part
            os.makedirs(os.path.join(d, x), exist_ok=True); open(os.path.join(d, x, "x.properties"), "w").write(f"a=1\nb={v}\n")
        ev("Compare.st = null; Compare.openFiles(Compare.ref('smoke/A/x.properties'), Compare.ref('smoke/B/x.properties'))")
        pg.wait_for_function("Compare.st && Compare.st.mode === 'file'", timeout=10000)
        with ctx.expect_page(timeout=8000) as pop:
            pg.click("#cmpDlg [data-cpop]")
        w = pop.value
        try:
            w.wait_for_function("typeof Compare !== 'undefined' && Compare.st && Compare.st.mode === 'file' && document.querySelector('#cmpDlg')?.open && Compare.st.file.blocks.length === 1", timeout=20000)
            expect("x.properties" in w.inner_text("#cmpDlg .cmp-pbar"), "the compare's files in the new window")
        finally:
            w.close()
        pg.wait_for_timeout(500)
        expect(not ev("!!document.querySelector('#cmpDlg')?.open"), "the compare moved to the new window")

    @check("📝 Markdown (.md): Import makes a thread (one post per heading); dropped on a thread it becomes one message")
    def _():
        ev("show('tasks')"); pg.wait_for_timeout(300)
        before = ev("Work.list.length")
        ev("""Work.importWord([new File(['# MD import PAY-777\\n\\n## Before\\n- **backup** first\\n- check\\n\\n## After\\nsmoke test'], 'release.md', { type: 'text/markdown' })]); 0""")
        pg.wait_for_timeout(1500)
        expect(ev("Work.list.length") == before + 1, "no thread made from the .md")
        expect(ev("Work.current?.title") == "MD import PAY-777", f"opened: {ev('Work.current?.title')}")
        expect(ev("Work.current.posts.length") == 2 and pg.locator("#tposts b", has_text="backup").count() > 0, "posts / bold not kept")
        expect(pg.locator("#tposts li", has_text="check").count() > 0, "list not kept")
        ev("""Work.importInto([new File(['# Runbook\\n\\nRestart `tomcat`'], 'runbook.md')]); 0"""); pg.wait_for_timeout(1500)
        expect(ev("Work.current.posts.length") == 3 and pg.locator("#tposts code", has_text="tomcat").count() > 0, "the .md wasn't added as a message")
        expect(ev("Work.current.files.some(f => f.name === 'runbook.md')"), "the .md file isn't attached")
        ev("api('DELETE', '/api/work/' + Work.current.id).then(() => Work.loadList()); 0"); pg.wait_for_timeout(500)

    @check("✏️ sketch: drawn with the mouse, posted to a thread as a picture; kept with a note, edited in place, removed")
    def _():
        def draw():
            pg.wait_for_selector("dialog.scribdlg[open] canvas")
            box = pg.locator("dialog.scribdlg canvas").bounding_box()
            pg.mouse.move(box["x"] + 50, box["y"] + 50); pg.mouse.down()
            for i in range(10):
                pg.mouse.move(box["x"] + 60 + i * 20, box["y"] + 60 + i * 8)
            pg.mouse.up()
            pg.click("dialog.scribdlg [data-tool=box]")
            pg.mouse.move(box["x"] + 300, box["y"] + 100); pg.mouse.down(); pg.mouse.move(box["x"] + 420, box["y"] + 180); pg.mouse.up()
            inked = ev("""(() => { const c = document.querySelector('dialog.scribdlg canvas'), d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
              let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] < 200) n++; return n })()""")
            expect(inked > 200, f"nothing drawn ({inked} dark pixels)")
        ev("show('tasks')"); ev("Work.open(Work.list.find(w => w.title.startsWith('PAY-205')).id)"); pg.wait_for_timeout(500)
        n = ev("Work.current.posts.length")
        ev("Scribble.toThread(); 0"); draw()
        pg.click("dialog.scribdlg [data-act=save]")
        pg.wait_for_function(f"Work.current.posts.length === {n + 1}", timeout=10000)
        expect(pg.locator("#tposts .tmsg").last.locator("img[src*='/api/props/files/']").count() == 1, "the sketch isn't a picture in the thread")
        # a note: ✏️ Sketch keeps it under the note; click edits it in place; ✕ removes it
        ev("show('notes')"); pg.wait_for_timeout(300)
        ev("api('POST', '/api/notes', { title: 'Sketch test', body: 'Sketch test' }).then(n => Notes.renderLists().then(() => Notes.open('note:' + n.id))); 0"); pg.wait_for_timeout(800)
        expect(pg.is_visible("#sketchBtn"), "no ✏️ Sketch button for a note")
        pg.click("#sketchBtn"); draw(); pg.click("dialog.scribdlg [data-act=save]"); pg.wait_for_timeout(800)
        expect(pg.locator("#noteSketches img").count() == 1, "the sketch isn't under the note")
        first = pg.get_attribute("#noteSketches img", "data-nsk")
        pg.click("#noteSketches img"); draw(); pg.click("dialog.scribdlg [data-act=save]"); pg.wait_for_timeout(800)
        expect(pg.locator("#noteSketches img").count() == 1 and pg.get_attribute("#noteSketches img", "data-nsk") != first, "editing didn't replace the sketch")
        ev("window.__askManual = false; 0")
        pg.click("#noteSketches [data-nskx]"); pg.wait_for_timeout(300)
        if pg.is_visible("dialog.askyes[open]"): pg.click("dialog.askyes [data-ask=ok]")
        pg.wait_for_timeout(500)
        expect(pg.locator("#noteSketches img").count() == 0, "the sketch wasn't removed")

    @check("🔴 Record box: three cards, sound switches, red Start; tree failure says so on the name line; login box keeps the host whole")
    def _():
        ev("show('tasks'); Recorder.last = null; Recorder.start('monitor'); 0"); pg.wait_for_selector("dialog.recask[open]")
        expect(pg.locator("dialog.recask .rec-kind").count() == 3, "not three cards")
        lefts = ev("[...document.querySelectorAll('dialog.recask .rec-kind')].map(c => Math.round(c.getBoundingClientRect().top))")
        expect(len(set(lefts)) == 1, f"cards not side by side: {lefts}")
        pg.click("dialog.recask .rec-kind:has([value=audio])")
        expect(ev("document.querySelector('dialog.recask [name=reck][value=audio]').checked"), "clicking a card doesn't pick it")
        pg.click("dialog.recask .rec-sw:has([data-snd=mic])")
        expect(not ev("document.querySelector('dialog.recask [data-snd=mic]').checked"), "the microphone switch doesn't switch")
        expect(ev("getComputedStyle(document.querySelector('dialog.recask [data-rec=ok]')).backgroundColor") in ("rgb(217, 45, 32)",), "Start isn't red")
        pg.click("dialog.recask [data-rec=no]"); pg.wait_for_timeout(200)
        # a failed last try: in words, on the server's line
        ev("show('terminal')"); pg.wait_for_timeout(300)
        # set, draw and read in one go (a background refresh would otherwise put the real status back)
        res = ev("""(() => { const id = document.querySelector('#view-terminal .tnode.item[data-id]').dataset.id, e = S.entries.find(x => x.id === id);
          e.status = 'fail'; e.status_at = new Date().toISOString(); e.status_msg = 'timeout'; Tree.render();
          const r = document.querySelector(`#view-terminal .tnode[data-id='${id}']`), f = r && r.querySelector('.lastfail'), n = r && r.querySelector('.nm');
          if (!f) return [r ? r.textContent : 'no row', false];
          const a = n.getBoundingClientRect(), b = f.getBoundingClientRect();
          return [f.textContent, Math.abs((a.top + a.bottom) / 2 - (b.top + b.bottom) / 2) < 6] })()""")
        expect("failed" in res[0], f"the failure isn't in words: {res[0]!r}")
        expect(res[1], "the failure mark is not on the name's line")
        # login box: the host on its own line, whole
        ev("askCreds({ host: 'acme-tpp-05.dev.acme.local', name: 'Touchpoint DEV05' }); 0"); pg.wait_for_selector("#credDlg[open]")
        expect(ev("(() => { const h = document.querySelector('#credDlg .cred-host'); return h && h.scrollWidth <= h.clientWidth + 1 && h.textContent.includes('acme-tpp-05.dev.acme.local') })()"), "host broken or cut in the login box")
        close_dialogs()

    @check("tidy: assistant makes room, whole thread title, 🗑 Delete set apart, Git changes in plain words, shortcut search, file ⋯ menu")
    def _():
        ev("show('tasks')"); ev("Work.open(Work.list.find(w => w.title.startsWith('PAY-201')).id)"); pg.wait_for_timeout(600)
        t = ev("(() => { const i = document.querySelector('#workTitle'); return [i.scrollWidth, i.clientWidth] })()")
        expect(t[0] <= t[1] + 2, f"the thread title is cut: {t}")
        # the assistant: the page moves over instead of being covered
        ev("Chat.toggle(true)"); pg.wait_for_timeout(300)
        cover = ev("(() => { const c = document.querySelector('#chat').getBoundingClientRect(), v = document.querySelector('#view-tasks').getBoundingClientRect(); return Math.round(v.right - c.left) })()")
        ev("Chat.toggle(false)")
        expect(cover <= 2, f"the assistant covers the page by {cover}px")
        # ⋯ → 🗑 Delete this thread is last and marked
        pg.click("#taskMain [data-tact=more]"); pg.wait_for_timeout(300)
        last = ev("[...document.querySelectorAll('#ctxMenu > button')].pop()")
        expect(ev("(() => { const b = [...document.querySelectorAll('#ctxMenu > button')].pop(); return b.textContent.startsWith('🗑') && b.classList.contains('ctxdanger') })()"), "Delete isn't last / marked in the thread menu")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # Git: no raw git header lines
        ev("show('git')"); pg.wait_for_timeout(800)
        if pg.locator("#gitLog .cm").count():
            pg.locator("#gitLog .cm").first.click(); pg.wait_for_timeout(1200)
            diff = pg.inner_text("#gitDetail pre.diff")
            expect("diff --git" not in diff and "index " not in diff and "+++ " not in diff and "📄" in diff, f"raw git lines in the changes: {diff[:200]!r}")
        # shortcut sheet: find filters the rows
        ev("Keys.open()"); pg.wait_for_timeout(300)
        pg.fill("#keysDlg .kfind", "screenshot"); pg.wait_for_timeout(200)
        shown = ev("[...document.querySelectorAll('#keysDlg .krow')].filter(r => !r.hidden).length")
        expect(1 <= shown <= 3, f"find in shortcuts shows {shown} rows")
        close_dialogs()
        # Folders: a file's rarer actions in ⋯
        ev("show('ref')"); pg.wait_for_timeout(500)
        f = ev("(Ref.items.find(i => !i.dir && /\\.(txt|json|ya?ml|properties)$/i.test(i.path)) || {}).path || ''")
        expect(f, "no file in Folders to try")
        ev(f"Ref.sel = {f!r}; Ref.render(); 0"); pg.wait_for_timeout(800)
        if True:
            pg.click("#refDetail [data-ramore]"); pg.wait_for_timeout(300)
            m = pg.inner_text("#ctxMenu")
            expect(pg.is_visible("#ctxMenu") and "Older copies" in m and "Delete" in m, f"file ⋯ menu: {m!r}")
            tops = ev("[...document.querySelectorAll('#refDetail > .ghead > *')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2) })")
            expect(max(tops) - min(tops) <= 6, f"the file's buttons wrap to a second line: {tops}")
            pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")

    @check("📁 Folders like Explorer: Ctrl/Shift+click selects (no auto-compare), right-click Cut/Copy/Paste/Move/Delete/Compare, Ctrl+C/V")
    def _():
        ev("show('ref')"); pg.wait_for_timeout(800)
        ev("api('POST', '/api/ref/folder', { path: 'MultiA' }).then(() => api('POST', '/api/ref/folder', { path: 'MultiB' }))"); pg.wait_for_timeout(300)
        ev("Promise.all(['one', 'two'].map(n => fetch('/api/ref/file?new=1&path=' + encodeURIComponent('MultiA/' + n + '.txt'), { method: 'PUT', body: n }))).then(() => Ref.load())"); pg.wait_for_timeout(600)
        ev("Ref.open.add('MultiA'); Ref.open.add('MultiB'); Ref.render(); 0"); pg.wait_for_timeout(300)
        ev("window._cmp = 0; window._co = Compare.open; Compare.open = () => { _cmp++; }; 0")
        pg.click("#refTree [data-rp='MultiA/one.txt']"); pg.click("#refTree [data-rp='MultiA/two.txt']", modifiers=["ControlOrMeta"]); pg.wait_for_timeout(300)
        expect(ev("_cmp") == 0, "Ctrl+click compared at once")
        expect(ev("Ref.multi.size") == 2 and pg.locator("#refTree .rnode.sel").count() == 2, "two files aren't selected")
        expect(pg.is_visible("#refDetail [data-rm=compare]"), "no Compare button for two files")
        pg.click("#refTree [data-rp='MultiA/two.txt']", button="right"); pg.wait_for_timeout(400)
        m = pg.inner_text("#ctxMenu")
        for w in ("Cut", "Copy", "Move to", "Delete", "Compare these two"):
            expect(w in m, f"{w} missing from the menu: {m!r}")
        pg.click("#ctxMenu button:has-text('Compare these two')"); pg.wait_for_timeout(200)
        expect(ev("_cmp") == 1, "Compare these two didn't compare"); ev("Compare.open = _co; 0")
        # Copy (Ctrl+C), then right-click MultiB → Paste
        ev("document.activeElement.blur()"); pg.keyboard.press("ControlOrMeta+c"); pg.wait_for_timeout(200)
        pg.click("#refTree [data-rp='MultiB']", button="right"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Paste')"); pg.wait_for_timeout(1200)
        expect(ev("!!Ref.item('MultiB/one.txt') && !!Ref.item('MultiB/two.txt') && !!Ref.item('MultiA/one.txt')"), "Copy / Paste didn't copy both")
        # Shift+click a range, Cut, paste into MultiB → moved (with a free name)
        ev("Ref.open.add('MultiA'); Ref.render(); 0"); pg.wait_for_timeout(200)
        pg.click("#refTree [data-rp='MultiA/one.txt']"); pg.click("#refTree [data-rp='MultiA/two.txt']", modifiers=["Shift"]); pg.wait_for_timeout(200)
        pg.keyboard.press("ControlOrMeta+x"); pg.wait_for_timeout(200)
        expect(pg.locator("#refTree .rnode.cut").count() == 2, "cut items aren't marked")
        ev("Ref.select('MultiB'); 0"); pg.wait_for_timeout(200); pg.keyboard.press("ControlOrMeta+v"); pg.wait_for_timeout(1500)
        expect(ev("!Ref.item('MultiA/one.txt') && !Ref.item('MultiA/two.txt')"), f"cut / paste didn't move: {ev('Ref.items.map(i => i.path).filter(p => p.startsWith(\"Multi\"))')}")
        # Delete both folders with the selection
        pg.click("#refTree [data-rp='MultiA']"); pg.click("#refTree [data-rp='MultiB']", modifiers=["ControlOrMeta"]); pg.wait_for_timeout(200)
        pg.keyboard.press("Delete"); pg.wait_for_timeout(1500)
        expect(ev("!Ref.item('MultiA') && !Ref.item('MultiB')"), "Delete didn't remove both")

    @check("🔷 Azure DevOps like Jira: my work items as a tree; state, assign, comment and a child — each a button; company sign-in is the default")
    def _():
        ev("show('ado')"); pg.wait_for_timeout(1200)
        if not ev("Ado.items.length"):
            ev("api('POST', '/api/ado/mine').then(() => Ado.load())"); pg.wait_for_timeout(1500)
        expect(pg.locator("#adoTree .jkey", has_text="#4101").count() > 0, f"my work items not listed: {pg.inner_text('#adoTree')[:200]!r}")
        expect(not ev("JSON.stringify(Ado.cfg)").count("demo-pat"), "the token reached the page")
        ev("Ado.sel = 'i:4101'; Ado.open.add('4101'); Ado.render(); 0"); pg.wait_for_timeout(1200)
        expect("Refund limits per merchant tier" in pg.inner_text("#adoDetail") and pg.locator("#adoDetail .ado-desc b", has_text="A").count() == 1, "details / description missing")
        expect(pg.locator("#adoTree .jn", has_text="Refunds 2.0").count() == 1 and pg.locator("#adoTree .jn.child", has_text="Write limit tests").count() == 1, "parent / child not in the tree")
        expect("Risk team confirmed" in pg.inner_text("#adoDetail"), "comments not shown")
        # state
        pg.select_option("#adoState", "Resolved"); pg.wait_for_timeout(1500)
        expect(ev("Ado.items.find(x => x.id === 4101).state") == "Resolved", "state not changed")
        # unassign, then assign to me again
        pg.click("#adoDetail [data-aa=assign]"); pg.wait_for_timeout(1200)
        expect(not ev("Ado.items.find(x => x.id === 4101).assigned_to"), "not unassigned")
        pg.click("#adoDetail [data-aa=assign]"); pg.wait_for_timeout(1200)
        expect(ev("Ado.items.find(x => x.id === 4101).assigned_to") == "Demo User", "not assigned to me")
        # comment
        pg.wait_for_selector("#adoComment"); pg.fill("#adoComment", "Deployed to UAT, smoke test passed"); pg.click("#adoDetail [data-aa=comment]"); pg.wait_for_timeout(1800)
        expect("Deployed to UAT, smoke test passed" in pg.inner_text("#adoDetail"), "the comment isn't there")
        # a child task
        pg.click("#adoDetail [data-aa=child]"); pg.wait_for_selector("dialog.adonew[open]")
        pg.fill("dialog.adonew [name=title]", "Load test the limits"); pg.click("dialog.adonew button.primary"); pg.wait_for_timeout(2000)
        expect(ev("Ado.items.some(x => x.title === 'Load test the limits' && x.parent && x.parent.id === 4101)"), "the child wasn't created under #4101")
        # a thread for the work item carries a 🔷 chip with its state
        ev("Ado.sel = 'i:4101'; Ado.render(); 0"); pg.wait_for_timeout(600)
        pg.click("#adoDetail [data-aa=thread]"); pg.wait_for_timeout(1500)
        expect(pg.locator("#taskMain .tjira", has_text="#4101").count() == 1, "the thread has no 🔷 #4101 chip")
        ev("show('ado'); Ado.sel = 'i:4101'; Ado.render(); 0"); pg.wait_for_timeout(500)
        # settings: three sign-ins, the company account first
        ev("Ado.cfg = { ...Ado.cfg, mode: '' }; Ado.settings(); 0"); pg.wait_for_timeout(600)
        expect(ev("document.querySelector('#adoDlg [name=adomode]:checked').value") == "company" and pg.is_visible("#adoSignIn"), "company sign-in isn't the default")
        pg.check("#adoDlg [name=adomode][value=pat]"); pg.wait_for_timeout(100)
        expect(pg.is_visible("#adoToken") and not pg.is_visible("#adoSignIn"), "switching to a token doesn't show the token box")
        close_dialogs(); ev("Ado.load()")

    @check("grouping: connection details in parts, Captured list + details, one colour per ticket state, thread header in two rows")
    def _():
        ev("showDetails(S.entries.find(e => e.username && e.host))"); pg.wait_for_timeout(400)
        secs = ev("[...document.querySelectorAll('#detailBody .dsec')].map(s => s.textContent)")
        expect(secs and "Connect" in secs[0], f"details parts: {secs}")
        w = ev("(() => { const r = document.querySelector('#detailBody .ready'), g = document.querySelector('#detailBody'); return r ? Math.round(r.getBoundingClientRect().width / g.clientWidth * 100) : 100 })()")
        expect(w >= 90, f"copy-ready lines squeezed into one column ({w}%)")
        close_dialogs()
        ev("show('inbox'); ClipView.mode = 'split'; renderClips(); 0"); pg.wait_for_timeout(400)
        if ev("S.clips.length > 1"):
            pg.locator("#clips .crow").nth(1).click(); pg.wait_for_timeout(200)
            expect(pg.locator("#clips .crow.sel").count() == 1 and pg.is_visible("#clips .cdetail .clip"), "Captured: list + details don't work")
        expect(ev("[stCls('Done'), stCls('Blocked'), stCls('In Progress'), stCls('To Do'), stCls('Declined')].join()") == "st-done,st-wait,st-active,st-new,st-fail", "state colours")
        ev("show('tasks')"); pg.wait_for_timeout(400)
        expect(pg.is_visible("#taskMain .thead-r1 #workTitle") and pg.is_visible("#taskMain .thead-r2 #tfindIn") and not pg.locator("#taskMain .thead [data-tact=word]").count(), "thread header rows")
        ev("show('dashboard')")

    @check("the tree shows the full Name from Edit connection (SSH, FTP, database)")
    def _():
        row = lambda pick, name, host: ev(f"""(() => {{ const e = {{ ...S.entries.find(x => {pick}), name: {name!r}, host: {host!r} }};
            const d = document.createElement('div'); d.innerHTML = Tree.itemHTML(e, 0, {{}}, ''); return d.querySelector('.nm').textContent; }})()""")
        n = row("canSSH(x) && !canDB(x) && !isFTP(x)", "acme-app-01.uat.example.com PAY UAT node 1", "acme-app-01.uat.example.com")
        expect(n.startswith("acme-app-01.uat.example.com PAY UAT node 1"), f"SSH row: {n!r}")
        n = row("isFTP(x)", "Partner drop – PAY files", "ftp.partner.example.com")
        expect(n.startswith("Partner drop – PAY files"), f"FTP row: {n!r}")
        n = row("canDB(x)", "Payments DB UAT (read only)", "acme-ora-01.uat.example.com")
        expect(n.startswith("Payments DB UAT (read only)"), f"database row: {n!r}")
        n = row("canSSH(x) && !canDB(x)", "acme-jump-01.example.com", "acme-jump-01.example.com")
        expect(n.startswith("acme-jump-01.example.com"), f"a Name that is the host: {n!r}")
        n = row("canDB(x)", "acme-ora-01.uat.example.com", "acme-ora-01.uat.example.com")
        expect(n.startswith("acme-ora-01.uat.example.com") and "-" + "x" not in n, f"database Name that is the host: {n!r}")
        n = row("canSSH(x) && !canDB(x)", "", "acme-jump-02.example.com")
        expect(n.startswith("acme-jump-02"), f"no Name: {n!r}")

    @check("✏️ Rename a connection (menu and F2); double-click doesn't touch the tree filter")
    def _():
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(400)
        e = ev("S.entries.find(x => x.port === 2222)")
        old = e["name"]
        row = pg.locator(f"#view-terminal .tnode.item[data-id='{e['id']}']").first
        row.click(button="right"); pg.wait_for_timeout(300)
        expect("Rename" in pg.inner_text("#ctxMenu"), "no Rename in the menu")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # F2: the name turns into a box in the row itself; Enter keeps it — shown at once
        row.click(); pg.keyboard.press("F2"); pg.wait_for_selector("#view-terminal .tnode.item .tree-rename")
        pg.wait_for_timeout(3000)  # the tree's refresh mustn't take the box away while typing
        expect(pg.locator("#view-terminal .tree-rename").count() == 1, "the rename box went away by itself")
        pg.fill("#view-terminal .tree-rename", "LAB app server – renamed by smoke"); pg.keyboard.press("Enter"); pg.wait_for_timeout(300)
        expect(ev(f"byId('{e['id']}').name") == "LAB app server – renamed by smoke", "not renamed")
        expect(ev(f"byId('{e['id']}').host") == e["host"] and ev(f"byId('{e['id']}').port") == 2222, "rename changed more than the name")
        expect("renamed by smoke" in pg.inner_text(f"#view-terminal .tnode.item[data-id='{e['id']}'] .nm"), "the tree doesn't show the new name")
        # Edit connection → Save: the new name is in the tree at once too
        ev(f"openEntryDialog(byId('{e['id']}'))"); pg.wait_for_timeout(300)
        pg.fill("#entryForm [name=name]", "LAB app server – edited by smoke"); pg.click("#entryDlg button[value=save]"); pg.wait_for_timeout(400)
        expect("edited by smoke" in pg.inner_text(f"#view-terminal .tnode.item[data-id='{e['id']}'] .nm"), "Edit → Save didn't show the new name at once")
        # Esc goes back; then the menu's Rename… puts it back
        ev(f"Tree.rename(byId('{e['id']}')); 0"); pg.wait_for_selector("#view-terminal .tree-rename")
        pg.fill("#view-terminal .tree-rename", "never saved"); pg.keyboard.press("Escape"); pg.wait_for_timeout(500)
        expect(ev(f"byId('{e['id']}').name") == "LAB app server – edited by smoke", "Esc saved it")
        ev(f"Tree.rename(byId('{e['id']}')); 0"); pg.wait_for_selector("#view-terminal .tree-rename")
        pg.fill("#view-terminal .tree-rename", old); pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
        expect(ev(f"byId('{e['id']}').name") == old, "couldn't rename it back")
        # double-click connects; the filter stays empty and every server stays in the tree
        n = ev("document.querySelectorAll('#view-terminal .tnode.item').length")
        pg.locator(f"#view-terminal .tnode.item[data-id='{e['id']}']").first.dblclick(); pg.wait_for_timeout(1500)
        expect(ev("document.querySelector('#view-terminal .tree-tools input').value") == "", "the filter got text")
        expect(ev("document.querySelectorAll('#view-terminal .tnode.item').length") >= n, "rows disappeared from the tree")  # (a connected server may also be listed as open)
        ev("Term.tabs.filter(t => !t.closed).forEach(t => Term.close(t)); EnvSwitch.set('')")

    @check("tree like any tree: Rename / Edit first in the menu, Del asks, typing jumps to a name")
    def _():
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(400)
        e = ev("S.entries.find(x => x.port === 2222)")
        row = pg.locator(f"#view-terminal .tnode.item[data-id='{e['id']}']").first
        row.click(button="right"); pg.wait_for_timeout(300)
        first = ev("[...document.querySelectorAll('#ctxMenu > button')].slice(0, 2).map(b => b.textContent)")
        expect(first[0].startswith("✏️ Rename") and first[1].startswith("Edit"), f"menu starts with: {first}")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        ev("window.__askManual = true")  # answer the yes/no box here (the harness would OK it)
        try:
            row.click(); pg.keyboard.press("Delete"); pg.wait_for_selector("dialog.askyes[open]", timeout=5000)
            expect("Recycle bin" in pg.inner_text("dialog.askyes[open]"), "Del didn't ask")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_timeout(300)
        finally:
            ev("window.__askManual = false")
        expect(ev(f"!!byId('{e['id']}')"), "Del deleted without asking")
        # type the first letters of another row's name: it gets the focus
        target = ev("""(() => { const rows = [...document.querySelectorAll('#view-terminal .tree > .tnode.item')];
            const r = rows.find(n => n.dataset.id !== '%s' && /^[a-z]{3}/i.test(n.querySelector('.nm').textContent.trim())); return r && [r.dataset.id, r.querySelector('.nm').textContent.trim().slice(0, 3)]; })()""" % e['id'])
        if target:
            row.click(); pg.keyboard.type(target[1].lower()); pg.wait_for_timeout(200)
            got = ev("document.querySelector('#view-terminal .tnode.kbfocus .nm')?.textContent.trim() || ''")
            expect(got.lower().startswith(target[1].lower()), f"typing {target[1]!r} went to {got!r}")
        ev("EnvSwitch.set('')")

    @check("tree: Ctrl+click / Shift+click select several; their menu; Del asks for all of them")
    def _():
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(400)
        ids = ev("[...document.querySelectorAll('#view-terminal .tree > .tnode.item')].map(r => r.dataset.id).slice(0, 4)")
        expect(len(ids) >= 4, f"need 4 rows: {ids}")
        rows = lambda i: pg.locator(f"#view-terminal .tnode.item[data-id='{ids[i]}']").first
        rows(0).click(); rows(2).click(modifiers=["ControlOrMeta"])  # Ctrl on Windows (Ctrl+click is a right-click on a Mac)
        sel = ev("Tree.selection().map(e => e.id)")
        expect(sorted(sel) == sorted([ids[0], ids[2]]), f"Ctrl+click: {sel}")
        rows(0).click(); rows(3).click(modifiers=["Shift"])
        sel = ev("Tree.selection().map(e => e.id)")
        expect(sorted(sel) == sorted(ids[:4]), f"Shift+click: {sel}")
        n_sel = ev("new Set([...document.querySelectorAll('#view-terminal .tnode.item.sel')].map(r => r.dataset.id)).size")
        expect(n_sel == 4, f"{n_sel} shown selected, want 4")
        rows(1).click(button="right"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("4 selected" in m and "Delete 4 connections" in m and "Move to folder" in m, f"menu for several: {m!r}")
        ev("document.querySelector('#ctxMenu').hidden = true")  # (Esc in the tree would clear the selection)
        ev("window.__askManual = true")
        try:
            pg.locator("#view-terminal .tree").first.focus(); pg.keyboard.press("Delete"); pg.wait_for_selector("dialog.askyes[open]", timeout=5000)
            expect("4 connections" in pg.inner_text("dialog.askyes[open]"), "Del didn't ask for all 4")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_timeout(300)
        finally:
            ev("window.__askManual = false")
        expect(all(ev(f"!!byId('{i}')") for i in ids), "something was deleted")
        pg.locator("#view-terminal .tree").first.focus(); pg.keyboard.press("Escape")
        expect(ev("Tree.multi.size") == 0, "Esc didn't clear the selection")
        rows(1).click()
        expect(ev("Tree.selection().length") == 1, "a plain click didn't select just one")
        ev("EnvSwitch.set('')")

    @check("🧹 duplicate connections: found, keep one; tree: several → Set environment / Add tags")
    def _():
        mk = lambda n, pw: ev(f"api('POST', '/api/entries', {{ name: {json.dumps(n)}, host: 'smk-dup-01.example.com', port: 22, protocol: 'ssh', username: 'ops', project: 'SMK dupes', env: 'UAT', password: {json.dumps(pw)} }}).then(r => r.id)")
        a, b = mk("SMK dup one", "Pw-1x"), mk("SMK dup two", "")
        ev("poll()"); pg.wait_for_function(f"!!byId('{a}') && !!byId('{b}')", timeout=8000)
        # tree: both selected → Set environment ▸ DEV, Add tags
        envBefore = ev("EnvSwitch.v")
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(500)
        ev(f"Tree.multi = new Set(['{a}', '{b}']); Tree.selected = '{a}'; Tree.paintSel()")
        pg.locator(f"#view-terminal .tnode.item[data-id='{a}']").first.click(button="right"); pg.wait_for_timeout(300)
        pg.hover("#ctxMenu .ctxsub-btn:has-text('Set environment')"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu .ctxsub-menu button:has-text('DEV')")
        pg.wait_for_function(f"byId('{a}')?.env === 'DEV' && byId('{b}')?.env === 'DEV'", timeout=8000)
        expect(ev(f"byId('{a}').has_password"), "the password was lost by the change")
        ev(f"Tree.multi = new Set(['{a}', '{b}']); Tree.paintSel()")
        pg.locator(f"#view-terminal .tnode.item[data-id='{a}']").first.click(button="right"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('Add tags')"); pg.wait_for_selector("dialog.askbox[open]")
        pg.keyboard.type("smk-tag"); pg.keyboard.press("Enter")
        pg.wait_for_function(f"(byId('{a}')?.tags || []).includes('smk-tag') && (byId('{b}')?.tags || []).includes('smk-tag')", timeout=8000)
        ev(f"Tree.multi.clear(); EnvSwitch.set({json.dumps(envBefore)})")
        # 🧹 the duplicates: one group; the one with the password is ticked to keep
        ev("Dupes.open()"); pg.wait_for_selector("#dupesDlg[open]")
        g = pg.locator("#dupesDlg .dp-group:has-text('smk-dup-01.example.com')")
        expect(g.count() == 1, "duplicate not found")
        expect(ev(f"document.querySelector('#dupesDlg input[value=\"{a}\"]').checked"), "not keeping the one with the password")
        g.locator("button[data-dp=keep]").click()
        pg.wait_for_function(f"!byId('{b}') && !!byId('{a}')", timeout=8000)
        pg.wait_for_function("![...document.querySelectorAll('#dupesDlg .dp-group')].some(g => g.textContent.includes('smk-dup-01.example.com'))", timeout=5000)  # redrawn a moment later
        ev("document.querySelector('#dupesDlg').close()")
        ev(f"api('DELETE', '/api/entries/{a}')"); ev("poll()")

    @check("deleting a connection asks Yes / No with its details (No keeps it); 📋 copies host, username, password in Edit connection")
    def _():
        e = ev("api('POST', '/api/entries', { name: 'SMK delete me', host: 'smk-del-01.example.com', port: 2201, protocol: 'ssh', username: 'opsdel', project: 'SMK folder', env: 'UAT', password: 'Pw-del-9' })")
        i = e["id"]
        ev("poll()"); pg.wait_for_function(f"!!byId('{i}')", timeout=8000)
        ev("window.__askManual = true")
        try:
            ev(f"(deleteEntries([byId('{i}')]), 0)"); pg.wait_for_selector("dialog.askyes[open]", timeout=5000)
            q = pg.inner_text("dialog.askyes[open]")
            expect(all(x in q for x in ("SMK delete me", "opsdel@smk-del-01.example.com:2201", "UAT", "folder SMK folder", "password saved", "Recycle bin")), f"details: {q!r}")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_timeout(600)
            expect(ev(f"!!byId('{i}')"), "No deleted it")
            ev(f"(deleteEntries([byId('{i}'), ...S.entries.filter(x => x.id !== '{i}').slice(0, 13)]), 0)"); pg.wait_for_selector("dialog.askyes[open]", timeout=5000)
            q = pg.inner_text("dialog.askyes[open]")
            expect("these 14 connections" in q and "…and 2 more" in q, f"several: {q[:200]!r}")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_timeout(300)
        finally:
            ev("window.__askManual = false")
        # 📋 beside host, username and the password's 👁 — copied, the password not shown
        ctx.grant_permissions(["clipboard-read", "clipboard-write"], origin=URL.split("/?")[0])
        ev(f"openEntryDialog(byId('{i}'))"); pg.wait_for_timeout(400)
        for k, want in (("host", "smk-del-01.example.com"), ("username", "opsdel")):
            pg.click(f"#entryForm [data-ecopy={k}]"); pg.wait_for_timeout(200)
            expect(ev("navigator.clipboard.readText()") == want, f"{k} not copied")
        if ev("$('#entryForm').password.value"):
            pg.click("#entryForm [data-ecopy=password]"); pg.wait_for_timeout(200)
            expect(ev("navigator.clipboard.readText()") == "Pw-del-9", "password not copied")
            expect(ev("$('#entryForm').password.type") == "password", "copying showed the password")
        expect(pg.locator("#entryForm .pwfield:has(#entryPwEye) [data-ecopy=password]").count() == 1, "no 📋 beside the 👁")
        ev("document.querySelector('#entryDlg').close()")
        ev(f"api('DELETE', '/api/entries/{i}')"); ev("poll()")

    @check("⏏ Disconnect all: small and in view with many SSH tabs")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        ev("(() => { show('terminal'); EnvSwitch.set('ALL'); const e = S.entries.find(x => x.port === 2222); for (let i = 0; i < 6; i++) Term.open(e); })()")
        pg.wait_for_function("Term.tabs.filter(t => !t.closed).length >= 6", timeout=20000); pg.wait_for_timeout(800)
        b = ev("""(() => { const b = document.querySelector('#termTabs .xall'), t = document.querySelector('#termTabs');
            if (!b) return null; const r = b.getBoundingClientRect(), q = t.getBoundingClientRect(); return [r.left >= q.left - 1 && r.right <= q.right + 1 && r.width > 0, Math.round(r.width), b.textContent.trim()]; })()""")
        expect(b and b[0], f"⏏ not in view: {b}")
        expect(b[1] <= 40 and b[2] == "⏏", f"not small: {b}")
        pg.click("#termTabs .xall"); pg.wait_for_timeout(800)
        expect(ev("Term.tabs.filter(t => !t.local && !t.closed).length") == 0, "SSH tabs left open")
        ev("EnvSwitch.set('')")

    @check("SSH terminal: 🔍 find, ⌨ type in all, the folder on the tab copies / opens, reconnects by itself, ↑↓ history setting")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        envBefore = ev("EnvSwitch.v")
        txt = "(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); s += (l.isWrapped ? '' : '\\n') + l.translateToString(true); } return s; })"  # a hidden tab is narrow: wrapped lines joined
        ev("(() => { show('terminal'); EnvSwitch.set('ALL'); const e = S.entries.find(x => x.port === 2222); Term.open(e); Term.open(e); })()")
        pg.wait_for_function("Term.tabs.filter(t => !t.closed).length >= 2", timeout=20000); pg.wait_for_timeout(1500)
        # ⌨ type in all: one line typed, both terminals run it
        pg.click("#termAll"); pg.wait_for_timeout(300)
        expect(ev("Term.all") and ev("document.querySelector('#termAll').classList.contains('on')"), "⌨ didn't switch on")
        ev("Term.active.term.focus()"); pg.keyboard.press("Enter"); pg.wait_for_timeout(600)  # every shell at its prompt
        pg.keyboard.type("echo smoke-both-$((40+2))\n"); pg.wait_for_timeout(1500)
        got = ev(f"Term.tabs.filter(t => !t.local).map(t => [t.closed, /smoke-both-42/.test({txt}(t))])")
        expect(len(got) >= 2 and all(g[1] for g in got if not g[0]), f"not typed into every terminal: {got}")
        pg.click("#termAll"); pg.wait_for_timeout(200)
        expect(not ev("Term.all"), "⌨ didn't switch off")
        ev("Term.active.term.focus()"); pg.keyboard.type("echo only-one-$((1+1))\n"); pg.wait_for_timeout(1200)
        got = ev(f"Term.tabs.filter(t => !t.local).map(t => /only-one-2/.test({txt}(t)))")
        expect(got.count(True) == 1, f"typed into more than the one: {got}")
        # 🔍 find: Ctrl+Shift+F, counts, selects, Esc closes
        ev("Term.active.term.focus()"); pg.keyboard.press("Control+Shift+F"); pg.wait_for_selector("#termFind:not([hidden]) input")
        pg.keyboard.type("smoke-both"); pg.wait_for_timeout(300)
        n = pg.inner_text("#termFind span")
        expect(" of " in n, f"find count: {n!r}")
        expect("smoke-both" in ev("Term.active.term.getSelection()"), "the match isn't selected")
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        expect(ev("document.querySelector('#termFind').hidden"), "Esc didn't close find")
        pg.click("#termFindBtn"); pg.wait_for_selector("#termFind:not([hidden])"); pg.keyboard.press("Escape")
        # the folder on the tab: click → copy / open in Files
        # (the lab server is a real shell on this computer — no /proc on a Mac — so the server's message is played here)
        ev("Term.active.term.focus()"); pg.keyboard.type("cd /tmp && pwd -P\n"); pg.wait_for_timeout(800)
        here = [l for l in ev(f"{txt}(Term.active)").split("\n") if l.startswith("/")][-1].strip()
        ev(f"Term.active.ws.onmessage({{ data: JSON.stringify({{ t: 'dir', dir: {json.dumps(here)} }}) }})")
        pg.wait_for_function(f"(document.querySelector('#termTabs .tab.active .tdir')?.textContent || '').includes({json.dumps(here)})", timeout=5000)
        pg.click("#termTabs .tab.active .tdir"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("Copy the path" in m and "Open this folder in Files" in m, f"folder menu: {m!r}")
        pg.click("#ctxMenu button:has-text('Open this folder in Files')")
        pg.wait_for_function(f"Remote.path === {json.dumps(here)}", timeout=30000)
        ev("Remote.disconnect(Remote.tab, true); show('terminal')")
        # lost connection: tries again by itself
        ev("(() => { const t = Term.active; t.dropped = true; t.ws.close(); })()")
        pg.wait_for_function(f"/reconnecting in 5 s/.test({txt}(Term.active))", timeout=10000)
        pg.wait_for_function("!Term.active.closed", timeout=30000)  # 5 s, then a new login (slower while other parts run)
        # a closed-by-you terminal doesn't
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        # ↑ ↓ history: a setting on the connection, kept on Save (on a connection of its own: Save in the form re-guesses the environment)
        e = ev("api('POST', '/api/entries', { name: 'SMK arrows', host: 'smk-arrows.example.com', port: 22, protocol: 'ssh', username: 'ops', env: 'UAT' })")
        ev("poll()"); pg.wait_for_function(f"!!byId('{e['id']}')", timeout=8000)
        ev(f"openEntryDialog(byId('{e['id']}'))"); pg.wait_for_timeout(300)
        ev("document.querySelector('#entryForm [name=arrow_history]').checked = true; 0")
        pg.click("#entryDlg button[value=save]"); pg.wait_for_timeout(500)
        expect(ev(f"byId('{e['id']}').extra?.arrow_history") == "1", "↑↓ setting not saved")
        ev(f"openEntryDialog(byId('{e['id']}'))"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('#entryForm [name=arrow_history]').checked"), "↑↓ setting not shown on Edit")
        ev("document.querySelector('#entryDlg').close()")
        ev(f"api('DELETE', '/api/entries/{e['id']}')"); ev("poll()")
        ev(f"EnvSwitch.set({json.dumps(envBefore)})")

    @check("more: 🎨 coloured words, 📝 note on connect, ⚡ snippets, ⫿ side by side, 🗂 sets, 📅 due dates, 🗓 weekly, 🔑 password age, ⌨ keys")
    def _():
        # 🎨 the colouring itself: built-in words, your own, escape codes left alone
        out = ev("TermColour.paint({}, new TextEncoder().encode('x ERROR y WARN z error \\x1b[32mok\\x1b[0m NullPointerException'))")
        expect("\x1b[1;31mERROR\x1b[22;39m" in out and "\x1b[1;33mWARN\x1b[22;39m" in out and " error " in out and "\x1b[32mok\x1b[0m" in out and "\x1b[1;31mNullPointerException" in out, f"paint: {out!r}")
        out = ev("(() => { const w = S.settings.term_words; S.settings.term_words = 'DECLINED\\n~timeout'; const r = TermColour.paint({}, new TextEncoder().encode('Declined after a Timeout')); S.settings.term_words = w; return r; })()")
        expect("\x1b[1;31mDeclined" in out and "\x1b[1;33mTimeout" in out, f"own words: {out!r}")
        if ssh_off():
            raise Skip("SSH is switched off (the rest needs the lab server)")
        envBefore = ev("EnvSwitch.v")
        e = ev("api('POST', '/api/entries', { name: 'SMK lab more', host: '127.0.0.1', port: 2222, protocol: 'ssh', username: 'deploy', password: 'Demo#2026', env: 'UAT', notes: 'Batch runs at 02:00\\nNever restart before 18:00', extra: { snippets: 'Say hi :: echo snip-$((6*7))\\nuptime' } })")
        i = e["id"]
        ev("poll()"); pg.wait_for_function(f"!!byId('{i}')", timeout=8000)
        txt = "(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); s += (l.isWrapped ? '' : '\\n') + l.translateToString(true); } return s; })"
        # ⚡ snippets: in the tree menu; Send opens its terminal and types it — 📝 the note shows first
        items = ev(f"SrvSnips.menuItem(byId('{i}'))[2].map(x => x[0] || x)")
        expect("Say hi" in items and "uptime" in items and "✎ Edit snippets…" in items, f"snippets menu: {items}")
        ev(f"SrvSnips.send(byId('{i}'), 'echo snip-$((6*7)) ERROR'); 0")
        pg.wait_for_function(f"Term.tabs.some(t => t.entry.id === '{i}' && /snip-42 ERROR/.test({txt}(t)))", timeout=20000)
        t0 = ev(f"{txt}(Term.tabs.find(t => t.entry.id === '{i}'))")
        expect("Note" in t0 and "Never restart before 18:00" in t0, f"no note on connect: {t0[:300]!r}")
        red = ev(f"""(() => {{ const t = Term.tabs.find(t => t.entry.id === '{i}'), b = t.term.buffer.active;
            for (let r = 0; r < b.length; r++) {{ const l = b.getLine(r), s = l.translateToString(true), c = s.indexOf('snip-42 ERROR');
              if (c >= 0 && !s.includes('echo')) {{ const cell = l.getCell(c + 8); return cell.isFgPalette() && cell.getFgColor() === 1; }} }} return null; }})()""")
        expect(red is True, f"ERROR not shown red in the terminal: {red}")
        # ⫿ side by side
        ev("Term.open(S.allEntries.find(e => e.port === 2222 && e.id !== '" + i + "'))"); pg.wait_for_function("Term.tabs.filter(t => !t.closed).length >= 2", timeout=15000)
        pg.click("#termSplit"); pg.wait_for_timeout(400)
        boxes = ev("[...document.querySelectorAll('#termWrap .termhost.active')].map(x => Math.round(x.getBoundingClientRect().left))")
        expect(ev("document.querySelector('#termWrap').classList.contains('split')") and len(boxes) == 2 and boxes[0] != boxes[1], f"not side by side: {boxes}")
        pg.click("#termSplit"); pg.wait_for_timeout(300)
        expect(ev("document.querySelectorAll('#termWrap .termhost.active').length") == 1, "split didn't go back to one")
        # 🗂 a set: save the open terminals, close them, open the set again
        setsBefore = ev("JSON.stringify(S.settings.term_sets || [])")
        pg.click("#termSets"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('💾 Save')"); pg.wait_for_selector("dialog.askbox[open]")
        pg.keyboard.type("SMK morning"); pg.keyboard.press("Enter")
        pg.wait_for_function("(S.settings.term_sets || []).some(x => x.name === 'SMK morning')", timeout=5000)  # else "set not saved"
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        pg.click("#termSets"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('▶ SMK morning')")
        pg.wait_for_function("Term.tabs.filter(t => !t.local).length >= 2", timeout=15000)
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        ev(f"saveSettings({{ term_sets: JSON.parse({json.dumps(setsBefore)}) }})")
        # 🔑 password age: shown in Edit; old ones listed (one made up here: 200 days)
        ev(f"openEntryDialog(byId('{i}'))"); pg.wait_for_timeout(300)
        expect("Password changed today" in pg.inner_text("#prevPw"), f"age in Edit: {pg.inner_text('#prevPw')!r}")
        ev("document.querySelector('#entryDlg').close()")
        expect(ev("PwAge.age({ has_password: true, created: new Date(Date.now() - 200 * 864e5).toISOString() })") == 200, "age from created")
        ev("S.allEntries.push({ id: 'smk-fake-old', name: 'SMK old pw', host: 'old.example.com', protocol: 'ssh', username: 'ops', has_password: true, created: new Date(Date.now() - 200 * 864e5).toISOString() }); 0")
        try:
            expect(any(x["id"] == "smk-fake-old" for x in ev("PwAge.old()")), "old password not found")
            ev("PwAge.open()"); pg.wait_for_selector("#pwAgeDlg[open]")
            expect("SMK old pw" in pg.inner_text("#pwAgeDlg") and "200 days" in pg.inner_text("#pwAgeDlg"), "not listed")
            ev("document.querySelector('#pwAgeDlg').close()")
        finally:
            ev("S.allEntries = S.allEntries.filter(e => e.id !== 'smk-fake-old'); 0")
        ev(f"api('DELETE', '/api/entries/{i}')"); ev("poll()")
        # 📅 due dates: menu, chip, 📅 Today, calendar
        ev("show('tasks')"); pg.wait_for_timeout(300)
        T = ev("(async () => { const w = await api('POST', '/api/work', { title: 'SMK due thread', status: 'doing' }); await Work.loadList(); return w.id; })()")
        pg.click(f"#workList [data-work='{T}']", button="right"); pg.wait_for_timeout(300)
        pg.hover("#ctxMenu .ctxsub-btn:has-text('Due date')"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu .ctxsub-menu button:has-text('Today')")
        pg.wait_for_function(f"Work.list.find(w => w.id === '{T}')?.due === Work.ymd(new Date())", timeout=5000)
        expect("due today" in pg.inner_text(f"#workList [data-work='{T}']"), "no 'due today' chip")
        expect(any(o["title"] == "📅 SMK due thread" for o in ev("Cal.occurrences(new Date(new Date().setHours(0,0,0,0)), new Date(new Date().setHours(23,59,0,0))).map(o => ({ title: o.title }))")), "not in the calendar")
        ev("show('dashboard')"); pg.wait_for_selector("#today [data-tneed=due]", timeout=5000)  # "no 📅 tile under Needs you"
        # 🗓 weekly summary
        ev("(Weekly.open(), 0)"); pg.wait_for_selector("#weeklyDlg[open]")
        wk = pg.input_value("#weeklyText")
        expect(wk.startswith("# Week of") and "SMK due thread" in wk, f"weekly: {wk[:300]!r}")
        ev("document.querySelector('#weeklyDlg').close()")
        ev(f"api('DELETE', '/api/work/{T}').then(() => Work.loadList())")
        # ⌨ the shortcut sheet has the new keys
        ev("Keys.open()"); pg.wait_for_selector("#keysDlg[open]")
        k = pg.inner_text("#keysDlg")
        expect("Ctrl+Shift+F" in k.replace(" ", "") or "Shift" in k, "keys sheet")
        expect("Rename the thread" in k and "Find in the output" in k, f"new keys missing")
        ev("document.querySelector('#keysDlg').close()")
        ev(f"EnvSwitch.set({json.dumps(envBefore)})")

    @check("more 3: ☑ checklists, 📌 post output, 📍 marker, 🕘 command history, 🖥 server facts, 📤 export / import for a teammate, MobaXterm import")
    def _():
        # ☑ a checklist in a thread: click ticks it, the count follows, it is saved
        ev("show('tasks')"); pg.wait_for_timeout(300)
        T = ev("(async () => { const w = await api('POST', '/api/work', { title: 'SMK checklist thread', status: 'doing' }); await api('POST', `/api/work/${w.id}/posts`, { kind: 'note', html: '<ul><li>☐ backup taken</li><li>[ ] deploy</li><li>☑ approval</li></ul>' }); await Work.loadList(); await Work.open(w.id); return w.id; })()")
        pg.wait_for_timeout(400)
        expect(pg.inner_text("#tposts .tchkbar").strip() == "☑ 1 of 3 done", f"count: {pg.inner_text('#tposts .tchkbar')!r}")
        pg.click("#tposts li.tchk[data-chk='0']"); pg.wait_for_timeout(500)
        expect(pg.inner_text("#tposts .tchkbar").strip() == "☑ 2 of 3 done", "tick didn't count")
        ev(f"Work.open('{T}')"); pg.wait_for_timeout(500)
        expect(pg.locator("#tposts li.tchk.done").count() == 2, "tick not saved")
        if ssh_off():
            raise Skip("SSH is switched off (the rest needs the lab server)")
        envBefore = ev("EnvSwitch.v")
        lab = ev("S.allEntries.find(e => e.port === 2222)")
        txt = "(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); s += (l.isWrapped ? '' : '\\n') + l.translateToString(true); } return s; })"
        # 🖥 facts and 🕘 history on (both off by default)
        expect(not ev("S.settings.cmd_history_on") and not ev("S.settings.server_facts"), "history / facts on by default")
        ev("saveSettings({ cmd_history_on: true, server_facts: true })"); pg.wait_for_timeout(300)
        ev("show('terminal')"); ev(f"Term.open(byId('{lab['id']}'))")
        pg.wait_for_function("Term.tabs.some(t => !t.closed)", timeout=15000); pg.wait_for_timeout(1500)
        ev("Term.active.term.focus()"); pg.keyboard.press("Enter"); pg.wait_for_timeout(400)
        pg.keyboard.type("echo hist-$((2+3))\n"); pg.wait_for_timeout(300)
        pg.keyboard.type("echo password=Pw-9xq7\n"); pg.wait_for_timeout(900)
        h = ev("api('GET', '/api/cmdhist')")
        cmds = [x["cmd"] for x in h]
        expect("echo hist-$((2+3))" in cmds, f"command not kept: {cmds[:5]}")
        expect(not any("Pw-9xq7" in c for c in cmds), "a password was kept")
        pg.click("#termHist"); pg.wait_for_selector("#cmdHistDlg[open]")
        pg.fill("#chFind", "hist-"); pg.wait_for_timeout(200)
        pg.click("#cmdHistDlg [data-ch=send]"); pg.wait_for_timeout(1000)
        expect(ev(f"({txt}(Term.active).match(/hist-5/g) || []).length") >= 2, "▶ didn't send it again")
        # 📍 marker (only in your view)
        pg.click("#termMark"); pg.wait_for_timeout(200)
        expect("📍" in ev(f"{txt}(Term.active)"), "no marker line")
        # 📌 post the output to a thread
        pg.click("#termPost"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('SMK checklist thread')"); pg.wait_for_timeout(800)
        got = ev(f"api('GET', '/api/work/{T}').then(w => w.posts.filter(p => p.kind === 'capture').map(p => p.text + ' | ' + (p.from || '')))")
        expect(any("hist-5" in g for g in got), f"output not posted: {got[:1]}")
        # 🖥 facts arrive in the details (the lab is a real shell: uname works)
        pg.wait_for_function(f"(poll(), (byId('{lab['id']}')?.facts || '').includes('OS:'))", timeout=15000)
        ev(f"showDetails(byId('{lab['id']}'))"); pg.wait_for_timeout(300)
        expect("OS:" in pg.inner_text("#detailBody"), "facts not in the details")
        ev("document.querySelector('#detailDlg')?.close?.(); 0")
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        ev("api('DELETE', '/api/cmdhist'); saveSettings({ cmd_history_on: false, server_facts: false })")
        # 📤 export for a teammate: a file without passwords; it imports back with no password
        ev("EnvSwitch.set('ALL')"); pg.wait_for_timeout(400)
        ids = ev("[...document.querySelectorAll('#view-terminal .tree > .tnode.item')].map(r => r.dataset.id).slice(0, 2)")
        ev(f"Tree.multi = new Set({json.dumps(ids)}); Tree.selected = '{ids[0]}'; Tree.paintSel()")
        pg.locator(f"#view-terminal .tnode.item[data-id='{ids[0]}']").first.click(button="right"); pg.wait_for_timeout(300)
        with pg.expect_download() as dl:
            pg.click("#ctxMenu button:has-text('Export for a teammate')")
        body = open(dl.value.path(), encoding="utf-8").read()
        data = json.loads(body)
        expect(data["quietsignal_connections"] == 1 and len(data["items"]) == 2, f"export: {body[:200]}")
        expect("password" not in body.lower() or all("password" not in k.lower() for it in data["items"] for k in it), "a password in the export")
        import base64
        r = ev(f"api('POST', '/api/import/conns/read', {{ name: 'team.json', content: {json.dumps(base64.b64encode(body.encode()).decode())} }})")
        expect(r["source"] == "quietsignal" and len(r["items"]) == 2 and all(not it.get("password") for it in r["items"]) and all(it["exists"] for it in r["items"]), f"import back: {r}")
        # MobaXterm file: read and offered
        moba = "[Bookmarks]\r\nSubRep=UAT\r\nImgNum=42\r\nsmk-moba=#109#0%smk-moba-01.example.com%22%ops%\r\n"
        r = ev(f"api('POST', '/api/import/conns/read', {{ name: 'MobaXterm.ini', content: {json.dumps(base64.b64encode(moba.encode()).decode())} }})")
        expect(r["source"] == "mobaxterm" and r["items"][0]["host"] == "smk-moba-01.example.com", f"MobaXterm: {r}")
        ev(f"Tree.multi.clear(); EnvSwitch.set({json.dumps(envBefore)})")
        ev(f"api('DELETE', '/api/work/{T}').then(() => Work.loadList())")

    @check("more 4: 🔔 notice when done, ↺ reopen, ⏱ idle PROD close, 🔁 repeat, tab colours, 🔎 find files, 🔗 #thread links, 📌 SQL results to a thread")
    def _():
        # 🔗 #thread links: # and a word offers threads; the link opens it; the other lists "Mentioned in"
        ev("show('tasks')"); pg.wait_for_timeout(300)
        A = ev("(async () => { const w = await api('POST', '/api/work', { title: 'SMK target zebra', status: 'doing' }); return w.id; })()")
        B = ev("(async () => { const w = await api('POST', '/api/work', { title: 'SMK source thread', status: 'doing' }); await Work.loadList(); await Work.open(w.id); return w.id; })()")
        pg.wait_for_timeout(400)
        pg.click("#tbox"); pg.keyboard.type("see #zebr"); pg.wait_for_timeout(300)
        expect("SMK target zebra" in pg.inner_text("#ctxMenu"), f"no suggestion: {pg.inner_text('#ctxMenu')!r}")
        pg.click("#ctxMenu button:has-text('SMK target zebra')"); pg.wait_for_timeout(200)
        expect(pg.locator(f"#tbox a[href='#tasks/{A}']").count() == 1, "link not put in")
        pg.keyboard.press("Enter"); pg.wait_for_timeout(800)
        pg.click(f"#tposts a[href='#tasks/{A}']"); pg.wait_for_timeout(800)
        expect(ev("Work.current.id") == A, "the link didn't open the thread")
        pg.wait_for_function("!document.querySelector('#tMentions').hidden", timeout=5000)
        expect("SMK source thread" in pg.inner_text("#tMentions"), "no 'Mentioned in'")
        ev("(() => { const b = document.querySelector('#tbox'); b.textContent = ''; b.focus(); })()"); pg.keyboard.type("AB#12 and #4103"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('#ctxMenu').hidden"), "ADO numbers offered threads")
        ev("document.querySelector('#tbox').textContent = ''; 0")
        # 📌 SQL results to a thread (a result as the SQL page holds it)
        ev("window._sqlBefore = SQL.active; SQL.active = { entry: S.allEntries.find(e => e.port === 2222) || S.allEntries[0], result: { columns: ['status', 'n'], rows: [['SETTLED', 12], ['FAILED', null]], row_count: 2 } }; 0")
        ev("postSQLResult(document.querySelector('#sqlPost')); 0"); pg.wait_for_timeout(300)
        pg.click("#ctxMenu button:has-text('SMK target zebra')"); pg.wait_for_timeout(800)
        html = ev(f"api('GET', '/api/work/{A}').then(w => w.posts.map(p => p.html || '').join(''))")
        expect("<table>" in html and "SETTLED" in html and "2 rows" in html, f"SQL post: {html[:300]}")
        ev("SQL.active = window._sqlBefore; 0")
        for i in (A, B):
            ev(f"api('DELETE', '/api/work/{i}')")
        ev("Work.current = null; Work.loadList()")
        if ssh_off():
            raise Skip("SSH is switched off (the rest needs the lab server)")
        envBefore = ev("EnvSwitch.v")
        txt = "(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); s += (l.isWrapped ? '' : '\\n') + l.translateToString(true); } return s; })"
        mk = lambda n, env: ev(f"api('POST', '/api/entries', {{ name: {json.dumps(n)}, host: '127.0.0.1', port: 2222, protocol: 'ssh', username: 'deploy', password: 'Demo#2026', env: {json.dumps(env)} }}).then(r => r.id)")
        U, P = mk("SMK lab uat", "UAT"), mk("SMK lab prod", "PROD")
        ev("poll()"); pg.wait_for_function(f"!!byId('{U}') && !!byId('{P}')", timeout=8000)
        # tab colour by environment; 🔔 a notice when a 5 s+ command finishes
        ev("show('terminal')"); ev(f"Term.open(byId('{U}'))"); pg.wait_for_function("Term.tabs.some(t => !t.closed)", timeout=15000); pg.wait_for_timeout(1500)
        expect(pg.locator("#termTabs .tab.env-UAT").count() == 1, "UAT tab not coloured")
        pg.click("#termBell"); pg.wait_for_timeout(200)
        expect("🔔" in pg.inner_text("#termTabs .tab.active"), "no 🔔 on the tab")
        last = ev("api('GET', '/api/notifications?since=0').then(r => r.last)")
        ev("Term.active.term.focus()"); pg.keyboard.press("Enter"); pg.wait_for_timeout(500)
        pg.keyboard.type("sleep 6; echo bell-done\n")
        pg.wait_for_function(f"api('GET', '/api/notifications?since={last}').then(r => r.notices.some(n => n.title.startsWith('✅ Finished on SMK lab uat')))", timeout=20000, polling=1000)
        # 🔁 repeat: runs by itself, marks what changed
        pg.click("#termRepeat"); pg.wait_for_selector("#repeatDlg[open]")
        pg.fill("#rpCmd", "date +%s%N"); ev("document.querySelector('#rpEvery').innerHTML += '<option value=\"1\">1</option>'; document.querySelector('#rpEvery').value = '1'; 0")
        pg.click("#repeatDlg [data-rp=go]")
        pg.wait_for_function("/Run [2-9].*changed/.test(document.querySelector('#rpState').textContent)", timeout=15000)
        expect(pg.locator("#rpOut mark").count() >= 1, "change not marked")
        pg.click("#repeatDlg [data-rp=close]")
        # ↺ reopen: close it, Ctrl+Shift+T brings it back
        ev("Term.tabs.slice().forEach(t => Term.close(t))"); pg.wait_for_timeout(300)
        expect(ev("TermReopen.list()[0]") == U, "not remembered")
        ev("document.activeElement?.blur(); document.body.focus(); 0"); pg.keyboard.press("Control+Shift+T")
        pg.wait_for_function(f"Term.tabs.some(t => t.entry.id === '{U}')", timeout=10000)
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        # ⏱ idle PROD terminal closes (the setting on here only; its clock moved back)
        ev(f"Term.open(byId('{P}'), {{ confirmed: true }})"); pg.wait_for_function("Term.tabs.some(t => !t.closed)", timeout=15000); pg.wait_for_timeout(800)
        ev("(() => { window._idle = S.settings.prod_idle_min; S.settings.prod_idle_min = 30; Term.active.lastKey = Date.now() - 31 * 6e4; TermIdle.check(); S.settings.prod_idle_min = window._idle; })()")
        pg.wait_for_function("Term.active.closed", timeout=5000)
        expect("closed after 30 minutes without typing" in ev(f"{txt}(Term.active)"), "no reason shown")
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        # 🔎 find files on the server, then show it in Files
        ev(f"api('POST', '/api/multirun', {{ ids: ['{U}'], command: 'mkdir -p smk-ff && touch smk-ff/smk-find-me.log', timeout: 20 }})")
        ev(f"Remote.connect(byId('{U}'))"); pg.wait_for_function("!!Remote.sid", timeout=15000); pg.wait_for_timeout(500)
        pg.click("#findFilesBtn"); pg.wait_for_selector("#findFilesDlg[open]")
        pg.fill("#ffName", "smk-find"); pg.click("#findFilesDlg [data-ff=go]")
        pg.wait_for_selector("#findFilesDlg [data-ff=open]", timeout=20000)
        expect("smk-find-me.log" in pg.inner_text("#findFilesDlg .ff-list"), "not found")
        pg.click("#findFilesDlg [data-ff=open]"); pg.wait_for_function("Remote.path.endsWith('/smk-ff')", timeout=10000)
        expect('-mmin -60' in ev("FindFiles.command('/opt', '', 60)") and "-iname '*a b*'" in ev("FindFiles.command('/opt', 'a b', '')"), "find command")
        ev("Remote.disconnect(Remote.tab, true)")
        for i in (U, P):
            ev(f"api('DELETE', '/api/entries/{i}')")
        ev(f"poll(); EnvSwitch.set({json.dumps(envBefore)})")

    @check("SQL page looks like TOAD: Courier New in the editor and output, Segoe UI / Tahoma in the data grid")
    def _():
        ev("show('sql')"); pg.wait_for_timeout(300)
        ed = ev("getComputedStyle(document.querySelector('.sql-editor .CodeMirror') || document.body).fontFamily")
        out = ev("getComputedStyle(document.querySelector('#sqlOut')).fontFamily")
        grid = ev("(() => { const t = document.createElement('table'); t.className = 'grid'; document.body.append(t); const f = getComputedStyle(t).fontFamily; t.remove(); return f; })()")
        expect(ed.startswith('"Courier New"') and out.startswith('"Courier New"'), f"editor / output font: {ed} / {out}")
        expect(grid.startswith('"Segoe UI"') and "Tahoma" in grid, f"grid font: {grid}")

    @check("Start in folder: set in Edit connection; Files and the SSH terminal open there")
    def _():
        if ssh_off():
            raise Skip("SSH is switched off")
        envBefore = ev("EnvSwitch.v")
        i = ev("api('POST', '/api/entries', { name: 'SMK start dir', host: '127.0.0.1', port: 2222, protocol: 'sftp', username: 'deploy', password: 'Demo#2026', env: 'UAT' }).then(r => r.id)")
        ev("poll()"); pg.wait_for_function(f"!!byId('{i}')", timeout=8000)
        out = ev(f"api('POST', '/api/multirun', {{ ids: ['{i}'], command: 'mkdir -p smk-start/in && cd smk-start/in && pwd -P', timeout: 20 }}).then(r => r.results[0].output.trim())")
        expect(out.startswith("/"), f"lab folder: {out!r}")
        ev(f"openEntryDialog(byId('{i}'))"); pg.wait_for_timeout(300)
        expect(pg.is_visible("#entryForm [name=start_dir]"), "no Start in folder field")
        pg.fill("#entryForm [name=start_dir]", out); pg.click("#entryDlg button[value=save]"); pg.wait_for_timeout(600)
        expect(ev(f"byId('{i}').extra?.start_dir") == out, "not saved")
        ev(f"Remote.connect(byId('{i}'))"); pg.wait_for_function("!!Remote.sid", timeout=15000)
        expect(ev("Remote.path") == out, f"Files opened {ev('Remote.path')!r}, not {out!r}")
        ev("Remote.disconnect(Remote.tab, true)")
        ev(f"show('terminal'); Term.open(byId('{i}'))"); pg.wait_for_function("Term.tabs.some(t => !t.closed)", timeout=15000); pg.wait_for_timeout(1500)
        ev("Term.active.term.focus()"); pg.keyboard.press("Enter"); pg.wait_for_timeout(400); pg.keyboard.type("pwd -P\n"); pg.wait_for_timeout(800)
        txt = ev("(t => { const b = t.term.buffer.active; let s = ''; for (let i = 0; i < b.length; i++) { const l = b.getLine(i); s += (l.isWrapped ? '' : '\\n') + l.translateToString(true); } return s; })(Term.active)")
        expect(out in txt, "the terminal didn't start there")
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        ev(f"openEntryDialog(byId('{i}')); document.querySelector('#entryForm [name=protocol]').value = 'oracle'; dbFieldsVisible(); 0")
        expect(not pg.is_visible("#entryForm [name=start_dir]"), "shown for a database")
        ev("document.querySelector('#entryDlg').close()")
        ev(f"api('DELETE', '/api/entries/{i}')"); ev(f"poll(); EnvSwitch.set({json.dumps(envBefore)})")

    @check("more 5: SQL TOAD colours, ✨ format, names offered (Ctrl+Space, alias.), grid sort / filter; Files ✎ edit + ⇄ copy between servers; terminal tabs rename / move")
    def _():
        # ✨ format
        f = ev("SqlFormat.format('select a,b from t where x=1 and y between 1 and 2 order by a')")
        expect(f.startswith("SELECT a,\n    b\nFROM t\nWHERE x = 1\n    AND y BETWEEN 1 AND 2\nORDER BY a"), f"format: {f!r}")
        # the SQL page with a pretend connection (its names already looked up) and a result
        ev("""(() => { show('sql'); document.querySelector('#sqlWork').hidden = false; window._sqlA = SQL.active;
            SQL.active = { sid: 'smk', kind: 'oracle', entry: S.allEntries[0], out: '', cols: {}, acTables: [{ schema: 'PAY', name: 'PAYMENTS', type: 'TABLE' }, { schema: 'PAY', name: 'MERCHANTS', type: 'TABLE' }],
              acCols: { 'PAY.PAYMENTS': [{ name: 'STATUS', type: 'VARCHAR2(20)' }, { name: 'AMOUNT', type: 'NUMBER(12,2)' }] },
              result: { columns: ['STATUS', 'AMOUNT'], types: ['VARCHAR2', 'NUMBER'], rows: [['SETTLED', 12], ['FAILED', 100], ['PENDING', 9], ['SETTLED', 40]], row_count: 4 } };
            SQL.cm.refresh(); })()""")
        pg.wait_for_timeout(300)
        # TOAD colours: a keyword is bold blue
        ev("SQL.cm.setValue('select 1 from dual'); SQL.cm.refresh(); 0"); pg.wait_for_timeout(200)
        kc = ev("(() => { const k = document.querySelector('.sql-editor .cm-keyword'); return k ? [getComputedStyle(k).color, getComputedStyle(k).fontWeight] : null; })()")
        expect(kc and kc[0] in ("rgb(0, 0, 255)", "rgb(110, 168, 255)") and int(kc[1]) >= 700, f"keyword colour: {kc}")
        # names offered: after "p." the columns of PAYMENTS (p is its alias); Enter puts it in
        ev("SQL.cm.setValue('select p. from payments p'); SQL.cm.setCursor({ line: 0, ch: 9 }); SQL.cm.focus(); 0")
        ev("(SqlAuto.show(SQL.cm, false), 0)"); pg.wait_for_selector(".sqlac", timeout=3000)
        expect("STATUS" in pg.inner_text(".sqlac") and "AMOUNT" in pg.inner_text(".sqlac"), f"columns: {pg.inner_text('.sqlac')!r}")
        pg.keyboard.press("ArrowDown"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        expect(ev("SQL.cm.getValue()") == "select p.AMOUNT from payments p", f"picked: {ev('SQL.cm.getValue()')!r}")
        ev("SQL.cm.setValue('select * from pay'); SQL.cm.setCursor({ line: 0, ch: 17 }); 0")
        ev("(SqlAuto.show(SQL.cm, false), 0)"); pg.wait_for_selector(".sqlac", timeout=3000)
        expect("PAYMENTS" in pg.inner_text(".sqlac") and "MERCHANTS" not in pg.inner_text(".sqlac"), "tables by what is typed")
        pg.keyboard.press("Escape"); expect(pg.locator(".sqlac").count() == 0, "Esc didn't close it")
        # grid: sort by a heading (numbers as numbers), filter by typing
        ev("SQL.showOut('res'); SQL.renderResult(); 0"); pg.wait_for_timeout(200)
        pg.click("#sqlRes th[data-sortcol='1']"); pg.wait_for_timeout(100)
        col = lambda: ev("[...document.querySelectorAll('#sqlGrid tbody tr')].map(r => r.children[2].textContent)")
        expect(col() == ["9", "12", "40", "100"], f"sorted: {col()}")
        pg.click("#sqlRes th[data-sortcol='1']"); expect(col()[0] == "100", "not descending")
        pg.fill("#sqlFilter", "settled"); pg.wait_for_timeout(100)
        expect(len(col()) == 2 and "2 of 4 rows" in pg.inner_text("#sqlShown"), f"filter: {col()}")
        ev("SQL.active = window._sqlA; document.querySelector('#sqlWork').hidden = !SQL.active; 0")
        if ssh_off():
            raise Skip("SSH is switched off (the rest needs the lab server)")
        envBefore = ev("EnvSwitch.v")
        mk = lambda n: ev(f"api('POST', '/api/entries', {{ name: {json.dumps(n)}, host: '127.0.0.1', port: 2222, protocol: 'sftp', username: 'deploy', password: 'Demo#2026', env: 'UAT' }}).then(r => r.id)")
        A, B = mk("SMK files A"), mk("SMK files B")
        ev("poll()"); pg.wait_for_function(f"!!byId('{A}') && !!byId('{B}')", timeout=8000)
        base = ev(f"api('POST', '/api/multirun', {{ ids: ['{A}'], command: 'rm -rf smk-ed smk-ed2; mkdir -p smk-ed smk-ed2 && printf \"port=1\\n\" > smk-ed/app.conf && cd smk-ed && pwd -P', timeout: 20 }}).then(r => r.results[0].output.trim())")
        ev(f"Remote.connect(byId('{B}'))"); pg.wait_for_function("!!Remote.sid", timeout=15000)
        ev(f"Remote.load('{base}2')"); pg.wait_for_timeout(400)
        ev(f"Remote.connect(byId('{A}'))"); pg.wait_for_function(f"Remote.tab?.entry.id === '{A}'", timeout=15000)
        ev(f"Remote.load('{base}')"); pg.wait_for_selector("#remotePane .frow[data-n='app.conf']", timeout=8000)
        # ✎ edit: ⋯ → Edit, change, Save → written, old one kept as .bak
        pg.click("#remotePane .frow[data-n='app.conf']")
        pg.click("#remotePane [data-ftpmore]"); pg.wait_for_timeout(200)
        pg.click("#ctxMenu button:has-text('Edit in QuietSignal')"); pg.wait_for_selector("#redDlg[open]")
        expect(ev("RemoteEdit.cm.getValue()") == "port=1\n", "not the file's text")
        ev("RemoteEdit.cm.setValue('port=2\\n'); 0"); pg.click("#redDlg [data-red=save]"); pg.wait_for_timeout(800)
        ev("document.querySelector('#redDlg').close()")
        got = ev(f"api('POST', '/api/multirun', {{ ids: ['{A}'], command: 'cat {base}/app.conf {base}/app.conf.bak', timeout: 20 }}).then(r => r.results[0].output)")
        expect(got == "port=2\nport=1\n", f"saved / .bak: {got!r}")
        # ⇄ drag it onto the other server's tab: copied into the folder that tab is in
        pg.click("#remotePane .frow[data-n='app.conf']")
        tabB = ev(f"Remote.tabs.findIndex(t => t.entry.id === '{B}')")
        pg.drag_and_drop("#remotePane .frow[data-n='app.conf']", f"#ftpTabs [data-ftab='{tabB}']"); pg.wait_for_timeout(1200)
        got = ev(f"api('POST', '/api/multirun', {{ ids: ['{A}'], command: 'cat {base}2/app.conf', timeout: 20 }}).then(r => r.results[0].output)")
        expect(got == "port=2\n", f"copied: {got!r}")
        ev("Remote.tabs.slice().forEach(t => Remote.disconnect(t, true))")
        # terminal tabs: double-click renames, drag moves
        ev(f"show('terminal'); Term.open(byId('{A}')); Term.open(byId('{B}'))"); pg.wait_for_function("Term.tabs.filter(t => !t.closed).length >= 2", timeout=15000)
        ids = ev("Term.tabs.map(t => t.id)")
        pg.dblclick(f"#termTabs [data-t='{ids[0]}']"); pg.wait_for_selector("dialog.askbox[open]")
        pg.keyboard.type("batch tail"); pg.keyboard.press("Enter"); pg.wait_for_timeout(200)
        expect("batch tail" in pg.inner_text(f"#termTabs [data-t='{ids[0]}']"), "tab not renamed")
        pg.drag_and_drop(f"#termTabs [data-t='{ids[0]}']", f"#termTabs [data-t='{ids[1]}']"); pg.wait_for_timeout(200)
        expect(ev("Term.tabs.map(t => t.id)") == [ids[1], ids[0]], f"not moved: {ev('Term.tabs.map(t => t.id)')}")
        ev("Term.tabs.slice().forEach(t => Term.close(t))")
        for i in (A, B):
            ev(f"api('DELETE', '/api/entries/{i}')")
        ev(f"poll(); EnvSwitch.set({json.dumps(envBefore)})")

    @check("Windows 7 browsers (no CSS color-mix): the colours are worked out and added — a selected file shows selected")
    def _():
        out = ev("""ColorMixFix.build(`.frow.sel { background: color-mix(in srgb, #0078d7 22%, transparent); outline: 1px solid color-mix(in srgb, var(--x) 50%, white); color: red; }
            @media (prefers-color-scheme: dark) { .tli.msel { background: color-mix(in srgb, #ffffff 10%, transparent) } }
            @media (max-width: 800px) { .a { border-color: color-mix(in srgb, red 50%, blue) } } .plain { color: blue }`, v => v.replace('var(--x)', '#000000'))""")
        expect(".frow.sel { background: rgba(0, 120, 215, 0.22); outline: 1px solid rgba(128, 128, 128, 1) }" in out, f"mix: {out!r}")
        expect(':root[data-theme="dark"] .tli.msel { background: rgba(255, 255, 255, 0.1) }' in out, "dark rule not scoped like Theme")
        expect("@media (max-width: 800px) { .a { border-color: rgba(128, 0, 128, 1) } }" in out and ".plain" not in out, f"media / plain: {out!r}")
        # run on the real style sheet (here forced; a Windows 7 browser does it by itself): the Files selection has a colour
        ev("ColorMixFix.run(true)"); pg.wait_for_function("(document.getElementById('colorMixFix')?.textContent || '').includes('#view-files .frow.sel')", timeout=5000)
        expect(ev("ColorMixFix.needed()") is False, "this browser knows color-mix: nothing should be needed")
        ev("document.getElementById('colorMixFix').remove(); 0")

    @check("Jira settings: 🔌 Test tries the typed values (before saving) — ✓ who you are, or what's wrong")
    def _():
        ev("show('jira'); Jira.settings(); 0"); pg.wait_for_selector("#jiraDlg[open]")
        pg.click("#jiraTest"); pg.wait_for_function("/✓|✕/.test(document.querySelector('#jiraTestState').textContent)", timeout=10000)
        expect(pg.inner_text("#jiraTestState").startswith("✓ Connected as"), f"test: {pg.inner_text('#jiraTestState')!r}")
        pg.fill("#jiraToken", "wrong-token"); pg.click("#jiraTest")
        pg.wait_for_function("/✕/.test(document.querySelector('#jiraTestState').textContent)", timeout=10000)
        expect("401" in pg.inner_text("#jiraTestState"), f"wrong token: {pg.inner_text('#jiraTestState')!r}")
        pg.click("#jiraDlg button[value=cancel]"); pg.wait_for_timeout(200)
        expect(ev("api('GET', '/api/jira/config').then(c => !!c.has_token)"), "the saved token was lost")

    @check("one Jira & Confluence window: ① Test Jira, ② Test Confluence with the same sign-in; when that fails, its own settings")
    def _():
        before = ev("api('GET', '/api/confluence/config').then(r => r.config)")
        pg.click("#settingsTop"); pg.wait_for_timeout(300); pg.click("[data-settab=ask]"); pg.wait_for_timeout(300)
        pg.click("#settingsBody [data-set=conf-open]"); pg.wait_for_selector("#jiraDlg[open]")
        expect("Confluence" in pg.inner_text("#jiraDlg h3"), "not the combined window")
        pg.wait_for_function("document.querySelector('#confMode').value !== ''", timeout=5000)
        pg.click("#jiraTest"); pg.wait_for_function("/✓|✕/.test(document.querySelector('#jiraTestState').textContent)", timeout=10000)
        expect(pg.inner_text("#jiraTestState").startswith("✓"), f"Jira: {pg.inner_text('#jiraTestState')!r}")
        pg.select_option("#confMode", "jira"); pg.fill("#confUrl", "")
        pg.click("#confTest"); pg.wait_for_function("/✓|✕/.test(document.querySelector('#confTestState2').textContent)", timeout=10000)
        expect("same sign-in as Jira" in pg.inner_text("#confTestState2"), f"Confluence: {pg.inner_text('#confTestState2')!r}")
        # the same sign-in at a wrong address fails → "Use different settings" → its own sign-in fields
        pg.fill("#confUrl", f"http://127.0.0.1:{JIRA}/nowhere")
        pg.click("#confTest"); pg.wait_for_function("/✕/.test(document.querySelector('#confTestState2').textContent)", timeout=10000)
        expect(pg.is_visible("#confOwn"), "no 'Use different settings for Confluence'")
        pg.click("#confOwn")
        expect(ev("document.querySelector('#confMode').value") == ev("document.querySelector('#jiraMode').value") and pg.is_visible("#confToken"), "own settings not offered")
        pg.select_option("#confMode", "browser"); expect(pg.is_visible("#confSignIn"), "no browser sign-in for Confluence")
        pg.click("#jiraDlg button[value=cancel]"); pg.wait_for_timeout(200)
        after = ev("api('GET', '/api/confluence/config').then(r => r.config)")
        expect(after == before, f"Cancel saved Confluence: {after} vs {before}")

    @check("🪜 jump server in Settings (① and ②, Test, start with QuietSignal); the 🪜 button connects and shows progress / ✓ / ✕; for every connection")
    def _():
        pg.click("#settingsTop"); pg.wait_for_timeout(300); pg.click("[data-settab=connections]"); pg.wait_for_timeout(300)
        pg.click("#settingsBody [data-set=jumpset]"); pg.wait_for_selector("#jumpDlg[open]")
        expect(pg.locator("#jumpHost2").count() == 1 and pg.locator("#jumpPass2").count() == 1, "no ② (second password)")
        pg.fill("#jumpHost", "127.0.0.1"); pg.fill("#jumpPort", "2222"); pg.fill("#jumpUser", "deploy"); pg.fill("#jumpPass", "wrong")
        # as your own ssh command: the exact command is shown as you type (run in the Go test, not here: it would touch ~/.ssh)
        pg.fill("#jumpFwd", "1522:10.0.0.9:1521"); pg.fill("#jumpVia", "ops@192.0.2.10")
        expect(pg.inner_text("#jumpCmd") == "ssh -N -J ops@192.0.2.10 -p 2222 -L1522:10.0.0.9:1521 deploy@127.0.0.1", f"command: {pg.inner_text('#jumpCmd')!r}")
        pg.fill("#jumpFwd", ""); pg.fill("#jumpVia", "")
        expect(not pg.is_visible("#jumpCmd"), "the command shows without a forward")
        pg.click("#jumpTest"); pg.wait_for_function("/✓|✕/.test(document.querySelector('#jumpTestState').textContent)", timeout=15000)
        expect(pg.inner_text("#jumpTestState").startswith("✕"), "a wrong password passed")
        expect("unable to authenticate" in pg.inner_text("#jumpLog"), "the server's answer isn't in the log")
        pg.fill("#jumpPass", "Demo#2026"); pg.click("#jumpTest")
        pg.wait_for_function("/✓/.test(document.querySelector('#jumpTestState').textContent)", timeout=15000)
        log = pg.inner_text("#jumpLog")
        expect(all(x in log for x in ("Connecting to 127.0.0.1:2222", "host key", "password: (the first password)", "✓ Logged in to 127.0.0.1", "hostname; whoami")), f"live log: {log!r}")
        ev("document.querySelector('#jumpAuto').checked = true; 0")
        pg.click("#jumpSave")
        r = ev("api('GET', '/api/jump')")
        expect(r["jump"]["host"] == "127.0.0.1" and r["jump"]["auto_start"] and r["has_password"] and not r["jump"].get("password"), f"saved / password to the page: {r}")
        # the 🪜 button: it connects by itself (start-up box ticked on Save) and shows ✓
        pg.wait_for_selector("#jumpBtn:not([hidden])", timeout=5000)
        pg.wait_for_function("document.querySelector('#jumpBtn').classList.contains('connected')", timeout=15000)
        pg.click("#jumpBtn"); pg.wait_for_timeout(300)
        expect("Disconnect" in pg.inner_text("#ctxMenu"), f"menu: {pg.inner_text('#ctxMenu')!r}")
        pg.click("#ctxMenu button:has-text('Disconnect')")
        pg.wait_for_function("document.querySelector('#jumpBtn').classList.contains('off')", timeout=5000)
        pg.click("#jumpBtn"); pg.wait_for_timeout(300); pg.click("#ctxMenu button:has-text('Connect')")
        pg.wait_for_function("document.querySelector('#jumpBtn').classList.contains('connected')", timeout=15000)
        # a wrong password: ✕ with the reason
        ev("api('PUT', '/api/jump', { host: '127.0.0.1', port: 2222, user: 'deploy', password: 'wrong', auto_start: false }).then(() => api('POST', '/api/jump/disconnect')).then(() => Jump.load()).then(() => Jump.connect())")
        pg.wait_for_function("document.querySelector('#jumpBtn').classList.contains('failed')", timeout=15000)
        expect("unable to authenticate" in pg.get_attribute("#jumpBtn", "title"), f"no reason: {pg.get_attribute('#jumpBtn', 'title')!r}")
        # nothing to tick per connection: it is for every SSH server and database
        ev("openEntryDialog(S.allEntries.find(e => e.port === 2222)); 0"); pg.wait_for_timeout(300)
        expect(pg.locator("#entryForm [name=jump]").count() == 0, "a per-connection jump choice is still there")
        ev("document.querySelector('#entryDlg').close()")
        ev("api('PUT', '/api/jump', { host: '' }).then(() => api('POST', '/api/jump/disconnect')).then(() => Jump.load()).then(() => Jump.poll())")
        pg.wait_for_selector("#jumpBtn[hidden]", state="attached", timeout=5000)

    @check("speech engine: “Record without transcript” is remembered (asked once, not at every recording); a failed download says why")
    def _():
        ev("""window._realApi3 = api; window._spErr = ''; api = (m, u, b) => u === '/api/speech' && m === 'GET' ? Promise.resolve({ ready: false, engine: false, can_download_engine: true, engine_size: 9168428, model: 'base.en', models: [{ id: 'base.en', size: 147964211 }], setup: { busy: false, error: window._spErr }, done: [] }) : _realApi3(m, u, b); 0""")
        ev("localStorage.removeItem('recLast2'); window.__askManual = true; 0")
        try:
            ev("Recorder.speechReady('audio').then(v => window._sp = v); 0"); pg.wait_for_selector("dialog.askyes[open]")
            expect("downloads a speech engine once" in pg.inner_text("dialog.askyes[open]"), "not the download question")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_function("window._sp === false", timeout=3000)
            expect(ev("JSON.parse(localStorage.getItem('recLast2')).audio.txt") is False, "the choice wasn't remembered")
            # the next recording box starts with the transcript unticked: no question
            ev("Recorder.ask('audio').then(v => window._o = v); 0"); pg.wait_for_selector("dialog.recask[open]")
            expect(not ev("document.querySelector('dialog.recask [data-snd=txt]').checked"), "the transcript is ticked again")
            ev("document.querySelector('dialog.recask').close(); 0")
            # a failed download: the question says why
            ev("window._spErr = 'download blocked by the proxy (403)'; Recorder.speechReady('audio').then(v => window._sp2 = v); 0"); pg.wait_for_selector("dialog.askyes[open]")
            expect("didn't work last time: download blocked by the proxy" in pg.inner_text("dialog.askyes[open]"), "no reason for the earlier failure")
            pg.click("dialog.askyes[open] [data-ask=no]"); pg.wait_for_function("window._sp2 === false", timeout=3000)
        finally:
            ev("api = window._realApi3; window.__askManual = false; localStorage.removeItem('recLast2'); 0")

    @check("Edit window title names the type: Edit SSH / SQL / FTP connection, New … as you type")
    def _():
        t = lambda: pg.inner_text("#entryDlgTitle").strip()
        ev("openEntryDialog(S.allEntries.find(e => e.port === 2222)); 0"); pg.wait_for_timeout(200)
        expect(t() == "Edit SSH connection", f"ssh: {t()!r}")
        ev("document.querySelector('#entryDlg').close(); openEntryDialog(S.allEntries.find(e => ['oracle', 'postgres'].includes(e.protocol))); 0"); pg.wait_for_timeout(200)
        expect(t() == "Edit SQL connection", f"db: {t()!r}")
        ev("document.querySelector('#entryDlg').close(); openEntryDialog(null); 0"); pg.wait_for_timeout(200)
        expect(t() == "New connection", f"new: {t()!r}")
        pg.fill("#entryForm [name=host]", "ftp-01.example.com"); pg.fill("#entryForm [name=protocol]", "ftp"); pg.wait_for_timeout(100)
        expect(t() == "New FTP connection", f"ftp: {t()!r}")
        pg.fill("#entryForm [name=protocol]", "oracle"); pg.wait_for_timeout(100)
        expect(t() == "New SQL connection", f"oracle: {t()!r}")
        ev("document.querySelector('#entryDlg').close(); 0")

    @check("the version in the title bar")
    def _():
        # set and read at once: the 2.5 s refresh puts the real version ("dev") back
        t = ev("(() => { S.appVer = 'v1.26.1-2026-12-01-1712'; setTitle(); return document.title; })()")
        expect(t.startswith("QuietSignal 1.26.1 — "), f"title: {t!r}")
        t = ev("(() => { S.appVer = 'v1.26.1-win7'; setTitle(); return document.title; })()")
        expect(t.startswith("QuietSignal 1.26.1-win7 — "), f"title: {t!r}")
        ev("S.appVer = ''; poll(); 0"); pg.wait_for_timeout(800)
        expect(ev("document.title").startswith("QuietSignal dev — "), f"demo title: {ev('document.title')!r}")

    @check("improvements 14: Ask name, API help, Git chips / mentions / branches, Jira status-comment-assign, board, find in logs, incident, runbook, compare between servers")
    def _():
        # Ask is just Ask; Help on the API page has its own topics
        ev("show('ask')"); pg.wait_for_timeout(300)
        expect(pg.inner_text("#view-ask .ask-h").strip() == "🔎 Ask", f"Ask title: {pg.inner_text('#view-ask .ask-h')!r}")
        ev("show('api'); Help.open('')"); pg.wait_for_timeout(400)
        expect("This page" in ev("document.querySelector('#helpList .help-group > summary')?.textContent || ''"), "no API help topics")
        close_dialogs()
        # Jira: move OPS-77 to In Progress, comment, assign — then back to To Do
        ev("show('jira'); Board.set('jira', false); Jira.sel = 'i:OPS-77'; Jira.render(); 0"); pg.wait_for_timeout(1500)
        expect(pg.locator("#jiraTrans").count() == 1, "no status list on a Jira issue")
        to = ev("[...document.querySelectorAll('#jiraTrans option')].find(o => o.textContent.includes('In Progress')).value")
        pg.select_option("#jiraTrans", to); pg.wait_for_timeout(1500)
        expect(ev("Jira.issues.find(j => j.key === 'OPS-77').status") == "In Progress", "the status didn't change")
        pg.fill("#jiraComment", "Smoke comment"); pg.click("#jiraDetail [data-ja=comment]"); pg.wait_for_timeout(1500)
        expect("Smoke comment" in pg.inner_text("#jiraDetail"), "the comment isn't shown")
        pg.click("#jiraDetail [data-ja=assign]"); pg.wait_for_timeout(1500)
        expect(pg.locator("#jiraDetail [data-ja=assign][data-me='']").count() == 1, "Assign to me didn't turn into Unassign me")
        # ▦ Board: columns by state; dragging = Board.move
        pg.click("#jiraBoardBtn"); pg.wait_for_timeout(400)
        cols = ev("[...document.querySelectorAll('#jiraBoard .bcol')].map(c => c.dataset.bstate)")
        expect("In Progress" in cols and "Done" in cols and not pg.is_visible("#view-jira .jira-layout"), f"board columns: {cols}")
        ev("Board.move('jira', 'OPS-77', 'To Do')"); pg.wait_for_timeout(2000)
        expect(ev("Jira.issues.find(j => j.key === 'OPS-77').status") == "To Do", "the board move didn't change it")
        pg.click("#jiraBoardBtn"); pg.wait_for_timeout(300)
        # the ticket in your repositories; chips in the Git history
        ev("Jira.sel = 'i:PAY-123'; Jira.render(); 0"); pg.wait_for_timeout(2000)
        expect("In your repositories" in pg.inner_text("#jiraDetail"), "no ⎇ In your repositories")
        ev("show('git')"); pg.wait_for_timeout(1200)
        expect(pg.locator("#gitLog .tchip[data-tkt='PAY-123']").count() >= 1, "no ticket chips in the Git history")
        pg.wait_for_function("Git.ab && 'base' in Git.ab", timeout=8000)  # asked when the page opens — else "ahead/behind not asked"
        # Find in logs: the dialog and a safe command
        ev("FindLogs.open([])"); pg.wait_for_timeout(300)
        expect(pg.locator("#findLogsDlg .fl-srv").count() >= 3, "no servers to tick")
        cmd = ev("FindLogs.command(\"PAY'1\", '/var/log')")
        expect(cmd.startswith("grep -rIn -m 20 -F -- 'PAY'\\''1' /var/log"), f"grep command: {cmd}")
        expect("xargs zgrep -n -F -- 'PAY'\\''1'" in ev("FindLogs.command(\"PAY'1\", '/var/log', true)") and "zgrep" not in cmd, "the .gz part")
        # …and really, on the lab server: a match inside a rotated .gz log
        if not ssh_off():
            lab = ev("S.allEntries.find(e => e.port === 2222)")  # whatever the environment switch shows
            mk = "mkdir -p smk-gz && printf 'x\\nPAY-GZ-77 failed\\n' | gzip > smk-gz/app.log.1.gz"
            ev(f"api('POST', '/api/multirun', {{ ids: ['{lab['id']}'], command: {json.dumps(mk)}, timeout: 20 }})")
            ev(f"FindLogs.picked = new Set(['{lab['id']}']); FindLogs.drawList()")
            pg.fill("#flId", "PAY-GZ-77"); pg.fill("#flPaths", "smk-gz"); ev("document.querySelector('#flGz').checked = true; 0")
            ev("window.__askManual = false; FindLogs.run(); 0")
            pg.wait_for_function("/app.log.1.gz.*PAY-GZ-77/.test(document.querySelector('#findLogsDlg .fl-out').textContent)", timeout=20000)
        ev("document.querySelector('#findLogsDlg').close()")
        # ▶ Run steps on a Markdown runbook
        steps = ev("Runbook.parse('Intro\\n```\\nls\\n```\\nthen\\n```bash\\ndf -h\\nuptime\\n```').map(s => s.cmd || '#' + s.text)")
        expect(steps == ["#Intro", "ls", "#then", "df -h\nuptime"], f"runbook steps: {steps}")
        ev("Ref.sel = 'Runbooks/Restart the batch.md'; Ref.open.add('Runbooks'); Ref.persist(); show('ref'); 0"); pg.wait_for_timeout(1200)
        pg.click("#refDetail [data-runbook]"); pg.wait_for_timeout(500)
        expect(pg.locator("#runbookDlg .rb-step").count() == 3, f"runbook panel: {pg.locator('#runbookDlg .rb-step').count()} steps")
        ev("document.querySelector('#runbookDlg').close()")
        # {{variables}}: asked once at the top, filled into every step; Send waits until they are
        ev("localStorage.removeItem('rbvars:SMK vars'); Runbook.open('SMK vars', 'Restart\\n```\\nsystemctl restart {{service}}\\n```\\n```\\ngrep ERROR /var/log/{{service}}/{{date}}.log\\n```'); 0"); pg.wait_for_timeout(300)
        expect(pg.locator("#runbookDlg [data-rbv]").count() == 2, "variables not asked")
        expect(pg.input_value("#runbookDlg [data-rbv=date]") == ev("new Date().toISOString().slice(0, 10)"), "{{date}} not today")
        pg.fill("#runbookDlg [data-rbv=service]", "pay-batch")
        pres = ev("[...document.querySelectorAll('#runbookDlg .rb-step pre')].map(p => p.textContent)")
        expect(pres[0] == "systemctl restart pay-batch" and pres[1].startswith("grep ERROR /var/log/pay-batch/20"), f"filled: {pres}")
        expect(ev("Runbook.fill('x {{service}} {{nope}}')") == "x pay-batch {{nope}}", "fill")
        ev("document.querySelector('#runbookDlg').close()")
        # 🚨 an incident: start, a line on its timeline, end, post-mortem
        ev("Incident.start(); 0"); pg.wait_for_selector("dialog.askbox[open]")
        pg.fill("dialog.askbox[open] input", "Smoke refunds failing"); pg.click("dialog.askbox[open] [data-ask=ok]"); pg.wait_for_timeout(2000)
        expect(ev("!!Incident.cur()") and pg.locator("#taskMain .incbar.on").count() == 1, "incident didn't start")
        ev("Incident.note('🔌 Connected to <b>smoke</b>')"); pg.wait_for_timeout(1200)
        expect("Connected to smoke" in pg.inner_text("#tposts"), "not on the timeline")
        ev("show('dashboard')"); pg.wait_for_selector("#today [data-inc=go]", timeout=5000)  # else "no 🚨 tile on the dashboard"
        ev("show('tasks'); Work.open(Incident.cur().id)"); pg.wait_for_timeout(800)
        pg.click("#taskMain [data-inc=add]"); pg.wait_for_selector("dialog.askbox[open]")  # 📝 a line of your own, with the time
        pg.keyboard.type("Called the DBA"); pg.keyboard.press("Enter"); pg.wait_for_timeout(1200)
        expect("Called the DBA" in pg.inner_text("#tposts"), "📝 line not on the timeline")
        pg.click("#taskMain [data-inc=end]"); pg.wait_for_selector("dialog.askbox[open]")
        pg.fill("dialog.askbox[open] input", "restarted the batch"); pg.click("dialog.askbox[open] [data-ask=ok]"); pg.wait_for_timeout(2000)
        expect(not ev("!!Incident.cur()") and ev("Work.current.status") == "done", "incident didn't end")
        pg.click("#taskMain [data-inc=pm]"); pg.wait_for_timeout(800)
        pm = ev("$('#pmText').value")
        expect("## Timeline" in pm and "Connected to smoke" in pm and "Called the DBA" in pm and "## Root cause" in pm, f"post-mortem: {pm[:300]!r}")
        with pg.expect_download() as dl:
            pg.click("#pmDlg [data-pm=md]")
        expect(dl.value.suggested_filename.endswith("-post-mortem.md"), f"download: {dl.value.suggested_filename}")
        ev("document.querySelector('#pmDlg').close()")
        # Tools menu: compare between servers, find in logs, incident
        pg.click("#menubar [data-menu=Tools]"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("Compare a file between servers" in m and "Find in logs" in m and "Start an incident" in m, f"Tools: {m!r}")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")

    @check("improvements 16b: names, search wording, groups, section chips, Needs you PRs / pipelines, Close it, stand-up, ⑂ Branch, PR → Review, thread PRs, failed pipeline")
    def _():
        expect(ev("shortHost('ftp.partnerbank.example.com')") == "partnerbank" and ev("shortHost('acme-jump-01.acme.local')") == "acme-jump-01" and ev("shortHost('10.0.0.5')") == "", "shortHost")
        # search: a thread found by its name says so once the server answered
        ev("show('dashboard')"); pg.fill("#search", "refund"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(2500)
        board = pg.inner_text("#board")
        expect("Looking in the messages" not in board, "still 'Looking in the messages…'")
        expect(" 1 hosts" not in pg.inner_text("#stats") and " 1 entries" not in pg.inner_text("#stats"), f"plural for one: {pg.inner_text('#stats')!r}")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input"); ev("document.activeElement.blur()")
        # Needs you: pull requests to review, failed pipelines
        ev("Ado.loadReviews()"); pg.wait_for_timeout(1500)
        expect(pg.locator("#today [data-tneed=reviews]").count() == 1 and "pipeline" in pg.inner_text("#today .needs"), f"Needs you: {pg.inner_text('#today .needs')!r}")
        # a pull request opens in 🔍 Review PR
        url = ev("document.querySelector('#today [data-treview]').dataset.treview")
        pg.click("#today [data-treview] .tc-t"); pg.wait_for_timeout(500)
        expect(ev("$('#revUrl')?.value") == url, "the PR didn't open in Review PR")
        close_dialogs()
        # Groups: servers by name (not name – host host)
        ev("show('groups')"); pg.wait_for_timeout(500)
        names = ev("[...document.querySelectorAll('#groupMain .grow > b')].map(b => b.textContent)")
        expect(names and not any(".acme.local" in n for n in names), f"group rows: {names}")
        # thread list: rows in "In progress" don't repeat it
        ev("show('tasks')"); pg.wait_for_timeout(500)
        rep = ev("(() => { let sec = '', n = 0; for (const el of document.querySelectorAll('#workList > *')) { if (el.classList.contains('tsec')) sec = el.dataset.sec; else if (sec === 'open' && el.querySelector('.wstatus.doing')) n++; } return n })()")
        expect(rep == 0, f"{rep} rows repeat 'In progress'")
        # 📝 stand-up notes
        pg.click("#workStandup"); pg.wait_for_timeout(600)
        t = ev("$('#suText').value")
        expect(ev("$('#standupDlg').open") and t.startswith("Since ") and "Today:" in t and "Blocked:" in t and "PAY-" in t, f"stand-up: {t[:300]!r}")
        ev("$('#standupDlg').close()")
        # a thread shows its ticket's pull requests
        tid = ev("Work.list.find(w => w.ado === 4101)?.id || ''")
        if tid:
            ev(f"Work.open('{tid}')"); pg.wait_for_timeout(600)
            expect(pg.locator("#taskMain .tprs .tpr").count() >= 1, "no pull requests under the thread header")
        # Azure DevOps: Resolved → ✓ Close it (state changed here only); ⑂ Branch
        ev("Ado.items.some(x => x.id === 4101) ? 0 : api('POST', '/api/ado/mine').then(() => Ado.load())")  # my work items (another check may not have added them in this part)
        pg.wait_for_function("Ado.items.some(x => x.id === 4101)", timeout=10000)
        ev("(async () => { show('ado'); await Ado.load(); const it = Ado.items.find(x => x.id === 4101); it._was = it.state; it.state = 'Resolved'; Ado.sel = 'i:4101'; Ado.render(); })()")  # after the page's own reload
        pg.wait_for_selector("#adoDetail [data-aa=close]", timeout=8000)  # once its states have loaded — else "no ✓ Close it on a Resolved item"
        ev("(() => { const it = Ado.items.find(x => x.id === 4101); it.state = it._was; delete it._was; Ado.render(); })()")
        pg.click("#adoDetail [data-aa=branch]"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("feature/AB#4101-refund-limits" in m and "create it" in m.lower(), f"branch menu: {m!r}")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # bookmarks: no folder line on the tiles; trees: ✓ on the second line
        ev("show('bookmarks')"); pg.wait_for_timeout(400)
        expect(not any("📁" in x for x in ev("[...document.querySelectorAll('#view-bookmarks .bm-sub')].map(x => x.textContent)")), "folder line still on tiles")
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(500)
        expect(pg.locator("#view-terminal .tnode.item .t2 .lastok").count() >= 1 and pg.locator("#view-terminal .tnode.item:has(.t2) > .lastok").count() == 0, "✓ tags not on the second line")
        ev("EnvSwitch.set('')")
        # Monitor: why a pipeline failed
        ev("show('monitor')"); pg.wait_for_timeout(1500)
        pg.click("#monPipes [data-pipefail] td:nth-child(2)"); pg.wait_for_timeout(1200)
        f = pg.inner_text("#monPipes .pipe-fail") if pg.locator("#monPipes .pipe-fail").count() else ""
        expect("Run batch tests" in f and "exit code 1" in f and pg.locator("#monPipes [data-pipepost]").count() == 1, f"failure: {f[:300]!r}")
        ev("Monitor.pipeOpen = 0; Monitor.renderPipes()")

    @check("improvements 16: dashboard ＋ more / PRs to review / Coming up, ticket overview, thread ↔ ticket Done, SQL & jump-host rows, calendar, Ask ADO, pipelines, change window")
    def _():
        ev("show('dashboard')"); ev("Ado.load()"); pg.wait_for_timeout(1500)
        # My tickets: no half-cut row — at most 8, then ＋ N more
        rows = ev("(() => { const c = [...document.querySelectorAll('#today .tcardx')].find(x => x.textContent.includes('My tickets')); return c ? [c.querySelectorAll('.tc-row').length, !!c.querySelector('.tc-more')] : null })()")
        expect(rows and rows[0] <= 8 and rows[1], f"My tickets rows / more: {rows}")
        prs = ev("[...document.querySelectorAll('#today [data-adolink]')].map(r => r.dataset.adolink)")
        expect(any(u.endswith("/pullrequest/61") for u in prs) and not any(u.endswith("/pullrequest/58") for u in prs), f"PRs to review: {prs}")
        soon = ev("Cal.occurrences(new Date(new Date().setHours(23,59,59,999) + 1), new Date(Date.now() + 8 * 864e5)).length")
        if soon:
            expect("Coming up" in pg.inner_text("#today"), "no Coming up card")
        # linked pull requests: title and state
        pr = ev("(Ado.items.find(x => x.id === 4101)?.prs || [])[0] || null")
        expect(pr and pr.get("status") == "open" and "Refund limits per tier" in pr.get("name", ""), f"linked PR: {pr}")
        # Tickets with nothing selected: an overview
        ev("show('tickets'); Jira.sel = null; Jira.render(); Ado.sel = null; Ado.render(); 0"); pg.wait_for_timeout(300)
        expect(pg.locator("#jiraDetail .tov .tov-counts").count() == 1 and pg.locator("#adoDetail .tov").count() == 1, "no ticket overview")
        # 📅 Change window… from a Jira issue
        ev("show('jira'); Jira.sel = 'i:' + Jira.issues.find(j => !j.done).key; Jira.render(); 0"); pg.wait_for_timeout(300)
        pg.click("#jiraDetail [data-ja=cal]"); pg.wait_for_timeout(300)
        expect(ev("document.querySelector('#eventDlg').open") and ev("$('#evTitle').value").startswith(ev("Jira.sel.slice(2)")), "Change window didn't open the event box with the ticket")
        ev("document.querySelector('#eventDlg').close()")
        # a thread whose ticket is finished says so (the state changed here only, nothing saved)
        tid = ev("(() => { const w = Work.list.find(x => x.ado && x.status !== 'done'); if (!w) return ''; const it = Ado.items.find(x => x.id === w.ado); if (!it) return ''; it._was = it.state; it.state = 'Closed'; return w.id })()")
        if tid:
            ev(f"show('tasks'); Work.open('{tid}')"); pg.wait_for_timeout(600)
            expect(pg.locator("#taskMain .tsync [data-tact=markdone]").count() == 1, "no 'ticket is Closed — mark Done' bar")
            expect(pg.locator(f"#workList [data-work='{tid}'] .tdone").count() == 1, "no '✓ ticket closed' in the list")
            ev("(() => { const it = Ado.items.find(x => x._was); it.state = it._was; delete it._was; Work.renderList(); Work.render(); })()")
        # SQL: user@host:port/service under the name (no italic JDBC); a server without a name: the host's first part
        ev("show('sql')"); pg.wait_for_timeout(400)
        t = ev("[...document.querySelectorAll('#view-sql .tnode.item small.tgt')].map(x => x.textContent)")
        expect(t and not any("jdbc:" in x for x in t), f"SQL rows: {t}")
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(500)
        jump = ev("(() => { const e = S.entries.find(x => /^acme-jump/.test(x.host || '') && canSSH(x)); const r = e && document.querySelector(`#view-terminal .tnode.item[data-id='${e.id}']`); return r ? [r.querySelector('.nm').textContent, r.querySelector('small.tgt')?.textContent || '', givenName(e) || 'acme-jump-01'] : null })()")
        if jump: # its Name in full (the host's first part when it has none); user@host under it
            expect(jump[0].strip() == jump[2] and "@acme-jump-01" in jump[1], f"jump host row: {jump}")
        ev("EnvSwitch.set('')")
        # Calendar: an empty day lists what comes next
        nxt = ev("(() => { const o = Cal.occurrences(new Date(), new Date(Date.now() + 50 * 864e5))[0]; if (!o) return null; const d = new Date(o.start); d.setDate(d.getDate() - 1); Cal.sel = Cal.ymd(d); return [o.title, Cal.nextHTML()] })()")
        if nxt:
            expect("Coming up" in nxt[1] and nxt[0][:20] in nxt[1].replace("&amp;", "&"), f"coming up: {nxt[1][:200]}")
        # Ask: Azure DevOps as a source
        ev("show('ask')"); pg.wait_for_timeout(500)
        expect(pg.is_visible("#askAdoLbl"), "no 🔷 Azure DevOps on the Ask page")
        r = ev("api('POST', '/api/ask', { q: 'merchant tier', sources: ['ado'] })")
        expect(any(x["source"] == "ado" and x["id"] == "#4101" for x in r["results"]), f"Ask ADO: {r}")
        # Monitor: pipelines, failed first
        ev("show('monitor')"); pg.wait_for_timeout(1500)
        pipes = ev("[...document.querySelectorAll('#monPipes tr:not(.pipe-fail)')].map(r => r.textContent)")
        expect(len(pipes) == 3 and "batch-jobs nightly" in pipes[0], f"pipelines: {pipes}")

    @check("grouping 2: trees name-first by environment (PROD last), thread sections, search tabs, bookmarks ⋯, Monitor by app, Notes tabs, Week view, Messages by kind, Help by page, Tools headings, Quick connect ＋, Compare picker size")
    def _():
        # SSH tree: grouped by environment unless chosen; PROD last and marked; the name first, user@host under it
        ev("show('terminal'); EnvSwitch.set('ALL')"); pg.wait_for_timeout(600)
        mode = ev("localStorage.getItem('treeGroup_ssh')")
        if not mode:
            envs = ev("[...document.querySelectorAll('#view-terminal .tnode.folder[data-gmode=env]')].map(f => f.dataset.env)")
            named = [x for x in envs if x]  # "No environment" sits after them all, as before
            expect(named and named[-1] == "PROD", f"environments in the tree: {envs}")
        friendly = ev("(() => { const r = [...document.querySelectorAll('#view-terminal .tnode.item')].find(x => x.querySelector('small.tgt')); return r ? [r.querySelector('.nm').textContent, r.querySelector('small.tgt').textContent] : null })()")
        expect(friendly and "@" in friendly[1] or (friendly and "." in friendly[1]), f"name-first row: {friendly}")
        ev("EnvSwitch.set('')")
        # threads in sections by state
        ev("show('tasks')"); pg.wait_for_timeout(500)
        secs = ev("[...document.querySelectorAll('#workList .tsec')].map(s => s.dataset.sec)")
        expect("open" in secs and "blocked" in secs, f"thread sections: {secs}")
        # search: tabs with counts, a tab shows only its kind
        ev("show('dashboard')"); pg.fill("#search", "refund"); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(800)
        tabs = ev("[...document.querySelectorAll('#board .stabs [data-stab]')].map(b => b.dataset.stab)")
        expect(len(tabs) >= 3 and tabs[0] == "all" and "tickets" in tabs, f"search tabs: {tabs}")
        pg.click("#board .stabs [data-stab=tickets]"); pg.wait_for_timeout(400)
        shown = ev("[...document.querySelectorAll('#board > .group')].filter(g => !g.hidden).map(g => g.dataset.rk)")
        expect(shown and all(k == "tickets" for k in shown), f"Tickets tab shows {shown}")
        expect(pg.locator("#board [data-adores]").count() >= 1, "Azure DevOps work items not in search results")
        pg.click("#board .stabs [data-stab=all]"); pg.fill("#search", ""); pg.dispatch_event("#search", "input"); ev("document.activeElement.blur()")
        # bookmarks: the rarer controls under ⋯
        ev("show('bookmarks')"); pg.wait_for_timeout(500)
        expect(not pg.is_visible("#bmCheck") and pg.is_visible("#bmMoreBtn"), "Check links still in the toolbar")
        pg.click("#bmMoreBtn"); pg.wait_for_timeout(300)
        m = pg.inner_text("#ctxMenu")
        expect("Check links" in m and "Internal only" in m and "Blocked sites" in m, f"bookmarks ⋯: {m!r}")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # Monitor: applications × environments
        ev("""Monitor.renderApps({ checks: [{ name: 'a', env: 'UAT', up: true, group: 'Picasso' }, { name: 'b', env: 'PROD', blocked: true, group: 'Picasso' }, { name: 'c', env: 'UAT', up: false, group: 'Batch' }] }); 0""")
        rows = ev("[...document.querySelectorAll('#monApps tbody tr')].map(r => r.dataset.monapp)")
        expect(rows == ["Batch", "Picasso"], f"apps (problems first): {rows}")
        # Notes: Notes / Files tabs
        ev("show('notes')"); pg.wait_for_timeout(300)
        pg.click(".notes-tabs [data-ntab=files]"); pg.wait_for_timeout(200)
        expect(pg.is_visible("#openPath") and not pg.is_visible("#noteList"), "the Files tab")
        pg.click(".notes-tabs [data-ntab=notes]")
        # Calendar: Week by the hour
        ev("show('cal')"); pg.wait_for_timeout(400); pg.click("#calViewSeg [data-calview=week]"); pg.wait_for_timeout(400)
        expect(pg.locator("#calGrid .cw-col").count() == 7, "no week view")
        pg.click("#calViewSeg [data-calview=month]"); pg.wait_for_timeout(200)
        # Messages: by kind
        ev("MsgLog.add({ msg: 'boom', err: true }, true); MsgLog.add({ msg: 'r', notice: { n: 'smoke-rem-1', kind: 'reminder', title: 'Reminder' } }, true); MsgLog.open(); 0"); pg.wait_for_timeout(300)
        expect(pg.locator("#msgLogDlg .msglog-filter [data-mlf=errors]").count() == 1 and pg.locator("#msgLogDlg .msglog-day").count() >= 1, "Messages not by day / kind")
        ev("document.querySelector('#msgLogDlg').close()")
        # Help: by page, this page first
        ev("show('tasks'); Help.open('')"); pg.wait_for_timeout(300)
        first = ev("document.querySelector('#helpList .help-group > summary')?.textContent || ''")
        expect("This page" in first, f"help groups: {first!r}")
        close_dialogs()
        # Tools menu headings
        pg.click("#menubar [data-menu=Tools]"); pg.wait_for_timeout(300)
        heads = ev("[...document.querySelectorAll('#ctxMenu .ctxhead')].map(h => h.textContent)")
        expect("Recording" in heads and "Files" in heads, f"Tools headings: {heads}")
        pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # Compare picker: a box its size
        ev("show('ref'); Compare.chooser(); 0"); pg.wait_for_timeout(400)
        wv = ev("Math.round(document.querySelector('#cmpDlg').getBoundingClientRect().height / innerHeight * 100)")
        expect(wv < 85, f"the Compare picker fills the window ({wv}%)")
        close_dialogs()

    @check("look: Monitor follows the theme, links readable in dark, toast clear of the message box, no blank line in threads, one date style, headers fit, top bar fits at 1024")
    def _():
        ev("show('monitor')"); pg.wait_for_timeout(300)
        bg = lambda: ev("getComputedStyle(document.querySelector('#view-monitor')).getPropertyValue('--cc-bg').trim()")
        expect(not bg().startswith("#0b"), f"Monitor is dark in light mode: {bg()}")
        pg.emulate_media(color_scheme="dark"); pg.wait_for_timeout(200)
        expect(bg().startswith("#0b"), "Monitor not dark in dark mode")
        ev("show('dashboard')"); pg.wait_for_timeout(400)
        col = ev("(() => { const a = document.querySelector('.tcardx a[data-tgo]'); return a ? getComputedStyle(a).color : '' })()")
        expect(col and col not in ("rgb(0, 0, 238)", "rgb(85, 26, 139)"), f"a dark-blue link in dark mode: {col}")
        pg.emulate_media(color_scheme="light")
        ev("show('tasks')"); pg.wait_for_timeout(500)
        ev("toast('a long message to see where it goes', false, () => 0, 'Open'); 0"); pg.wait_for_timeout(300)
        hit = ev("""(() => { const t = document.querySelector('#toast').getBoundingClientRect(), b = document.querySelector('#tbox')?.closest('.tcompose')?.getBoundingClientRect() || document.querySelector('#tbox').getBoundingClientRect();
          return !(t.bottom <= b.top || t.top >= b.bottom || t.right <= b.left || t.left >= b.right) })()""")
        ev("document.querySelector('#toast').className = ''")
        expect(not hit, "the toast covers the message box")
        # a thread with no badge: its title is the first line (no empty line for ☆)
        gap = ev("""(() => { const t = [...document.querySelectorAll('#workList .tli')].find(x => x.querySelector('.tli-top.bare'));
          return t ? Math.round(t.querySelector('b').getBoundingClientRect().top - t.getBoundingClientRect().top) : -1 })()""")
        expect(0 <= gap < 14, f"blank line above a thread without a badge ({gap}px)")
        # one date style in lists; the Git header and the This PC header fit; Folders' Upload is a normal button
        expect(ev("/^\\d{1,2}:\\d{2}/.test(fmtTime(new Date())) && fmtTime(Date.now() - 864e5).startsWith('Yesterday ') && !/\\d{4}/.test(fmtTime(new Date(new Date().getFullYear(), 0, 1, 9)))"), "dates not 'Today / Yesterday / 1 Jan'")
        ev("show('git')"); pg.wait_for_timeout(400)
        cut = ev("(() => { const t = document.querySelector('#view-git .tree-tools'), r = t.getBoundingClientRect(); return [...t.children].filter(c => c.getBoundingClientRect().right > r.right + 1).map(c => c.textContent.trim()) })()")
        expect(not cut, f"cut off in the Git header: {cut}")
        ev("show('files')"); pg.wait_for_timeout(400)
        mids = ev("[...document.querySelectorAll('#localPane .pane-head > *')].filter(e => e.offsetParent).map(e => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2) })")
        expect(max(mids) - min(mids) <= 4, f"This PC header wraps: {mids}")
        expect(ev("document.querySelector('#places').getBoundingClientRect().width") >= 99, "Jump to… squeezed")
        # the search tips: Esc and another page hide them
        pg.click("#search"); pg.wait_for_timeout(200)
        expect(pg.is_visible("#searchHint"), "no search tips in the empty box")
        pg.keyboard.type("acme"); pg.wait_for_timeout(200)
        expect(not pg.is_visible("#searchHint"), "the search tips cover the results while typing")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input"); pg.wait_for_timeout(100)
        pg.keyboard.press("Escape"); pg.wait_for_timeout(200)
        expect(not pg.is_visible("#searchHint"), "Esc left the search tips open")
        pg.click("#search"); pg.wait_for_timeout(100); pg.click("#nav [data-view=notes]"); pg.wait_for_timeout(400)
        expect(not pg.is_visible("#searchHint"), "the search tips stayed over another page")
        pg.fill("#search", ""); pg.dispatch_event("#search", "input"); ev("document.activeElement.blur(); show('notes')"); pg.wait_for_timeout(300)
        # the workspace name opens a menu (it used to rename at once)
        ev("show('dashboard')"); pg.wait_for_timeout(300)
        if not ev("document.body.classList.contains('side-collapsed')"):
            pg.click("#wsName"); pg.wait_for_timeout(400)
            menu = pg.inner_text("#ctxMenu")
            expect("Rename this workspace" in menu and "New workspace" in menu and not pg.is_visible("dialog[open]"), f"workspace menu: {menu!r}")
            pg.keyboard.press("Escape"); ev("document.querySelector('#ctxMenu').hidden = true")
        # Jira list: a click on the key shows the issue here (↗ opens it in Jira)
        ev("show('jira')"); pg.wait_for_timeout(500)
        if pg.locator("#jiraTree .tnode.issue .jkey").count():
            ev("window._opened = []; window._oe = openExternal; openExternal = u => _opened.push(u); 0")
            pg.locator("#jiraTree .tnode.issue .jkey").first.click(); pg.wait_for_timeout(500)
            opened = ev("_opened.length"); ev("openExternal = _oe; 0")
            expect(opened == 0 and ev("(Jira.sel || '').startsWith('i:')"), f"clicking the key didn't show the details (opened {opened}, sel {ev('Jira.sel')})")
        # Notes with nothing open says what to do
        ev("show('notes'); Notes.activate(null)"); pg.wait_for_timeout(300)
        expect(pg.is_visible("#noteEmptyHint"), "no hint in the empty Notes editor")
        # dark mode: white text on buttons is readable (contrast ≥ 4.5)
        pg.emulate_media(color_scheme="dark"); pg.wait_for_timeout(200)
        ratio = ev("""(() => { const c = getComputedStyle(document.querySelector('#newNote')).backgroundColor.match(/\\d+/g).map(Number).slice(0, 3)
          .map(v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }); const L = .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; return 1.05 / (L + .05) })()""")
        pg.emulate_media(color_scheme="light")
        expect(ratio >= 4.5, f"white on the button blue in dark mode: {ratio:.1f}:1")
        # New connection: the basics first; More options shows the rest; opens by itself when used
        ev("openEntryDialog(null)"); pg.wait_for_timeout(300)
        expect(not pg.is_visible("#entryForm [name=tunnels]") and pg.is_visible("#entryForm [name=host]"), "advanced fields shown at first")
        pg.click("#entryMoreBtn"); pg.wait_for_timeout(100)
        expect(pg.is_visible("#entryForm [name=notes]"), "More options didn't show the rest")
        close_dialogs()
        ev("openEntryDialog({ name: 'x', host: 'h', notes: 'kept here' })"); pg.wait_for_timeout(300)
        expect(pg.is_visible("#entryForm [name=notes]"), "a connection with notes: More options closed")
        close_dialogs()
        # Calendar: another month's days look different
        ev("show('cal')"); pg.wait_for_timeout(400)
        bgs = ev("[document.querySelector('.cal-day.other'), document.querySelector('.cal-day:not(.other)')].map(d => d && getComputedStyle(d).backgroundColor)")
        expect(bgs[0] and bgs[0] != bgs[1], f"other-month days look the same: {bgs}")
        pg.set_viewport_size({"width": 1024, "height": 700}); pg.wait_for_timeout(300)
        try:
            for v in ("dashboard", "tasks"):
                ev(f"show('{v}')"); pg.wait_for_timeout(300)
                over = ev("(() => { const b = document.querySelector('header.appbar'); return b.scrollWidth - b.clientWidth })()")
                expect(over <= 1, f"top bar cut off at 1024 px on {v} ({over}px)")
        finally:
            pg.set_viewport_size({"width": 1400, "height": 900}); pg.wait_for_timeout(200)

    @check("no page errors during the whole run")
    def _():
        expect(not errors, f"errors: {errors[:3]}")

    b.close()

failed = [r for r in results if not r[1]]
if os.environ.get("UITEST_TIMES_OUT"):
    json.dump(TIMES_OUT, open(os.environ["UITEST_TIMES_OUT"], "w", encoding="utf-8"))
print(f"\n{len(results) - len(failed)} passed, {len(failed)} failed")
sys.exit(1 if failed else 0)
