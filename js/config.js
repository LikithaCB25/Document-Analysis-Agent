/**
 * config.js
 * Application-wide configuration constants and model settings.
 */

window.Config = {
  PREFERRED_MODELS: [
    'gpt-4.1',
    'gpt-4o',
    'gpt-4o-mini',
    'gpt-4-turbo',
  ],

  ACTIVE_MODEL: 'gpt-4o',

  LLM_TEMPERATURE:  0.15,
  LLM_MAX_TOKENS:   2800,
  LLM_STREAM:       true,

  CHUNK_SIZE_WORDS:    200,
  CHUNK_OVERLAP_WORDS:  40,
  TOP_K_TARGETED:         5,   // max chunks sent to LLM for specific questions
  TOP_K_CHUNKS:           5,   // default retrieval cap (targeted/general)
  TOP_K_FULL_REPORT:     15,   // full structured report
  TOP_K_SUMMARY:          8,   // summary
  MIN_CHUNK_SCORE:        2,   // chunks below this score are filtered before LLM
  DOC_SCORE_RATIO:      1.8,

  TYPING_DELAY_MS:  900,
  TOAST_DURATION:  3400,
  WORDS_PER_PAGE:   250,

  EXPORT_FILENAME_PREFIX: 'analysis_report',

  PDFJS_SRC:    'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
  PDFJS_WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
  MAMMOTH_SRC:  'https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js',
  XLSX_SRC:     'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js',

  STOP_WORDS: new Set([
    'the','and','for','that','this','with','are','was','were','been','have','has','had',
    'not','but','from','they','their','which','will','also','can','more','when','its',
    'all','one','two','may','any','our','we','an','or','be','it','as','at','by','is',
    'in','of','to','a','on','if','so','what','how','does','document','about','tell',
    'me','please','show','give','list','find','use','used','using','just','some',
    'than','then','there','these','those','where','who','would','could','should','did',
  ]),
};
