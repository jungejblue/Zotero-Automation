/* Native Zotero API adapter. Collection paths are relative to My Library. */
var PaperLibrary = (() => {
  "use strict";
  const personal = () => Zotero.Libraries.userLibraryID;

  function collectionIndex() {
    const all = Zotero.Collections.getByLibrary(personal(), true);
    const byID = new Map(all.map(c => [c.id, c]));
    const paths = new Map();
    for (const collection of all) {
      const parts = [];
      let current = collection;
      while (current) {
        parts.unshift(current.name);
        current = byID.get(current.parentID);
      }
      paths.set(collection.id, parts.join("/"));
    }
    return paths;
  }

  function row(item, paths) {
    return {
      key: item.key, type: Zotero.ItemTypes.getName(item.itemTypeID), deleted: !!item.deleted,
      title: item.getField("title"), abstract: item.getField("abstractNote"),
      archiveID: item.getField("archiveID"), doi: item.getField("DOI"),
      url: item.getField("url"), extra: item.getField("extra"),
      authors: item.getCreatorsJSON().filter(c => c.creatorType === "author")
        .map(c => c.lastName || c.name || ""),
      paths: item.getCollections().map(id => paths.get(id)).filter(Boolean)
    };
  }

  function checkInbox(cfg, paths = collectionIndex()) {
    const inboxes = [...paths].filter(([, path]) => path === cfg.inbox);
    if (inboxes.length !== 1) {
      throw new Error("내 라이브러리에 등록 경로 ‘" + cfg.inbox + "’가 하나만 있어야 합니다. 컬렉션과 설정을 확인하세요.");
    }
    return Zotero.Collections.get(inboxes[0][0]).key;
  }

  async function snapshot(cfg) {
    const library = Zotero.Libraries.userLibrary;
    await library.waitForDataLoad("item");
    const paths = collectionIndex();
    const inbox = checkInbox(cfg, paths);
    const warnings = [];
    for (const t of PaperCore.enabled(cfg)) {
      for (const name of t.collections) {
        const path = cfg.root + "/" + name;
        if ([...paths.values()].filter(p => p === path).length !== 1) warnings.push("집계 경로 확인 · " + path);
      }
    }
    const items = await Zotero.Items.getAll(personal(), true, true);
    const rows = [];
    for (const item of items) {
      if (!item.isRegularItem()) continue;
      rows.push(row(item, paths));
      if (rows.length % 500 === 0) await Zotero.Promise.delay(1);
    }
    return { rows, inbox, warnings: [...new Set(warnings)] };
  }

  async function getItem(key) {
    return Zotero.Items.getByLibraryAndKeyAsync(personal(), key);
  }

  function matches(item, paper) {
    if (!item || item.deleted || !item.isRegularItem()) return false;
    const ids = PaperCore.identifiers({ archiveID: item.getField("archiveID"), url: item.getField("url") });
    return ids.has("arxiv:" + PaperCore.baseID(paper.id));
  }

  async function create(slot, batch, check) {
    const collection = Zotero.Collections.getByLibraryAndKey(personal(), batch.inbox);
    if (!collection || collection.deleted || collectionIndex().get(collection.id) !== batch.destination) {
      throw new Error("등록 컬렉션이 이동되었거나 삭제되었습니다.");
    }
    const { paper, key } = slot;
    const item = new Zotero.Item();
    item.libraryID = personal();
    item.key = key;
    await item.loadPrimaryData();
    if (item.id) throw new Error("이미 사용 중인 항목 키입니다.");
    item.setType(Zotero.ItemTypes.getID("preprint"));
    const fields = {
      title: paper.title, repository: "arXiv", archiveID: "arXiv:" + PaperCore.baseID(paper.id),
      url: "https://arxiv.org/abs/" + paper.id, date: new Date(paper.published).toISOString().slice(0, 10),
      abstractNote: paper.abstract, DOI: paper.doi
    };
    for (const [field, value] of Object.entries(fields)) if (value) item.setField(field, value);
    item.setCreators(paper.authors.map(name => {
      if (!name.includes(" ") || /collaboration|consortium/i.test(name)) return { creatorType: "author", name };
      const parts = name.split(" ");
      return { creatorType: "author", lastName: parts.pop(), firstName: parts.join(" ") };
    }));
    item.addTag(batch.tag);
    item.setCollections([collection.id]);
    check();
    await item.saveTx();
    return getItem(key);
  }

  async function attach(item, paper) {
    if (!matches(item, paper)) throw new Error("원래 논문을 확인할 수 없습니다.");
    const children = await Zotero.Items.getAsync(item.getAttachments());
    if (children.some(a => !a.deleted && a.attachmentContentType === "application/pdf")) return;
    const attachment = await Zotero.Attachments.importFromURL({
      libraryID: personal(), parentItemID: item.id, url: "https://arxiv.org/pdf/" + paper.id,
      contentType: "application/pdf", title: "Full Text PDF",
      fileBaseName: "arXiv-" + paper.id.replace("/", "-")
    });
    if (!attachment || attachment.parentID !== item.id || attachment.attachmentContentType !== "application/pdf") {
      throw new Error("PDF 첨부를 확인할 수 없습니다.");
    }
  }

  return { checkInbox, snapshot, getItem, matches, create, attach, newKey: () => Zotero.Utilities.generateObjectKey() };
})();
