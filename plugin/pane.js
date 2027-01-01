/* Bind a preferences window to the shared session. Never inject paper markup. */
var PaperPane = (() => {
  "use strict";
  const weekdays = ["일", "월", "화", "수", "목", "금", "토"];
  const legacyNames = {vlm: "VLM", vla: "VLA", localization: "Localization"};
  const status = {planned: "등록 대기", pdf: "PDF 미완료", done: "등록 완료", skipped: "건너뜀"};
  // Reopening the preferences pane should not reselect unchecked papers.
  const previewSelections = new WeakMap();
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
    const numbers = ["day", "limit", "pages"];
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
    function readSettings() {
      readTopic();
      for (const key of checked) draft[key] = el(key).checked;
      for (const key of numbers) draft[key] = el(key).value === "" ? NaN : Number(el(key).value);
      for (const key of strings) draft[key] = el(key).value.trim();
      for (const key of lists) draft[key] = split(el(key).value);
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

    function batchLabel(batch) {
      if (batch.preview) return "최근 미리보기";
      const label = batch.kind === "manual" ? "수동 " + batch.id.split(":")[1] + "회차"
        : batch.kind === "auto" ? "자동" : "이전 기록";
      return PaperCore.showDate(batch.createdAt) + " · " + label
        + (PaperRunner.incomplete(batch) ? " · 미완료" : "");
    }

    let chosen = new Set(), locked = false, lockReason = "";
    function updateSelection() {
      const preview = last?.preview && selected === last.id;
      const total = preview ? last.slots.length : 0;
      const count = chosen.size;
      el("selection").hidden = !preview;
      el("all").checked = count > 0 && count === total;
      el("all").indeterminate = count > 0 && count < total;
      el("all").disabled = locked || !total;
      el("selected").textContent = count + " / " + total + "편 선택";
      el("apply").disabled = locked || (!!last?.preview && (!preview || !count));
      let hint = "새 논문을 검색해 등록합니다.";
      if (last?.preview) hint = "미리보기로 돌아가 논문을 선택하세요.";
      if (preview) hint = count ? "선택한 " + count + "편만 등록"
        : total ? "개별 등록하거나 논문을 선택하세요." : "다시 검색하려면 미리보기를 누르세요.";
      el("action-hint").textContent = lockReason || hint;
    }

    function showBatch(batch, cfg, defaults) {
      el("result").hidden = !batch;
      if (!batch) return;
      el("result-title").textContent = batch.preview ? "미리보기" : "등록 기록";
      // Version 1.0 runs only stored IDs for the original built-in topics.
      const name = id => batch.topicNames?.[id] || legacyNames[id] || defaults.topics.find(t => t.id === id)?.name
        || cfg.topics.find(t => t.id === id)?.name || id;
      const stats = batch.stats;
      el("counts").textContent = "후보 " + stats.found + "편  ·  중복 " + stats.duplicates
        + "편  ·  조건 미충족 " + stats.irrelevant + "편  ·  "
        + (batch.preview ? "목록 " : "등록 요청 ") + batch.slots.length + "편";
      el("records").replaceChildren();
      for (const slot of batch.slots) {
        const box = create("div");
        box.className = "wp-paper";
        const info = create("div");
        info.className = "wp-paper-info";
        if (batch.preview) {
          const id = slot.paper.id;
          const checkbox = create("input");
          checkbox.type = "checkbox";
          checkbox.value = id;
          checkbox.checked = chosen.has(id);
          checkbox.disabled = locked;
          checkbox.setAttribute("aria-label", slot.paper.title + " 선택");
          checkbox.addEventListener("change", () => {
            if (checkbox.checked) chosen.add(id);
            else chosen.delete(id);
            updateSelection();
          });
          const single = create("button", "개별 등록");
          single.type = "button";
          single.disabled = locked;
          single.title = lockReason || "체크 상태와 관계없이 이 논문만 등록합니다.";
          single.setAttribute("aria-label", slot.paper.title + " 개별 등록");
          single.addEventListener("click", () => session.run("apply", {selectedIDs: [id]}));
          box.append(checkbox, info, single);
        } else {
          box.append(info);
        }
        const title = create("button", slot.paper.title);
        title.type = "button";
        title.addEventListener("click", () => {
          if (PaperCore.idPattern.test(slot.paper.id)) Zotero.launchURL("https://arxiv.org/abs/" + slot.paper.id);
        });
        const detail = create("div", name(slot.primary) + (batch.preview ? "" : "  ·  " + status[slot.status]));
        detail.className = "wp-muted";
        info.append(title, detail);
        const paper = slot.paper;
        if (Object.hasOwn(paper, "citations")) {
          const year = new Date(PaperRanking.date(paper)).getUTCFullYear();
          const citations = paper.citations == null ? "인용 수 미확인" : "인용 " + paper.citations.toLocaleString("ko-KR") + "회";
          const venue = paper.venueRank ? paper.venue + " (" + paper.venueRank + ")" : paper.venue || "발표처 미확인";
          const metrics = create("div", [year, citations, venue].join("  ·  "));
          metrics.className = "wp-muted";
          metrics.title = (paper.issued ? "Semantic Scholar 발행일" : "arXiv 최초 제출일")
            + " 기준 · 선정 점수 " + slot.score + " / 100 · 학회 등급 ICORE 2026";
          info.append(metrics);
        }
        if (slot.error) {
          const warning = create("div", slot.error);
          warning.className = "wp-error";
          info.append(warning);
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
      locked = busy || dirty;
      lockReason = busy ? "진행 중인 작업이 끝나면 등록할 수 있습니다."
        : dirty ? "아래에서 설정을 저장하거나 변경을 취소하세요." : "";
      if (last !== report) {
        selected = report?.id || "";
        last = report;
        chosen = new Set();
        if (report?.preview) {
          chosen = previewSelections.get(report) || new Set(report.slots.map(s => s.paper.id));
          previewSelections.set(report, chosen);
        }
      }
      if (report?.preview) {
        // Keep the checkboxes for papers left after a partial registration.
        const remaining = new Set(report.slots.map(s => s.paper.id));
        for (const id of chosen) if (!remaining.has(id)) chosen.delete(id);
      }
      const batch = options.find(b => b.id === selected) || report;
      let {next} = PaperCore.schedule(cfg, Date.now());
      const nextWeek = PaperCore.week(next);
      if (batches.some(b => b.id === nextWeek)) next += 7 * PaperCore.DAY;
      el("next").textContent = cfg.enabled
        ? "다음 수집  " + PaperCore.showDate(next)
        : "자동 실행 꺼짐";
      el("destination").textContent = "매주 " + weekdays[cfg.day] + "요일 " + cfg.time
        + "  ·  회당 최대 " + cfg.limit + "편  ·  " + cfg.inbox;
      el("status").textContent = error || message;
      el("status").classList.toggle("wp-error", !!error);
      el("week").replaceChildren();
      for (const b of options) option(el("week"), b.id, batchLabel(b));
      el("week").value = batch?.id || "";
      showBatch(batch, cfg, defaults);
      updateSelection();
      el("retry").hidden = !batch || batch.preview || !PaperRunner.incomplete(batch);
      for (const id of ["preview", "retry"]) el(id).disabled = locked;
      el("close-preview").disabled = busy;
      el("save").disabled = busy || !dirty;
      el("discard").hidden = !dirty;
      el("reset").disabled = busy;
      el("reset-topics").disabled = busy;
      el("week").disabled = busy;
    }

    function updateDirty() {
      // An input event also fires when a user restores the last saved value.
      // Compare the same normalized settings that the Save button would use.
      readSettings();
      const changed = JSON.stringify(draft) !== JSON.stringify(session.snapshot().cfg);
      activeCount();
      el("feedback").classList.remove("wp-error");
      el("feedback").textContent = changed ? "변경 사항을 저장하세요." : "";
      if (dirty === changed) return;
      dirty = changed;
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
      updateDirty();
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
      updateDirty();
      el("add-topic").focus();
    });
    el("week").addEventListener("change", () => { selected = el("week").value; refresh(); });
    el("all").addEventListener("change", () => {
      chosen.clear();
      for (const box of el("records").querySelectorAll("input")) {
        box.checked = el("all").checked;
        if (box.checked) chosen.add(box.value);
      }
      updateSelection();
    });
    el("close-preview").addEventListener("click", () => session.closePreview());
    for (const type of ["input", "change"]) {
      root.addEventListener(type, event => {
        if (el("result").contains(event.target) || !event.target.matches?.("input, textarea, select")) return;
        if (editing && event.target === el("name")) {
          editing.name = el("name").value.trim();
          updateRow(editing);
        }
        confirmDelete(false);
        updateDirty();
      });
    }
    el("save").addEventListener("click", () => {
      try {
        readSettings();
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
      updateDirty();
      if (dirty) el("feedback").textContent = "저장하면 기존 주제 목록과 주제별 설정이 교체됩니다.";
    });
    el("reset").addEventListener("click", () => { fill(session.snapshot().defaults); updateDirty(); });
    el("preview").addEventListener("click", () => session.run("preview"));
    el("apply").addEventListener("click", () => {
      if (last?.preview) session.run("apply", {selectedIDs: [...chosen]});
      else session.run("apply");
    });
    el("retry").addEventListener("click", () => session.run("retry", {target: selected}));
    fill(session.snapshot().cfg);
    const unsubscribe = session.subscribe(refresh);
    root.addEventListener("unload", unsubscribe, {once: true});
    doc.defaultView.addEventListener("unload", unsubscribe, {once: true});
    refresh();
  }
  return {mount};
})();
