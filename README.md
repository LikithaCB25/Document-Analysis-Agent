# Document Analysis AI Assistant

Enterprise-grade document analysis assistant with a full RAG (Retrieval-Augmented Generation) pipeline. Runs entirely in the browser — no server required.

---

## Project Structure

```
DocumentAnalysisAssistant/
│
├── index.html              # Application entry point (layout only, no inline JS/CSS)
│
├── css/
│   ├── main.css            # Global tokens, reset, layout, header, footer, toast, print
│   ├── chat.css            # Chat pane, messages, bubbles, input bar, chips
│   ├── sidebar.css         # Sidebar panels, doc list, rules, report structure
│   ├── upload.css          # Upload zone, progress indicator, drag-drop overlay
│   ├── report.css          # Report tables, source cards, findings list, evidence
│   ├── darkmode.css        # Dark theme CSS variable overrides
│   └── responsive.css      # Mobile and tablet breakpoints
│
├── js/
│   ├── app.js              # Bootstrap — wires all services together
│   ├── config.js           # Centralized configuration (model, chunk sizes, etc.)
│   ├── utils.js            # Pure utility functions (escHtml, uid, etc.)
│   ├── darkMode.js         # Dark/light theme toggle with localStorage persistence
│   ├── ui.js               # UI service (toast, status bar, doc list, char count)
│   ├── upload.js           # Upload orchestration (file input + drag-drop)
│   ├── documentManager.js  # Document store + RAG chunking engine
│   ├── ragEngine.js        # RAG pipeline orchestrator (main entry point)
│   ├── retrieval.js        # Document selection + chunk retrieval with scoring
│   ├── promptBuilder.js    # Enterprise LLM system prompt construction
│   ├── apiClient.js        # LLM API client (streaming, OpenAI-compatible)
│   ├── responseFormatter.js# Dynamic HTML formatter + built-in fallback generator
│   ├── sourceAttribution.js# Source cards and inline citation tags
│   ├── chat.js             # Chat service (send, streaming, typing indicator)
│   ├── exportService.js    # Unified export coordinator
│   ├── exportPdf.js        # PDF export via browser print
│   └── exportWord.js       # Word (.doc) export via WordprocessingML
│
├── parsers/
│   ├── pdfParser.js        # PDF → per-page text (pdf.js)
│   ├── docxParser.js       # DOCX → plain text + HTML preview (mammoth.js)
│   ├── excelParser.js      # XLSX → CSV text + HTML tables (SheetJS)
│   ├── csvParser.js        # CSV → text + HTML table preview
│   └── textParser.js       # TXT, MD, JSON, XML → plain text
│
└── assets/                 # Static assets (icons, images)
```

---

## Architecture

The application follows a **service-based architecture**:

```
User Question
  ↓
ChatService._handleSend()
  ↓
RAGEngine.run()
  ├── Intent Detection       (detectIntent)
  ├── Document Selection     (RetrievalService.selectDocs)
  ├── Chunk Retrieval        (RetrievalService.retrieveChunks)
  ├── Prompt Construction    (PromptBuilder.build)
  ├── LLM Reasoning          (ApiClient.chat  ← if API key configured)
  │     ↓ streaming delta
  ├── Response Formatting    (ResponseFormatter.formatLLMResponse)
  └── Source Attribution     (SourceAttribution.buildSourceCards)
        ↓
  ChatService._finalizeStreamBubble()
```

If no LLM API key is provided, `ResponseFormatter.generateBuiltIn()` synthesizes intelligent answers from retrieved chunks using local analysis — no external calls.

---

## Features

### RAG Pipeline
- **Intelligent document selection**: explicitly named document → keyword scoring → auto-select
- **Semantic chunk retrieval**: keyword + section + positional scoring
- **Context re-ranking**: deduplication of adjacent-page chunks
- **Streaming responses**: incremental output rendered in real time

### Response Quality
- LLM rewrites retrieved content in clear business language (never copies verbatim)
- Built-in fallback synthesizer produces business-friendly answers locally
- Dynamic format selection: summaries as paragraphs, findings as ✔ bullets, steps as numbered lists, risks as tables

### Source Attribution
- Grouped source cards (one card per document, not per sentence)
- Each card shows: Document name · Pages · Sections
- Expandable card UI — click to see detail

### Document Support
- PDF (with true per-page chunking via pdf.js)
- DOCX / DOC (mammoth.js, preserves heading structure)
- XLSX / XLS (SheetJS, all sheets)
- CSV (structured preview)
- TXT, MD, JSON, XML (plain text)

### Export
- Per-message: PDF (browser print), Word (.doc), Copy to clipboard
- Export All: full session to PDF or Word document

### UI/UX
- Dark mode (toggle, persisted via localStorage)
- Responsive layout (tablet + mobile breakpoints)
- Drag-and-drop file upload
- Thinking/streaming indicator
- Suggestion chips

---

## Getting Started

### Option 1 — Open directly (no server)

Because the app uses ES6 modules (`type="module"`) you need to serve from a local server:

```bash
# Python 3
python -m http.server 8080

# Node.js (npx)
npx serve .

# VS Code
# Use the "Live Server" extension and open index.html
```

Then open: `http://localhost:8080`

### Option 2 — Double-click (limited)

Opening `index.html` directly via `file://` will fail due to browser CORS restrictions on ES6 module imports. Use a local server.

---

## Analysis Engine

The application uses a fully built-in RAG engine. No API keys or external services are required:

| Component | What it does |
|---|---|
| **Document Selection** | Identifies the most relevant document for the query (explicit name → keyword scoring → auto-select) |
| **Chunk Retrieval** | Scores and ranks text chunks by relevance (keyword hits + section weight + position bonus) |
| **Response Synthesis** | Rewrites retrieved content into clear, business-friendly language — never copy-pastes verbatim |
| **Source Attribution** | Every response cites Document Name · Page · Section |

All processing happens **entirely in the browser** — no data leaves your machine.

---

## Security & Privacy

- All document parsing happens **in the browser** — files are never uploaded to any server
- If LLM mode is enabled, only the retrieved chunks (not the full document) are sent to OpenAI
- The API key is stored in `sessionStorage` only — cleared when the tab is closed

---

## Browser Requirements

- Modern Chromium-based browser (Chrome 90+, Edge 90+) or Firefox 90+
- Safari 15+ (ES6 module support required)

---

*Built with IBM Bob — Enterprise Document Analysis AI Assistant*
