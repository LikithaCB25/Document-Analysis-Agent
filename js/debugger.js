/**
 * debugger.js
 * Centralized debug logging and application state management.
 */

var DEBUG = true;

function debugLog(stage, message, data) {
  if (!DEBUG) return;
  var ts = new Date().toISOString().slice(11, 23);
  var prefix = '[DAA ' + ts + '] [' + stage + ']';
  if (data !== undefined) {
    console.log('%c' + prefix, 'color:#2563eb;font-weight:bold', message, data);
  } else {
    console.log('%c' + prefix, 'color:#2563eb;font-weight:bold', message);
  }
}

function debugError(stage, message, err) {
  var ts = new Date().toISOString().slice(11, 23);
  var prefix = '[DAA ' + ts + '] [' + stage + '] ⛔';
  if (err) {
    console.error('%c' + prefix, 'color:#dc2626;font-weight:bold', message, err);
  } else {
    console.error('%c' + prefix, 'color:#dc2626;font-weight:bold', message);
  }
}

function debugWarn(stage, message, data) {
  if (!DEBUG) return;
  var ts = new Date().toISOString().slice(11, 23);
  var prefix = '[DAA ' + ts + '] [' + stage + '] ⚠';
  console.warn('%c' + prefix, 'color:#b45309;font-weight:bold', message, data !== undefined ? data : '');
}

class AppState {
  constructor(ui) {
    this._ui      = ui;
    this._current = 'no-doc';
    this._history = [];
  }

  set(state, detail) {
    detail = detail || '';
    var prev = this._current;
    this._current = state;
    this._history.push({ state: state, ts: Date.now() });
    debugLog('STATE', prev + ' → ' + state + (detail ? ': ' + detail : ''));
    this._updateUI(state, detail);
  }

  get current() { return this._current; }

  get isReady() {
    return this._current === 'ready' || this._current === 'answering';
  }

  _updateUI(state, detail) {
    var chatStatus = document.getElementById('chatStatus');
    if (!chatStatus) return;

    var configs = {
      'no-doc':    { dot: 'offline', text: 'Ready — awaiting document upload' },
      'uploading': { dot: 'pending', text: 'Uploading…' + (detail ? ' ' + detail : '') },
      'parsing':   { dot: 'pending', text: 'Parsing document…' + (detail ? ' ' + detail : '') },
      'indexing':  { dot: 'pending', text: 'Building RAG index…' },
      'ready':     { dot: '',        text: null },
      'answering': { dot: 'active',  text: 'Analyzing document…' },
      'error':     { dot: 'error',   text: 'Error — see chat for details' },
    };

    var cfg = configs[state];
    if (!cfg) return;
    if (state === 'ready') return;

    chatStatus.innerHTML = '<span class="status-dot ' + cfg.dot + '"></span>' + cfg.text;
  }
}

window.debugLog   = debugLog;
window.debugError = debugError;
window.debugWarn  = debugWarn;
window.AppState   = AppState;
