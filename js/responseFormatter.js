/**
 * responseFormatter.js
 * Dynamic Response Formatter.
 *
 * Two paths:
 *   LLM path    → formatLLMResponse()  — formats LLM-generated markdown as HTML
 *   Built-in    → generateBuiltIn()    — no LLM; uses pattern-based reasoning
 *                                        to generate natural, structured answers
 *
 * Built-in design principle:
 *   Never copy or dump raw chunk text.
 *   Extract key facts, compose natural sentences, show evidence separately.
 */

class ResponseFormatter {
  constructor() {
    this._sa = new SourceAttribution();
  }

  // ─── LLM PATH ────────────────────────────────────────────────────────────────
  // Renders only the AI-generated answer.
  // Never displays raw retrieved chunks, document paragraphs, or internal RAG context.
  // Tables in the LLM output are only rendered if the LLM explicitly included them
  // (i.e. the user requested a table or comparison). RAG context is never displayed.

  formatLLMResponse(text, chunks, model) {
    // Strip any accidentally leaked evidence/chunk blocks before rendering.
    // These markers come from the user message scaffold in promptBuilder.js.
    var cleanText = text
      .replace(/^## DOCUMENT EVIDENCE[\s\S]*?──────────────────────────────────────────\n?/m, '')
      .replace(/^──────────────────────────────────────────[\s\S]*?──────────────────────────────────────────\n?/m, '')
      .replace(/^\[Evidence \d+[^\]]*\][\s\S]*?(?=\[Evidence |\n\n|$)/gm, '')
      .trim();

    const { processedText, tablePlaceholders } = this._extractTables(cleanText);
    let html = escHtml(processedText);

    // Bold / italic / code
    html = html
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g,     '<em>$1</em>')
      .replace(/`(.+?)`/g,       '<code style="font-family:var(--font-mono);background:var(--surface-2);padding:1px 5px;border-radius:3px;font-size:12px">$1</code>');

    // Headings
    html = html
      .replace(/^###\s+(.+)$/gm, '<div class="report-section-heading">$1</div>')
      .replace(/^##\s+(.+)$/gm,  '<div class="report-section-heading">$1</div>')
      .replace(/^#\s+(.+)$/gm,   '<div class="report-section-heading">$1</div>');

    // Structured answer labels: **Answer:** → section label div
    html = html.replace(
      /^<strong>(Answer|Explanation|Important Conditions|Evidence|Confidence|FORMAT):?<\/strong>\s*$/gm,
      '<div class="report-answer-label">$1</div>'
    );

    // Findings ✔
    html = html.replace(/^✔\s+(.+)$/gm,
      '<li class="finding-item"><span class="finding-check">✔</span><span class="finding-text">$1</span></li>');
    html = html.replace(/(<li class="finding-item">[\s\S]*?<\/li>\n?)+/g, function(m) {
      return '<ul class="finding-list">' + m + '</ul>';
    });

    // Numbered lists
    html = html.replace(/^\d+\.\s+(.+)$/gm, '<li style="margin-bottom:5px">$1</li>');
    html = html.replace(/(<li style="margin-bottom:5px">[\s\S]*?<\/li>\n?)+/g, function(m) {
      return '<ol style="margin:8px 0 8px 20px;font-size:13px">' + m + '</ol>';
    });

    // Bullet lists
    html = html.replace(/^[-*•]\s+(.+)$/gm, '<li style="margin-bottom:4px">$1</li>');
    html = html.replace(/(<li style="margin-bottom:4px">[\s\S]*?<\/li>\n?)+/g, function(m) {
      return '<ul style="margin:8px 0 8px 20px;font-size:13px">' + m + '</ul>';
    });

    // Blockquotes
    html = html.replace(/^&gt;\s+(.+)$/gm, '<div class="evidence-quote">$1</div>');

    // Paragraphs
    html = html
      .replace(/\n{2,}/g, '</p><p style="margin-top:9px">')
      .replace(/\n/g, '<br>');

    // Reinsert tables (only present if LLM explicitly generated them, e.g. user asked for a table)
    tablePlaceholders.forEach(function(tblHtml, idx) {
      html = html.replace('\x00TABLE' + idx + '\x00', '</p>' + tblHtml + '<p style="margin-top:9px">');
    });

    html = '<p style="margin-top:0">' + html + '</p>';

    const badge = '<div style="margin-top:12px"><span class="tag tag-rag">⚡ ' +
      escHtml(model) + ' · RAG</span></div>';

    return html + badge;
  }

  appendStreamDelta(existingHtml, delta) {
    return existingHtml + escHtml(delta);
  }

  // ─── BUILT-IN PATH ────────────────────────────────────────────────────────────
  // Used when no LLM API key is configured.
  // Generates structured, natural-language answers from retrieved chunks
  // without copying or dumping raw document content.

  generateBuiltIn(query, intent, chunks, selection) {
    const selNote = this._selectionNote(selection);

    if (!chunks.length) {
      return '<div class="report-section-heading">No Matching Content</div>' +
             selNote +
             '<p>No relevant content was found in the document for this question.</p>' +
             '<span class="tag tag-danger">⛔ No relevant document content found</span>';
    }

    switch (intent) {
      case 'full_report': return this._builtInFullReport(chunks, selection);
      case 'summary':     return this._builtInSummary(chunks, selection, query);
      case 'findings':    return this._builtInFindings(chunks, selection);
      case 'solutions':   return this._builtInSolutions(chunks, selection);
      case 'preventive':  return this._builtInPreventive(chunks, selection);
      case 'risks':       return this._builtInRisks(chunks, selection);
      case 'evidence':    return this._builtInEvidence(chunks, selection);
      case 'conclusion':  return this._builtInConclusion(chunks, selection);
      case 'compare':     return this._builtInComparison(chunks, selection);
      default:            return this._builtInTargeted(query, chunks, selection);
    }
  }

  // ─── BUILT-IN: Targeted (default for specific questions) ─────────────────────
  // Generates: Answer → Explanation → Important Conditions → Evidence → Confidence
  // Never copies raw chunk text. Extracts facts and rewrites.

  _builtInTargeted(query, chunks, selection) {
    const kw      = this._queryKeywords(query);
    const selNote = this._selectionNote(selection);
    const self    = this;

    // Score and rank chunks by relevance to the query keywords
    const ranked = this._rankChunks(chunks, kw);

    if (!ranked.length) {
      return '<div class="report-section-heading">Analysis Result</div>' + selNote +
        '<p style="margin-top:8px">The uploaded document does not contain specific information matching this question.</p>' +
        '<span class="tag tag-danger">⛔ No relevant content found</span>';
    }

    // Extract structured facts: first try intent-specific extraction,
    // then fall back to general keyword-matched sentence extraction
    const facts       = this._extractFacts(ranked, kw, 4);
    const conditions  = this._extractConditions(ranked, kw);
    const sources     = this._collectSources(ranked.slice(0, 3));

    let h = '<div class="report-section-heading">Analysis Result</div>' + selNote;

    // ── Answer ────────────────────────────────────────────────────────────────
    h += '<div class="report-answer-label">Answer</div>';
    if (facts.length) {
      h += '<p style="margin-top:4px;line-height:1.8">' + escHtml(facts[0]) + '</p>';
    } else {
      h += '<p style="margin-top:4px">Based on the document, this topic is addressed but requires more specific context.</p>';
    }

    // ── Explanation ───────────────────────────────────────────────────────────
    const explFacts = facts.slice(1);
    if (explFacts.length) {
      h += '<div class="report-answer-label">Explanation</div>';
      h += '<ul style="margin:4px 0 0 20px;font-size:13px;line-height:1.8">';
      explFacts.forEach(function(f) {
        h += '<li style="margin-bottom:6px">' + escHtml(f) + '</li>';
      });
      h += '</ul>';
    }

    // ── Important Conditions ──────────────────────────────────────────────────
    if (conditions.length) {
      h += '<div class="report-answer-label">Important Conditions</div>';
      h += '<ul style="margin:4px 0 0 20px;font-size:13px;line-height:1.8">';
      conditions.forEach(function(c) {
        h += '<li style="margin-bottom:6px">' + escHtml(c) + '</li>';
      });
      h += '</ul>';
    }

    // ── Evidence ──────────────────────────────────────────────────────────────
    if (sources.length) {
      h += '<div class="report-answer-label">Evidence</div>';
      h += '<div style="margin-top:4px">';
      sources.forEach(function(s) {
        h += self._sa.inlineTag(s.doc, s.page, s.section) + ' ';
      });
      h += '</div>';
    }

    // ── Confidence ────────────────────────────────────────────────────────────
    const topScore   = ranked[0] ? ranked[0].score : 0;
    const confidence = topScore >= 5 ? 'High' : topScore >= 2 ? 'Medium' : 'Low';
    h += '<div style="margin-top:10px">' +
         '<span class="report-answer-label" style="display:inline">Confidence</span> ' +
         '<span class="tag ' + (confidence === 'High' ? 'tag-rag' : 'tag-warn') + '">' + confidence + '</span>' +
         '</div>';

    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── BUILT-IN: Summary ────────────────────────────────────────────────────────
  // Produces a structured document overview without requiring an LLM or API key.
  // Works entirely from chunk metadata and safely extracted key values.
  // Never dumps raw chunk text, never shows "Add an API key" message.

  _builtInSummary(chunks, selection, query) {
    const selNote = this._selectionNote(selection);
    const self    = this;
    let h = '<div class="report-section-heading">Summary</div>' + selNote;

    const byDoc = this._groupByDoc(chunks);
    Object.entries(byDoc).forEach(function(entry) {
      const name  = entry[0];
      const items = entry[1];

      h += '<p style="margin-top:10px"><strong>' + escHtml(name) + '</strong></p>';

      // ── What the document covers (from section headings) ──────────────────
      const sections = items.map(function(i) { return i.chunk.section; })
        .filter(function(s) { return s && s !== 'General' && s !== 'Main Content'; });
      const uniqueSections = sections.filter(function(v, i, a) { return a.indexOf(v) === i; });

      if (uniqueSections.length) {
        h += '<p style="margin-top:8px;line-height:1.8">This document covers the following areas:</p>' +
             '<ul style="margin:4px 0 0 20px;font-size:13px;line-height:1.9">';
        uniqueSections.slice(0, 8).forEach(function(s) {
          h += '<li style="margin-bottom:4px">' + escHtml(s) + '</li>';
        });
        h += '</ul>';
      }

      // ── Page and chunk statistics ─────────────────────────────────────────
      const pages = items.map(function(i) { return i.chunk.page; })
        .filter(function(p) { return p && p > 0; });
      const uniquePages = pages.filter(function(v, i, a) { return a.indexOf(v) === i; })
        .sort(function(a, b) { return a - b; });
      const tableChunks = items.filter(function(i) { return i.chunk.isTable; }).length;
      const textChunks  = items.length - tableChunks;

      const statsLine = [];
      if (uniquePages.length) {
        statsLine.push(uniquePages.length + ' page' + (uniquePages.length !== 1 ? 's' : '') +
          ' (p.' + uniquePages[0] + (uniquePages.length > 1 ? '–' + uniquePages[uniquePages.length - 1] : '') + ')');
      }
      if (tableChunks > 0) statsLine.push(tableChunks + ' table' + (tableChunks !== 1 ? 's' : ''));
      if (textChunks  > 0) statsLine.push(textChunks  + ' text section' + (textChunks !== 1 ? 's' : ''));

      if (statsLine.length) {
        h += '<p style="margin-top:8px;font-size:12px;color:var(--text-sub)">Document contains: ' +
             statsLine.join(' · ') + '.</p>';
      }

      // ── Key named values extracted from table chunks ──────────────────────
      // Pull short label:value pairs (e.g. "Robot Name: P13 SAP AR SOA Email Bot")
      // These are safe to display because they are discrete factual values, not
      // raw sentence text.
      const keyFacts = self._extractKeyFacts(items, 6);
      if (keyFacts.length) {
        h += '<p style="margin-top:10px;font-weight:600;font-size:13px">Key Information:</p>' +
             '<ul style="margin:4px 0 0 20px;font-size:13px;line-height:1.9">';
        keyFacts.forEach(function(f) {
          h += '<li style="margin-bottom:4px">' + escHtml(f) + '</li>';
        });
        h += '</ul>';
      }

      // ── Safe prose sentences (optional — only if clean ones exist) ─────────
      const safeSentences = [];
      items.forEach(function(item) {
        if (safeSentences.length >= 2) return;
        if (item.chunk.isTable) return;
        const safe = self._safeSummarySentence(item.chunk.text);
        if (safe && safeSentences.indexOf(safe) === -1) safeSentences.push(safe);
      });
      if (safeSentences.length) {
        h += '<p style="margin-top:8px;line-height:1.8">' + escHtml(safeSentences[0]) + '</p>';
      }

      h += self._renderEvidence(items.slice(0, 3));
    });

    h += this._ragFooter(chunks.length);
    return h;
  }

  /**
   * Extract short, displayable "Label: Value" facts from table chunks.
   * Only returns label:value pairs where the value is short (≤60 chars) and
   * informative (not a column header, not a number-only value).
   * Safe to display directly — these are discrete factual values, not raw text.
   */
  _extractKeyFacts(items, maxFacts) {
    const facts = [];
    const seen  = new Set();

    // Priority labels that are useful in a summary context
    const priority = [
      'robot name','process name','run days','frequency','start time','machine',
      'applications used','input details','output details','bot account',
      'run dates','started via','start up parameters','schedule',
    ];

    items.forEach(function(item) {
      if (facts.length >= maxFacts) return;
      const lines = item.chunk.text.split('\n').filter(function(l) {
        return l.trim() && !l.startsWith('[');
      });

      lines.forEach(function(line) {
        if (facts.length >= maxFacts) return;
        // Each line may be "Col1: val1. Col2: val2."
        const pairs = line.split(/\.\s+/).filter(Boolean);
        pairs.forEach(function(pair) {
          if (facts.length >= maxFacts) return;
          const ci = pair.indexOf(':');
          if (ci < 0) return;
          const col = pair.slice(0, ci).trim();
          const val = pair.slice(ci + 1).trim().replace(/\.$/, '').trim();
          if (!col || !val || val.length < 2 || val.length > 60) return;
          if (/^\d+$/.test(val)) return; // skip bare numbers
          const colLow = col.toLowerCase();
          const isPriority = priority.some(function(p) { return colLow.includes(p); });
          const key = colLow + ':' + val.toLowerCase().slice(0, 30);
          if (isPriority && !seen.has(key)) {
            seen.add(key);
            facts.push(col + ': ' + val);
          }
        });
      });
    });

    // Second pass: fill remaining slots with any short label:value not yet included
    if (facts.length < maxFacts) {
      items.forEach(function(item) {
        if (facts.length >= maxFacts) return;
        const lines = item.chunk.text.split('\n').filter(function(l) {
          return l.trim() && !l.startsWith('[');
        });
        lines.forEach(function(line) {
          if (facts.length >= maxFacts) return;
          const pairs = line.split(/\.\s+/).filter(Boolean);
          pairs.forEach(function(pair) {
            if (facts.length >= maxFacts) return;
            const ci = pair.indexOf(':');
            if (ci < 0) return;
            const col = pair.slice(0, ci).trim();
            const val = pair.slice(ci + 1).trim().replace(/\.$/, '').trim();
            if (!col || !val || val.length < 3 || val.length > 55) return;
            if (/^\d+$/.test(val)) return;
            const key = col.toLowerCase() + ':' + val.toLowerCase().slice(0, 30);
            if (!seen.has(key)) {
              seen.add(key);
              facts.push(col + ': ' + val);
            }
          });
        });
      });
    }

    return facts;
  }

  // ─── BUILT-IN: Key Findings ───────────────────────────────────────────────────

  _builtInFindings(chunks, selection) {
    const selNote = this._selectionNote(selection);
    const kw      = ['key','important','critical','finding','result','identified','noted','found','significant'];
    let h = '<div class="report-section-heading">Key Findings</div>' + selNote;

    const facts = this._extractFacts(this._rankChunks(chunks, kw), kw, 7);
    if (!facts.length) {
      return h + '<span class="tag tag-warn">No specific findings identified in the document.</span>';
    }

    h += '<p style="margin-top:8px">Key findings from the document:</p><ul class="finding-list">';
    const sources = this._collectSources(chunks.slice(0, 3));
    const self    = this;
    facts.forEach(function(f) {
      h += '<li class="finding-item"><span class="finding-check">✔</span>' +
           '<span class="finding-text">' + escHtml(f) + '</span></li>';
    });
    h += '</ul>';
    h += this._renderEvidence(chunks.slice(0, 3));
    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── BUILT-IN: Solutions ─────────────────────────────────────────────────────

  _builtInSolutions(chunks, selection) {
    const kw = ['solution','recommend','suggest','implement','address','resolve','improve','action','should','must','ensure'];
    return this._buildStructuredList('Solutions &amp; Recommendations', chunks, selection, kw,
      'The following actions are recommended based on the document:',
      'No specific recommendations found in the document.');
  }

  // ─── BUILT-IN: Preventive Actions ────────────────────────────────────────────

  _builtInPreventive(chunks, selection) {
    const kw = ['prevent','avoid','mitigate','ensure','safeguard','control','monitor','maintain','protect','enforce','comply','review','verify'];
    return this._buildStructuredList('Preventive Actions', chunks, selection, kw,
      'The following preventive measures are documented:',
      'No preventive actions found in the document.');
  }

  // ─── BUILT-IN: Risks & Gaps ──────────────────────────────────────────────────

  _builtInRisks(chunks, selection) {
    const kw      = ['risk','gap','issue','problem','challenge','threat','vulnerability','missing','fail','error','insufficient'];
    const selNote = this._selectionNote(selection);
    let h = '<div class="report-section-heading">Risks &amp; Gaps</div>' + selNote;

    const ranked = this._rankChunks(chunks, kw);
    const facts  = this._extractFacts(ranked, kw, 6);

    if (!facts.length) {
      return h + '<span class="tag tag-warn">No risks or gaps identified in the document.</span>';
    }

    // Render as a concise numbered list — not a table.
    // Tables are only shown when the user explicitly requests one.
    h += '<ol style="margin:8px 0 0 20px;font-size:13px;line-height:1.8">';
    facts.forEach(function(f) {
      h += '<li style="margin-bottom:7px">' + escHtml(f) + '</li>';
    });
    h += '</ol>';
    h += this._renderEvidence(ranked.slice(0, 3));
    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── BUILT-IN: Evidence ──────────────────────────────────────────────────────

  _builtInEvidence(chunks, selection) {
    const selNote = this._selectionNote(selection);
    let h = '<div class="report-section-heading">Supporting Evidence</div>' + selNote +
            '<p style="margin-top:6px;font-size:12px;color:var(--text-sub)">Most relevant passages from the document:</p>';

    const self = this;
    const byDoc = this._groupByDoc(chunks);
    Object.entries(byDoc).forEach(function(entry) {
      const name = entry[0], items = entry[1];
      h += '<p style="margin-top:12px"><strong>' + escHtml(name) + '</strong></p>';
      items.slice(0, 4).forEach(function(item) {
        // Show only a short relevant excerpt — not the whole chunk
        const excerpt = self._shortExcerpt(item.chunk.text, 200);
        h += '<div class="evidence-quote">' + escHtml(excerpt) + '</div>' +
             '<div style="margin-bottom:8px">' +
             self._sa.inlineTag(name, item.chunk.page, item.chunk.section) + '</div>';
      });
    });

    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── BUILT-IN: Conclusion ────────────────────────────────────────────────────

  _builtInConclusion(chunks, selection) {
    const selNote = this._selectionNote(selection);
    const self    = this;
    let h = '<div class="report-section-heading">Conclusion</div>' + selNote;

    const byDoc = this._groupByDoc(chunks);
    Object.entries(byDoc).forEach(function(entry) {
      const name = entry[0], items = entry[1];
      const lastItems = items.slice(-3);
      h += '<p style="margin-top:8px"><strong>' + escHtml(name) + '</strong></p>';

      const conclusions = lastItems.map(function(i) {
        return self._bestSentence(i.chunk.text, []);
      }).filter(Boolean);

      if (!conclusions.length) {
        h += '<span class="tag tag-warn">Could not determine a conclusion from the document.</span>';
        return;
      }
      conclusions.forEach(function(s) {
        h += '<p style="margin-top:6px;line-height:1.8">' + escHtml(s) + '</p>';
      });
      h += self._renderEvidence(lastItems);
    });

    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── BUILT-IN: Full Report ───────────────────────────────────────────────────

  _builtInFullReport(chunks, selection) {
    const selNote = this._selectionNote(selection);
    const docs    = selection.docs || [];
    let h = '<div class="report-section-heading">Full Structured Analysis</div>' + selNote +
            '<p style="margin-top:6px;font-size:12px;color:var(--text-sub)">Document: <strong>' +
            docs.map(function(d) { return escHtml(d.name); }).join(', ') + '</strong></p>';

    h += this._builtInSummary(chunks, { mode: 'inline', docs: docs }, '');
    h += this._builtInFindings(chunks, { mode: 'inline', docs: docs });
    h += this._builtInSolutions(chunks, { mode: 'inline', docs: docs });
    h += this._builtInPreventive(chunks, { mode: 'inline', docs: docs });
    h += this._builtInRisks(chunks, { mode: 'inline', docs: docs });
    h += this._builtInConclusion(chunks, { mode: 'inline', docs: docs });

    h += '<div style="margin-top:12px"><span class="tag tag-rag">⚡ Built-in RAG · ' + chunks.length + ' chunks</span></div>';
    return h;
  }

  // ─── BUILT-IN: Comparison ────────────────────────────────────────────────────

  _builtInComparison(chunks, selection) {
    const docs = selection.docs || [];
    let h = '<div class="report-section-heading">Multi-Document Comparison</div>';
    if (docs.length < 2) {
      return h + '<span class="tag tag-warn">Upload at least 2 documents to use comparison.</span>';
    }

    const stopWords = new Set(['the','and','for','that','this','with','are','was','were','been','have','has']);
    const maps = docs.map(function(d) {
      const freq = {};
      (d.rawText.toLowerCase().match(/\b[a-z]{4,}\b/g) || []).forEach(function(w) {
        if (!stopWords.has(w)) freq[w] = (freq[w] || 0) + 1;
      });
      return freq;
    });

    const allKeys = {};
    maps.forEach(function(m) { Object.keys(m).forEach(function(k) { allKeys[k] = (allKeys[k]||0)+1; }); });
    const shared = Object.keys(allKeys)
      .filter(function(k) { return allKeys[k] === docs.length; })
      .sort(function(a, b) {
        return maps.reduce(function(s,m) { return s+(m[b]||0); },0) -
               maps.reduce(function(s,m) { return s+(m[a]||0); },0);
      }).slice(0, 10);

    if (shared.length) {
      h += '<p style="margin-top:8px;font-weight:600;color:var(--accent)">Common Topics:</p>' +
           '<table class="report-table"><thead><tr><th>Term</th>' +
           docs.map(function(d) { return '<th>' + escHtml(d.name.slice(0,22)) + '</th>'; }).join('') +
           '</tr></thead><tbody>';
      shared.forEach(function(k) {
        h += '<tr><td><strong>' + escHtml(k) + '</strong></td>' +
             maps.map(function(m) { return '<td style="text-align:center">'+(m[k]||0)+'×</td>'; }).join('') +
             '</tr>';
      });
      h += '</tbody></table>';
    }

    h += '<p style="margin-top:12px;font-weight:600;color:var(--accent)">Document Overview:</p>' +
         '<table class="report-table"><thead><tr><th>Document</th><th>Words</th><th>Est. Pages</th><th>Chunks</th></tr></thead><tbody>';
    docs.forEach(function(d) {
      h += '<tr><td><strong>' + escHtml(d.name) + '</strong></td>' +
           '<td>~' + (d.words||0).toLocaleString() + '</td>' +
           '<td>~' + Math.ceil((d.words||0)/250) + '</td>' +
           '<td>' + (d.chunks||[]).length + '</td></tr>';
    });
    h += '</tbody></table>';
    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── HELPERS: Fact Extraction ────────────────────────────────────────────────

  /**
   * Rank chunks by keyword relevance score descending.
   */
  _rankChunks(chunks, kw) {
    if (!kw || !kw.length) return chunks.slice();
    const kwl = kw.map(function(k) { return k.toLowerCase(); });
    return chunks.slice().sort(function(a, b) {
      return b.score - a.score;
    });
  }

  /**
   * Extract clean, readable fact sentences from ranked chunks.
   * Never returns raw "Column: Value" pairs or sentences longer than 200 chars.
   * Deduplicates by content fingerprint.
   */
  _extractFacts(rankedChunks, kw, maxFacts) {
    const facts   = [];
    const seen    = new Set();
    const kwl     = (kw || []).map(function(k) { return k.toLowerCase(); });
    const self    = this;

    rankedChunks.forEach(function(item) {
      if (facts.length >= maxFacts) return;

      // Skip table schema chunks — they contain column names, not answers
      if (item.chunk.isTable && item.chunk.section && item.chunk.section.includes('Schema')) return;

      var text = item.chunk.text;

      // For table chunks: extract values for matched columns instead of raw rows
      if (item.chunk.isTable) {
        const tableVals = self._extractTableValues(text, kwl);
        tableVals.forEach(function(v) {
          if (facts.length < maxFacts && v && !seen.has(v.slice(0, 50).toLowerCase())) {
            seen.add(v.slice(0, 50).toLowerCase());
            facts.push(v);
          }
        });
        return;
      }

      // For regular text: find the best sentence matching keywords
      const best = self._bestSentence(text, kwl);
      if (best && !seen.has(best.slice(0, 50).toLowerCase())) {
        seen.add(best.slice(0, 50).toLowerCase());
        facts.push(best);
      }
    });

    return facts;
  }

  /**
   * Extract condition / exception sentences (if/unless/except/only/do not).
   */
  _extractConditions(rankedChunks, kw) {
    const conditions = [];
    const seen       = new Set();
    const condWords  = ['if', 'unless', 'except', 'only if', 'do not', 'cannot', 'must not',
                        'should not', 'not allowed', 'not permitted', 'escalate', 'contact'];

    rankedChunks.forEach(function(item) {
      if (conditions.length >= 3) return;
      if (item.chunk.isTable) return; // conditions come from prose, not table rows

      const sents = toSentences(item.chunk.text);
      sents.forEach(function(s) {
        if (conditions.length >= 3) return;
        const sl = s.toLowerCase();
        const isCondition = condWords.some(function(w) { return sl.includes(w); });
        if (!isCondition) return;
        const clean = rewriteSentence(s);
        if (clean.length > 20 && !seen.has(clean.slice(0, 50).toLowerCase())) {
          seen.add(clean.slice(0, 50).toLowerCase());
          conditions.push(clean);
        }
      });
    });

    return conditions;
  }

  /**
   * Find the single best sentence from a chunk that matches keywords.
   * Hard rules to prevent raw document text leaking into responses:
   *  - Never return a sentence longer than 180 chars (signals un-split table text)
   *  - Never return "Col: Val. Col: Val" table-row formatted text
   *  - Never return text with more than 4 colon-separated segments
   *  - Falls back to empty string rather than dumping a bad sentence
   */
  _bestSentence(text, kwl) {
    // Strip table bracket headers and blank lines
    const clean = text.split('\n')
      .filter(function(l) { return !l.startsWith('[') && l.trim().length > 0; })
      .join(' ');

    const sents = toSentences(clean);
    if (!sents.length) return '';

    // Filter to only safe sentences before scoring
    const safeSents = sents.filter(function(s) {
      if (s.length > 180) return false;             // too long = table cell run-on
      if (s.split(':').length > 3) return false;    // Col: Val. Col: Val pattern
      if (/^[A-Z][a-zA-Z ]{1,25}:\s/.test(s) && s.split(':').length > 2) return false; // table row
      return true;
    });

    if (!safeSents.length) return ''; // nothing safe — return empty, not garbage

    if (!kwl || !kwl.length) {
      return rewriteSentence(safeSents[0]);
    }

    // Score safe sentences by keyword hits
    var best = null, bestScore = -1;
    safeSents.forEach(function(s) {
      const sl = s.toLowerCase();
      if (s.length < 25) return;
      var sc = kwl.reduce(function(a, k) { return a + (sl.includes(k) ? 1 : 0); }, 0);
      if (sc > bestScore) { bestScore = sc; best = s; }
    });

    const result = best || safeSents[0];
    return rewriteSentence(result);
  }

  /**
   * Extract a single safe summary sentence from a chunk.
   * Used by _builtInSummary — stricter than _bestSentence.
   * Returns empty string if no clean sentence can be found.
   * Prevents table-cell text, process timetable rows, and header
   * concatenations from appearing in summary output.
   */
  _safeSummarySentence(text) {
    const lines = text.split('\n').filter(function(l) {
      const t = l.trim();
      if (!t || t.startsWith('[')) return false;
      if (t.split(':').length > 3) return false;
      if (/^[A-Z][a-zA-Z ]{0,20}:\s/.test(t) && t.split(':').length > 2) return false;
      return true;
    });

    const joined = lines.join(' ').replace(/\s+/g, ' ').trim();
    const sents  = toSentences(joined);

    for (var i = 0; i < sents.length; i++) {
      var s = sents[i];
      if (s.length < 40 || s.length > 160) continue;
      if (s.split(':').length > 2) continue;
      if (/^[A-Z][a-z]+ [A-Z][a-z]+ [A-Z]/.test(s)) continue;
      return rewriteSentence(s);
    }
    return '';
  }

  /**
   * Extract meaningful natural-language sentences from a structured table chunk.
   * Never returns raw "Column: Value" pairs. Identifies relevant rows and
   * composes plain-language descriptions of only the information needed.
   */
  _extractTableValues(chunkText, kwl) {
    const values  = [];
    const seen    = new Set();
    const lines   = chunkText.split('\n').filter(function(l) {
      return l.trim() && !l.startsWith('[');
    });

    lines.slice(0, 12).forEach(function(line) {
      // Each line is "Col1: val1. Col2: val2. ..."
      // Only process rows where a keyword column matches the query
      const pairs = line.split(/\.\s+/).filter(Boolean);
      const rowData = {};
      pairs.forEach(function(pair) {
        const colonIdx = pair.indexOf(':');
        if (colonIdx < 0) return;
        const col = pair.slice(0, colonIdx).trim();
        const val = pair.slice(colonIdx + 1).trim().replace(/\.$/, '');
        if (col && val && val.length > 1) rowData[col] = val;
      });

      if (!Object.keys(rowData).length) return;

      // Only include rows where at least one key/value contains a query keyword
      const rowText = Object.entries(rowData).map(function(e) { return e[0] + ' ' + e[1]; }).join(' ').toLowerCase();
      const relevant = !kwl.length || kwl.some(function(k) { return rowText.includes(k); });
      if (!relevant) return;

      // Compose a natural sentence from the most informative columns
      // Prefer columns that contain substantive action/description text
      const colPriority = ['action','resolution','description','details','notes','status','type','cause','condition','error'];
      const sentParts = [];
      colPriority.forEach(function(prio) {
        Object.keys(rowData).forEach(function(col) {
          if (col.toLowerCase().includes(prio) && rowData[col].length > 3) {
            sentParts.push(rowData[col]);
          }
        });
      });

      // Fallback: use all values joined naturally
      if (!sentParts.length) {
        Object.values(rowData).forEach(function(v) { if (v.length > 3) sentParts.push(v); });
      }

      const sentence = sentParts.slice(0, 3).join('. ').replace(/\.\.$/, '.').trim();
      if (sentence.length > 10 && !seen.has(sentence.slice(0, 50).toLowerCase())) {
        seen.add(sentence.slice(0, 50).toLowerCase());
        if (values.length < 6) values.push(sentence);
      }
    });

    return values;
  }

  /**
   * Collect unique source references from a chunk list.
   */
  _collectSources(chunks) {
    const sources = [];
    const seen    = new Set();
    chunks.forEach(function(item) {
      const key = (item.doc ? item.doc.name : '') + '_p' + item.chunk.page;
      if (!seen.has(key)) {
        seen.add(key);
        sources.push({
          doc:     item.doc ? item.doc.name : '',
          page:    item.chunk.page,
          section: item.chunk.section,
        });
      }
    });
    return sources;
  }

  /**
   * Return a short excerpt — the most relevant sentence up to maxLen chars.
   * Used for the Evidence intent only.
   */
  _shortExcerpt(text, maxLen) {
    const clean = text.split('\n')
      .filter(function(l) { return !l.startsWith('[') && l.trim().length > 0; })
      .join(' ').trim();
    if (clean.length <= maxLen) return clean;
    const truncated = clean.slice(0, maxLen);
    const lastSpace = truncated.lastIndexOf(' ');
    return (lastSpace > 0 ? truncated.slice(0, lastSpace) : truncated) + '…';
  }

  // ─── HELPERS: Structured List ────────────────────────────────────────────────

  _buildStructuredList(title, chunks, selection, kw, intro, emptyMsg) {
    const selNote = this._selectionNote(selection);
    const self    = this;
    let h = '<div class="report-section-heading">' + title + '</div>' + selNote;

    const ranked = this._rankChunks(chunks, kw);
    const facts  = this._extractFacts(ranked, kw, 6);

    if (!facts.length) {
      return h + '<span class="tag tag-warn">' + emptyMsg + '</span>';
    }

    h += '<p style="margin-top:6px;font-size:12px;color:var(--text-sub)">' + intro + '</p>' +
         '<ul style="margin:8px 0 0 20px;font-size:13px;line-height:1.8">';
    facts.forEach(function(f) {
      h += '<li style="margin-bottom:7px">' + escHtml(f) + '</li>';
    });
    h += '</ul>';

    h += this._renderEvidence(ranked.slice(0, 3));
    h += this._ragFooter(chunks.length);
    return h;
  }

  // ─── HELPERS: Rendering ──────────────────────────────────────────────────────

  _renderEvidence(items) {
    const sources = this._collectSources(items);
    if (!sources.length) return '';
    const self = this;
    let h = '<div style="margin-top:10px"><span class="report-answer-label" style="display:inline;margin-bottom:4px">Evidence</span></div>';
    h += '<div style="margin-top:4px">';
    sources.forEach(function(s) {
      h += self._sa.inlineTag(s.doc, s.page, s.section) + ' ';
    });
    h += '</div>';
    return h;
  }

  _selectionNote(selection) {
    if (!selection) return '';
    if (selection.mode === 'explicit') {
      return '<div class="tag tag-rag" style="margin-bottom:8px">🔍 Analyzing: <strong>' +
             escHtml(selection.docs[0].name) + '</strong> (explicitly requested)</div>';
    }
    if (selection.mode === 'auto' && selection.docs && selection.docs.length === 1) {
      return '<div class="tag tag-rag" style="margin-bottom:8px">🔍 Analyzing: <strong>' +
             escHtml(selection.docs[0].name) + '</strong></div>';
    }
    if (selection.mode === 'single') {
      return '<div class="tag tag-rag" style="margin-bottom:8px">🔍 Analyzing: <strong>' +
             escHtml(selection.docs[0].name) + '</strong></div>';
    }
    if (selection.mode === 'cross') {
      return '<div class="tag tag-rag" style="margin-bottom:8px">⚖ Cross-document analysis — all ' +
             selection.docs.length + ' documents</div>';
    }
    return '';
  }

  _queryKeywords(q) {
    const sw = new Set(['the','and','for','that','this','with','are','was','were','been','have',
      'not','from','they','which','will','also','can','when','its','all','one','may','any',
      'we','an','or','be','it','as','at','by','is','in','of','to','a','on','if','so',
      'me','tell','show','give','list','find','what','how','does','document','about','please']);
    return (q.toLowerCase().match(/\b[a-z]{3,}\b/g) || []).filter(function(w) { return !sw.has(w); });
  }

  _ragFooter(chunkCount) {
    return '<div style="margin-top:10px"><span class="tag tag-rag">⚡ Built-in RAG · ' +
           chunkCount + ' chunks analyzed</span></div>';
  }

  _groupByDoc(chunks) {
    const byDoc = {};
    chunks.forEach(function(item) {
      const name = item.doc ? item.doc.name : 'Unknown';
      if (!byDoc[name]) byDoc[name] = [];
      byDoc[name].push(item);
    });
    return byDoc;
  }

  // ─── TABLE EXTRACTION (for LLM response rendering) ────────────────────────────

  _extractTables(text) {
    const tablePlaceholders = [];
    const lines = text.split('\n');
    const processedLines = [];
    let i = 0;
    while (i < lines.length) {
      if (/^\s*\|.+\|\s*$/.test(lines[i])) {
        const tblLines = [];
        while (i < lines.length && /^\s*\|.+\|\s*$/.test(lines[i])) {
          tblLines.push(lines[i++]);
        }
        const placeholder = '\x00TABLE' + tablePlaceholders.length + '\x00';
        tablePlaceholders.push(this._parseMarkdownTable(tblLines));
        processedLines.push(placeholder);
      } else {
        processedLines.push(lines[i++]);
      }
    }
    return { processedText: processedLines.join('\n'), tablePlaceholders: tablePlaceholders };
  }

  _parseMarkdownTable(lines) {
    const self = this;
    let sepIdx = -1;
    for (let i = 0; i < lines.length; i++) {
      const cells = self._splitRow(lines[i]);
      if (cells.length && cells.every(function(c) { return /^[-: ]+$/.test(c); })) {
        sepIdx = i; break;
      }
    }
    let html = '<table class="report-table">';
    if (sepIdx === 1) {
      html += '<thead><tr>';
      this._splitRow(lines[0]).forEach(function(c) { html += '<th>' + escHtml(c.trim()) + '</th>'; });
      html += '</tr></thead><tbody>';
      for (let j = 2; j < lines.length; j++) {
        const rc = this._splitRow(lines[j]);
        if (!rc.length) continue;
        html += '<tr>' + rc.map(function(c) { return '<td>' + escHtml(c.trim()) + '</td>'; }).join('') + '</tr>';
      }
      html += '</tbody>';
    } else {
      html += '<tbody>';
      lines.forEach(function(line, idx) {
        if (idx === sepIdx) return;
        const rc = self._splitRow(line);
        if (!rc.length) return;
        html += '<tr>' + rc.map(function(c) { return '<td>' + escHtml(c.trim()) + '</td>'; }).join('') + '</tr>';
      });
      html += '</tbody>';
    }
    return html + '</table>';
  }

  _splitRow(line) {
    let t = line.trim();
    if (t.startsWith('|')) t = t.slice(1);
    if (t.endsWith('|'))   t = t.slice(0, -1);
    return t.split('|');
  }
}

window.ResponseFormatter = ResponseFormatter;
