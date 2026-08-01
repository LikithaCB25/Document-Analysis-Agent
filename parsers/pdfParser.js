/**
 * pdfParser.js
 * Parses PDF files using pdf.js.
 * Returns per-page text objects for RAG chunking with true page numbers.
 */

/**
 * @param {File} file
 * @returns {Promise<{name: string, pages: Array<{page:number, text:string}>, rawText: string, ext: string}>}
 */
async function parsePdf(file) {
  debugLog('PARSER', '[PDF] Starting: "' + file.name + '" (' + (file.size/1024).toFixed(1) + ' KB)');

  if (typeof pdfjsLib === 'undefined') {
    throw new Error('pdf.js library not loaded. Check your internet connection and reload the page.');
  }

  var arrayBuffer = await file.arrayBuffer();
  debugLog('PARSER', '[PDF] ArrayBuffer read: ' + arrayBuffer.byteLength + ' bytes');

  var loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(arrayBuffer) });
  var pdf = await loadingTask.promise;
  debugLog('PARSER', '[PDF] Document loaded: ' + pdf.numPages + ' page(s)');

  var pagePromises = [];
  for (var i = 1; i <= pdf.numPages; i++) {
    pagePromises.push(
      pdf.getPage(i).then(function(pg) {
        return pg.getTextContent().then(function(c) {
          return {
            page: pg.pageNumber,
            text: c.items.map(function(x) { return x.str; }).join(' '),
          };
        });
      })
    );
  }

  var pages = await Promise.all(pagePromises);
  var rawText = pages.map(function(p) { return p.text; }).join('\n\n');

  // Count non-empty pages
  var nonEmpty = pages.filter(function(p) { return p.text.trim().length > 0; }).length;
  debugLog('PARSER', '[PDF] Pages with text: ' + nonEmpty + '/' + pdf.numPages + '. Total chars: ' + rawText.length);

  if (!rawText.trim()) {
    throw new Error('NO_TEXT: This PDF contains no extractable text (may be a scanned image-only PDF).');
  }

  debugLog('PARSER', '[PDF] Complete: "' + file.name + '" → ' + rawText.trim().split(/\s+/).length + ' words across ' + pages.length + ' pages');
  return { name: file.name, pages: pages, rawText: rawText, ext: 'pdf' };
}

window.parsePdf = parsePdf;
