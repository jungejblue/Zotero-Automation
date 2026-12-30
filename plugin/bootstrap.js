/* Zotero 10 bootstrap. All timers, user settings and network requests live here. */
var weeklySession;
const PANE_ID = "weekly-papers-settings";
const PREF = "weeklyPapers.settings";

function install() {}
function uninstall() {}
function onMainWindowLoad() {}
function onMainWindowUnload() {}

function network(session) {
  let next = 0;
  function check() {
    if (session.stopped) throw new Error("플러그인이 종료되었습니다.");
  }
  async function throttle() {
    check();
    if (next > Date.now()) await Zotero.Promise.delay(next - Date.now());
    check();
    next = Date.now() + 3100;
  }
  return {
    check, throttle,
    async get(url) {
      for (let i = 0; i < 3; i++) {
        await throttle();
        try {
          const xhr = await Zotero.HTTP.request("GET", url, {
            timeout: 35000, errorDelayMax: 0, noRetryOnThrottle: true, responseType: "text"
          });
          return xhr.responseText;
        } catch (error) {
          const status = error.xmlhttp?.status || error.status;
          if (i === 2 || (status && status !== 429 && status < 500)) {
            throw new Error("arXiv 요청 실패" + (status ? " (HTTP " + status + ")" : "") + " · 연결과 검색어를 확인하세요.");
          }
          const retry = Number(error.xmlhttp?.getResponseHeader("Retry-After")) || 0;
          next = Date.now() + Math.max(retry, 5 * (i + 1)) * 1000;
        }
      }
    },
    async recommend(positivePaperIds, negativePaperIds) {
      await throttle();
      const xhr = await Zotero.HTTP.request("POST",
        "https://api.semanticscholar.org/recommendations/v1/papers/?limit=50&fields=externalIds", {
          body: JSON.stringify({positivePaperIds, negativePaperIds}),
          headers: {"Content-Type": "application/json"}, responseType: "json",
          timeout: 25000, errorDelayMax: 0, noRetryOnThrottle: true
        });
      return xhr.response.recommendedPapers;
    }
  };
}

function savePreferences(cfg, since) {
  // Version the preferences so a later choice of the old four codes persists.
  Zotero.Prefs.set(PREF, JSON.stringify({version: 1, cfg, since}));
}

function createSession(defaults) {
  const raw = Zotero.Prefs.get(PREF);
  const initial = raw ? JSON.parse(raw) : {cfg: defaults, since: Date.now()};
  if (raw && initial.version == null) {
    // Only replace the untouched v1.1.0 topic list. Keep user edits to any field.
    if (initial.cfg.topics?.length === 10 &&
        Zotero.Utilities.Internal.sha1?.(JSON.stringify(initial.cfg.topics)) === "3cfba1ed0401477fcf27e620977ff8c05fb1de04") {
      initial.cfg.topics = defaults.topics;
    }
    const oldCategories = ["cs.CV", "cs.RO", "cs.AI", "cs.LG"];
    if (JSON.stringify(initial.cfg.categories) === JSON.stringify(oldCategories)) {
      initial.cfg.categories = defaults.categories;
    }
  }
  const file = PathUtils.join(PathUtils.profileDir, "weekly-papers.json");
  let cfg = PaperCore.validate(initial.cfg);
  let since = initial.since;
  let state;
  let checkAfter = 0;
  let lastReport;
  const listeners = new Set();
  let message = "", error = "", busy = false;
  if (initial.version == null) savePreferences(cfg, since);

  function refresh() {
    for (const fn of listeners) {
      try { fn(); }
      catch (e) { Zotero.logError(e); listeners.delete(fn); }
    }
  }
  function notify(text) {
    message = text;
    refresh();
  }
  function batches() {
    return Object.values(state?.runs || {}).sort((a, b) => b.week.localeCompare(a.week));
  }
  async function loadState() {
    const data = await IOUtils.exists(file) ? await IOUtils.readJSON(file)
      : {version: 1, directory: Zotero.DataDirectory.dir, runs: {}};
    if (data.directory !== Zotero.DataDirectory.dir) throw new Error("기록과 Zotero 데이터 폴더가 다릅니다. 설정을 확인하세요.");
    return PaperRunner.validateState(data);
  }
  const save = data => IOUtils.writeJSON(file, data, {tmpPath: file + ".tmp", flush: true});

  async function run(mode, target) {
    if (busy || session.stopped) return;
    busy = true;
    error = "";
    notify("준비 중…");
    try {
      state = await loadState();
      lastReport = await runner.execute({cfg, state, mode, target, now: Date.now()});
      const count = lastReport.slots.filter(s => s.status === "done" || s.status === "pdf").length;
      if (lastReport.preview) message = "미리보기 완료 · " + lastReport.slots.length + "편 선정";
      else if (PaperRunner.incomplete(lastReport)) message = count + "편 등록 · 미완료 항목을 확인하세요.";
      else message = lastReport.week + " 주간 등록 완료 · " + count + "편";
      return lastReport;
    } catch (e) {
      message = "";
      error = PaperRunner.shortError(e);
      Zotero.logError(e);
      // A failed request must not erase the retry controls for earlier runs.
      try { state = await loadState(); }
      catch (readError) { state = null; Zotero.logError(readError); }
      lastReport = null;
    } finally {
      busy = false;
      refresh();
    }
  }

  async function tick() {
    if (session.stopped || busy || !cfg.enabled || !state || Date.now() < checkAfter) return;
    const week = PaperRunner.due(cfg, state, since, Date.now());
    if (!week) return;
    await run("auto", week);
    if (error) {
      // Avoid retrying a failed search on every clock tick.
      checkAfter = Date.now() + 30 * 60000;
    }
  }

  const session = {
    stopped: false,
    async start() {
      try { state = await loadState(); }
      catch (e) { error = PaperRunner.shortError(e); Zotero.logError(e); }
      if (session.stopped) return;
      refresh();
      session.timer = setInterval(tick, 30000);
      session.initialCheck = setTimeout(tick, 10000);
    },
    stop() {
      session.stopped = true;
      clearInterval(session.timer);
      clearTimeout(session.initialCheck);
      listeners.clear();
    },
    snapshot() {
      return {cfg, defaults, busy, message, error, batches: batches(), report: lastReport || batches()[0]};
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    configure(value) {
      if (busy || session.stopped) throw new Error("실행을 마친 뒤 설정을 변경하세요.");
      const updated = PaperCore.validate(value);
      if (cfg.time !== updated.time || cfg.day !== updated.day || cfg.enabled !== updated.enabled) {
        since = Date.now();
      }
      savePreferences(updated, since);
      cfg = updated;
      checkAfter = 0;
      runner.preview = null;
      lastReport = null;
      error = "";
      notify("설정을 저장했습니다.");
    },
    run,
    mount(root) { PaperPane.mount(root, session); },
    open() { Zotero.Utilities.Internal.openPreferences(PANE_ID); }
  };
  const runner = new PaperRunner.Runner({library: PaperLibrary, client: network(session), save, notify});
  return session;
}

async function startup({id, rootURI}) {
  await Zotero.initializationPromise;
  for (const name of ["core", "discovery", "library", "runner", "pane"]) {
    Services.scriptloader.loadSubScript(rootURI + name + ".js", globalThis);
  }
  const url = rootURI + "defaults.json";
  const defaults = JSON.parse(Zotero.File.getResourceAsync
    ? await Zotero.File.getResourceAsync(url) : Zotero.File.getContentsFromURL(url));
  weeklySession = createSession(defaults);
  Zotero.WeeklyPapers = weeklySession;
  await Zotero.PreferencePanes.register({
    pluginID: id, id: PANE_ID, label: "Weekly Papers", image: rootURI + "icon.svg",
    src: rootURI + "pane.xhtml", stylesheets: [rootURI + "pane.css"]
  });
  weeklySession.menu = Zotero.MenuManager.registerMenu({
    pluginID: id, menuID: "weekly-papers-tools", target: "main/menubar/tools",
    menus: [{
      menuType: "menuitem",
      onShowing: (event, ctx) => ctx.menuElem.setAttribute("label", "Weekly Papers…"),
      onCommand: () => weeklySession.open()
    }]
  });
  const current = weeklySession;
  Zotero.uiReadyPromise.then(() => current.start()).catch(e => Zotero.logError(e));
}

function shutdown(data, reason) {
  if (!weeklySession) return;
  weeklySession.stop();
  if (reason !== APP_SHUTDOWN && weeklySession.menu) {
    Zotero.MenuManager.unregisterMenu(weeklySession.menu);
  }
  if (Zotero.WeeklyPapers === weeklySession) delete Zotero.WeeklyPapers;
  weeklySession = null;
}
