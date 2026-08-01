/**
 * docxParser.js
 * Parses DOCX/DOC files using mammoth.js.
 * Preserves HTML structure for preview and extracts plain text for RAG.
 *
 * Key fix: mammoth converts DOCX tables to <table><tr><td> HTML.
 * Using innerText / textContent on the full HTML collapses all table cells
 * into a single run-on line with no separators — destroying chunk boundaries
 * and producing a single-chunk document.
 *
 * Instead, we walk the HTML DOM node-by-node and insert explicit newlines
 * between block elements (p, li, headings, tr, td, th) so the RAG chunker
 * can split the text into meaningful, correctly-bounded chunks.
 */

/**
 * @param {File} file
 * @returns {Promise<{name: string, rawText: string, html: string, ext: string}>}
 */
async function parseDocx(file) {
  debugLog('PARSER', '[DOCX] Starting: "' + file.name + '" (' + (file.size/1024).toFixed(1) + ' KB)');

  if (typeof mammoth === 'undefined') {
    throw new Error('mammoth.js library not loaded. Check your internet connection and reload the page.');
  }

  var arrayBuffer = await file.arrayBuffer();
  debugLog('PARSER', '[DOCX] ArrayBuffer read: ' + arrayBuffer.byteLength + ' bytes');

  var result = await mammoth.convertToHtml({ arrayBuffer: arrayBuffer });

  if (result.messages && result.messages.length > 0) {
    debugLog('PARSER', '[DOCX] mammoth warnings: ' + result.messages.map(function(m) { return m.message; }).join('; '));
  }

  if (!result.value || !result.value.trim()) {
    throw new Error('EMPTY: No readable content found in this document.');
  }

  // Parse the HTML into a DOM tree and extract structured plain text.
  // This preserves paragraph boundaries, heading lines, and table row/cell
  // separators — critical for the RAG chunker to produce multiple chunks.
  var tmp = document.createElement('div');
  tmp.innerHTML = result.value;
  var rawText = _extractStructuredText(tmp).trim();

  if (!rawText) {
    // Fallback: if structured extraction yields nothing, use textContent
    rawText = (tmp.textContent || '').trim();
  }

  debugLog('PARSER', '[DOCX] Complete: "' + file.name + '" → ' + rawText.split(/\s+/).length + ' words, ' +
    rawText.split('\n').filter(function(l) { return l.trim(); }).length + ' lines');

  return {
    name:    file.name,
    rawText: rawText,
    html:    result.value,
    ext:     file.name.split('.').pop().toLowerCase(),
    pages:   null,  // DOCX has no true page data
  };
}

/**
 * Walk a DOM node tree and produce plain text with meaningful newlines.
 *
 * Rules:
 *  - Block elements (p, h1-h6, div, li, tr) → text + '\n'
 *  - Table cells (td, th) → text + '\t' (tab-separated within a row)
 *  - Table rows (tr) → '\n' after all cells
 *  - Headings → text + '\n' (already a block, but explicitly labelled)
 *  - Text nodes → their text value
 *  - Inline elements (span, a, strong, em) → text only, no extra newlines
 *
 * This ensures each paragraph and each table row becomes a separate line,
 * which is what _buildChunks in documentManager.js needs to detect headings
 * and split the document into multiple chunks.
 */
function _extractStructuredText(node) {
  if (node.nodeType === Node.TEXT_NODE) {
    return node.textContent || '';
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return '';
  }

  var tag = node.tagName.toLowerCase();
  var children = Array.from(node.childNodes);

  // For table rows: collect cells tab-separated, then newline
  if (tag === 'tr') {
    var cells = [];
    children.forEach(function(child) {
      var ctag = child.tagName ? child.tagName.toLowerCase() : '';
      if (ctag === 'td' || ctag === 'th') {
        var cellText = _extractStructuredText(child).trim();
        if (cellText) cells.push(cellText);
      }
    });
    return cells.join('\t') + '\n';
  }

  // For table: just recurse (rows handle their own newlines)
  if (tag === 'table' || tag === 'tbody' || tag === 'thead') {
    return children.map(_extractStructuredText).join('');
  }

  // Recurse into all children for their text
  var inner = children.map(_extractStructuredText).join('');

  // Block-level elements: append a newline after their content
  var blockTags = new Set(['p','div','li','ul','ol','blockquote',
                           'h1','h2','h3','h4','h5','h6','br','hr']);
  if (blockTags.has(tag)) {
    var text = inner.trim();
    return text ? text + '\n' : '\n';
  }

  // Inline elements: just return their inner text
  return inner;
}

window.parseDocx = parseDocx;
