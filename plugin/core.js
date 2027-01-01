/* Pure scheduling, matching and selection logic. Dates are Unix milliseconds. */
var PaperCore = (() => {
  "use strict";
  const DAY = 86400000;
  const KST = 9 * 3600000;
  const WEEK = 7 * DAY;
  const paperTypes = new Set(["preprint", "journalArticle", "conferencePaper", "report", "thesis", "manuscript"]);
  const idPattern = /^(?:\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?$/i;
  const baseID = id => id.toLowerCase().replace(/v\d+$/, "");
  const words = s => String(s || "").normalize("NFKC").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const padded = text => " " + words(text) + " ";
  const hits = (text, list) => new Set(list.map(words).filter(w => w && text.includes(" " + w + " ")));
  const dateKey = ms => new Date(ms + KST).toISOString().slice(0, 10);
  const showDate = ms => new Date(ms + KST).toISOString().slice(0, 16).replace("T", " ");
  const enabled = cfg => cfg.topics.filter(t => t.enabled);

  function week(now) {
    return dateKey(now - ((new Date(now + KST).getUTCDay() + 6) % 7) * DAY);
  }

  function schedule(cfg, now) {
    const [hours, minutes] = cfg.time.split(":").map(Number);
    const local = new Date(now + KST);
    const midnight = local.setUTCHours(0, 0, 0, 0) - KST;
    let last = midnight - ((local.getUTCDay() - cfg.day + 7) % 7) * DAY
      + (hours * 60 + minutes) * 60000;
    if (last > now) last -= WEEK;
    return { last, next: last + WEEK };
  }

  function validate(cfg) {
    const invalid = (message, topicID, field, conflictID) => {
      throw Object.assign(new Error(message), {topicID, field, conflictID});
    };
    const checkList = (a, label, required = false) => {
      if (!Array.isArray(a) || (required && !a.length) ||
          a.some(s => typeof s !== "string" || !s.trim() || /[\r\n"\\]/.test(s))) {
        invalid(label + " 목록을 확인하세요.");
      }
    };
    for (const [key, min, max, label] of [
      ["day", 0, 6, "요일"], ["limit", 1, 30, "회당 편수"], ["pages", 1, 10, "페이지 수"]
    ]) {
      if (!Number.isInteger(cfg[key]) || cfg[key] < min || cfg[key] > max) {
        invalid(label + " 값은 " + min + "에서 " + max + " 사이의 정수여야 합니다.");
      }
    }
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(cfg.time)) invalid("시각은 06:00 형식으로 입력하세요.");
    for (const key of ["inbox", "root", "tag"]) {
      if (typeof cfg[key] !== "string" || !cfg[key].trim()) invalid("컬렉션 경로와 태그를 입력하세요.");
    }
    if (cfg.inbox === cfg.root || cfg.inbox.startsWith(cfg.root + "/")) {
      invalid("등록 위치를 주제 컬렉션 밖으로 지정하세요.");
    }
    if (typeof cfg.enabled !== "boolean" || typeof cfg.pdf !== "boolean") invalid("예약과 첨부 설정을 확인하세요.");
    checkList(cfg.categories, "arXiv 분야", true);
    if (cfg.categories.some(c => !/^[a-z][\w.-]*$/i.test(c))) invalid("arXiv 분야 코드를 확인하세요.");
    checkList(cfg.domain, "응용 분야", true);
    checkList(cfg.exclude, "공통 제외어");
    const ids = new Set(), names = new Map();
    for (const t of cfg.topics) {
      if (typeof t.id !== "string" || !/^[a-z][a-z0-9_]*$/.test(t.id) || ids.has(t.id)
          || typeof t.enabled !== "boolean") invalid("주제 ID와 선택 상태를 확인하세요.");
      ids.add(t.id);
      if (typeof t.name !== "string" || !t.name.trim()) invalid("주제 이름을 입력하세요.", t.id, "name");
      const name = t.name.trim().normalize("NFKC").replace(/\s+/g, " ").toLowerCase();
      if (names.has(name)) invalid("‘" + t.name + "’ 이름의 주제가 이미 있습니다.", t.id, "name", names.get(name));
      names.set(name, t.id);
      if (t.enabled && !t.methods?.length) invalid("‘" + t.name + "’의 검색 표현을 입력하세요.", t.id, "methods");
      checkList(t.methods, t.name + " 검색 표현");
      checkList(t.collections, t.name + " 하위 컬렉션");
      checkList(t.exclude, t.name + " 제외어");
      checkList(t.seeds, t.name + " 기준 논문");
      checkList(t.negative, t.name + " 제외 논문");
      if (t.negative.length && !t.seeds.length) invalid(t.name + "의 기준 논문을 입력하세요.", t.id, "seeds");
    }
    if (!enabled(cfg).length) invalid("관심 주제를 한 개 이상 선택하세요.");
    return cfg;
  }

  function scores(paper, cfg) {
    const title = padded(paper.title);
    const text = title + padded(paper.abstract);
    const result = {};
    if (!hits(text, cfg.domain).size || hits(text, cfg.exclude).size) return result;
    for (const t of enabled(cfg)) {
      const matched = hits(text, t.methods);
      if (!matched.size || hits(text, t.exclude).size) continue;
      result[t.id] = (hits(title, t.methods).size ? 3 : 0)
        + (hits(title, cfg.domain).size ? 2 : 0) + Math.min(3, matched.size);
    }
    return result;
  }

  function identifiers(row) {
    const ids = new Set();
    if (row.id && idPattern.test(row.id)) ids.add("arxiv:" + baseID(row.id));
    const fields = [row.archiveID, row.url, row.extra, row.doi];
    for (let value of fields) {
      if (!value) continue;
      try { value = decodeURIComponent(value); } catch (_) { /* Keep unescaped metadata. */ }
      for (const m of value.matchAll(/(?:arxiv\.org\/(?:abs|pdf|html)\/|arxiv\s*:\s*|10\.48550\/arxiv\.)(\d{4}\.\d{4,5}|[a-z-]+(?:\.[a-z-]+)?\/\d{7})(?:v\d+)?\b/gi)) {
        ids.add("arxiv:" + baseID(m[1]));
      }
      for (const m of value.matchAll(/(?:^|doi:\s*|doi\.org\/)(10\.\d{4,9}\/[^\s?#]+)/gmi)) {
        ids.add("doi:" + m[1].toLowerCase().replace(/[./]+$/, ""));
      }
    }
    if (idPattern.test(row.archiveID || "")) ids.add("arxiv:" + baseID(row.archiveID));
    return ids;
  }

  // Compare close titles only when at least one author surname is shared.
  function similar(a, b) {
    const max = Math.floor(Math.max(a.length, b.length) * 0.06);
    if (Math.abs(a.length - b.length) > max) return false;
    let prev = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      let best = i;
      for (let j = 1; j <= b.length; j++) {
        next[j] = Math.min(prev[j] + 1, next[j - 1] + 1, prev[j - 1] + (a[i-1] !== b[j-1]));
        best = Math.min(best, next[j]);
      }
      if (best > max) return false;
      prev = next;
    }
    return prev[b.length] <= max;
  }

  class Index {
    constructor(rows = []) {
      this.ids = new Set();
      this.titles = new Set();
      this.authors = new Map();
      for (const row of rows) this.add(row);
    }
    add(row) {
      for (const id of identifiers(row)) this.ids.add(id);
      const title = words(row.title);
      if (!title) return;
      this.titles.add(title);
      for (const author of row.authors || []) {
        const name = words(author).split(" ").pop();
        if (!name) continue;
        if (!this.authors.has(name)) this.authors.set(name, new Set());
        this.authors.get(name).add(title);
      }
    }
    duplicate(paper) {
      if ([...identifiers(paper)].some(id => this.ids.has(id))) return true;
      const title = words(paper.title);
      if (this.titles.has(title)) return true;
      if (title.length < 36) return false;
      for (const author of paper.authors) {
        for (const other of this.authors.get(words(author).split(" ").pop()) || []) {
          if (similar(title, other)) return true;
        }
      }
      return false;
    }
  }

  function holdings(cfg, rows, history) {
    const classified = {}, pending = {};
    const groups = new Map();
    for (const t of cfg.topics) {
      classified[t.id] = pending[t.id] = 0;
      for (const name of t.collections) {
        const path = cfg.root + "/" + name;
        if (!groups.has(path)) groups.set(path, []);
        groups.get(path).push(t);
      }
    }
    // Before v1.1.1, a single item could be assigned both IDs. Keep the saved
    // batches intact and only translate IDs when the merged topic is present.
    const currentID = id => (id === "vlm" || id === "vla") && Object.hasOwn(pending, "vlm_vla")
      && !Object.hasOwn(pending, id) ? "vlm_vla" : id;
    for (const row of rows) {
      if (row.deleted || !paperTypes.has(row.type)) continue;
      const previous = new Set((history[row.key] || []).map(currentID));
      if (row.paths.some(p => p.startsWith(cfg.root + "/"))) {
        const matches = new Set();
        for (const path of row.paths) {
          const group = groups.get(path);
          if (!group) continue;
          if (group.length === 1) matches.add(group[0].id);
          else {
            const text = padded(row.title) + padded(row.abstract);
            const found = group.filter(t => hits(text, t.methods).size);
            for (const t of found.length ? found : group.filter(t => previous.has(t.id))) matches.add(t.id);
          }
        }
        for (const id of matches) classified[id]++;
      } else if (row.paths.includes(cfg.inbox)) {
        for (const id of previous) if (Object.hasOwn(pending, id)) pending[id]++;
      }
    }
    return { classified, pending };
  }

  function select(cfg, papers, rows, counts, reserved = [], now = Date.now()) {
    const index = new Index(rows);
    for (const id of reserved) index.ids.add("arxiv:" + baseID(id));
    const stats = { found: papers.length, duplicates: 0, irrelevant: 0 };
    const candidates = [];
    const version = p => Number(p.id.match(/v(\d+)$/)?.[1] || 0);
    for (const paper of [...papers].sort((a, b) => version(b) - version(a))) {
      if (index.duplicate(paper)) { stats.duplicates++; continue; }
      const ranks = scores(paper, cfg);
      if (!Object.keys(ranks).length) { stats.irrelevant++; continue; }
      for (const id of Object.keys(ranks)) ranks[id] = PaperRanking.score(paper, ranks[id], now);
      candidates.push({ paper, ranks });
      index.add(paper);
    }
    const totals = {};
    for (const t of cfg.topics) totals[t.id] = counts.classified[t.id] + counts.pending[t.id];
    const choices = [];
    while (candidates.length && choices.length < cfg.limit) {
      const options = candidates.flatMap(c => Object.entries(c.ranks).map(([primary, score]) =>
        ({ ...c, primary, score })));
      options.sort((a, b) => totals[a.primary] - totals[b.primary] || b.score - a.score
        || PaperRanking.date(b.paper) - PaperRanking.date(a.paper) || a.paper.id.localeCompare(b.paper.id)
        || a.primary.localeCompare(b.primary));
      const { paper, ranks, primary, score } = options[0];
      const topics = Object.keys(ranks);
      for (const id of topics) totals[id]++;
      choices.push({ paper, primary, score, topics });
      candidates.splice(candidates.findIndex(c => c.paper === paper), 1);
    }
    return { choices, stats };
  }

  return { DAY, week, schedule, dateKey, showDate, validate, enabled, baseID, idPattern,
    scores, identifiers, Index, holdings, select };
})();
