/* Save each registration plan before writing to Zotero. Only scheduled runs
 * use the week as their ID. Every manual run has a separate retry target. */
var PaperRunner = (() => {
  "use strict";
  const pending = slot => slot.status === "planned" || slot.status === "pdf";
  const incomplete = batch => batch.slots.some(pending);
  const shortError = error => String(error.message || error).replace(/\s+/g, " ").slice(0, 260);

  function validateState(state) {
    if (![1, 2].includes(state.version) || !state.runs || typeof state.runs !== "object" || Array.isArray(state.runs)) {
      throw new Error("등록 기록의 형식을 확인할 수 없습니다.");
    }
    for (const [key, batch] of Object.entries(state.runs)) {
      const manual = state.version === 2 && batch.kind === "manual";
      const validID = manual ? /^\d{4}-\d\d-\d\d:[1-9]\d*$/.test(key) && key.startsWith(batch.week + ":")
        : key === batch.week && /^\d{4}-\d\d-\d\d$/.test(key);
      if (!validID || !Array.isArray(batch.slots) || !Number.isFinite(batch.cutoff)
          || (state.version === 2 && (batch.id !== key || !["manual", "auto", "legacy"].includes(batch.kind)
            || !Number.isFinite(batch.createdAt)))) throw new Error("등록 기록을 읽을 수 없습니다.");
      for (const slot of batch.slots) {
        if (!PaperCore.idPattern.test(slot.paper.id) || !/^[2-9A-Z]{8}$/.test(slot.key)
            || !["planned", "pdf", "done", "skipped"].includes(slot.status)) {
          throw new Error("등록 항목의 형식이 올바르지 않습니다.");
        }
      }
    }
    // Old weekly records did not distinguish auto and manual. Retain their
    // weekly reservation to avoid a second unattended import on upgrade.
    if (state.version === 1) {
      for (const batch of Object.values(state.runs)) {
        Object.assign(batch, {id: batch.week, kind: "legacy", createdAt: batch.cutoff});
      }
      state.version = 2;
    }
    return state;
  }

  function manualID(runs, week) {
    let n = 1;
    while (Object.hasOwn(runs, week + ":" + n)) n++;
    return week + ":" + n;
  }

  function historyOf(runs) {
    const history = {}, reserved = [];
    for (const run of Object.values(runs)) {
      for (const slot of run.slots) {
        if (slot.status === "skipped") continue;
        history[slot.key] = slot.topics;
        // An interrupted write owns its ID until it is retried. Completed
        // records are only duplicates if the item still exists in Zotero.
        if (slot.status === "planned") reserved.push(slot.paper.id);
      }
    }
    return {history, reserved};
  }

  class Runner {
    constructor({library, client, save, notify, search = PaperDiscovery.search}) {
      Object.assign(this, {library, client, save, notify, search});
    }

    async execute({cfg, state, mode, now, target, selectedIDs}) {
      validateState(state);
      PaperCore.validate(cfg);
      if (!["preview", "apply", "retry", "auto"].includes(mode)) throw new Error("실행 모드 오류");
      const automatic = mode === "auto";
      const week = automatic && target ? target : PaperCore.week(now);
      if (automatic && (!cfg.enabled || !/^\d{4}-\d\d-\d\d$/.test(week))) {
        throw new Error("자동 실행 설정을 확인하세요.");
      }
      let batch = automatic ? state.runs[week] : null;
      if (mode === "retry") {
        if (!target || !Object.hasOwn(state.runs, target)) throw new Error("재시도할 등록 기록을 선택하세요.");
        batch = state.runs[target];
      }
      if (batch && !incomplete(batch)) return batch;

      const preview = mode === "apply" ? this.preview : null;
      if (selectedIDs !== undefined && !preview) throw new Error("미리보기를 다시 실행하세요.");
      let selected;
      if (preview) {
        if (preview.config !== JSON.stringify(cfg)) throw new Error("설정이 변경되었습니다. 다시 미리보세요.");
        const ids = selectedIDs === undefined ? preview.batch.slots.map(slot => slot.paper.id) : selectedIDs;
        if (!Array.isArray(ids) || !ids.length) throw new Error("등록할 논문을 선택하세요.");
        selected = preview.batch.slots.filter(slot => ids.includes(slot.paper.id));
        if (selected.length !== ids.length) throw new Error("미리보기에서 등록할 논문을 다시 선택하세요.");
      }

      this.notify("기존 논문과 주제별 보유량을 확인하고 있습니다.");
      this.client.check();
      let snapshot, reserved = [];
      if (!batch) {
        await this.library.checkInbox(cfg);
        const past = historyOf(state.runs);
        reserved = past.reserved;
        const results = preview ? null : await this.search(cfg, this.client, this.notify);
        this.client.check();
        snapshot = await this.library.snapshot(cfg);
        const counts = PaperCore.holdings(cfg, snapshot.rows, past.history);
        if (preview) {
          // Freeze the user's exact choices. Never backfill a duplicate with
          // another paper or discard metadata from the remaining preview.
          batch = {...preview.batch, counts, stats: {...preview.batch.stats},
            slots: selected.map(slot => ({...slot, paper: {...slot.paper}})),
            warnings: [...new Set([...snapshot.warnings, ...preview.batch.warnings])]};
        } else {
          const plan = PaperCore.select(cfg, results.papers, snapshot.rows, counts, reserved, now);
          batch = {
            week, cutoff: now, counts, stats: plan.stats,
            topicNames: Object.fromEntries(cfg.topics.map(t => [t.id, t.name])),
            warnings: [...snapshot.warnings, ...results.warnings],
            inbox: snapshot.inbox, destination: cfg.inbox, tag: cfg.tag, pdf: cfg.pdf,
            slots: plan.choices.map(choice => ({ ...choice, status: "preview" }))
          };
        }
        if (mode === "preview") {
          Object.assign(batch, {id: "preview", preview: true});
          this.preview = {batch, config: JSON.stringify(cfg)};
          return batch;
        }
        Object.assign(batch, {week, id: automatic ? week : manualID(state.runs, week),
          kind: automatic ? "auto" : "manual", createdAt: now, preview: false});
        for (const slot of batch.slots) {
          slot.status = "planned";
          slot.key = this.library.newKey();
        }
      } else {
        snapshot = await this.library.snapshot(cfg);
      }
      if (batch.inbox !== snapshot.inbox || batch.destination !== cfg.inbox) {
        throw new Error("처음 선택한 등록 컬렉션과 현재 설정이 다릅니다.");
      }
      this.client.check();
      batch.attempts = (batch.attempts || 0) + 1;
      batch.lastAttempt = now;
      const isNew = !Object.hasOwn(state.runs, batch.id);
      state.runs[batch.id] = batch;
      try {
        await this.save(state);
      } catch (error) {
        if (isNew) delete state.runs[batch.id];
        throw error;
      }
      if (preview) {
        preview.batch.slots = preview.batch.slots.filter(slot => !selected.includes(slot));
        if (!preview.batch.slots.length) this.preview = null;
      }
      const index = new PaperCore.Index(snapshot.rows);
      for (const id of reserved) index.ids.add("arxiv:" + PaperCore.baseID(id));
      for (const [i, slot] of batch.slots.entries()) {
        if (!pending(slot)) continue;
        this.client.check();
        this.notify((i + 1) + " / " + batch.slots.length + "  ·  " + slot.paper.title);
        slot.error = "";
        try {
          let item = await this.library.getItem(slot.key);
          if (!item && slot.status === "planned") {
            if (index.duplicate(slot.paper)) batch.stats.duplicates++;
            else {
              this.client.check();
              item = await this.library.create(slot, batch, this.client.check);
            }
          }
          if (!this.library.matches(item, slot.paper)) {
            slot.status = "skipped";
            slot.error = item ? "삭제되었거나 다른 논문입니다." : "중복되었거나 기존 항목이 없습니다.";
          } else {
            index.add(slot.paper);
            slot.status = batch.pdf ? "pdf" : "done";
            if (batch.pdf) {
              await this.save(state);
              await this.client.throttle();
              this.client.check();
              await this.library.attach(item, slot.paper);
              slot.status = "done";
            }
          }
        } catch (error) {
          slot.error = shortError(error);
        }
        // Completed slots only need identity and display data.
        if (!pending(slot)) {
          delete slot.paper.abstract;
          delete slot.paper.authors;
        }
        await this.save(state);
      }
      return batch;
    }
  }

  function due(cfg, state, since, now) {
    if (!cfg.enabled) return null;
    const {last} = PaperCore.schedule(cfg, now);
    if (last < since) return null;
    // A catch-up just before this week's scheduled time counts for the week
    // in which it actually runs. Never start two plans within one KST week.
    const current = PaperCore.week(now);
    const scheduled = PaperCore.week(last);
    const key = state.runs[current] ? current : scheduled;
    const batch = state.runs[key];
    if (!batch) return current;
    if (incomplete(batch) && batch.attempts < 3 && now - batch.lastAttempt >= 30 * 60000) return key;
    return null;
  }
  return {Runner, validateState, incomplete, due, shortError};
})();
