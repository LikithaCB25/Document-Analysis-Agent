/**
 * chat.js
 * Chat Service.
 * Manages the chat UI: sending messages, typing indicators,
 * streaming bubble updates, per-message export buttons,
 * chip suggestions, and clear chat.
 *
 * Pipeline:
 *   Waiting for User Question → Searching Relevant Chunks
 *   → Generating AI Response → Formatting Response
 */

class ChatService {
  /**
   * @param {RAGEngine}    ragEngine
   * @param {UIService}    ui
   * @param {ExportService} exportService
   */
  constructor(ragEngine, ui, exportService) {
    this._rag     = ragEngine;
    this._ui      = ui;
    this._export  = exportService;

    this._inputField  = document.getElementById('inputField');
    this._sendBtn     = document.getElementById('sendBtn');
    this._messages    = document.getElementById('messages');
    this._chips       = document.getElementById('chips');
    this._clearBtn    = document.getElementById('clearChatBtn');

    this._getDocs  = null;   // injected by app.js via setDocSource()
    this._busy     = false;  // prevent concurrent requests
    this._appState = null;   // injected optionally

    if (!this._inputField) debugError('CHAT', 'inputField element not found!');
    if (!this._sendBtn)    debugError('CHAT', 'sendBtn element not found!');
    if (!this._messages)   debugError('CHAT', 'messages element not found!');
    if (!this._chips)      debugError('CHAT', 'chips element not found!');

    this._bindEvents();
    debugLog('CHAT', 'ChatService initialized');
  }

  /** Inject the live docs array (by reference) */
  setDocSource(getDocsFunc) {
    this._getDocs = getDocsFunc;
    debugLog('CHAT', 'Doc source injected');
  }

  /** Inject app state for status updates */
  setAppState(appState) {
    this._appState = appState;
  }

  _bindEvents() {
    var self = this;

    // ── Send on Enter (not Shift+Enter) ──────────────────────
    if (this._inputField) {
      this._inputField.addEventListener('keydown', function(e) {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          debugLog('CHAT', 'Enter key pressed — sending message');
          self._handleSend();
        }
      });
    }

    // ── Send button click ─────────────────────────────────────
    if (this._sendBtn) {
      this._sendBtn.addEventListener('click', function() {
        debugLog('CHAT', 'Send button clicked');
        self._handleSend();
      });
    }

    // ── Quick Action chips ────────────────────────────────────
    if (this._chips) {
      this._chips.addEventListener('click', function(e) {
        var chip = e.target.closest('.chip');
        if (!chip) return;
        var q = chip.getAttribute('data-q') || chip.textContent.trim();
        debugLog('CHAT', 'Chip clicked: "' + q + '"');
        if (self._inputField) {
          self._inputField.value = q;
          // Trigger input event so char count and resize update
          self._inputField.dispatchEvent(new Event('input'));
        }
        self._handleSend();
      });
    }

    // ── Clear chat ────────────────────────────────────────────
    if (this._clearBtn) {
      this._clearBtn.addEventListener('click', function() {
        if (!confirm('Clear all chat messages? This cannot be undone.')) return;
        self._messages.innerHTML = '';
        self._ui.showToast('Chat cleared.', 'ok');
        debugLog('CHAT', 'Chat cleared');
      });
    }

    debugLog('CHAT', 'All chat event listeners bound');
  }

  async _handleSend() {
    if (!this._inputField || !this._messages) {
      debugError('CHAT', '_handleSend called but DOM elements not found');
      return;
    }

    var q = this._inputField.value.trim();
    if (!q) {
      debugWarn('CHAT', 'Send attempted with empty input — ignoring');
      return;
    }

    // Prevent concurrent requests
    if (this._busy) {
      debugWarn('CHAT', 'Already processing a request — ignoring new send');
      this._ui.showToast('Please wait for the current response to finish.', '');
      return;
    }

    // Clear input
    this._inputField.value = '';
    this._inputField.style.height = 'auto';
    var charCount = document.getElementById('charCount');
    if (charCount) charCount.textContent = '';

    this._appendUser(q);

    var docs = this._getDocs ? this._getDocs() : [];
    debugLog('CHAT', 'User question: "' + q + '" | Docs available: ' + docs.length);

    if (!docs.length) {
      debugWarn('CHAT', 'No documents uploaded — showing upload prompt');
      this.appendBot(
        '<div class="report-section-heading">Upload Required</div>' +
        '<p>Please upload at least one document before asking a question.</p>' +
        '<p style="margin-top:8px">Use the <strong>Knowledge Base</strong> panel on the left, or drag &amp; drop files anywhere on this page.</p>' +
        '<span class="tag tag-danger">⛔ No documents in knowledge base</span>'
      );
      return;
    }

    this._busy = true;
    if (this._sendBtn) this._sendBtn.disabled = true;

    var thinkingMsgId = this._showThinking();
    var self = this;

    // ── Step: Searching Relevant Chunks ────────────────────
    debugLog('CHAT', '[RAG 1/4] Searching relevant chunks…');

    try {
      await this._rag.run(q, docs, {
        onThinking: function() {
          debugLog('CHAT', '[RAG 2/4] LLM thinking…');
        },
        onStreamChunk: function(partialHtml) {
          self._updateStreamBubble(thinkingMsgId, partialHtml);
        },
        onComplete: function(finalHtml) {
          debugLog('CHAT', '[RAG 4/4] Response complete — rendering');
          self._finalizeStreamBubble(thinkingMsgId, finalHtml);
          self._busy = false;
          if (self._sendBtn) self._sendBtn.disabled = false;
        },
        onError: function(err) {
          debugError('CHAT', 'RAG pipeline error', err);
          self._finalizeStreamBubble(thinkingMsgId,
            '<div class="report-section-heading">Analysis Error</div>' +
            '<p>' + escHtml(err.message || 'An unexpected error occurred.') + '</p>' +
            '<span class="tag tag-warn">⚠ Please try again or check your document.</span>'
          );
          self._busy = false;
          if (self._sendBtn) self._sendBtn.disabled = false;
        },
      });
    } catch (err) {
      debugError('CHAT', 'Unexpected error in _handleSend', err);
      this._finalizeStreamBubble(thinkingMsgId,
        '<div class="report-section-heading">Unexpected Error</div>' +
        '<p>' + escHtml(err.message || String(err)) + '</p>' +
        '<span class="tag tag-warn">⚠ An unexpected error occurred. Please reload and try again.</span>'
      );
      this._busy = false;
      if (this._sendBtn) this._sendBtn.disabled = false;
    }
  }

  /* ── Message renderers ──────────────────────────────────── */

  _appendUser(text) {
    var d = document.createElement('div');
    d.className = 'msg user';
    d.innerHTML =
      '<div class="avatar user">You</div>' +
      '<div class="bubble-wrap">' +
        '<div class="bubble">' + escHtml(text) + '</div>' +
      '</div>';
    this._messages.appendChild(d);
    this._scrollBottom();
  }

  /** Show a typing/thinking bubble; returns its ID for later update */
  _showThinking() {
    var id = uid('msg');
    var d = document.createElement('div');
    d.className = 'msg bot';
    d.id = id;
    d.innerHTML =
      '<div class="avatar bot">DA</div>' +
      '<div class="bubble-wrap">' +
        '<div class="thinking-bar">' +
          '<div class="thinking-dots"><span></span><span></span><span></span></div>' +
          '<span class="thinking-text">Analyzing document…</span>' +
        '</div>' +
        '<div class="bubble" id="bubble-' + id + '"></div>' +
      '</div>';
    this._messages.appendChild(d);
    this._scrollBottom();
    return id;
  }

  /** Update bubble content during streaming */
  _updateStreamBubble(id, partialHtml) {
    var bubble = document.getElementById('bubble-' + id);
    if (bubble) {
      bubble.innerHTML = '<p>' + partialHtml + '</p>';
      this._scrollBottom();
    }
  }

  /** Replace thinking bar + bubble with final content, add export bar */
  _finalizeStreamBubble(id, finalHtml) {
    var wrapper = document.getElementById(id);
    if (!wrapper) {
      debugWarn('CHAT', '_finalizeStreamBubble: wrapper #' + id + ' not found');
      return;
    }

    var msgId = uid('msg');
    wrapper.setAttribute('data-msgid', msgId);

    wrapper.innerHTML =
      '<div class="avatar bot">DA</div>' +
      '<div class="bubble-wrap">' +
        '<div class="bubble" id="bubble-' + msgId + '">' + finalHtml + '</div>' +
        '<div class="msg-export-bar">' +
          '<span class="msg-export-bar-label">Export:</span>' +
          '<button class="exp-btn pdf"  data-export="pdf"  data-msgid="' + msgId + '">📄 PDF</button>' +
          '<button class="exp-btn docx" data-export="docx" data-msgid="' + msgId + '">📄 Word</button>' +
          '<button class="exp-btn copy" data-export="copy" data-msgid="' + msgId + '">📋 Copy</button>' +
        '</div>' +
      '</div>';

    this._bindBubbleEvents(wrapper, msgId);
    this._scrollBottom();
  }

  /**
   * Append a bot message directly (used by app.js for system messages).
   * Public method — replaces the old private _appendBot.
   */
  appendBot(html) {
    var id = uid('msg');
    var d  = document.createElement('div');
    d.className = 'msg bot';
    d.setAttribute('data-msgid', id);
    d.innerHTML =
      '<div class="avatar bot">DA</div>' +
      '<div class="bubble-wrap">' +
        '<div class="bubble" id="bubble-' + id + '">' + html + '</div>' +
        '<div class="msg-export-bar">' +
          '<span class="msg-export-bar-label">Export:</span>' +
          '<button class="exp-btn pdf"  data-export="pdf"  data-msgid="' + id + '">📄 PDF</button>' +
          '<button class="exp-btn docx" data-export="docx" data-msgid="' + id + '">📄 Word</button>' +
          '<button class="exp-btn copy" data-export="copy" data-msgid="' + id + '">📋 Copy</button>' +
        '</div>' +
      '</div>';
    this._messages.appendChild(d);
    this._bindBubbleEvents(d, id);
    this._scrollBottom();
  }

  /** Keep backward-compat alias for any internal callers */
  _appendBot(html) { return this.appendBot(html); }

  /* ── Shared bubble event binding ────────────────────────── */
  _bindBubbleEvents(wrapper, msgId) {
    var self = this;

    // Export buttons
    wrapper.querySelectorAll('.exp-btn').forEach(function(btn) {
      btn.addEventListener('click', function(e) {
        e.stopPropagation();
        var fmt    = btn.getAttribute('data-export');
        var mid    = btn.getAttribute('data-msgid');
        var bubble = document.getElementById('bubble-' + mid);
        if (!bubble) return;
        if (fmt === 'copy') {
          self._export.copyToClipboard(bubble, self._ui);
        } else {
          self._export.exportSingle(fmt, bubble.innerHTML, 'response');
        }
      });
    });

    // Expandable source cards
    wrapper.querySelectorAll('.source-card-header').forEach(function(h) {
      h.addEventListener('click', function() { h.closest('.source-card').classList.toggle('expanded'); });
    });

    // Expandable evidence panels
    wrapper.querySelectorAll('.evidence-panel-header').forEach(function(h) {
      h.addEventListener('click', function() { h.closest('.evidence-panel').classList.toggle('expanded'); });
    });
  }

  _scrollBottom() {
    if (this._messages) {
      this._messages.scrollTop = this._messages.scrollHeight;
    }
  }

  /** Collect all bot bubble HTML for "Export All" */
  collectAllBubbles() {
    var bubbles = [];
    if (!this._messages) return bubbles;
    this._messages.querySelectorAll('.msg.bot[data-msgid]').forEach(function(msg) {
      var mid = msg.getAttribute('data-msgid');
      var b   = document.getElementById('bubble-' + mid);
      if (b) bubbles.push(b.innerHTML);
    });
    return bubbles;
  }
}

window.ChatService = ChatService;
