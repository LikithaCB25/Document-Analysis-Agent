/**
 * sourceAttribution.js
 * Source Attribution Service.
 */

class SourceAttribution {

  buildSourceCards(chunks) {
    if (!chunks || !chunks.length) return '';

    var byDoc = {};
    chunks.forEach(function(item) {
      var chunk = item.chunk, doc = item.doc;
      if (!byDoc[doc.name]) byDoc[doc.name] = [];
      if (!byDoc[doc.name].find(function(e) { return e.page === chunk.page && e.section === chunk.section; })) {
        byDoc[doc.name].push({ page: chunk.page, section: chunk.section });
      }
    });

    var cards = Object.entries(byDoc).map(function(entry, idx) {
      var docName = entry[0], locs = entry[1];
      var locLines = locs.map(function(loc) {
        var section = loc.section && loc.section !== 'General' && loc.section !== 'Main Content'
          ? '<div class="source-line"><span class="source-line-label">Section</span><span class="source-line-value">' + escHtml(loc.section) + '</span></div>'
          : '';
        return '<div class="source-line"><span class="source-line-label">Page</span><span class="source-line-value">' + loc.page + '</span></div>' + section;
      }).join('<hr style="margin:4px 0;border:none;border-top:1px solid var(--accent-bd)">');

      var cardId = 'sc-' + Date.now() + '-' + idx;
      return '<div class="source-card" id="' + cardId + '">' +
        '<div class="source-card-header">' +
        '<span class="source-card-icon">📄</span>' +
        '<span class="source-card-filename">' + escHtml(docName) + '</span>' +
        '<span class="source-card-toggle">▾</span>' +
        '</div>' +
        '<div class="source-card-body">' + locLines + '</div>' +
        '</div>';
    });

    return '<div class="source-cards">' + cards.join('') + '</div>';
  }

  inlineTag(docName, page, section) {
    var label = escHtml(docName);
    if (page) label += ' · p.' + page;
    if (section && section !== 'General' && section !== 'Main Content') {
      label += ' · ' + escHtml(section);
    }
    return '<span class="source-tag">📄 ' + label + '</span>';
  }

  buildSourcesBlock(chunks) {
    var cards = this.buildSourceCards(chunks);
    if (!cards) return '';
    return '<div class="report-section-heading">Sources</div>' + cards;
  }
}

window.SourceAttribution = SourceAttribution;
