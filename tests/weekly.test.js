const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = file => fs.readFileSync(path.resolve(__dirname, "../plugin", file), "utf8");
const scope = vm.createContext({URLSearchParams});
for (const file of ["core.js", "ranking.js", "discovery.js", "runner.js"]) {
  vm.runInContext(source(file), scope, {filename: file});
}
const {PaperCore: core, PaperRunner: engine, PaperDiscovery: discovery, PaperRanking: ranking} = scope;
const config = () => JSON.parse(source("defaults.json"));
const now = Date.parse("2027-01-03T21:00:00Z"); // Monday at 06:00 KST
const paper = (n, title, abstract = "Autonomous driving") => ({
  id: "2612." + String(n).padStart(5, "0") + "v1",
  title, abstract, published: now - n * 60000, authors: ["Pat Example"], doi: ""
});
const data = () => [
  paper(1, "End-to-end autonomous driving"),
  paper(2, "A novel VLA for driving"),
  paper(3, "A new vision-language model"),
  paper(4, "Camera LiDAR fusion for mobility"),
  paper(5, "Motion planning under uncertainties"),
  paper(6, "Next generation world models"),
  paper(7, "3D object detection for crowded roadways"),
  paper(8, "Traffic simulation in rain"),
  paper(9, "Vehicle control with steering constraints"),
  paper(10, "Robust SLAM in tunnels"),
  paper(11, "Motion forecasting in dense traffic"),
  paper(12, "Imitation learning from expert demonstrations"),
  paper(13, "Spatiotemporal transformers for multi-camera images"),
  paper(14, "Self-supervised learning of road features"),
  paper(15, "A new benchmark for urban intersections")
];

test("schedule respects Korea time and the local calendar year", () => {
  const cfg = config();
  assert.equal(core.schedule(cfg, now - 1).next, now);
  assert.equal(core.schedule(cfg, now).last, now);
  assert.equal(core.week(now), "2027-01-04");
  assert.equal(core.week(now - core.DAY), "2026-12-28");
  assert.equal(core.schedule({...cfg, day: 0, time: "23:30"}, now).last, now - 6.5 * 3600000);
});

test("no retroactive import on install, then one catch-up, with bounded retries", () => {
  const cfg = config(), state = {runs: {}};
  assert.equal(engine.due(cfg, state, now + 1, now + 1000), null);
  assert.equal(engine.due(cfg, state, now - 1, now + 2 * core.DAY), "2027-01-04");
  assert.equal(engine.due(cfg, state, now - 1, now + 18 * core.DAY), "2027-01-18");
  assert.equal(engine.due({...cfg, enabled: false}, state, 0, now), null);
  const batch = state.runs["2027-01-04"] = {slots: [{status: "pdf"}], attempts: 1, lastAttempt: now};
  assert.equal(engine.due(cfg, state, 0, now + 60000), null);
  assert.equal(engine.due(cfg, state, 0, now + 31 * 60000), "2027-01-04");
  batch.attempts = 3;
  assert.equal(engine.due(cfg, state, 0, now + core.DAY), null);
});

test("default topics follow the numbered collection paths one-to-one", () => {
  const cfg = core.validate(config());
  const names = ["End-to-End Driving", "Perception", "Sensor Fusion", "Localization & Mapping",
    "Prediction", "Planning", "Control", "Imitation Learning", "Transformer", "World Model",
    "VLM & VLA", "Deep Learning", "Dataset & Benchmark", "Simulation"];
  assert.equal(cfg.root, "01_Topics");
  assert.deepEqual(cfg.topics.map(t => t.name), names);
  cfg.topics.forEach((topic, i) => {
    assert.equal(topic.enabled, true);
    assert.deepEqual(topic.collections, [String(i).padStart(2, "0") + "_" + names[i]]);
    const query = discovery.query(cfg, topic);
    for (const method of topic.methods) assert.ok(query.includes('ti:"' + method + '"'));
  });
});

test("each default topic can be found by its own methods and the shared domain", () => {
  const cfg = core.validate(config());
  const results = data().map(p => Object.keys(core.scores(p, cfg)));
  assert.deepEqual(results, ["end_to_end_driving", "vlm_vla", "vlm_vla", "sensor_fusion", "planning",
    "driving_world_model", "perception", "simulation", "control", "localization", "prediction",
    "imitation_learning", "transformer", "deep_learning", "dataset_benchmark"].map(id => [id]));
  assert.deepEqual(Object.keys(core.scores(paper(1, "VLM and Vision-Language-Action policies"), cfg)), ["vlm_vla"]);
  assert.deepEqual(Object.keys(core.scores(paper(1, "Online HD map construction"), cfg)), ["localization"]);
  assert.deepEqual(Object.keys(core.scores(paper(1, "A model evaluated on the existing dataset"), cfg)), []);
  assert.deepEqual(Object.keys(core.scores(paper(1, "World models", "Astronomy"), cfg)), []);
  cfg.exclude.push("survey");
  assert.deepEqual(Object.keys(core.scores(paper(1, "A VLA survey"), cfg)), []);
  cfg.topics.find(t => t.id === "vlm_vla").enabled = false;
  assert.deepEqual(Object.keys(core.scores(data()[1], cfg)), []);
});

test("reject bad preferences before connecting to any service", () => {
  for (const changes of [{limit: 0}, {time: "25:00"}, {day: -1}, {domain: []}, {topics: []},
    {categories: ["cs.RO AND test"]}, {inbox: "01_Topics/Test"}]) {
    assert.throws(() => core.validate({...config(), ...changes}));
  }
});

test("custom topics require distinct names, stable IDs and search expressions when enabled", () => {
  const cfg = config();
  const topic = {id: "topic_123abc", name: "주행 안전", enabled: true,
    methods: ["safety assessment"], collections: [], exclude: [], seeds: [], negative: []};
  const check = changes => core.validate({...cfg, topics: [...cfg.topics, {...topic, ...changes}]});
  for (const name of ["", "    ", "  PLANning ", "World   Model", "ＶＬＭ & ＶＬＡ"]) {
    assert.throws(() => check({name}), {topicID: topic.id, field: "name"});
  }
  assert.throws(() => check({id: "planning"}), /ID/);
  assert.throws(() => check({id: "bad-id"}), /ID/);
  assert.throws(() => check({methods: []}), {topicID: topic.id, field: "methods"});
  const p = paper(40, "Safety assessment for autonomous driving");
  assert.deepEqual(Object.keys(core.scores(p, check({}))), [topic.id]);
  assert.deepEqual(Object.keys(core.scores(p, check({enabled: false, methods: []}))), []);
  assert.throws(() => core.validate({...cfg, topics: [{...topic, enabled: false}]}), /한 개 이상/);
});

test("all default topics search the same twelve arXiv categories with OR", () => {
  const cfg = core.validate(config());
  const categories = ["cs.CV", "cs.RO", "cs.AI", "cs.LG", "eess.SY", "eess.IV", "eess.SP",
    "cs.CL", "cs.MA", "cs.GR", "stat.ML", "cs.NE"];
  assert.deepEqual(cfg.categories, categories);
  const filter = "(" + categories.map(code => "cat:" + code).join(" OR ") + ") AND ";
  for (const topic of cfg.topics) {
    assert.ok(discovery.query(cfg, topic).startsWith(filter), topic.name);
  }
});

test("upgrade only the unmodified four-category list, once per profile", () => {
  const old = ["cs.CV", "cs.RO", "cs.AI", "cs.LG"];
  const saved = {...config(), categories: old, limit: 3, time: "08:15", inbox: "Research/Inbox"};
  saved.topics[0].methods = ["custom driving policy"];
  let raw;
  const sandbox = vm.createContext({
    PaperCore: core, PaperRunner: engine, PaperLibrary: {},
    PathUtils: {profileDir: "/test-profile", join: path.join},
    Zotero: {Prefs: {get: () => raw, set: (_, value) => { raw = value; }}}
  });
  vm.runInContext(source("bootstrap.js"), sandbox);
  const open = () => sandbox.createSession(config());
  open();
  assert.deepEqual(JSON.parse(raw).cfg, config());

  raw = JSON.stringify({cfg: saved, since: now});
  const session = open();
  assert.deepEqual(JSON.parse(raw).cfg, {...saved, categories: config().categories});
  assert.equal(JSON.parse(raw).since, now);
  session.configure(saved);
  open();
  assert.deepEqual(JSON.parse(raw).cfg, saved);

  for (const categories of [["cs.RO", "eess.SY"], [...old, "cs.CL"], [...old].reverse()]) {
    const custom = {...saved, categories};
    raw = JSON.stringify({cfg: custom, since: now});
    open();
    assert.deepEqual(JSON.parse(raw).cfg, custom);
    assert.equal(JSON.parse(raw).since, now);
  }
});

test("arXiv query combines categories, application and method phrases without a date window", () => {
  const cfg = config();
  const q = discovery.query(cfg, cfg.topics[0]);
  assert.match(q, /cat:cs\.RO/);
  assert.match(q, /abs:"autonomous driving"/);
  assert.match(q, /ti:"end-to-end"/);
  assert.doesNotMatch(q, /submittedDate|lastUpdatedDate/);
  assert.ok(!("lookback" in cfg) && !("overlap" in cfg));
});

test("version 1 settings upgrade without overwriting custom fields, topic selection or schedule", () => {
  const old = config();
  old.domain = old.domain.slice(0, 7);
  old.topics[1].methods = old.topics[1].methods.slice(0, 12);
  old.topics.forEach(t => { t.enabled = t.id === "vlm_vla"; });
  Object.assign(old, {lookback: 10, overlap: 3, limit: 12, time: "17:00"});
  for (const custom of [false, true]) {
    const cfg = structuredClone(old);
    if (custom) {
      cfg.domain.push("custom domain");
      cfg.topics[1].methods = ["own term"];
    }
    let raw = JSON.stringify({version: 1, cfg, since: now});
    const sandbox = vm.createContext({PaperCore: core, PaperRunner: engine, PaperLibrary: {},
      PathUtils: {profileDir: "/test", join: path.join},
      Zotero: {Prefs: {get: () => raw, set: (_, value) => { raw = value; }}}});
    vm.runInContext(source("bootstrap.js"), sandbox);
    sandbox.createSession(config());
    const saved = JSON.parse(raw);
    assert.equal(saved.version, 2);
    assert.equal(saved.since, now);
    assert.equal(saved.cfg.time, "17:00");
    assert.equal(saved.cfg.limit, 12);
    assert.ok(!("lookback" in saved.cfg) && !("overlap" in saved.cfg));
    assert.deepEqual(saved.cfg.topics.filter(t => t.enabled).map(t => t.id), ["vlm_vla"]);
    assert.deepEqual(saved.cfg.domain, custom ? cfg.domain : config().domain);
    assert.deepEqual(saved.cfg.topics[1].methods, custom ? cfg.topics[1].methods : config().topics[1].methods);
  }
});

test("bounded search mixes all-time relevance and recency, and deduplicates versions before metadata", async () => {
  const cfg = config();
  cfg.topics = [cfg.topics[1]];
  const old = {...paper(1, "BEVFormer", ""), published: Date.UTC(2022, 2, 31)};
  const pages = [[old], [paper(2, "Perception")], [{...old, id: "2612.00001v3"}, paper(3, "Road perception")]];
  const calls = [];
  const client = {
    check() {},
    async get(url) {
      const q = new URL(url).searchParams;
      assert.doesNotMatch(q.get("search_query"), /submittedDate/);
      calls.push([q.get("sortBy"), q.get("start")]);
      return {papers: pages.shift(), total: 701};
    },
    async metadata(ids) {
      assert.equal(ids.length, 3);
      return [{externalIds: {ArXiv: ids[0]}, citationCount: 800}];
    }
  };
  const found = await discovery.search(cfg, client, () => {}, feed => feed);
  assert.deepEqual(calls, [["relevance", "0"], ["relevance", "1"], ["submittedDate", "0"]]);
  assert.equal(found.papers.length, 3);
  assert.equal(found.papers[0].id, "2612.00001v3");
  assert.equal(found.papers[0].citations, 800);
  assert.equal(found.papers[0].published, old.published);
  assert.match(found.warnings[0], /조회 상한/);
});

test("a single search page and optional recommendations can both include old papers", async () => {
  const cfg = config();
  cfg.pages = 1;
  cfg.topics = [{...cfg.topics[1], seeds: ["ArXiv:1234.56789"]}];
  const titles = ["Perception", "Map segmentation"];
  const client = {
    check() {},
    get(url) {
      const q = new URL(url).searchParams;
      if (q.has("id_list")) assert.equal(q.get("id_list"), "2203.17270");
      else assert.equal(q.get("sortBy"), "relevance");
      return {papers: [{...paper(titles.length, titles.shift()), published: Date.UTC(2022, 2, 31)}], total: 1};
    },
    recommend() { return [{externalIds: {ArXiv: "2203.17270"}}]; },
    metadata() { return [null, null]; }
  };
  const result = await discovery.search(cfg, client, () => {}, x => x);
  assert.equal(result.papers.length, 2);
  assert.equal(result.warnings.length, 0);
});

test("BEV perception and transformer papers from any year match, but a library copy wins", () => {
  const cfg = config();
  const bev = {...paper(42, "BEVFormer: Learning Bird's-Eye-View Representation from Multi-Camera Images via Spatiotemporal Transformers", ""),
    id: "2203.17270v2", published: Date.UTC(2022, 2, 31)};
  const counts = core.holdings(cfg, [], {});
  const [match] = core.select(cfg, [bev], [], counts, [], now).choices;
  assert.ok(match.topics.includes("perception"));
  assert.ok(match.topics.includes("transformer"));
  assert.equal(core.select(cfg, [bev], [{url: "https://arxiv.org/abs/2203.17270v1"}], counts).choices.length, 0);
  cfg.topics.forEach(t => { t.enabled = t.id === "vlm_vla"; });
  assert.equal(core.select(cfg, [bev], [], counts).choices.length, 0);
});

test("ranking rewards recent dates, citations and verified conferences without excluding older papers", () => {
  const old = {...paper(1, "Path planning for autonomous driving"), published: Date.UTC(2022, 2, 31)};
  const recent = {...old, published: now};
  const base = ranking.score(old, 6, now);
  assert.ok(ranking.score(recent, 6, now) > base);
  assert.ok(ranking.score({...old, citations: 20}, 6, now) > base);
  assert.ok(ranking.score({...old, venueRank: "A*"}, 6, now) > ranking.score({...old, venueRank: "A"}, 6, now));
  assert.ok(ranking.score({...old, venueRank: "B"}, 6, now) > base);
  assert.equal(ranking.score({...recent, venueRank: "A*", citations: 100000}, 8, now), 100);
  const classic = {...old, id: "2203.12345v1", title: "Trajectory planning for autonomous driving", citations: 1000, venueRank: "A*"};
  const cfg = {...config(), limit: 1};
  const result = core.select(cfg, [recent, classic], [], core.holdings(cfg, [], {}), [], now);
  assert.equal(result.choices[0].paper.id, classic.id);
});

test("venue matching distinguishes accepted papers from workshop and submission mentions", () => {
  for (const [label, expected] of [
    ["IEEE/CVF Conference on Computer Vision and Pattern Recognition", "A*"],
    ["ICRA 2026", "A*"], ["IROS", "A"], ["ACCV", "B"], ["CVPR Workshops", null],
    ["Not a conference", null], ["Submitted to ICCV", null], ["CoRL", null]
  ]) {
    const p = paper(8, "A reference to ECCV");
    ranking.annotate(p, {venue: label});
    assert.equal(p.venueRank, expected, label);
  }
  const p = {...paper(9, "ICCV"), acceptedAt: "ECCV 2022"};
  ranking.annotate(p, null);
  assert.equal(p.venue, "ECCV");
  assert.equal(p.citations, null);
});

test("batch metadata is joined by arXiv ID, includes published DOI and tolerates partial responses", async () => {
  const papers = data();
  const warnings = await ranking.enrich(papers, {metadata: async ids => {
    assert.equal(ids[0], "2612.00001");
    return [
      {externalIds: {ArXiv: ids[2], DOI: "10.1234/published"}, citationCount: 87,
        publicationVenue: {type: "conference", name: "European Conference on Computer Vision"}, publicationDate: "2026-12-28"},
      null, {externalIds: {ArXiv: ids[0]}, citationCount: 0, venue: "IROS"}
    ];
  }}, () => {});
  assert.equal(warnings.length, 0);
  assert.equal(papers[0].citations, 0);
  assert.equal(papers[1].citations, null);
  assert.equal(papers[2].citations, 87);
  assert.equal(papers[2].venue, "ECCV");
  assert.equal(papers[2].venueRank, "A*");
  assert.equal(ranking.date(papers[2]), Date.UTC(2026, 11, 28));
  assert.ok(new core.Index([{doi: "10.1234/published"}]).duplicate(papers[2]));
});

test("metadata requests respect the batch limit and failures leave candidates usable", async () => {
  const papers = Array.from({length: 502}, (_, i) => paper(i, "Autonomous driving " + i));
  const sizes = [];
  const warnings = await ranking.enrich(papers, {check() {}, async metadata(ids) {
    sizes.push(ids.length);
    if (sizes.length > 1) throw Object.assign(new Error("throttled"), {status: 429});
    return [{externalIds: {ArXiv: ids[0]}, citationCount: 57}];
  }}, () => {});
  assert.deepEqual(sizes, [500, 2]);
  assert.match(warnings[0], /429/);
  assert.equal(papers[0].citations, 57);
  assert.equal(papers.at(-1).citations, null);
  assert.ok(Number.isFinite(ranking.score(papers.at(-1), 4, now)));
});

test("version, URL, DOI, normalized titles and near titles with shared author", () => {
  const p = paper(12, "Road scene simulation for driving at night in urban areas");
  p.doi = "10.2222/TEST123";
  for (const row of [
    {archiveID: "arXiv:2612.00012v4"}, {url:"https://arxiv.org/pdf/2612.00012.pdf"},
    {extra: "arXiv: 2612.00012"}, {doi: "10.48550/arXiv.2612.00012"},
    {url: "https://doi.org/10.2222/test123"}, {title: p.title.toUpperCase()},
    {title: p.title + "s", authors: ["Pat Example"]}
  ]) assert.equal(new core.Index([row]).duplicate(p), true);
  assert.equal(new core.Index([{title: p.title + "s", authors: ["Other Author"]}]).duplicate(p), false);
});

test("merged VLM and VLA counts deduplicate old inbox entries without changing history", () => {
  const cfg = config();
  const rows = ["A", "B", "C", "D", "E"].map(key => ({key, type: "preprint", paths: [cfg.inbox]}));
  rows[4].paths.push("01_Topics/10_VLM & VLA");
  const history = {A: ["vlm"], B: ["vla"], C: ["vlm", "vla"], D: ["vlm_vla"], E: ["vla", "vlm"]};
  const counts = core.holdings(cfg, rows, history);
  assert.equal(counts.pending.vlm_vla, 4);
  assert.equal(counts.classified.vlm_vla, 1);
  assert.deepEqual(history.C, ["vlm", "vla"]);
});

test("shared collections, actual classification, trash and inbox history", () => {
  const cfg = config();
  // A customized profile may retain the two separate topics from v1.1.0.
  const sharedTopic = cfg.topics.find(t => t.id === "vlm_vla");
  cfg.topics = cfg.topics.filter(t => t !== sharedTopic);
  cfg.topics.push({...sharedTopic, id: "vlm", name: "VLM", methods: ["VLM"]},
    {...sharedTopic, id: "vla", name: "VLA", methods: ["VLA", "vision-language-action"]});
  const row = (key, title, ...paths) => ({key, type: "preprint", title, paths});
  const shared = "01_Topics/10_VLM & VLA";
  const rows = [
    row("A", "Comparing a VLM and a VLA", shared),
    row("B", "Vision-Language-Action", shared),
    row("C", "Unclear", shared),
    row("D", "Test", "00_Inbox"),
    row("E", "Test", "00_Inbox", "01_Topics/05_Planning"),
    {...row("F", "Test", shared), deleted: true},
    {...row("G", "Test", "01_Topics/05_Planning"), type: "book"}
  ];
  const counts = core.holdings(cfg, rows, {C: ["vlm"], D: ["planning"], E: ["vla"], F: ["vlm"]});
  assert.equal(counts.classified.vla, 2);
  assert.equal(counts.classified.vlm, 2);
  assert.equal(counts.classified.planning, 1);
  assert.equal(counts.pending.planning, 1);
  assert.equal(counts.pending.vla, 0);
});

test("prefer underrepresented topics and increment all matches before the next pick", () => {
  const cfg = config();
  cfg.limit = 2;
  const counts = core.holdings(cfg, [], {});
  counts.classified.end_to_end_driving = 40;
  const list = [data()[0], paper(20, "Autonomous driving with VLA and sensor fusion"), data()[1], data()[4]];
  const result = core.select(cfg, list, [], counts);
  assert.equal(result.choices.length, 2);
  assert.equal(result.choices[0].topics.length, 2);
  assert.equal(result.choices[1].primary, "planning");
  const dup = core.select(cfg, [list[0], {...list[0], id: "2612.00001v2"}], [], counts);
  assert.equal(dup.choices.length, 1);
  assert.equal(dup.choices[0].paper.id, "2612.00001v2");
});

function fixture() {
  const state = {version: 2, runs: {}};
  const cfg = {...config(), limit: 2};
  const rows = [];
  const actions = [];
  const checkpoints = [];
  let serial = 2;
  const library = {
    checkInbox() {},
    async snapshot() { return {rows, warnings: [], inbox: "INBX2222"}; },
    newKey() { return "PARENT" + String.fromCharCode(65 + Math.floor(serial / 26), 65 + serial++ % 26); },
    getItem(key) { return rows.find(row => row.key === key); },
    matches(item, paper) { return item && !item.deleted && item.id === paper.id; },
    async create(slot, batch) {
      assert.ok(checkpoints.length, "checkpoint required before writing");
      const item = {...slot.paper, type: "preprint", key: slot.key, paths: [batch.destination]};
      actions.push("parent");
      rows.push(item);
      return item;
    },
    async attach() { actions.push("pdf"); }
  };
  const services = {
    library, client: {check() {}, throttle() {}}, notify() {},
    async save(s) { checkpoints.push(structuredClone(s)); },
    async search() { actions.push("search"); return {papers: data(), warnings: []}; }
  };
  const runner = new engine.Runner(services);
  return {cfg, state, runner, actions, rows, library, checkpoints,
    run(mode, extra = {}) { return runner.execute({cfg, now, mode, state, ...extra}); }};
}

test("rename preserves inbox counts and deletion keeps past names and duplicate protection", async () => {
  const f = fixture();
  const custom = {...f.cfg.topics.find(t => t.id === "planning"), id: "topic_abc", name: "경로 계획"};
  f.cfg.topics = [custom];
  const first = await f.run("apply");
  assert.equal(first.slots[0].primary, custom.id);
  custom.name = "Motion Planning";
  assert.equal(first.topicNames[custom.id], "경로 계획");
  const next = await f.run("preview", {now: now + 7 * core.DAY});
  assert.equal(next.topicNames[custom.id], "Motion Planning");
  assert.equal(next.counts.pending[custom.id], 1);
  f.cfg.topics = [{...custom, id: "topic_new"}];
  const fresh = await f.run("preview", {now: now + 7 * core.DAY});
  assert.deepEqual(Object.keys(fresh.counts.pending), ["topic_new"]);
  assert.equal(fresh.counts.pending.topic_new, 0);
  assert.equal(fresh.slots.length, 0);
  assert.equal(fresh.stats.duplicates, 1);
  assert.equal(f.rows.length, 1);
  assert.equal(f.state.runs[first.id].topicNames.topic_abc, "경로 계획");
});

test("existing 1.0 runs can retry a PDF after the original topic was removed", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  const attach = f.library.attach;
  f.library.attach = () => { throw Error("offline"); };
  const batch = await f.run("auto");
  delete batch.topicNames;
  delete batch.id;
  delete batch.kind;
  delete batch.createdAt;
  f.state.version = 1;
  f.cfg.topics = f.cfg.topics.filter(t => t.id !== batch.slots[0].primary);
  f.library.attach = attach;
  const retried = await f.run("retry", {target: batch.week});
  assert.equal(retried.kind, "legacy");
  assert.equal(f.state.version, 2);
  assert.equal(retried.slots[0].status, "done");
  assert.deepEqual(f.actions, ["search", "parent", "pdf"]);
  assert.equal(engine.due(f.cfg, f.state, 0, now), null);
  const manual = await f.run("apply");
  assert.equal(manual.slots.length, 1);
  assert.notEqual(manual.slots[0].paper.id, batch.slots[0].paper.id);
  assert.equal(f.state.runs[batch.week], retried);
});

test("preview is read-only and a newly duplicated paper is skipped without substitution", async () => {
  const f = fixture();
  const preview = await f.run("preview");
  assert.equal(preview.slots.length, 2);
  assert.equal(f.rows.length, 0);
  assert.equal(f.checkpoints.length, 0);
  f.rows.push({...preview.slots[0].paper, type: "preprint", paths: []});
  const batch = await f.run("apply");
  assert.equal(batch.slots.length, 2);
  assert.equal(batch.stats.duplicates, 1);
  assert.equal(batch.slots[0].status, "skipped");
  assert.equal(batch.slots[1].status, "done");
  assert.deepEqual(f.actions, ["search", "parent", "pdf"]);
});

test("manual runs before and after the scheduled run stay independent, even at the same timestamp", async () => {
  const f = fixture();
  const week = core.week(now);
  const first = await f.run("apply", {now: now - 60000});
  assert.equal(first.kind, "manual");
  assert.equal(engine.due(f.cfg, f.state, now - core.DAY, now), week);
  const auto = await f.run("auto", {target: week});
  assert.equal(auto.kind, "auto");
  assert.ok(!("start" in auto));
  const second = await f.run("apply");
  const third = await f.run("apply");
  assert.ok(!("start" in second));
  for (const batch of [first, auto, second, third]) assert.equal(batch.slots.length, f.cfg.limit);
  assert.equal(new Set(f.rows.map(row => row.id)).size, 8);
  assert.equal(Object.keys(f.state.runs).length, 4);
  assert.equal(engine.due(f.cfg, structuredClone(f.state), 0, now + core.DAY), null);
  assert.equal(await f.run("auto"), auto);
  assert.equal(f.actions.filter(a => a === "search").length, 4);
  assert.equal(engine.due(f.cfg, f.state, 0, now + 7 * core.DAY), "2027-01-11");
});

test("catching up before the scheduled hour uses this week's automatic slot", async () => {
  const f = fixture();
  const target = engine.due(f.cfg, f.state, 0, now - 60000);
  const batch = await f.run("auto", {target, now: now - 60000});
  assert.equal(batch.week, core.week(now));
  assert.equal(engine.due(f.cfg, f.state, 0, now), null);
  assert.equal(engine.due(f.cfg, f.state, 0, now + 7 * core.DAY - 1), null);
  assert.equal(engine.due(f.cfg, f.state, 0, now + 7 * core.DAY), "2027-01-11");
});

test("manual and preview remain available with auto off, including repeated empty runs", async () => {
  const f = fixture();
  f.cfg.enabled = false;
  f.cfg.pdf = false;
  assert.equal(engine.due(f.cfg, f.state, 0, now), null);
  await assert.rejects(f.run("auto"), /자동 실행/);
  await f.run("preview");
  for (let i = 0; i < 10; i++) await f.run("apply");
  assert.equal(Object.keys(f.state.runs).length, 10);
  assert.equal(f.rows.length, data().length);
  assert.equal(new Set(f.rows.map(row => row.id)).size, f.rows.length);
  f.runner.search = () => ({papers: [paper(200, "New vehicle control strategies")], warnings: []});
  assert.equal((await f.run("apply")).slots.length, 1);
});

test("one or several preview IDs register exactly those papers, leaving the others available", async () => {
  const f = fixture();
  f.cfg.limit = 4;
  const preview = await f.run("preview");
  const ids = Array.from(preview.slots, s => s.paper.id);
  const one = await f.run("apply", {selectedIDs: [ids[2]], now: now + 3600000});
  assert.deepEqual(f.rows.map(r => r.id), [ids[2]]);
  assert.equal(one.slots.length, 1);
  assert.equal(f.checkpoints[0].runs[one.id].slots.length, 1);
  assert.deepEqual(Array.from(f.runner.preview.batch.slots, s => s.paper.id), [ids[0], ids[1], ids[3]]);
  const two = await f.run("apply", {selectedIDs: [ids[0], ids[3]]});
  assert.deepEqual(f.rows.map(r => r.id), [ids[2], ids[0], ids[3]]);
  assert.notEqual(one.id, two.id);
  assert.equal(f.runner.preview.batch.slots[0].paper.id, ids[1]);
  await f.run("apply", {selectedIDs: [ids[1]]});
  assert.equal(f.runner.preview, null);
  assert.equal(f.actions.filter(a => a === "search").length, 1);
  assert.equal(f.actions.filter(a => a === "pdf").length, 4);
  assert.equal(engine.due(f.cfg, f.state, 0, now), core.week(now));
});

test("an invalid, empty, stale or moved selection never falls back to a new search", async () => {
  const f = fixture();
  const preview = await f.run("preview");
  const id = preview.slots[0].paper.id;
  for (const selectedIDs of [[], [id, id], [id, "2612.99999"], "not an array"]) {
    await assert.rejects(f.run("apply", {selectedIDs}));
  }
  f.cfg.tag = "New tag";
  await assert.rejects(f.run("apply", {selectedIDs: [id]}), /설정/);
  f.cfg.tag = "To Read";
  f.library.snapshot = () => ({rows: [], inbox: "CHANGED2", warnings: []});
  await assert.rejects(f.run("apply", {selectedIDs: [id]}), /컬렉션/);
  f.runner.preview = null;
  await assert.rejects(f.run("apply", {selectedIDs: [id]}), /미리보기/);
  assert.deepEqual(f.actions, ["search"]);
  assert.equal(f.checkpoints.length, 0);
  assert.deepEqual(f.state.runs, {});
});

test("auto never consumes a preview selection and an intervening import cannot cause a duplicate", async () => {
  const f = fixture();
  const preview = await f.run("preview");
  const id = preview.slots[0].paper.id;
  await f.run("auto");
  assert.equal(f.runner.preview.batch, preview);
  assert.equal(preview.slots.length, 2);
  const selected = await f.run("apply", {selectedIDs: [id]});
  assert.equal(selected.slots.length, 1);
  assert.equal(selected.slots[0].status, "skipped");
  assert.equal(f.rows.length, 2);
  assert.equal(f.actions.filter(a => a === "search").length, 2);
});

test("retry targets one manual run without fulfilling any other run in the same week", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  const attach = f.library.attach;
  f.library.attach = () => { throw Error("offline"); };
  const first = await f.run("apply");
  const second = await f.run("apply");
  assert.equal(engine.due(f.cfg, f.state, 0, now), core.week(now));
  f.library.attach = attach;
  await assert.rejects(f.run("retry"), /기록/);
  await assert.rejects(f.run("retry", {target: "missing"}), /기록/);
  const restored = engine.validateState(structuredClone(f.state));
  await f.run("retry", {state: restored, target: second.id});
  assert.equal(restored.runs[first.id].slots[0].status, "pdf");
  assert.equal(restored.runs[second.id].slots[0].status, "done");
  assert.equal(f.rows.length, 2);
  assert.equal(Object.keys(restored.runs).length, 2);
  assert.equal(f.actions.filter(a => a === "pdf").length, 1);
});

test("resume after a crash between saveTx and checkpoint without a second parent", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  const manual = await f.run("apply");
  const interrupted = f.checkpoints[0];
  assert.equal(interrupted.runs[manual.id].slots[0].status, "planned");
  const resumed = await f.run("retry", {state: interrupted, target: manual.id});
  assert.equal(f.rows.length, 1);
  assert.equal(resumed.slots[0].status, "done");
});

test("retry a PDF failure independently and preserve a user deletion", async () => {
  const f = fixture();
  const attach = f.library.attach;
  f.library.attach = () => { throw Error("offline"); };
  const batch = await f.run("apply");
  assert.ok(engine.incomplete(batch));
  f.rows[0].deleted = true;
  f.library.attach = attach;
  await f.run("retry", {target: batch.id});
  assert.equal(batch.slots[0].status, "skipped");
  assert.equal(batch.slots[1].status, "done");
  assert.deepEqual(f.actions, ["search", "parent", "parent", "pdf"]);
});

test("search failure leaves auto due and an empty automatic result only closes auto", async () => {
  const f = fixture();
  f.runner.search = () => { throw Error("offline"); };
  await assert.rejects(f.run("auto"), /offline/);
  assert.deepEqual(f.state.runs, {});
  f.runner.search = () => ({papers: [], warnings: []});
  const batch = await f.run("auto");
  assert.equal(batch.slots.length, 0);
  assert.equal(engine.due(f.cfg, f.state, 0, now + core.DAY), null);
  f.runner.search = () => ({papers: data(), warnings: []});
  assert.equal((await f.run("apply")).slots.length, 2);
});

test("do not register if the first durable checkpoint cannot be saved", async () => {
  const f = fixture();
  f.runner.save = () => { throw Error("disk"); };
  await assert.rejects(f.run("apply"), /disk/);
  assert.equal(f.rows.length, 0);
  assert.deepEqual(f.state.runs, {});
});

test("automatic runs keep inbox counts but can discover older papers long after the last run", async () => {
  const f = fixture();
  f.cfg.pdf = false;
  const first = await f.run("auto");
  await f.run("apply", {now: now + 18 * core.DAY});
  const classic = {...paper(90, "Motion planning for autonomous driving"), published: Date.UTC(1998, 0, 1)};
  f.runner.search = (cfg, client, notify) => {
    assert.equal(client, f.runner.client);
    assert.equal(notify, f.runner.notify);
    return {papers: [...data().slice(0, 2), classic], warnings: []};
  };
  const next = await f.run("auto", {now: now + 21 * core.DAY});
  assert.equal(next.slots.some(s => s.paper.id === classic.id), true);
  for (const slot of first.slots) assert.ok(next.counts.pending[slot.primary] >= 1);
  assert.equal(f.actions.includes("pdf"), false);
});

test("current library duplicates and interrupted writes block candidates, old completed records do not", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  f.runner.search = () => ({papers: [data()[0]], warnings: []});
  await f.run("apply");
  assert.equal((await f.run("preview")).slots.length, 0);
  f.rows.length = 0;
  assert.equal((await f.run("preview", {state: f.checkpoints[0]})).slots.length, 0);
  assert.equal((await f.run("preview")).slots.length, 1);
  f.rows.push({title: data()[0].title, paths: ["Elsewhere"], type: "journalArticle"});
  const skipped = await f.run("apply");
  assert.equal(skipped.slots[0].status, "skipped");
  assert.equal(f.rows.length, 1);
});

test("all packaged scripts parse before building", () => {
  for (const file of ["bootstrap.js", "library.js", "pane.js"]) new vm.Script(source(file), {filename: file});
});
