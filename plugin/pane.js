/* Bind a preferences window to the shared session. Never inject paper markup. */
var PaperPane = (() => {
  "use strict";
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  const status = {preview: "등록 예정", planned: "등록 대기", pdf: "PDF 미완료", done: "등록 완료", skipped: "건너뜀"};
  const split = input => [...new Set(input.split(/[,\n]/).map(x => x.trim()).filter(Boolean))];

  function mount(root, session) {
    if (root.dataset.ready) return;
    root.dataset.ready = "true";
    const doc = root.ownerDocument;
    const el = id => root.querySelector("#wp-" + id);
    function create(type, text) {
      const node = doc.createElementNS("http://www.w3.org/1999/xhtml", type);
      if (text !== undefined) node.textContent = text;
      return node;
    }
    function option(select, value, label) {
      const node = create("option", label);
      node.value = value;
      select.append(node);
    }
    const checked = ["enabled", "pdf"];
    const numbers = ["day", "limit", "lookback", "overlap", "pages"];
    const strings = ["inbox", "time", "tag", "root"];
    const lists = ["domain", "categories", "exclude"];
    const fields = {collections: "collections", methods: "methods", "exclude-topic": "exclude", seeds: "seeds", negative: "negative"};
    let draft, topicIndex, dirty = false, selected = "", last;
    weekdays.forEach((day, index) => option(el("day"), index, day + "요일"));

    function displayTopic(index) {
      topicIndex = Number(index);
      for (const [field, prop] of Object.entries(fields)) {
        el(field).value = draft.topics[topicIndex][prop].join(", ");
      }
    }
    function readTopic() {
      for (const [field, prop] of Object.entries(fields)) {
        draft.topics[topicIndex][prop] = split(el(field).value);
      }
    }
    function activeCount() {
      el("active").textContent = el("topics").querySelectorAll("input:checked").length + "개 선택";
    }
    function fill(cfg) {
      draft = JSON.parse(JSON.stringify(cfg));
      for (const key of checked) el(key).checked = cfg[key];
      for (const key of [...strings, ...numbers]) el(key).value = cfg[key];
      for (const key of lists) el(key).value = cfg[key].join(", ");
      el("topics").replaceChildren();
      el("topic").replaceChildren();
      cfg.topics.forEach((t, i) => {
        const label = create("label");
        const checkbox = create("input");
        checkbox.type = "checkbox";
        checkbox.checked = t.enabled;
        label.append(checkbox, doc.createTextNode(t.name));
        el("topics").append(label);
        option(el("topic"), i, t.name);
      });
      displayTopic(0);
      activeCount();
    }

    function showBatch(batch, cfg) {
      el("result").hidden = !batch;
      if (!batch) return;
      const name = id => cfg.topics.find(t => t.id === id)?.name || id;
      const stats = batch.stats;
      el("counts").textContent = "후보 " + stats.found + "편  ·  중복 " + stats.duplicates
        + "편  ·  조건 미충족 " + stats.irrelevant + "편  ·  선정 " + batch.slots.length + "편";
      el("records").replaceChildren();
      for (const slot of batch.slots) {
        const box = create("div");
        box.className = "wp-paper";
        const title = create("button", slot.paper.title);
        title.type = "button";
        title.addEventListener("click", () => {
          if (PaperCore.idPattern.test(slot.paper.id)) Zotero.launchURL("https://arxiv.org/abs/" + slot.paper.id);
        });
        const detail = create("div", name(slot.primary) + "  ·  " + status[slot.status]);
        detail.className = "wp-muted";
        box.append(title, detail);
        if (slot.error) {
          const warning = create("div", slot.error);
          warning.className = "wp-error";
          box.append(warning);
        }
        el("records").append(box);
      }
      el("warnings").textContent = batch.warnings.join(" / ");
      el("breakdown").replaceChildren();
      for (const id of Object.keys(batch.counts.classified)) {
        const row = create("tr");
        const n = batch.slots.filter(s => s.topics.includes(id)).length;
        for (const value of [name(id), batch.counts.classified[id], batch.counts.pending[id], n]) {
          row.append(create("td", value));
        }
        el("breakdown").append(row);
      }
    }

    function refresh() {
      const {cfg, busy, message, error, report, batches} = session.snapshot();
      const options = report?.preview ? [report, ...batches] : batches;
      if (last !== report) {
        selected = report?.week || "";
        last = report;
      }
      const batch = options.find(b => b.week === selected) || report;
      el("next").textContent = cfg.enabled
        ? "다음 수집  " + PaperCore.showDate(PaperCore.schedule(cfg, Date.now()).next)
        : "자동 실행 꺼짐";
      el("destination").textContent = "매주 " + weekdays[cfg.day] + "요일 " + cfg.time
        + "  ·  최대 " + cfg.limit + "편  ·  " + cfg.inbox;
      el("status").textContent = error || message;
      el("status").classList.toggle("wp-error", !!error);
      el("week").replaceChildren();
      for (const b of options) option(el("week"), b.week, b.week + (b.preview ? " · 미리보기" : " 주"));
      el("week").value = batch?.week || "";
      showBatch(batch, cfg);
      const waiting = batches.filter(b => PaperRunner.incomplete(b));
      const retry = waiting.find(b => b.week === selected) || waiting[0];
      el("retry").hidden = !retry;
      el("retry").textContent = retry ? retry.week + " 재시도" : "";
      el("retry").dataset.week = retry?.week || "";
      const current = batches.find(b => b.week === PaperCore.week(Date.now()));
      for (const id of ["preview", "apply", "retry"]) el(id).disabled = busy || dirty;
      el("apply").disabled ||= !!current;
      el("preview").textContent = current ? "이번 주 결과" : "미리보기";
      el("save").disabled = busy || !dirty;
      el("reset").disabled = busy;
      el("week").disabled = busy;
    }

    function markDirty() {
      activeCount();
      if (dirty) return;
      dirty = true;
      el("feedback").textContent = "변경 사항을 저장하세요.";
      refresh();
    }
    el("topic").addEventListener("change", () => { readTopic(); displayTopic(el("topic").value); });
    el("week").addEventListener("change", () => { selected = el("week").value; refresh(); });
    for (const type of ["input", "change"]) {
      root.addEventListener(type, event => {
        if (event.target !== el("topic") && event.target !== el("week")) markDirty();
      });
    }
    el("save").addEventListener("click", () => {
      try {
        readTopic();
        for (const key of checked) draft[key] = el(key).checked;
        for (const key of numbers) draft[key] = el(key).value === "" ? NaN : Number(el(key).value);
        for (const key of strings) draft[key] = el(key).value.trim();
        for (const key of lists) draft[key] = split(el(key).value);
        el("topics").querySelectorAll("input").forEach((box, i) => { draft.topics[i].enabled = box.checked; });
        session.configure(JSON.parse(JSON.stringify(draft)));
        dirty = false;
        el("feedback").textContent = "저장됨";
        refresh();
      } catch (e) { el("feedback").textContent = e.message; }
    });
    el("reset").addEventListener("click", () => { fill(session.snapshot().defaults); markDirty(); });
    el("preview").addEventListener("click", () => session.run("preview"));
    el("apply").addEventListener("click", () => session.run("apply"));
    el("retry").addEventListener("click", () => session.run("retry", el("retry").dataset.week));
    fill(session.snapshot().cfg);
    const unsubscribe = session.subscribe(refresh);
    root.addEventListener("unload", unsubscribe, {once: true});
    doc.defaultView.addEventListener("unload", unsubscribe, {once: true});
    refresh();
  }
  return {mount};
})();
