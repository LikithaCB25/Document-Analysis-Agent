/**
 * utils.js
 * Pure utility functions shared across all modules.
 */

function escHtml(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function exportFilename(base, ext) {
  const ts = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 16);
  return `${base}_${ts}.${ext}`;
}

function toSentences(text) {
  return text
    .replace(/([.!?])\s+/g, '$1\n')
    .split('\n')
    .map(s => s.trim())
    .filter(s => s.length > 20 && /[a-zA-Z]/.test(s));
}

function toParagraphs(text) {
  return text
    .split(/\n{2,}/)
    .map(p => p.replace(/\n/g, ' ').trim())
    .filter(p => p.length > 40 && /[a-zA-Z]/.test(p));
}

function rewriteSentence(raw) {
  if (!raw) return '';
  let s = raw.trim().replace(/^[\s\-*\u2022\u25cf|>]+/, '').trim();
  if (s.length > 0) s = s.charAt(0).toUpperCase() + s.slice(1);
  if (s.length > 0 && !/[.!?]$/.test(s)) s += '.';
  return s;
}

function uid(prefix) {
  prefix = prefix || 'id';
  return prefix + '-' + Date.now() + '-' + Math.floor(Math.random() * 99999);
}

function dedupeBy(arr, keyFn) {
  const seen = new Set();
  return arr.filter(function(item) {
    const k = keyFn(item);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Escape a string for safe use inside a RegExp constructor.
 */
function escapeRegex(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

window.escHtml        = escHtml;
window.exportFilename = exportFilename;
window.toSentences    = toSentences;
window.toParagraphs   = toParagraphs;
window.rewriteSentence = rewriteSentence;
window.uid            = uid;
window.dedupeBy       = dedupeBy;
window.escapeRegex    = escapeRegex;
