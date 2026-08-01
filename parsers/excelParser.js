/**
 * excelParser.js
 * Parses XLSX/XLS spreadsheets using SheetJS.
 * Produces both plain-text CSV representation and rendered HTML tables.
 */

/**
 * @param {File} file
 * @returns {Promise<{name: string, rawText: string, html: string, ext: string}>}
 */
async function parseExcel(file) {
  debugLog('PARSER', '[EXCEL] Starting: "' + file.name + '" (' + (file.size/1024).toFixed(1) + ' KB)');

  if (typeof XLSX === 'undefined') {
    throw new Error('SheetJS library not loaded. Check your internet connection and reload the page.');
  }

  var arrayBuffer = await file.arrayBuffer();
  debugLog('PARSER', '[EXCEL] ArrayBuffer read: ' + arrayBuffer.byteLength + ' bytes');

  var wb = XLSX.read(new Uint8Array(arrayBuffer), { type: 'array' });
  debugLog('PARSER', '[EXCEL] Workbook loaded: ' + wb.SheetNames.length + ' sheet(s): ' + wb.SheetNames.join(', '));

  var textOut = '';
  var htmlOut = '';

  for (var si = 0; si < wb.SheetNames.length; si++) {
    var sheetName = wb.SheetNames[si];
    var sheet = wb.Sheets[sheetName];
    var csv   = XLSX.utils.sheet_to_csv(sheet);
    if (!csv.trim()) continue;

    textOut += '=== Sheet: ' + sheetName + ' ===\n' + csv + '\n\n';

    var rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });
    if (!rows.length) continue;

    var tbl = '<p><strong>Sheet: ' + escHtml(sheetName) + '</strong></p>\n<table class="doc-table"><thead><tr>';
    rows[0].forEach(function(h) { tbl += '<th>' + escHtml(String(h)) + '</th>'; });
    tbl += '</tr></thead><tbody>';
    for (var ri = 1; ri < rows.length; ri++) {
      tbl += '<tr>';
      rows[ri].forEach(function(cell) { tbl += '<td>' + escHtml(String(cell)) + '</td>'; });
      tbl += '</tr>';
    }
    tbl += '</tbody></table>';
    htmlOut += tbl;
  }

  if (!textOut.trim()) {
    throw new Error('EMPTY: No data found in this spreadsheet.');
  }

  debugLog('PARSER', '[EXCEL] Complete: "' + file.name + '" → ' + textOut.trim().split(/\s+/).length + ' words across ' + wb.SheetNames.length + ' sheet(s)');

  return {
    name:    file.name,
    rawText: textOut,
    html:    htmlOut,
    ext:     file.name.split('.').pop().toLowerCase(),
    pages:   null,
  };
}

window.parseExcel = parseExcel;
