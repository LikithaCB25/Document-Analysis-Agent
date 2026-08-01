/**
 * csvParser.js
 * Parses CSV files as structured text.
 * Delegates to textParser for file reading, adds CSV-specific HTML table preview.
 */

/**
 * @param {File} file
 * @returns {Promise<{name: string, rawText: string, html: string, ext: string}>}
 */
async function parseCsv(file) {
  debugLog('PARSER', '[CSV] Starting: "' + file.name + '"');
  var result = await parseText(file);

  // Build a simple HTML table preview from the CSV content
  var lines = result.rawText.split('\n').filter(function(l) { return l.trim(); });
  if (lines.length < 2) return result;

  var rows = lines.map(function(l) {
    return l.split(',').map(function(c) { return c.trim().replace(/^"|"$/g, ''); });
  });
  var html = '<table class="doc-table"><thead><tr>';
  rows[0].forEach(function(h) { html += '<th>' + escHtml(h) + '</th>'; });
  html += '</tr></thead><tbody>';
  for (var ri = 1; ri < Math.min(rows.length, 500); ri++) {
    html += '<tr>';
    rows[ri].forEach(function(cell) { html += '<td>' + escHtml(cell) + '</td>'; });
    html += '</tr>';
  }
  html += '</tbody></table>';

  debugLog('PARSER', '[CSV] HTML table built: ' + rows.length + ' rows');
  return Object.assign({}, result, { html: html, ext: 'csv' });
}

window.parseCsv = parseCsv;
