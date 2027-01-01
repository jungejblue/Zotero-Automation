/* Conference subset checked against ICORE 2026. See docs/development.md for
 * sources and coverage. A missing venue never disqualifies a preprint. */
var PaperRanking = (() => {
  "use strict";
  const venues = [
    ["CVPR", "A*", "conference on computer vision and pattern recognition"],
    ["ICCV", "A*", "international conference on computer vision"],
    ["ECCV", "A*", "european conference on computer vision"],
    ["ICRA", "A*", "international conference on robotics and automation"],
    ["ICLR", "A*", "international conference on learning representations"],
    ["ICML", "A*", "international conference on machine learning"],
    ["NeurIPS", "A*", "neural information processing systems", "NIPS"],
    ["AAAI", "A*", "aaai conference on artificial intelligence"],
    ["IJCAI", "A*", "international joint conference on artificial intelligence"],
    ["ACL", "A*", "annual meeting of the association for computational linguistics"],
    ["EMNLP", "A*", "empirical methods in natural language processing"],
    ["KDD", "A*", "knowledge discovery and data mining"],
    ["COLT", "A*", "conference on learning theory"],
    ["IROS", "A", "international conference on intelligent robots and systems"],
    ["WACV", "A", "winter conference on applications of computer vision", "workshop on applications of computer vision"],
    ["BMVC", "A", "british machine vision conference"],
    ["ACCV", "B", "asian conference on computer vision"],
    ["ICIP", "B", "international conference on image processing"],
    ["ICPR", "B", "international conference on pattern recognition"],
    ["IJCNN", "B", "international joint conference on neural networks"],
    ["IEEE-IV", "B", "intelligent vehicles symposium", "intelligent vehicles conference"]
  ];
  const clean = s => String(s || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const aliases = venues.map(([name, rank, ...others]) => ({
    name, rank, names: [name, ...others].map(clean)
  }));

  function excluded(label) {
    // WACV used to include "Workshop" in its official name.
    return /\b(workshops?|findings|preprints?|submitted|rejected|under review)\b/.test(
      clean(label).replace("workshop on applications of computer vision", ""));
  }

  function venue(text) {
    if (!text || excluded(text)) return null;
    const label = clean(text);
    const words = " " + label.replace(/([a-z])((?:19|20)\d{2})\b/g, "$1 $2") + " ";
    return aliases.find(v => v.names.some(a => words.includes(" " + a + " "))) || null;
  }

  function annotate(paper, record) {
    const publication = record?.publicationVenue;
    const label = publication?.name || record?.venue || "";
    // A reference to a conference in the abstract is not publication evidence.
    const reported = publication?.type === "journal" || excluded(label)
      ? [] : [label, record?.venue, ...(Array.isArray(publication?.alternate_names) ? publication.alternate_names : [])];
    const recognized = [...reported, paper.journalRef, paper.acceptedAt].map(venue).find(Boolean);
    paper.venue = recognized?.name || (/^(?:arxiv|corr)\b/i.test(label) ? "" : String(label).slice(0, 100));
    paper.venueRank = recognized?.rank || null;
    paper.citations = Number.isSafeInteger(record?.citationCount) && record.citationCount >= 0
      ? record.citationCount : null;
    const issued = Date.parse(record?.publicationDate);
    if (Number.isFinite(issued)) paper.issued = issued;
    const doi = record?.externalIds?.DOI;
    if (!paper.doi && typeof doi === "string" && /^10\.\d{4,9}\/[^\s]+$/i.test(doi)) paper.doi = doi;
    delete paper.journalRef;
    delete paper.acceptedAt;
  }

  async function enrich(papers, client, notify) {
    const records = new Map();
    const warnings = [];
    // Send only arXiv IDs returned by the public search. Missing and shuffled
    // results must not attach another paper's citation count to a candidate.
    for (let offset = 0; offset < papers.length; offset += 500) {
      const ids = papers.slice(offset, offset + 500).map(p => PaperCore.baseID(p.id));
      notify("인용 수와 학회 정보 확인 중 · " + (offset + ids.length) + " / " + papers.length);
      try {
        const rows = await client.metadata(ids);
        if (!Array.isArray(rows)) throw new Error("응답 형식 오류");
        for (const row of rows) {
          const id = row?.externalIds?.ArXiv || row?.externalIds?.arXiv;
          if (typeof id === "string" && PaperCore.idPattern.test(id)) records.set(PaperCore.baseID(id), row);
        }
      } catch (error) {
        client.check();
        const status = error.xmlhttp?.status || error.status;
        warnings.push("Semantic Scholar 조회 실패" + (status ? " (HTTP " + status + ")" : "")
          + " · 확인할 수 없는 인용 수와 학회 등급은 가산점 없이 계산했습니다.");
        break;
      }
    }
    for (const paper of papers) annotate(paper, records.get(PaperCore.baseID(paper.id)));
    return warnings;
  }

  const date = paper => Number.isFinite(paper.issued) ? paper.issued : paper.published;

  function score(paper, relevance, now) {
    const years = Math.max(0, now - date(paper)) / (365.25 * PaperCore.DAY);
    const freshness = 20 * Math.pow(0.5, years / 3);
    const citations = 20 * Math.min(1, Math.log1p(paper.citations || 0) / Math.log1p(1000));
    const conference = {"A*": 15, A: 10, B: 5}[paper.venueRank] || 0;
    return Math.round((45 * relevance / 8 + freshness + citations + conference) * 100) / 100;
  }

  return {enrich, annotate, date, score};
})();
