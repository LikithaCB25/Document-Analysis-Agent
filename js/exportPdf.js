/**
 * exportPdf.js
 * PDF Export Service.
 */

class ExportPdfService {
  export(bubbles, meta) {
    document.getElementById('printMeta').textContent =
      'Exported: ' + meta.ts + '   |   Sources: ' + meta.docs;

    var allBotMsgs = document.querySelectorAll('.messages .msg.bot[data-msgid]');
    var toPrint = new Set();

    bubbles.forEach(function(html) {
      allBotMsgs.forEach(function(m) {
        var mid = m.getAttribute('data-msgid');
        var b   = document.getElementById('bubble-' + mid);
        if (b && b.innerHTML === html) toPrint.add(mid);
      });
    });

    allBotMsgs.forEach(function(m) {
      m.style.display = toPrint.has(m.getAttribute('data-msgid')) ? '' : 'none';
    });

    window.print();

    allBotMsgs.forEach(function(m) { m.style.display = ''; });

    return 'PDF print dialog opened. Choose "Save as PDF".';
  }
}

window.ExportPdfService = ExportPdfService;
