/**
 * retrieval.js
 * Retrieval Service.
 */

class RetrievalService {

  selectDocs(query, allDocs) {
    if (!allDocs || allDocs.length === 0) {
      return { docs: [], mode: 'none' };
    }

    // Single document — always use it
    if (allDocs.length === 1) {
      debugLog('RETRIEVAL', 'Single doc mode: "' + allDocs[0].name + '"');
      return { docs: allDocs, mode: 'single' };
    }

    var ql = query.toLowerCase();

    // Cross-document phrases — only when user explicitly requests comparison across docs
    var crossPhrases = [
      'compare all','all documents','all uploaded','across all documents','across documents',
      'both documents','every document','comparison between','contrast between',
      'summarize all','summarise all','across all','between all',
    ];
    if (crossPhrases.some(function(p) { return ql.includes(p); })) {
      debugLog('RETRIEVAL', 'Cross-doc mode — using all ' + allDocs.length + ' docs');
      return { docs: allDocs, mode: 'cross' };
    }

    // Explicit document name match (full name or base name without extension)
    for (var i = 0; i < allDocs.length; i++) {
      var doc = allDocs[i];
      var baseName = doc.name.replace(/\.[^.]+$/, '').toLowerCase();
      var fullName = doc.name.toLowerCase();
      if (ql.includes(fullName) || ql.includes(baseName)) {
        debugLog('RETRIEVAL', 'Explicit doc match: "' + doc.name + '"');
        return { docs: [doc], mode: 'explicit' };
      }
    }

    // Keyword-based scoring against each document
    var meaningful = this._meaningfulWords(ql);

    if (!meaningful.length) {
      // No meaningful keywords and multiple docs — ambiguous
      debugWarn('RETRIEVAL', 'No meaningful keywords and multiple docs — ambiguous');
      return { docs: allDocs, mode: 'ambiguous' };
    }

    var scores = allDocs.map(function(d) {
      var score = 0;
      var textLower = (d.rawText || '').toLowerCase();
      var nameLower = d.name.replace(/\.[^.]+$/, '').toLowerCase();

      meaningful.forEach(function(w) {
        // Name match carries highest weight
        if (nameLower.includes(w)) score += 20;

        var re = new RegExp('\\b' + w + '\\b', 'g');
        var hits = (textLower.match(re) || []).length;
        score += Math.min(hits, 20);
      });

      // Bonus for header/title region (first 800 chars)
      var header = textLower.slice(0, 800);
      meaningful.forEach(function(w) { if (header.includes(w)) score += 6; });

      return { doc: d, score: score };
    });

    scores.sort(function(a, b) { return b.score - a.score; });

    debugLog('RETRIEVAL', 'Doc scores: ' + scores.map(function(s) { return '"' + s.doc.name + '"=' + s.score; }).join(', '));

    var top    = scores[0].score;
    var second = scores.length > 1 ? scores[1].score : 0;

    // All scores zero → cannot identify a document
    if (top === 0) {
      debugWarn('RETRIEVAL', 'All doc scores are 0 — ambiguous, cannot identify document');
      return { docs: allDocs, mode: 'ambiguous' };
    }

    // Clear winner: top score is significantly higher than second
    // Use a ratio of 1.8 (raised from 1.5) and require absolute gap of at least 5
    if (second === 0 || (top / (second + 1) >= Config.DOC_SCORE_RATIO && top - second >= 5)) {
      debugLog('RETRIEVAL', 'Clear winner: "' + scores[0].doc.name + '" (score=' + top + ' vs second=' + second + ')');
      return { docs: [scores[0].doc], mode: 'auto' };
    }

    // Close scores — ambiguous, ask the user
    debugWarn('RETRIEVAL', 'Ambiguous: top two scores too close (' + top + ' vs ' + second + ')');
    return {
      docs: scores.slice(0, 2).map(function(s) { return s.doc; }),
      mode: 'ambiguous',
    };
  }

  retrieveChunks(query, docs, topN) {
    topN = topN || Config.TOP_K_CHUNKS;
    var keywords = this._meaningfulWords(query.toLowerCase());

    var scored = [];
    docs.forEach(function(doc) {
      (doc.chunks || []).forEach(function(chunk, pos) {
        var cl  = chunk.text.toLowerCase();
        var sl  = (chunk.section || '').toLowerCase();
        var score = 0;

        keywords.forEach(function(kw) {
          var re = new RegExp('\\b' + kw + '\\b', 'g');
          score += (cl.match(re) || []).length;
          if (cl.includes(kw)) score += 1;
          if (sl.includes(kw)) score += 4;
        });

        var posBonus = pos < 5 ? 2 : 0;
        score += posBonus;

        if (score > 0 || pos < 3) {
          scored.push({ chunk: chunk, doc: doc, score: score });
        }
      });
    });

    scored.sort(function(a, b) { return b.score - a.score; });

    var seen = {};
    var result = [];
    for (var i = 0; i < scored.length; i++) {
      var item = scored[i];
      var key = item.doc.name + '_p' + item.chunk.page;
      seen[key] = (seen[key] || 0) + 1;
      if (seen[key] <= 2) result.push(item);
      if (result.length >= topN) break;
    }

    debugLog('RETRIEVAL', 'retrieveChunks: ' + result.length + ' chunks returned (topN=' + topN + ', keywords=[' + keywords.join(',') + '])');
    return result;
  }

  _meaningfulWords(text) {
    return (text.match(/\b[a-z]{3,}\b/g) || [])
      .filter(function(w) { return !Config.STOP_WORDS.has(w); });
  }
}

window.RetrievalService = RetrievalService;
