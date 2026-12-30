const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const source = file => fs.readFileSync(path.resolve(__dirname, "../plugin", file), "utf8");
const scope = vm.createContext({URLSearchParams});
for (const file of ["core.js", "discovery.js", "runner.js"]) {
  vm.runInContext(source(file), scope, {filename: file});
}
const {PaperCore: core, PaperRunner: engine, PaperDiscovery: discovery} = scope;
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
  paper(10, "Robust SLAM in tunnels")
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

test("each default topic can be found by its own methods and the shared domain", () => {
  const cfg = core.validate(config());
  const results = data().map(p => Object.keys(core.scores(p, cfg)));
  assert.equal(new Set(results.flat()).size, 10);
  assert.deepEqual(results[1], ["vla"]);
  assert.deepEqual(results[2], ["vlm"]);
  assert.deepEqual(Object.keys(core.scores(paper(1, "Vision-Language-Action policies"), cfg)), ["vla"]);
  assert.deepEqual(Object.keys(core.scores(paper(1, "World models", "Astronomy"), cfg)), []);
  cfg.exclude.push("survey");
  assert.deepEqual(Object.keys(core.scores(paper(1, "A VLA survey"), cfg)), []);
  cfg.topics.find(t => t.id === "vla").enabled = false;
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
  const topic = {id: "topic_123abc", name: "경로 예측", enabled: true,
    methods: ["trajectory prediction"], collections: [], exclude: [], seeds: [], negative: []};
  const check = changes => core.validate({...cfg, topics: [...cfg.topics, {...topic, ...changes}]});
  for (const name of ["", "    ", "  PLANning ", "World   Model", "ＶＬＭ"]) {
    assert.throws(() => check({name}), {topicID: topic.id, field: "name"});
  }
  assert.throws(() => check({id: "planning"}), /ID/);
  assert.throws(() => check({id: "bad-id"}), /ID/);
  assert.throws(() => check({methods: []}), {topicID: topic.id, field: "methods"});
  const p = paper(40, "Trajectory prediction for autonomous driving");
  assert.deepEqual(Object.keys(core.scores(p, check({}))), [topic.id]);
  assert.deepEqual(Object.keys(core.scores(p, check({enabled: false, methods: []}))), []);
  assert.throws(() => core.validate({...cfg, topics: [{...topic, enabled: false}]}), /한 개 이상/);
});

test("arXiv query combines date, categories, application and method phrases", () => {
  const cfg = config();
  const q = discovery.query(cfg, cfg.topics[0], now - core.DAY * 7, now);
  assert.match(q, /cat:cs\.RO/);
  assert.match(q, /abs:"autonomous driving"/);
  assert.match(q, /ti:"end-to-end"/);
  assert.match(q, /submittedDate:\[202612272100 TO 202701032100\]/);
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

test("shared collections, actual classification, trash and inbox history", () => {
  const cfg = config();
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
  const list = [data()[0], paper(20, "Autonomous driving with VLA and VLM"), data()[1], data()[4]];
  const result = core.select(cfg, list, [], counts);
  assert.equal(result.choices.length, 2);
  assert.equal(result.choices[0].topics.length, 2);
  assert.equal(result.choices[1].primary, "planning");
  const dup = core.select(cfg, [list[0], {...list[0], id: "2612.00001v2"}], [], counts);
  assert.equal(dup.choices.length, 1);
  assert.equal(dup.choices[0].paper.id, "2612.00001v2");
});

function fixture() {
  const state = {version: 1, runs: {}};
  const cfg = {...config(), limit: 2};
  const rows = [];
  const actions = [];
  const checkpoints = [];
  let serial = 2;
  const library = {
    checkInbox() {},
    async snapshot() { return {rows, warnings: [], inbox: "INBX2222"}; },
    newKey() { return "PARENT2" + serial++; },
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
  const custom = {...f.cfg.topics[2], id: "topic_abc", name: "경로 계획"};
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
  assert.equal((await f.run("apply")).topicNames.topic_abc, "경로 계획");
});

test("existing 1.0 runs can retry a PDF after the original topic was removed", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  const attach = f.library.attach;
  f.library.attach = () => { throw Error("offline"); };
  const batch = await f.run("apply");
  delete batch.topicNames;
  f.cfg.topics = f.cfg.topics.filter(t => t.id !== batch.slots[0].primary);
  f.library.attach = attach;
  const retried = await f.run("retry");
  assert.equal(retried.slots[0].status, "done");
  assert.deepEqual(f.actions, ["search", "parent", "pdf"]);
});

test("preview is read-only, apply rechecks duplicates and repeated runs keep the weekly cap", async () => {
  const f = fixture();
  const preview = await f.run("preview");
  assert.equal(preview.slots.length, 2);
  assert.equal(f.rows.length, 0);
  assert.equal(f.checkpoints.length, 0);
  f.rows.push({...preview.slots[0].paper, type: "preprint", paths: []});
  const batch = await f.run("apply");
  assert.equal(batch.slots.length, 2);
  assert.equal(batch.stats.duplicates, 1);
  await f.run("apply", {now: now + core.DAY});
  await f.run("preview");
  assert.deepEqual(f.actions, ["search", "parent", "pdf", "parent", "pdf"]);
});

test("resume after a crash between saveTx and checkpoint without a second parent", async () => {
  const f = fixture();
  f.cfg.limit = 1;
  await f.run("apply");
  const interrupted = f.checkpoints[0];
  assert.equal(interrupted.runs["2027-01-04"].slots[0].status, "planned");
  const resumed = await f.run("retry", {state: interrupted});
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
  await f.run("retry");
  assert.equal(batch.slots[0].status, "skipped");
  assert.equal(batch.slots[1].status, "done");
  assert.deepEqual(f.actions, ["search", "parent", "parent", "pdf"]);
});

test("search failure leaves the week open, an empty successful search closes it", async () => {
  const f = fixture();
  f.runner.search = () => { throw Error("offline"); };
  await assert.rejects(f.run("auto"), /offline/);
  assert.deepEqual(f.state.runs, {});
  f.runner.search = () => ({papers: [], warnings: []});
  const batch = await f.run("auto");
  assert.equal(batch.slots.length, 0);
  assert.equal(engine.due(f.cfg, f.state, 0, now + core.DAY), null);
});

test("do not register if the first durable checkpoint cannot be saved", async () => {
  const f = fixture();
  f.runner.save = () => { throw Error("disk"); };
  await assert.rejects(f.run("apply"), /disk/);
  assert.equal(f.rows.length, 0);
});

test("look back across missed weeks with overlap and retain previous inbox counts", async () => {
  const f = fixture();
  f.cfg.pdf = false;
  const first = await f.run("apply");
  f.runner.search = (cfg, start) => {
    assert.equal(start, now - cfg.overlap * core.DAY);
    return {papers: data(), warnings: []};
  };
  const next = await f.run("apply", {now: now + 21 * core.DAY});
  assert.equal(next.stats.duplicates, 2);
  for (const slot of first.slots) assert.ok(next.counts.pending[slot.primary] >= 1);
  assert.equal(f.actions.includes("pdf"), false);
});

test("all packaged scripts parse before building", () => {
  for (const file of ["bootstrap.js", "library.js", "pane.js"]) new vm.Script(source(file), {filename: file});
});
