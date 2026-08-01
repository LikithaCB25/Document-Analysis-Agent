/**
 * textParser.js
 * Parses plain-text formats: TXT, MD, CSV, JSON, XML, HTML.
 * No external dependencies — uses the browser's native FileReader.
 */

/**
 * @param {File} file
 * @returns {Promise<{name: string, rawText: string, html: null, ext: string}>}
 */
function parseText(file) {
  var ext = (file.name.split('.').pop() || 'txt').toLowerCase();
  debugLog('PARSER', '[TEXT] Starting: "' + file.name + '" (' + (file.size/1024).toFixed(1) + ' KB, .' + ext + ')');

  return new Promise(function(resolve, reject) {
    var reader = new FileReader();

    reader.onload = function(ev) {
      try {
        var rawText = (ev.target.result || '')
          // Strip non-printable control characters (except \t, \n, \r)
          .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');

        // For JSON: pretty-format for better readability in chunks
        if (ext === 'json') {
          try {
            var parsed = JSON.parse(rawText);
            rawText = JSON.stringify(parsed, null, 2);
            debugLog('PARSER', '[TEXT] JSON parsed and pretty-formatted');
          } catch (_) {
            debugLog('PARSER', '[TEXT] JSON parse failed — treating as plain text');
          }
        }

        if (!rawText.trim()) {
          reject(new Error('EMPTY: No readable content found in this file.'));
          return;
        }

        var wordCount = rawText.trim().split(/\s+/).filter(function(w) { return w; }).length;
        debugLog('PARSER', '[TEXT] Complete: "' + file.name + '" → ' + wordCount + ' words');

        resolve({
          name:    file.name,
          rawText: rawText,
          html:    null,
          ext:     ext,
          pages:   null,
        });
      } catch (err) {
        reject(new Error('Text processing failed for ' + file.name + ': ' + err.message));
      }
    };

    reader.onerror = function() {
      reject(new Error('FileReader failed to read "' + file.name + '". The file may be corrupted or inaccessible.'));
    };

    reader.readAsText(file, 'UTF-8');
  });
}

window.parseText = parseText;
