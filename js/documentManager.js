/**
 * documentManager.js
 * Manages the in-memory document store.
 */

class DocumentManager {
  constructor() {
    this._docs = [];
  }

  upsert(doc) {
    debugLog('DOCMGR', '[Creating Chunks] Building RAG chunks for "' + doc.name + '"…');

    if (!doc.rawText || !doc.rawText.trim()) {
      debugWarn('DOCMGR', 'Document "' + doc.name + '" has empty rawText — producing 0 chunks');
    }

    var chunks = this._buildChunks(doc.rawText || '', doc.pages);
    var wordCount = (doc.rawText || '').trim().split(/\s+/).filter(function(w) { return w; }).length;

    var entry = {
      name:    doc.name,
      ext:     doc.ext || 'txt',
      rawText: doc.rawText || '',
      html:    doc.html || null,
      words:   wordCount,
      pages:   doc.pages || null,
      chunks:  chunks,
    };

    debugLog('DOCMGR', '[Building Vector Store] "' + doc.name + '" → words:' + wordCount + ', chunks:' + chunks.length);

    var idx = this._docs.findIndex(function(d) { return d.name === doc.name; });
    if (idx >= 0) {
      debugLog('DOCMGR', 'Replacing existing document: "' + doc.name + '"');
      this._docs[idx] = entry;
    } else {
      this._docs.push(entry);
    }

    debugLog('DOCMGR', '[Initializing Retriever] Total docs in store: ' + this._docs.length);
    return entry;
  }

  removeAt(idx) {
    var removed = this._docs.splice(idx, 1);
    return removed[0];
  }

  getAll() { return this._docs; }

  get count() { return this._docs.length; }

  _buildChunks(text, pages) {
    var self = this;
    var chunks = [];

    if (pages && pages.length) {
      pages.forEach(function(p) {
        if (!p.text.trim()) return;
        var pageChunks = self._splitText(p.text);
        pageChunks.forEach(function(c, ci) {
          chunks.push({
            text:     c,
            page:     p.page,
            section:  self._detectSection(c),
            chunkIdx: ci,
          });
        });
      });
      return chunks;
    }

    // Check if the document is primarily tabular (CSV/Excel export)
    if (this._isTabularText(text)) {
      return this._buildTabularChunks(text);
    }

    var lines = text.split('\n');
    var currentSection = 'Main Content';
    var buffer = [];
    var estPage = 1;
    var wordCount = 0;

    var flushBuffer = function() {
      var bt = buffer.join(' ').trim();
      if (bt.length > 30) {
        self._splitText(bt).forEach(function(c, ci) {
          chunks.push({ text: c, page: estPage, section: currentSection, chunkIdx: ci });
        });
      }
      buffer = [];
    };

    lines.forEach(function(line) {
      var trimmed = line.trim();
      if (trimmed && self._isHeading(trimmed)) {
        flushBuffer();
        currentSection = trimmed.replace(/^#+\s*/, '').trim() || currentSection;
      } else {
        buffer.push(trimmed);
        wordCount += trimmed.split(/\s+/).length;
        if (wordCount > Config.WORDS_PER_PAGE) { estPage++; wordCount = 0; }
      }
    });

    flushBuffer();
    return chunks;
  }

  /**
   * Detect if the raw text is primarily tabular.
   * Matches CSV (comma-separated), TSV (tab-separated from DOCX table parser),
   * or Excel sheet output.
   */
  _isTabularText(text) {
    var lines = text.split('\n').filter(function(l) { return l.trim().length > 0; });
    if (lines.length < 3) return false;
    var tabularLines = lines.filter(function(l) {
      return (l.match(/,/g) || []).length >= 2 || (l.match(/\t/g) || []).length >= 1;
    });
    return tabularLines.length / lines.length > 0.5;
  }

  /**
   * Build structured chunks from tabular content.
   * Handles three input formats:
   *   1. Tab-separated rows from docxParser (DOCX tables)
   *   2. CSV rows from csvParser / excelParser
   *   3. Excel sheet blocks with "=== Sheet: Name ===" markers
   *
   * For DOCX tables: detects table boundaries by watching for rows whose
   * tab-count changes — a new table starts when cell count drops/changes
   * significantly. The first row of each table block is treated as headers.
   *
   * Output: "Col1: Val1. Col2: Val2." natural-language rows, grouped into
   * chunks of up to 8 rows, with a schema chunk per table/section.
   */
  _buildTabularChunks(text) {
    var chunks = [];
    var self   = this;

    // ── Path 1: Excel sheet blocks ──────────────────────────────────────────
    var hasSheetMarkers = /^=== Sheet:/m.test(text);
    if (hasSheetMarkers) {
      var sheetBlocks = text.split(/^=== Sheet:.*===$/m).filter(function(b) { return b.trim(); });
      var sheetNames  = [];
      var sheetMatches = text.match(/^=== Sheet: (.+) ===$/mg) || [];
      sheetMatches.forEach(function(m) {
        sheetNames.push(m.replace(/^=== Sheet: /, '').replace(/ ===$/, '').trim());
      });
      sheetBlocks.forEach(function(block, bi) {
        var label = sheetNames[bi] || ('Sheet ' + (bi + 1));
        self._buildChunksFromRows(block, label, chunks, 'csv');
      });
      debugLog('DOCMGR', '_buildTabularChunks (excel): ' + chunks.length + ' chunks');
      return chunks;
    }

    // ── Path 2: DOCX tab-separated rows ─────────────────────────────────────
    var lines = text.split('\n').filter(function(l) { return l.trim().length > 0; });
    var isTabSep = lines.filter(function(l) { return l.includes('\t'); }).length / lines.length > 0.4;

    if (isTabSep) {
      // Group consecutive tab-separated lines into table blocks.
      // A block boundary is a non-tab line (paragraph/heading) or a line
      // whose column count differs by more than 1 from the previous line
      // (signals a new table with different columns).
      var tableBlocks = [];
      var currentBlock = [];
      var prevColCount = 0;

      lines.forEach(function(line) {
        var colCount = (line.match(/\t/g) || []).length + 1;
        var isTabLine = line.includes('\t');

        if (!isTabLine) {
          // Non-tab line: flush current block, start fresh
          if (currentBlock.length >= 2) tableBlocks.push(currentBlock);
          currentBlock = [];
          prevColCount = 0;
          return;
        }

        // New table if column count changes significantly
        if (prevColCount > 0 && Math.abs(colCount - prevColCount) > 1 && currentBlock.length >= 2) {
          tableBlocks.push(currentBlock);
          currentBlock = [];
        }

        currentBlock.push(line);
        prevColCount = colCount;
      });
      if (currentBlock.length >= 2) tableBlocks.push(currentBlock);

      if (tableBlocks.length === 0 && lines.length >= 2) {
        tableBlocks.push(lines); // fallback: treat all as one table
      }

      tableBlocks.forEach(function(block, bi) {
        var label = 'Table ' + (bi + 1);
        // Try to find a meaningful section label from the first row
        var firstCells = block[0].split('\t').map(function(c) { return c.trim(); });
        if (firstCells.length > 0 && firstCells[0].length > 2 && firstCells[0].length < 50) {
          label = firstCells[0]; // use first cell of header row as section label
        }
        self._buildChunksFromRows(block.join('\n'), label, chunks, 'tsv');
      });

      // If no table blocks found, fall through to CSV path
      if (chunks.length > 0) {
        debugLog('DOCMGR', '_buildTabularChunks (docx-tsv): ' + chunks.length + ' chunks');
        return chunks;
      }
    }

    // ── Path 3: CSV rows (plain comma-separated) ─────────────────────────────
    self._buildChunksFromRows(text, 'Document', chunks, 'csv');
    debugLog('DOCMGR', '_buildTabularChunks (csv): ' + chunks.length + ' chunks');
    return chunks;
  }

  /**
   * Parse a block of rows (TSV or CSV) into structured natural-language chunks.
   * First non-empty line is treated as the header row.
   * Each group of up to 8 data rows becomes one chunk.
   */
  _buildChunksFromRows(text, sectionLabel, chunks, format) {
    var self     = this;
    var lines    = text.split('\n').filter(function(l) { return l.trim().length > 0; });
    if (lines.length < 2) return;

    var parseLine = format === 'tsv'
      ? function(l) { return l.split('\t').map(function(c) { return c.trim(); }); }
      : function(l) { return self._parseCsvLine(l); };

    var headers = parseLine(lines[0]).filter(function(h) { return h.trim(); });
    if (!headers.length) return;

    var ROWS_PER_CHUNK = 8;
    var dataLines = lines.slice(1);
    var estPage   = 1;

    for (var ri = 0; ri < dataLines.length; ri += ROWS_PER_CHUNK) {
      var rowGroup    = dataLines.slice(ri, ri + ROWS_PER_CHUNK);
      var naturalLines = [];

      rowGroup.forEach(function(rowLine) {
        var cells = parseLine(rowLine);
        if (!cells.length || cells.every(function(c) { return !c.trim(); })) return;

        // Build "Column: Value. Column: Value." natural-language row
        var pairs = [];
        headers.forEach(function(header, hi) {
          var val = (cells[hi] || '').trim();
          if (val && header) pairs.push(header + ': ' + val);
        });
        if (pairs.length) naturalLines.push(pairs.join('. ') + '.');
      });

      if (!naturalLines.length) continue;

      var chunkText = '[' + sectionLabel + ' | Rows ' +
        (ri + 1) + '–' + Math.min(ri + ROWS_PER_CHUNK, dataLines.length) + ']\n' +
        naturalLines.join('\n');

      chunks.push({
        text:     chunkText,
        page:     estPage++,
        section:  sectionLabel,
        chunkIdx: Math.floor(ri / ROWS_PER_CHUNK),
        isTable:  true,
        headers:  headers,
      });
    }

    // Schema chunk — allows column-name queries to match this table
    if (headers.length) {
      chunks.unshift({
        text:     '[' + sectionLabel + ' | Schema] Columns: ' + headers.join(', ') +
                  '. Total rows: ' + dataLines.length + '.',
        page:     0,
        section:  sectionLabel + ' (Schema)',
        chunkIdx: -1,
        isTable:  true,
        headers:  headers,
      });
    }
  }

  /**
   * Parse a single CSV line respecting quoted fields.
   */
  _parseCsvLine(line) {
    var result = [];
    var current = '';
    var inQuotes = false;
    for (var i = 0; i < line.length; i++) {
      var ch = line[i];
      if (ch === '"') {
        inQuotes = !inQuotes;
      } else if (ch === ',' && !inQuotes) {
        result.push(current);
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current);
    return result;
  }

  _splitText(text) {
    var words = text.split(/\s+/).filter(function(w) { return w.length > 0; });
    var chunks = [];
    var i = 0;
    var size    = Config.CHUNK_SIZE_WORDS;
    var overlap = Config.CHUNK_OVERLAP_WORDS;
    while (i < words.length) {
      var chunk = words.slice(i, i + size).join(' ');
      if (chunk.trim()) chunks.push(chunk);
      i += size - overlap;
      if (i >= words.length) break;
    }
    return chunks;
  }

  _isHeading(line) {
    return /^#{1,4}\s/.test(line) ||
           /^[A-Z][A-Z0-9 \-/]{4,60}$/.test(line) ||
           (/^[A-Z]/.test(line) && line.length < 80 && !line.includes('.') && line.split(' ').length <= 8);
  }

  _detectSection(text) {
    var first = text.slice(0, 100);
    var m = first.match(/^([A-Z][A-Za-z0-9 \-/]{3,50})[.:\n]/);
    return m ? m[1].trim() : 'General';
  }
}

window.DocumentManager = DocumentManager;
