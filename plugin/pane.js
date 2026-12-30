/* Bind a preferences window to the shared session. Never inject paper markup. */
var PaperPane = (() => {
  "use strict";
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  const legacyNames = {vlm: "VLM", vla: "VLA", localization: "Localization"};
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
    const topicRows = new Map();
    let draft, editing, dirty = false, selected = "", last;
    weekdays.forEach((day, index) => option(el("day"), index, day + "요일"));

    function readTopic() {
      if (!editing) return;
      editing.name = el("name").value.trim();
      for (const [field, prop] of Object.entries(fields)) {
        editing[prop] = split(el(field).value);
      }
    }
    function activeCount() {
      el("active").textContent = PaperCore.enabled(draft).length + "개 선택";
    }
    function updateRow(topic) {
      const row = topicRows.get(topic);
      const text = topic.name || "새 주제";
      row.querySelector("span").textContent = text;
      const button = row.querySelector("button");
      button.textContent = topic === editing ? "접기" : "편집";
      button.setAttribute("aria-expanded", String(topic === editing));
      button.setAttribute("aria-label", text + " " + button.textContent);
    }
    function renderTopics() {
      editing = null;
      el("editor").hidden = true;
      topicRows.clear();
      el("topics").replaceChildren();
      for (const t of draft.topics) {
        const row = create("div");
        row.className = "wp-topic";
        const label = create("label");
        const checkbox = create("input");
        checkbox.type = "checkbox";
        checkbox.checked = t.enabled;
        checkbox.addEventListener("change", () => { t.enabled = checkbox.checked; });
        label.append(checkbox, create("span"));
        const button = create("button");
        button.type = "button";
        button.setAttribute("aria-controls", "wp-editor");
        button.addEventListener("click", () => {
          readTopic();
          displayTopic(t === editing ? null : t);
        });
        row.append(label, button);
        el("topics").append(row);
        topicRows.set(t, row);
        updateRow(t);
      }
      activeCount();
    }
    function confirmDelete(show) {
      el("confirm").hidden = !show;
      el("delete-topic").hidden = show;
    }
    function displayTopic(topic, focusField = "name") {
      const previous = editing;
      editing = topic;
      if (previous) updateRow(previous);
      el("editor").hidden = !topic;
      confirmDelete(false);
      if (!topic) return;
      updateRow(topic);
      el("name").value = topic.name;
      for (const [field, prop] of Object.entries(fields)) {
        el(field).value = topic[prop].join(", ");
      }
      el("editor-title").textContent = topic.name ? "주제 편집" : "새 주제";
      el("delete-topic").disabled = draft.topics.length === 1;
      el("delete-topic").title = draft.topics.length === 1 ? "주제가 한 개 이상 필요합니다." : "";
      if (focusField === "seeds") el("seeds").closest("details").open = true;
      el("editor").scrollIntoView({block: "nearest"});
      el(focusField).focus();
    }
    function fill(cfg) {
      draft = JSON.parse(JSON.stringify(cfg));
      for (const key of checked) el(key).checked = cfg[key];
      for (const key of [...strings, ...numbers]) el(key).value = cfg[key];
      for (const key of lists) el(key).value = cfg[key].join(", ");
      renderTopics();
    }

    function showBatch(batch, cfg, defaults) {
      el("result").hidden = !batch;
      if (!batch) return;
      // Version 1.0 runs only stored IDs for the original built-in topics.
      const name = id => batch.topicNames?.[id] || legacyNames[id] || defaults.topics.find(t => t.id === id)?.name
        || cfg.topics.find(t => t.id === id)?.name || id;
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
      const {cfg, defaults, busy, message, error, report, batches} = session.snapshot();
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
      showBatch(batch, cfg, defaults);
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
      el("discard").hidden = !dirty;
      el("reset").disabled = busy;
      el("reset-topics").disabled = busy;
      el("week").disabled = busy;
    }

    function markDirty() {
      activeCount();
      el("feedback").classList.remove("wp-error");
      el("feedback").textContent = "변경 사항을 저장하세요.";
      if (dirty) return;
      dirty = true;
      refresh();
    }
    el("add-topic").addEventListener("click", () => {
      readTopic();
      // IDs link inbox items to their original topics, even after a rename.
      const topic = {
        id: "topic_" + doc.defaultView.crypto.randomUUID().replaceAll("-", ""),
        name: "", enabled: true, collections: [], methods: [], exclude: [], seeds: [], negative: []
      };
      draft.topics.push(topic);
      renderTopics();
      displayTopic(topic);
      markDirty();
    });
    el("delete-topic").addEventListener("click", () => {
      el("confirm-text").textContent = "‘" + (el("name").value.trim() || "새 주제")
        + "’ 주제를 삭제할까요? 기존 논문과 컬렉션, 주간 기록은 유지됩니다.";
      confirmDelete(true);
      el("cancel-delete").focus();
    });
    el("cancel-delete").addEventListener("click", () => {
      confirmDelete(false);
      el("delete-topic").focus();
    });
    el("confirm-delete").addEventListener("click", () => {
      if (!editing || el("confirm").hidden || draft.topics.length <= 1) return;
      draft.topics = draft.topics.filter(t => t !== editing);
      renderTopics();
      markDirty();
      el("add-topic").focus();
    });
    el("week").addEventListener("change", () => { selected = el("week").value; refresh(); });
    for (const type of ["input", "change"]) {
      root.addEventListener(type, event => {
        if (event.target === el("week")) return;
        if (editing && event.target === el("name")) {
          editing.name = el("name").value.trim();
          updateRow(editing);
        }
        confirmDelete(false);
        markDirty();
      });
    }
    el("save").addEventListener("click", () => {
      try {
        readTopic();
        for (const key of checked) draft[key] = el(key).checked;
        for (const key of numbers) draft[key] = el(key).value === "" ? NaN : Number(el(key).value);
        for (const key of strings) draft[key] = el(key).value.trim();
        for (const key of lists) draft[key] = split(el(key).value);
        session.configure(JSON.parse(JSON.stringify(draft)));
        dirty = false;
        displayTopic(null);
        el("feedback").textContent = "저장됨";
        refresh();
      } catch (e) {
        const topic = editing && editing.id === e.conflictID ? editing : draft.topics.find(t => t.id === e.topicID);
        if (topic) displayTopic(topic, e.field);
        el("feedback").classList.add("wp-error");
        el("feedback").textContent = e.message;
      }
    });
    el("discard").addEventListener("click", () => {
      fill(session.snapshot().cfg);
      dirty = false;
      el("feedback").classList.remove("wp-error");
      el("feedback").textContent = "변경 사항을 취소했습니다.";
      refresh();
    });
    el("reset-topics").addEventListener("click", () => {
      draft.topics = JSON.parse(JSON.stringify(session.snapshot().defaults.topics));
      renderTopics();
      markDirty();
      el("feedback").textContent = "저장하면 기존 주제 목록과 주제별 설정이 교체됩니다.";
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
