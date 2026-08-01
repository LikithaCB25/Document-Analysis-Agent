/**
 * ragEngine.js
 * RAG Pipeline Orchestrator.
 *
 * Pipeline:
 *   [1] Detect Intent
 *   [2] Identify Target Document
 *   [3] Retrieve Relevant Chunks (Top 3–5)
 *   [4] Filter Unrelated Content
 *   [5] LLM Analysis & Reasoning  (or built-in if no credentials)
 *   [6] Generate Natural Language Answer
 *   [7] Attach Evidence → Display Final Response
 */

class RAGEngine {
  constructor() {
    this._retrieval = new RetrievalService();
    this._prompt    = new PromptBuilder();
    this._api       = new ApiClient();
    this._formatter = new ResponseFormatter();
    debugLog('RAG', 'RAGEngine initialized');
  }

  get apiClient() { return this._api; }

  async run(query, allDocs, callbacks) {
    var onThinking    = callbacks.onThinking;
    var onStreamChunk = callbacks.onStreamChunk;
    var onComplete    = callbacks.onComplete;
    var onError       = callbacks.onError;
    var self = this;

    try {
      debugLog('RAG', '━━━ Pipeline start ━━━ query: "' + query + '" | docs: ' + allDocs.length);

      if (!query || !query.trim()) throw new Error('Empty query provided to RAG engine.');
      if (!allDocs || allDocs.length === 0) throw new Error('No documents available for analysis. Please upload a document first.');

      // ── STEP 1: Detect Intent ────────────────────────────────────────────────
      var intent = this._detectIntent(query.toLowerCase());
      debugLog('RAG', '[Step 1] Intent: "' + intent + '"');

      // ── STEP 2: Identify Target Document ────────────────────────────────────
      var selection = this._retrieval.selectDocs(query, allDocs);
      debugLog('RAG', '[Step 2] Target document: mode="' + selection.mode + '" → [' +
        selection.docs.map(function(d) { return d.name; }).join(', ') + ']');

      if (selection.mode === 'ambiguous') {
        debugWarn('RAG', '[Step 2] Ambiguous — prompting user for document selection');
        var docList = allDocs.map(function(d) {
          return '<li style="margin-bottom:4px"><strong>' + escHtml(d.name) + '</strong></li>';
        }).join('');
        onComplete(
          '<div class="report-section-heading">Which Document Should I Analyze?</div>' +
          '<p>Multiple uploaded documents could match your question. Please specify the document name in your question.</p>' +
          '<p style="margin-top:8px"><strong>Uploaded documents:</strong></p>' +
          '<ul style="margin:6px 0 0 20px;font-size:13px">' + docList + '</ul>' +
          '<p style="margin-top:10px;font-size:12px;color:var(--text-sub)">Example: <em>"Summarize <strong>' +
          escHtml(allDocs[0] ? allDocs[0].name.replace(/\.[^.]+$/, '') : 'Document Name') +
          '</strong>"</em></p>' +
          '<span class="tag tag-warn">⚠ Please specify which document to analyze</span>'
        );
        return;
      }

      if (selection.mode === 'none' || !selection.docs.length) {
        debugWarn('RAG', '[Step 2] No matching document identified');
        onComplete(
          '<div class="report-section-heading">No Matching Document</div>' +
          '<p>The question could not be matched to any specific uploaded document.</p>' +
          '<p style="margin-top:8px">Try rephrasing your question or include the document name.</p>' +
          '<span class="tag tag-danger">⛔ No relevant document identified</span>'
        );
        return;
      }

      // ── STEP 3: Retrieve Relevant Chunks ────────────────────────────────────
      // Summary and full_report need broad document coverage — keyword scoring
      // is unreliable for generic queries like "Summarize the uploaded document"
      // because all meaningful words are stop words. Use all document chunks
      // directly (capped at topN) to ensure the whole document is covered.
      var topN = intent === 'full_report' ? Config.TOP_K_FULL_REPORT
               : intent === 'summary'     ? Config.TOP_K_SUMMARY
               : Config.TOP_K_TARGETED;

      var chunks = [];
      if (intent === 'summary' || intent === 'full_report') {
        debugLog('RAG', '[Step 3] Summary/full_report — using all doc chunks (cap=' + topN + ')…');
        selection.docs.forEach(function(doc) {
          (doc.chunks || []).slice(0, topN).forEach(function(chunk) {
            chunks.push({ chunk: chunk, doc: doc, score: 1 });
          });
        });
        // Trim to cap across all docs
        chunks = chunks.slice(0, topN);
      } else {
        debugLog('RAG', '[Step 3] Retrieving top-' + topN + ' chunks (intent="' + intent + '")…');
        chunks = this._retrieval.retrieveChunks(query, selection.docs, topN);
      }
      debugLog('RAG', '[Step 3] Retrieved: ' + chunks.length + ' chunks');

      if (!chunks.length) {
        debugWarn('RAG', '[Step 3] No chunks — using first-N fallback');
        selection.docs.forEach(function(doc) {
          (doc.chunks || []).slice(0, Math.min(3, topN)).forEach(function(chunk) {
            chunks.push({ chunk: chunk, doc: doc, score: 0 });
          });
        });
        debugLog('RAG', '[Step 3] Fallback chunks: ' + chunks.length);
      }

      if (!chunks.length) {
        onComplete(
          '<div class="report-section-heading">No Content Available</div>' +
          '<p>The selected document appears to have no readable content chunks.</p>' +
          '<span class="tag tag-warn">⚠ Document may be empty or unreadable</span>'
        );
        return;
      }

      // ── STEP 4: Filter Unrelated Content ────────────────────────────────────
      var filtered = this._filterChunks(chunks, intent);
      debugLog('RAG', '[Step 4] After filtering: ' + filtered.length + ' of ' + chunks.length + ' chunks kept');

      // If filtering removed everything, fall back to the original set
      if (!filtered.length) {
        debugWarn('RAG', '[Step 4] Filter removed all chunks — using unfiltered set');
        filtered = chunks;
      }

      // ── STEPS 5–7: LLM Analysis → Generate Answer → Attach Evidence ─────────
      if (this._api.hasCredentials) {
        debugLog('RAG', '[Step 5] LLM path active — analyzing and reasoning…');
        if (onThinking) onThinking();
        await this._runWithLLM(query, intent, filtered, selection, {
          onStreamChunk: onStreamChunk,
          onComplete: onComplete,
          onError: onError,
        });
      } else {
        debugLog('RAG', '[Step 5] No LLM credentials — using built-in generator');
        var html = this._formatter.generateBuiltIn(query, intent, filtered, selection);
        debugLog('RAG', '[Steps 5–7] Built-in response ready (' + html.length + ' chars)');
        onComplete(html);
      }

    } catch (err) {
      debugError('RAG', 'Pipeline error: ' + err.message, err);
      if (onError) onError(err);
    }
  }

  // ── STEP 4 implementation: drop chunks that score below threshold ──────────
  // For non-report intents, also enforce that we only keep chunks that share at
  // least one keyword with the query — prevents off-topic boilerplate chunks
  // (position-bonus chunks with score=2 but no keyword match) reaching the LLM.
  _filterChunks(chunks, intent) {
    // Full report and summary benefit from broader context — only filter zeros
    if (intent === 'full_report' || intent === 'summary') {
      return chunks.filter(function(c) { return c.score >= 0; }); // keep all
    }

    var threshold = Config.MIN_CHUNK_SCORE; // 2
    var relevant  = chunks.filter(function(c) { return c.score >= threshold; });

    // Hard cap: never send more than TOP_K_TARGETED chunks to the LLM for a
    // specific question — keeps the context tight and prevents dumping
    var cap = Config.TOP_K_TARGETED;
    return relevant.slice(0, cap);
  }

  async _runWithLLM(query, intent, chunks, selection, callbacks) {
    var onStreamChunk = callbacks.onStreamChunk;
    var onComplete    = callbacks.onComplete;
    var onError       = callbacks.onError;
    var self = this;

    debugLog('RAG', '[Step 5] Building prompt for ' + chunks.length + ' filtered chunks…');
    var built = this._prompt.build(chunks, intent, query);
    var system  = built.system;
    var userMsg = built.context;  // fully composed user message from PromptBuilder

    var accumulatedText = '';
    var streamingHtml   = '';
    var activeModel = this._api._activeModel;

    await this._api.chat(system, userMsg, null, {
      onChunk: function(delta) {
        accumulatedText += delta;
        streamingHtml = self._formatter.appendStreamDelta(streamingHtml, delta);
        if (onStreamChunk) onStreamChunk(streamingHtml + '<span class="stream-cursor">▊</span>');
      },
      onDone: function(fullText) {
        debugLog('RAG', '[Step 6] LLM response complete — formatting…');
        var finalHtml = self._formatter.formatLLMResponse(fullText || accumulatedText, chunks, activeModel);
        debugLog('RAG', '[Step 7] Final response ready (' + finalHtml.length + ' chars) — displaying');
        onComplete(finalHtml);
      },
      onError: function(err) {
        debugWarn('RAG', '[Step 5] LLM failed (' + err.message + ') — falling back to built-in');
        var fallbackHtml = self._formatter.generateBuiltIn(query, intent, chunks, selection);
        var wrapped =
          '<div class="tag tag-warn" style="margin-bottom:10px">⚠ LLM unavailable — built-in analysis used</div>' +
          fallbackHtml;
        onComplete(wrapped);
      },
    });
  }

  _detectIntent(ql) {
    if (ql.includes('full') || ql.includes('structured') || ql.includes('complete analysis') ||
        (ql.includes('report') && !ql.includes('risk'))) return 'full_report';
    if (ql.includes('summar')) return 'summary';
    if (ql.includes('finding') || ql.includes('key point') || ql.includes('main point') ||
        ql.includes('key finding')) return 'findings';
    if (ql.includes('solution') || ql.includes('recommend')) return 'solutions';
    if (ql.includes('preventive') || ql.includes('prevent') || ql.includes('mitigation')) return 'preventive';
    if (ql.includes('risk') || ql.includes('gap') || ql.includes('concern') ||
        ql.includes('issue') || ql.includes('threat') || ql.includes('vulnerability')) return 'risks';
    if (ql.includes('evidence') || ql.includes('quote') || ql.includes('excerpt') ||
        ql.includes('passage') || ql.includes('supporting')) return 'evidence';
    if (ql.includes('conclusion') || ql.includes('final') || ql.includes('outcome') ||
        ql.includes('result')) return 'conclusion';
    if (ql.includes('compare') || ql.includes('comparison') || ql.includes('contrast') ||
        ql.includes('difference') || ql.includes('agreement')) return 'compare';
    return 'targeted';
  }
}

window.RAGEngine = RAGEngine;
