/**
 * ui.js
 * UI utility service.
 */

class UIService {
  constructor() {
    this._toastEl    = document.getElementById('toast');
    this._chatStatus = document.getElementById('chatStatus');
    this._docList    = document.getElementById('docList');
    this._charCount  = document.getElementById('charCount');
    this._inputField = document.getElementById('inputField');
    this._toastTimer = null;

    this._bindTextareaResize();
  }

  showToast(msg, type) {
    type = type || '';
    clearTimeout(this._toastTimer);
    this._toastEl.textContent = msg;
    var cls = ['toast', 'show'];
    if (type === 'error') cls.push('toast-error');
    if (type === 'ok')    cls.push('toast-ok');
    this._toastEl.className = cls.join(' ');
    var self = this;
    this._toastTimer = setTimeout(function() {
      self._toastEl.className = 'toast';
    }, 3400);
  }

  setChatStatus(count) {
    var dot = '<span class="status-dot' + (count === 0 ? ' offline' : '') + '"></span>';
    this._chatStatus.innerHTML = count === 0
      ? dot + 'Ready — awaiting document upload'
      : dot + count + ' document' + (count > 1 ? 's' : '') + ' loaded — ready to analyze';
  }

  renderDocList(docs, onRemove) {
    this._docList.innerHTML = '';
    if (!docs.length) {
      this._docList.innerHTML = '<li class="no-docs">No documents uploaded</li>';
      return;
    }
    docs.forEach(function(doc, i) {
      var li = document.createElement('li');
      li.className = 'doc-item';
      li.innerHTML =
        '<span class="doc-item-icon">' +
        '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
        '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/>' +
        '<polyline points="14 2 14 8 20 8"/></svg></span>' +
        '<div class="doc-info">' +
        '<span class="doc-name" title="' + escHtml(doc.name) + '">' + escHtml(doc.name) + '</span>' +
        '<span class="doc-meta">' + doc.ext.toUpperCase() + ' · ~' + (doc.words || 0).toLocaleString() + ' words</span>' +
        '</div>' +
        '<span class="doc-chunks-badge">' + (doc.chunks || []).length + 'c</span>' +
        '<button class="doc-remove" data-i="' + i + '" title="Remove document" aria-label="Remove ' + escHtml(doc.name) + '">&times;</button>';
      this._docList.appendChild(li);
    }, this);

    this._docList.querySelectorAll('.doc-remove').forEach(function(btn) {
      btn.addEventListener('click', function() {
        var idx = parseInt(btn.getAttribute('data-i'), 10);
        onRemove(idx);
      });
    });
  }

  _bindTextareaResize() {
    if (!this._inputField) return;
    var self = this;
    this._inputField.addEventListener('input', function() {
      var len = self._inputField.value.length;
      if (self._charCount) self._charCount.textContent = len > 0 ? len : '';
      self._inputField.style.height = 'auto';
      self._inputField.style.height = Math.min(self._inputField.scrollHeight, 130) + 'px';
    });
  }

  showParseProgress(filename) {
    var el = document.getElementById('parseProgress');
    if (!el) return;
    el.innerHTML = '<span class="parse-spinner"></span> Parsing ' + escHtml(filename) + '…';
    el.classList.add('active');
    debugLog('UI', 'Parse progress shown: "' + filename + '"');
  }

  hideParseProgress() {
    var el = document.getElementById('parseProgress');
    if (el) el.classList.remove('active');
  }

  showInlineError(msg) {
    var existing = document.getElementById('daa-inline-error');
    if (existing) existing.remove();
    var div = document.createElement('div');
    div.id = 'daa-inline-error';
    div.style.cssText = [
      'position:fixed','bottom:80px','left:50%','transform:translateX(-50%)',
      'background:var(--danger)','color:#fff','padding:14px 24px',
      'border-radius:var(--radius)','font-size:13px','font-weight:500',
      'z-index:9997','max-width:90vw','text-align:center',
      'box-shadow:0 6px 24px rgba(220,38,38,0.4)',
    ].join(';');
    div.textContent = msg;
    document.body.appendChild(div);
    setTimeout(function() { div.remove(); }, 8000);
  }
}

window.UIService = UIService;
