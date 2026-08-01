/**
 * upload.js
 * Upload Service.
 * Handles file input clicks, drag-and-drop, and dispatches
 * each file to the correct parser based on extension.
 *
 * Supported formats: PDF, DOCX, DOC, XLSX, XLS, TXT, MD, CSV, JSON, XML, HTML
 *
 * Pipeline per file:
 *   Document Selected → Reading File → Parsing Document → Extracting Text
 *   → Creating Chunks (in DocumentManager) → RAG Ready
 */

var SUPPORTED_EXTS = new Set([
  'pdf', 'doc', 'docx', 'xls', 'xlsx',
  'txt', 'md', 'csv', 'json', 'xml', 'html',
]);

class UploadService {
  /**
   * @param {DocumentManager} docManager
   * @param {UIService}        ui
   * @param {AppState}         appState
   * @param {Function}         onDocAdded  - (doc|null, err|null) => void
   */
  constructor(docManager, ui, appState, onDocAdded) {
    this._docManager = docManager;
    this._ui         = ui;
    this._appState   = appState;
    this._onDocAdded = onDocAdded;

    this._fileInput   = document.getElementById('fileInput');
    this._dropOverlay = document.getElementById('dropOverlay');
    this._dragCounter = 0;
    this._processing  = false;   // prevent concurrent uploads

    if (!this._fileInput) {
      debugError('UPLOAD', 'fileInput element not found in DOM — upload will not work!');
      return;
    }

    debugLog('UPLOAD', 'UploadService initialized, binding events…');
    this._bindEvents();
  }

  _bindEvents() {
    var self = this;

    // ── File input change ────────────────────────────────────
    this._fileInput.addEventListener('change', function(e) {
      debugLog('UPLOAD', 'File input change event fired. Files: ' + (self._fileInput.files ? self._fileInput.files.length : 0));
      var files = Array.from(self._fileInput.files || []);
      // Reset so the same file can be re-selected
      self._fileInput.value = '';
      if (files.length) {
        self._processFiles(files);
      } else {
        debugWarn('UPLOAD', 'Change event fired but no files selected');
      }
    });

    // ── Drag-and-drop on the whole document ─────────────────
    document.addEventListener('dragenter', function(e) {
      if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        self._dragCounter++;
        if (self._dropOverlay) self._dropOverlay.classList.add('active');
        e.preventDefault();
      }
    });

    document.addEventListener('dragleave', function(e) {
      self._dragCounter = Math.max(0, self._dragCounter - 1);
      if (self._dragCounter === 0 && self._dropOverlay) {
        self._dropOverlay.classList.remove('active');
      }
    });

    document.addEventListener('dragover', function(e) {
      if (e.dataTransfer && e.dataTransfer.types && e.dataTransfer.types.includes('Files')) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
    });

    document.addEventListener('drop', function(e) {
      e.preventDefault();
      self._dragCounter = 0;
      if (self._dropOverlay) self._dropOverlay.classList.remove('active');

      var files = Array.from((e.dataTransfer && e.dataTransfer.files) || []);
      debugLog('UPLOAD', 'Drop event: ' + files.length + ' file(s) dropped');
      if (files.length) {
        self._processFiles(files);
      }
    });

    debugLog('UPLOAD', 'All upload event listeners bound successfully');
  }

  _processFiles(files) {
    var self = this;
    debugLog('UPLOAD', 'Processing ' + files.length + ' file(s): ' + files.map(function(f) { return f.name; }).join(', '));
    // Process sequentially to avoid UI race conditions
    files.reduce(function(chain, file) {
      return chain.then(function() { return self._processOne(file); });
    }, Promise.resolve());
  }

  async _processOne(file) {
    var ext = (file.name.split('.').pop() || '').toLowerCase();

    // ── Step 1: Document Selected ──────────────────────────
    debugLog('UPLOAD', '[1/6] Document selected: "' + file.name + '" (' + (file.size/1024).toFixed(1) + ' KB, .' + ext + ')');
    this._appState.set('uploading', file.name);

    // ── Validate file type ─────────────────────────────────
    if (!SUPPORTED_EXTS.has(ext)) {
      var msg = 'Unsupported file type ".' + ext + '". Supported: PDF, DOCX, XLSX, TXT, MD, CSV, JSON, XML';
      debugError('UPLOAD', msg);
      this._onDocAdded(null, { name: file.name, warning: msg });
      return;
    }

    // ── Validate file size (max 50 MB) ─────────────────────
    var MAX_SIZE = 50 * 1024 * 1024;
    if (file.size > MAX_SIZE) {
      var sizeMsg = 'File too large (' + (file.size / 1024 / 1024).toFixed(1) + ' MB). Maximum is 50 MB.';
      debugError('UPLOAD', sizeMsg);
      this._onDocAdded(null, { name: file.name, warning: sizeMsg });
      return;
    }

    this._ui.showParseProgress(file.name);
    this._appState.set('parsing', file.name);

    try {
      // ── Step 2: Reading File ─────────────────────────────
      debugLog('UPLOAD', '[2/6] Reading file: "' + file.name + '"');

      // ── Step 3: Parsing Document ─────────────────────────
      debugLog('UPLOAD', '[3/6] Parsing document: .' + ext);
      var parsed;

      if (ext === 'pdf') {
        parsed = await parsePdf(file);
      } else if (ext === 'docx' || ext === 'doc') {
        parsed = await parseDocx(file);
      } else if (ext === 'xlsx' || ext === 'xls') {
        parsed = await parseExcel(file);
      } else if (ext === 'csv') {
        parsed = await parseCsv(file);
      } else {
        // txt, md, json, xml, html → plain text parser
        parsed = await parseText(file);
      }

      // ── Step 4: Extracting Text ──────────────────────────
      var wordCount = (parsed.rawText || '').trim().split(/\s+/).length;
      debugLog('UPLOAD', '[4/6] Text extracted: ~' + wordCount.toLocaleString() + ' words');

      if (!parsed.rawText || !parsed.rawText.trim()) {
        throw new Error('EMPTY: No readable text content found in the document.');
      }

      // ── Step 5: Creating Chunks (via DocumentManager) ────
      debugLog('UPLOAD', '[5/6] Creating RAG chunks…');
      this._appState.set('indexing');

      var doc = this._docManager.upsert(parsed);
      var chunkCount = (doc.chunks || []).length;

      // ── Step 6: RAG Ready ────────────────────────────────
      debugLog('UPLOAD', '[6/6] RAG index ready: "' + doc.name + '" → ' + chunkCount + ' chunks indexed');
      console.log('[DAA] ✅ Document pipeline complete: "' + doc.name + '" | words:' + doc.words + ' | chunks:' + chunkCount);

      if (chunkCount === 0) {
        debugWarn('UPLOAD', 'Document parsed but produced 0 chunks — text may be too short');
      }

      this._onDocAdded(doc, null);

    } catch (err) {
      var errMsg = err.message || String(err);
      debugError('UPLOAD', 'Pipeline failed for "' + file.name + '": ' + errMsg, err);

      var isNoText  = errMsg.startsWith('NO_TEXT');
      var isEmpty   = errMsg.startsWith('EMPTY');
      var isNetwork = errMsg.toLowerCase().includes('network') || errMsg.toLowerCase().includes('fetch');

      var userMsg;
      if (isNoText) {
        userMsg = 'This PDF contains no extractable text (may be a scanned image-only PDF).';
      } else if (isEmpty) {
        userMsg = 'No readable content found in this file. The document may be empty.';
      } else if (typeof mammoth === 'undefined' && (ext === 'doc' || ext === 'docx')) {
        userMsg = 'mammoth.js library failed to load. Check your internet connection and reload the page.';
      } else if (typeof pdfjsLib === 'undefined' && ext === 'pdf') {
        userMsg = 'pdf.js library failed to load. Check your internet connection and reload the page.';
      } else if (typeof XLSX === 'undefined' && (ext === 'xlsx' || ext === 'xls')) {
        userMsg = 'SheetJS library failed to load. Check your internet connection and reload the page.';
      } else {
        userMsg = 'Unable to parse document: ' + errMsg;
      }

      this._onDocAdded(null, { name: file.name, warning: userMsg });

    } finally {
      this._ui.hideParseProgress();
    }
  }
}

window.UploadService = UploadService;
