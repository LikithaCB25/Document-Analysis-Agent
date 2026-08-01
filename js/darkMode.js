/**
 * darkMode.js
 * Manages dark/light theme toggling with localStorage persistence.
 */

class DarkMode {
  constructor() {
    this._dark = false;
    this._toggle = document.getElementById('darkToggle');
    this._icon   = document.getElementById('darkIcon');
    this._init();
  }

  _init() {
    var self = this;
    // Restore saved preference
    var saved = localStorage.getItem('daa-theme');
    if (saved === 'dark') this._apply(true);

    if (this._toggle) {
      this._toggle.addEventListener('click', function() { self._apply(!self._dark); });
    }
  }

  _apply(dark) {
    this._dark = dark;
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : '');
    localStorage.setItem('daa-theme', dark ? 'dark' : 'light');
    if (this._icon) {
      this._icon.innerHTML = dark
        ? '<circle cx="12" cy="12" r="5"/>' +
          '<line x1="12" y1="1" x2="12" y2="3"/>' +
          '<line x1="12" y1="21" x2="12" y2="23"/>' +
          '<line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/>' +
          '<line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/>' +
          '<line x1="1" y1="12" x2="3" y2="12"/>' +
          '<line x1="21" y1="12" x2="23" y2="12"/>' +
          '<line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/>' +
          '<line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>'
        : '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>';
      this._icon.setAttribute('stroke-width', '2');
    }
  }

  get isDark() { return this._dark; }
}

window.DarkMode = DarkMode;
