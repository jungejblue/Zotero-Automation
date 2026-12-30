/* Persist a fixed weekly plan before any library change. This makes PDF retries
 * and recovery after an interrupted save independent of future search results. */
var PaperRunner = (() => {
  "use strict";
  const pending = slot => slot.status === "planned" || slot.status === "pdf";
  const incomplete = batch => batch.slots.some(pending);
  const shortError = error => String(error.message || error).replace(/\s+/g, " ").slice(0, 260);

  function validateState(state) {
    if (state.version !== 1 || !state.runs || typeof state.runs !== "object" || Array.isArray(state.runs)) {
      throw new Error("주간 기록의 형식을 확인할 수 없습니다.");
    }
    for (const [key, batch] of Object.entries(state.runs)) {
      if (key !== batch.week || !/^\d{4}-\d\d-\d\d$/.test(key) || !Array.isArray(batch.slots)
          || !Number.isFinite(batch.cutoff)) throw new Error("주간 기록을 읽을 수 없습니다.");
      for (const slot of batch.slots) {
        if (!PaperCore.idPattern.test(slot.paper.id) || !/^[2-9A-Z]{8}$/.test(slot.key)
            || !["planned", "pdf", "done", "skipped"].includes(slot.status)) {
          throw new Error("주간 등록 항목의 형식이 올바르지 않습니다.");
        }
      }
    }
    return state;
  }

  class Runner {
    constructor({library, client, save, notify, search = PaperDiscovery.search}) {
      Object.assign(this, {library, client, save, notify, search});
    }

    async execute({cfg, state, mode, now, target}) {
      validateState(state);
      PaperCore.validate(cfg);
      if (!["preview", "apply", "retry", "auto"].includes(mode)) throw new Error("실행 모드 오류");
      const key = target || PaperCore.week(now);
      let batch = state.runs[key];
      if (!batch && mode === "retry") throw new Error("이 회차에는 다시 처리할 항목이 없습니다.");
      if (batch && (mode === "preview" || !incomplete(batch))) return batch;

      this.notify("기존 논문과 주제별 보유량을 확인하고 있습니다.");
      let snapshot;
      this.client.check();
      if (!batch) {
        await this.library.checkInbox(cfg);
        const history = {}, reserved = [];
        let latest = 0;
        for (const run of Object.values(state.runs)) {
          latest = Math.max(latest, run.cutoff);
          for (const slot of run.slots) {
            if (slot.status === "skipped") continue;
            history[slot.key] = slot.topics;
            reserved.push(slot.paper.id);
          }
        }
        const start = latest ? latest - cfg.overlap * PaperCore.DAY : now - cfg.lookback * PaperCore.DAY;
        let results = this.preview;
        if (!results || results.week !== key || now - results.time > 15 * 60000
            || results.config !== JSON.stringify(cfg) || mode !== "apply") {
          const data = await this.search(cfg, start, now, this.client, this.notify);
          results = { ...data, time: now, config: JSON.stringify(cfg), week: key };
        }
        this.client.check();
        snapshot = await this.library.snapshot(cfg);
        const counts = PaperCore.holdings(cfg, snapshot.rows, history);
        const plan = PaperCore.select(cfg, results.papers, snapshot.rows, counts, reserved);
        batch = {
          week: key, start, cutoff: results.time, counts, stats: plan.stats,
          topicNames: Object.fromEntries(cfg.topics.map(t => [t.id, t.name])),
          warnings: [...snapshot.warnings, ...results.warnings],
          inbox: snapshot.inbox, destination: cfg.inbox, tag: cfg.tag, pdf: cfg.pdf,
          slots: plan.choices.map(choice => ({ ...choice, status: "preview" })),
          preview: mode === "preview"
        };
        if (batch.preview) {
          this.preview = results;
          return batch;
        }
        this.preview = null;
        for (const slot of batch.slots) {
          slot.status = "planned";
          slot.key = this.library.newKey();
        }
        state.runs[key] = batch;
      } else {
        snapshot = await this.library.snapshot(cfg);
      }
      if (batch.inbox !== snapshot.inbox || batch.destination !== cfg.inbox) {
        throw new Error("처음 선택한 등록 컬렉션과 현재 설정이 다릅니다.");
      }
      this.client.check();
      batch.attempts = (batch.attempts || 0) + 1;
      batch.lastAttempt = now;
      await this.save(state);
      const index = new PaperCore.Index(snapshot.rows);
      for (const [i, slot] of batch.slots.entries()) {
        if (!pending(slot)) continue;
        this.client.check();
        this.notify((i + 1) + " / " + batch.slots.length + "  ·  " + slot.paper.title);
        slot.error = "";
        try {
          let item = await this.library.getItem(slot.key);
          if (!item && slot.status === "planned" && !index.duplicate(slot.paper)) {
            this.client.check();
            item = await this.library.create(slot, batch, this.client.check);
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
    const week = PaperCore.week(last);
    const batch = state.runs[week];
    if (!batch) return week;
    if (incomplete(batch) && batch.attempts < 3 && now - batch.lastAttempt >= 30 * 60000) return week;
    return null;
  }
  return {Runner, validateState, incomplete, due, shortError};
})();
