/* Only public metadata is requested. Library records never enter search URLs. */
var PaperDiscovery = (() => {
  "use strict";
  const atom = "http://www.w3.org/2005/Atom";
  const api = "https://export.arxiv.org/api/query?";
  const stamp = ms => new Date(ms).toISOString().replace(/\D/g, "").slice(0, 12);
  const phrases = list => "(" + list.flatMap(s => ['ti:"' + s + '"', 'abs:"' + s + '"']).join(" OR ") + ")";
  function query(cfg, topic, start, end) {
    return [
      "(" + cfg.categories.map(c => "cat:" + c).join(" OR ") + ")",
      phrases(cfg.domain), phrases(topic.methods),
      "submittedDate:[" + stamp(start) + " TO " + stamp(end) + "]"
    ].join(" AND ");
  }

  function parse(xml) {
    if (!xml || xml.length > 16000000 || /<!DOCTYPE/i.test(xml)) throw new Error("arXiv 응답 형식 오류");
    const doc = new DOMParser().parseFromString(xml, "application/xml");
    if (doc.documentElement.localName !== "feed" || doc.documentElement.namespaceURI !== atom) {
      throw new Error("arXiv에서 Atom 피드를 받지 못했습니다.");
    }
    const read = (node, name, ns = atom) =>
      node.getElementsByTagNameNS(ns, name)[0]?.textContent.trim().replace(/\s+/g, " ") || "";
    const papers = Array.from(doc.getElementsByTagNameNS(atom, "entry"), node => {
      const id = read(node, "id").replace(/^https?:\/\/(?:www\.)?arxiv\.org\/abs\//i, "");
      if (!PaperCore.idPattern.test(id)) throw new Error("arXiv 검색식 또는 논문 ID 오류");
      const title = read(node, "title");
      const authors = Array.from(node.getElementsByTagNameNS(atom, "author"), el => read(el, "name")).filter(Boolean);
      const published = Date.parse(read(node, "published"));
      if (!title || !authors.length || !Number.isFinite(published)) throw new Error("arXiv 서지 정보가 불완전합니다.");
      return { id, title, authors, published, abstract: read(node, "summary"),
        doi: read(node, "doi", "http://arxiv.org/schemas/atom") };
    });
    const total = Number(read(doc, "totalResults", "*") || papers.length);
    if (!Number.isInteger(total) || total < 0) throw new Error("arXiv 검색 건수 오류");
    return { papers, total };
  }

  async function search(cfg, start, end, client, notify) {
    const topics = PaperCore.enabled(cfg);
    const results = new Map();
    const warnings = [];
    function collect(rows) {
      for (const paper of rows) {
        if (paper.published < start || paper.published > end) continue;
        const id = PaperCore.baseID(paper.id);
        const version = p => Number(p?.id.match(/v(\d+)$/)?.[1] || 0);
        if (!results.has(id) || version(results.get(id)) < version(paper)) results.set(id, paper);
      }
    }
    for (const [i, topic] of topics.entries()) {
      let offset = 0;
      for (let page = 1; page <= cfg.pages; page++) {
        notify((i + 1) + " / " + topics.length + "  ·  " + topic.name + " 검색 중");
        const params = new URLSearchParams({ search_query: query(cfg, topic, start, end),
          sortBy: "submittedDate", sortOrder: "descending", start: offset, max_results: 100 });
        const { papers, total } = parse(await client.get(api + params));
        if (!papers.length && total > offset) throw new Error("arXiv에서 일부 결과를 받지 못했습니다.");
        collect(papers);
        offset += papers.length;
        if (offset >= total) break;
        if (page === cfg.pages) warnings.push(topic.name + " 조회 상한 도달 (" + offset + "/" + total + ")");
      }
      if (!topic.seeds.length) continue;
      try {
        const suggestions = await client.recommend(topic.seeds, topic.negative);
        const ids = [...new Set(suggestions.map(p => p.externalIds?.ArXiv)
          .filter(id => id && PaperCore.idPattern.test(id) && !results.has(PaperCore.baseID(id))))];
        if (ids.length) {
          const url = api + new URLSearchParams({ id_list: ids.join(","), max_results: ids.length });
          collect(parse(await client.get(url)).papers);
        }
      } catch (error) {
        client.check();
        warnings.push(topic.name + " 추천 검색 생략 · " + error.message);
      }
    }
    return { papers: [...results.values()], warnings };
  }
  return { parse, query, search };
})();
