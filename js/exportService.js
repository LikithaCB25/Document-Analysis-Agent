/**
 * exportService.js
 * Unified Export Service.
 * Coordinates PDF and Word exports, clipboard copy,
 * and "Export All" operations.
 */

class ExportService {
  constructor() {
    this._pdf  = new ExportPdfService();
    this._word = new ExportWordService();
  }

  /** Export a single bubble's HTML */
  exportSingle(fmt, bubbleHtml, base) {
    base = base || 'response';
    var meta = this._meta([]);
    if (fmt === 'pdf')  this._pdf.export([bubbleHtml], meta);
    if (fmt === 'docx') this._word.export([bubbleHtml], meta, base);
  }

  /** Export all collected bubble HTML */
  exportAll(fmt, bubbles, ui) {
    if (!bubbles.length) {
      ui.showToast('No AI responses to export yet.', 'error');
      return;
    }
    var meta = this._meta(bubbles);
    try {
      if (fmt === 'pdf') {
        var msg = this._pdf.export(bubbles, meta);
        ui.showToast(msg, 'ok');
      }
      if (fmt === 'docx') {
        var msg2 = this._word.export(bubbles, meta, 'all_responses');
        ui.showToast(msg2, 'ok');
      }
    } catch (e) {
      ui.showToast(e.message, 'error');
    }
  }

  /** Copy a bubble's text content to clipboard */
  copyToClipboard(bubble, ui) {
    var self = this;
    var text = (bubble.innerText || bubble.textContent || '').trim();
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text)
        .then(function() { ui.showToast('Response copied to clipboard!', 'ok'); })
        .catch(function() { self._legacyCopy(text, ui); });
    } else {
      this._legacyCopy(text, ui);
    }
  }

  _legacyCopy(text, ui) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.cssText = 'position:fixed;opacity:0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      ui.showToast('Response copied to clipboard!', 'ok');
    } catch (_) {
      ui.showToast('Copy failed — please select and copy manually.', 'error');
    }
    document.body.removeChild(ta);
  }

  _meta(bubbles) {
    var docs = Array.from(
      document.querySelectorAll('#docList .doc-name')
    ).map(function(el) { return el.textContent; }).join(', ') || 'None';
    return {
      ts:   new Date().toLocaleString(),
      docs: docs || 'None',
    };
  }
}

window.ExportService = ExportService;
