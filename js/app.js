/**
 * app.js
 * Application Bootstrap — Main Entry Point.
 *
 * Wires all services together in the correct dependency order:
 *
 *   Config
 *     → DocumentManager
 *     → UIService
 *     → UploadService (→ DocumentManager, UIService)
 *     → ExportService (→ ExportPdf, ExportWord)
 *     → RAGEngine     (→ RetrievalService, PromptBuilder, ApiClient, ResponseFormatter)
 *     → ChatService   (→ RAGEngine, UIService, ExportService)
 *     → DarkMode
 *
 * No business logic lives here — only wiring.
 *
 * All services are loaded as classic scripts and attached to window.
 * This file runs last and accesses all globals directly.
 */

class App {
  constructor() {
    debugLog('BOOT', 'Application initializing…');

    /* ── Instantiate services ─────────────────────────────── */
    this.docManager   = new DocumentManager();
    this.ui           = new UIService();
    this.exportSvc    = new ExportService();
    this.ragEngine    = new RAGEngine();
    this.chatSvc      = new ChatService(this.ragEngine, this.ui, this.exportSvc);
    this.darkMode     = new DarkMode();
    this.appState     = new AppState(this.ui);

    /* ── Upload service (needs docManager + ui + callback) ── */
    var self = this;
    this.uploadSvc = new UploadService(
      this.docManager,
      this.ui,
      this.appState,
      function(doc, err) { self._onDocResult(doc, err); }
    );

    /* ── Wire chat ← document store ──────────────────────── */
    this.chatSvc.setDocSource(function() { return self.docManager.getAll(); });

    /* ── Bind Export All dropdown ─────────────────────────── */
    this._bindExportAll();

    /* ── Ready ───────────────────────────────────────────── */
    debugLog('BOOT', 'Application initialized — awaiting document upload.');
    console.info('[DAA] Application initialized.');
  }

  /* ── Callbacks ────────────────────────────────────────────── */

  _onDocResult(doc, err) {
    if (err) {
      // Parse or read error — show warning in chat
      debugError('UPLOAD', err.warning || 'Parse failed', err);
      this.appState.set('error');
      this.chatSvc.appendBot(
        '<div class="report-section-heading">Upload Error</div>' +
        '<p><strong>' + escHtml(err.name || 'File') + '</strong></p>' +
        '<span class="tag tag-warn">⚠ ' + escHtml(err.warning || 'Could not parse file.') + '</span>' +
        '<p style="margin-top:8px;font-size:12px;color:var(--text-sub)">' +
          'Supported formats: PDF, DOCX, XLSX, TXT, MD, CSV, JSON, XML' +
        '</p>'
      );
      // Reset state back to no-doc or ready depending on existing docs
      // Must refresh sidebar and status bar even after error, in case other docs remain
      this.ui.renderDocList(this.docManager.getAll(), function(idx) { this._removeDoc(idx); }.bind(this));
      this.ui.setChatStatus(this.docManager.count);
      this.appState.set(this.docManager.count > 0 ? 'ready' : 'no-doc');
      return;
    }

    debugLog('UPLOAD', 'Document ready: "' + doc.name + '" — ' + (doc.chunks||[]).length + ' chunks');

    // Success — refresh sidebar
    var self = this;
    this.ui.renderDocList(this.docManager.getAll(), function(idx) { self._removeDoc(idx); });
    this.ui.setChatStatus(this.docManager.count);
    this.appState.set('ready');

    // Show success toast
    this.ui.showToast('✓ ' + doc.name + ' loaded — ' + (doc.chunks||[]).length + ' chunks indexed', 'ok');

    // Announce successful load in chat
    var pgEst   = Math.ceil((doc.words || 0) / 250);
    var preview = doc.html
      ? '<div class="doc-preview">' +
          '<div class="doc-preview-label">Document Preview</div>' +
          doc.html +
        '</div>'
      : '';

    this.chatSvc.appendBot(
      '<div class="report-section-heading">✓ Document Loaded &amp; Indexed</div>' +
      '<p><strong>' + escHtml(doc.name) + '</strong> (' + doc.ext.toUpperCase() + ') — successfully parsed and indexed into the RAG knowledge base.</p>' +
      '<table class="report-table" style="margin-top:8px"><tbody>' +
        '<tr><td><strong>Words extracted</strong></td><td>~' + (doc.words || 0).toLocaleString() + '</td></tr>' +
        '<tr><td><strong>Est. pages</strong></td><td>~' + pgEst + '</td></tr>' +
        '<tr><td><strong>RAG chunks</strong></td><td>' + (doc.chunks || []).length + '</td></tr>' +
        '<tr><td><strong>Format</strong></td><td>' + doc.ext.toUpperCase() + '</td></tr>' +
      '</tbody></table>' +
      preview +
      '<p style="margin-top:10px">✅ Ready to analyze. Ask a question or click a Quick Action button below.</p>' +
      '<div style="margin-top:8px"><span class="tag tag-rag">⚡ RAG index ready — ' + (doc.chunks || []).length + ' searchable chunks</span></div>'
    );
  }

  _removeDoc(idx) {
    var self = this;
    var name = this.docManager.getAll()[idx] && this.docManager.getAll()[idx].name;
    if (!name) return;
    this.docManager.removeAt(idx);
    this.ui.renderDocList(this.docManager.getAll(), function(i2) { self._removeDoc(i2); });
    this.ui.setChatStatus(this.docManager.count);
    this.appState.set(this.docManager.count > 0 ? 'ready' : 'no-doc');
    this.ui.showToast('Removed: ' + name, 'ok');
    debugLog('DOCS', 'Removed document: "' + name + '". ' + this.docManager.count + ' remaining.');
  }

  /* ── Export All ───────────────────────────────────────────── */
  _bindExportAll() {
    var self = this;
    var btn  = document.getElementById('exportAllBtn');
    var menu = document.getElementById('exportAllMenu');
    if (!btn || !menu) return;

    btn.addEventListener('click', function(e) {
      e.stopPropagation();
      menu.classList.toggle('open');
    });
    document.addEventListener('click', function() { menu.classList.remove('open'); });

    var pdfBtn  = document.getElementById('exportAllPdf');
    var docxBtn = document.getElementById('exportAllDocx');
    if (pdfBtn) {
      pdfBtn.addEventListener('click', function() {
        menu.classList.remove('open');
        self.exportSvc.exportAll('pdf', self.chatSvc.collectAllBubbles(), self.ui);
      });
    }
    if (docxBtn) {
      docxBtn.addEventListener('click', function() {
        menu.classList.remove('open');
        self.exportSvc.exportAll('docx', self.chatSvc.collectAllBubbles(), self.ui);
      });
    }
  }
}

/* ── Bootstrap ──────────────────────────────────────────────────
 * All scripts are classic (non-module) and loaded in dependency order.
 * The DOM is fully parsed before the last script tag runs.
 * We initialise directly here — no DOMContentLoaded needed.
 * ─────────────────────────────────────────────────────────────── */
try {
  window._daa = new App();
} catch (fatalErr) {
  console.error('[DAA] Fatal init error:', fatalErr);
  // Append an error banner WITHOUT wiping document.body.
  var banner = document.createElement('div');
  banner.style.cssText = [
    'position:fixed','top:0','left:0','right:0','z-index:99999',
    'background:#dc2626','color:#fff','padding:16px 24px',
    'font-family:sans-serif','font-size:14px','font-weight:500',
    'box-shadow:0 4px 16px rgba(0,0,0,0.3)',
  ].join(';');
  banner.innerHTML = '<strong>⛔ Startup error:</strong> ' + escHtml(fatalErr.message) +
    '<pre style="margin-top:8px;font-size:11px;opacity:0.85;white-space:pre-wrap">' + escHtml(fatalErr.stack || '') + '</pre>';
  document.body.prepend(banner);
}
