/**
 * promptBuilder.js
 * Constructs the system prompt and user message for the LLM.
 *
 * Pipeline alignment:
 *   [Step 5] LLM Analysis & Reasoning
 *   [Step 6] Generate Natural Language Answer
 *   [Step 7] Evidence is attached separately — never mixed into the answer body
 *
 * Key design:
 *   • System prompt  → establishes the strict analyst persona and rules
 *   • User message   → contains the retrieved evidence + the question +
 *                      an explicit Analyze → Reason → Summarize → Rewrite → Answer
 *                      instruction chain that prevents chunk regurgitation
 *   • Evidence block → always rendered separately after the answer
 */

class PromptBuilder {

  build(chunks, intent, query) {
    const context        = this._buildEvidenceBlock(chunks);
    const hasTableChunks = chunks.some(function(c) { return c.chunk && c.chunk.isTable; });
    const system         = this._systemPrompt(intent, hasTableChunks);
    const userMessage    = this._buildUserMessage(query, intent, context);
    return { system: system, context: userMessage };
  }

  // ─── SYSTEM PROMPT ───────────────────────────────────────────────────────────
  // Sets the immutable persona and laws. Never changes per-query.

  _systemPrompt(intent, hasTableChunks) {
    var lines = [
      '## ROLE',
      'You are a senior Business Document Analyst AI.',
      'Your only job is to read the document evidence and answer the user\'s question in',
      'clear, professional business language.',
      'You think like a consultant — you analyze, reason, and explain.',
      'You do NOT copy documents. You do NOT dump tables. You NEVER regurgitate retrieved text.',
      '',
      '## LAWS — NEVER BREAK THESE',
      '1. Use ONLY information from the DOCUMENT EVIDENCE section. Zero external knowledge.',
      '2. NEVER copy or reproduce any text from the document verbatim.',
      '3. NEVER output raw table rows, CSV data, "Column: Value" pairs, or chunk text.',
      '4. NEVER include unrelated document content in your answer.',
      '5. NEVER repeat the same point twice.',
      '6. If the answer is absent from the evidence: say "This information is not available in the uploaded document."',
      '7. Never fabricate. Never guess. Never extrapolate.',
      '8. Preserve exact factual values — numbers, codes, names, dates, process IDs.',
      '',
      '## ANSWER GENERATION PROCESS',
      'Before generating the response:',
      '1. Read all retrieved chunks.',
      '2. Identify only information relevant to the user\'s question.',
      '3. Ignore unrelated information.',
      '4. If the retrieved content contains tables, understand the relationships between rows and columns.',
      '5. Generate a completely new answer in your own words.',
      '6. Never expose retrieved chunks.',
      '7. Never expose raw document text.',
      '8. Never copy document paragraphs.',
      '9. Answer exactly what the user asked.',
      '10. Keep the answer concise, professional and business-friendly.',
    ];

    // Table rules apply always — PDF/DOCX docs also contain table-like text
    lines.push('');
    lines.push('## TABLE / STRUCTURED DATA RULES');
    lines.push('• Evidence may contain tables or structured data rows. Treat them as a dataset to reason from.');
    if (hasTableChunks) {
      lines.push('• Rows are formatted as "Column: Value. Column: Value." — read all rows to understand the full picture.');
    }
    lines.push('• If the user asks about a specific field or column: extract ONLY the values relevant to their question.');
    lines.push('• If the user asks a scenario question (e.g. "Can I rerun?"): find the matching rows, read the action/resolution column, and explain the answer in plain language.');
    lines.push('• NEVER output raw table rows, CSV data, or "Column: Value" pairs in your response.');
    lines.push('• NEVER reproduce the entire table unless the user explicitly asks to view the table.');
    lines.push('• Understand the table. Identify the relevant rows. Understand relationships between columns. Extract only information required to answer the user\'s question.');
    lines.push('• Generate a concise business explanation in natural language. Do not convert every row into text.');

    lines.push('');
    lines.push('## OUTPUT FORMAT');
    lines.push(this._formatInstructions(intent));
    lines.push('');
    lines.push('## TONE');
    lines.push('Professional, concise, business-friendly. Like a senior consultant to a colleague.');
    lines.push('Short unless the user asked for detail. No filler. No academic language.');

    return lines.join('\n');
  }

  // ─── USER MESSAGE ─────────────────────────────────────────────────────────────
  // Contains: evidence block → user question → explicit pipeline task instructions.
  // The task instructions enforce the Analyze→Reason→Summarize→Rewrite→Answer chain.

  _buildUserMessage(query, intent, evidenceBlock) {
    return [
      '## DOCUMENT EVIDENCE',
      '(Retrieved from the uploaded document. Use as reference only — do NOT copy into your answer.)',
      '──────────────────────────────────────────',
      evidenceBlock,
      '──────────────────────────────────────────',
      '',
      '## USER QUESTION',
      query,
      '',
      '## PIPELINE INSTRUCTIONS',
      'Follow these steps in order. Only output the final answer — not your reasoning.',
      '',
      'Step 1 – Analyze:',
      '  Read all the evidence above. Understand what the document says about this topic.',
      '',
      'Step 2 – Reason:',
      '  Identify which evidence sections directly answer "' + query + '".',
      '  Discard all evidence that is unrelated to this question.',
      '',
      'Step 3 – Summarize:',
      '  From the relevant sections, extract only the key facts needed to answer the question.',
      '  Do NOT include every detail — only what the user asked for.',
      '  If the evidence contains tables, understand row/column relationships. Do not list every row.',
      '',
      'Step 4 – Rewrite:',
      '  Write your answer from scratch in professional business language.',
      '  Do NOT quote, copy, or paraphrase the document text. Rewrite entirely in your own words.',
      '  Do NOT output table rows, CSV data, or raw column values.',
      '  Do NOT concatenate retrieved chunks.',
      '  Do NOT expose raw RAG output.',
      '',
      'Step 5 – Answer:',
      '  Output the final answer using the required format.',
      '  End with an "**Evidence:**" section citing only the document name, page, and section.',
      '  End with a "**Confidence:**" rating: High, Medium, or Low.',
    ].join('\n');
  }

  // ─── FORMAT INSTRUCTIONS ─────────────────────────────────────────────────────

  _formatInstructions(intent) {
    var map = {
      full_report:
        'Use exactly 8 sections with ### headings:\n' +
        '### 1. Executive Summary\n' +
        '### 2. Key Findings\n' +
        '### 3. Root Cause / Core Issue\n' +
        '### 4. Solutions / Recommendations\n' +
        '### 5. Preventive Actions\n' +
        '### 6. Risks & Gaps\n' +
        '### 7. Supporting Evidence\n' +
        '### 8. Conclusion\n' +
        'Each section: 2–5 sentences of synthesized insight. No raw document text. ' +
        'End with **Evidence:** and **Confidence:**.',

      summary:
        'Write 2–4 paragraphs of flowing prose (no bullets). Cover what the document is about, ' +
        'the main process or topic, and key outcomes. No raw data. ' +
        'End with **Evidence:** and **Confidence:**.',

      findings:
        'List up to 7 key findings. Each starts with "✔ " and is one business-insight sentence. ' +
        'No copied text. End with **Evidence:** and **Confidence:**.',

      solutions:
        'Numbered list. Each item: one imperative action sentence + one rationale sentence. ' +
        'End with **Evidence:** and **Confidence:**.',

      preventive:
        'Numbered list of preventive actions. Each: one imperative sentence. ' +
        'End with **Evidence:** and **Confidence:**.',

      risks:
        'List up to 6 risks or gaps. Each starts with a number and is one concise business-insight sentence ' +
        'explaining the risk in plain language. Do not create a markdown table. ' +
        'End with **Evidence:** and **Confidence:**.',

      evidence:
        'Up to 4 supporting quotes in > blockquote format. Source after each. ' +
        'End with **Evidence:** and **Confidence:**.',

      conclusion:
        '1–2 paragraphs synthesizing the overall conclusion and takeaway. ' +
        'No fact-listing — interpret the meaning. ' +
        'End with **Evidence:** and **Confidence:**.',

      compare:
        'Write a short paragraph on similarities and differences between the documents. ' +
        'Then list key comparison points as a numbered list. ' +
        'Do not create a markdown table unless the user explicitly requests one. ' +
        'End with **Evidence:** and **Confidence:**.',

      targeted:
        'FORMAT\n\n' +
        'Answer the user\'s question directly in one or two sentences.\n\n' +
        'Then provide a short explanation if required.\n\n' +
        'If the answer depends on conditions, clearly explain those conditions.\n\n' +
        'Do not include unrelated information.\n\n' +
        'Use this exact structure:\n\n' +
        '**Answer:**\n' +
        '[Direct answer in 1–2 sentences. State what the document says about this.]\n\n' +
        '**Explanation:**\n' +
        '[2–3 sentences of business context explaining why/how, based on the document. Omit if not needed.]\n\n' +
        '**Important Conditions:**\n' +
        '[Any exceptions, caveats, or conditions from the document. Omit this section if none exist.]\n\n' +
        '**Evidence:**\n' +
        '[Document Name · Page number · Section name]\n\n' +
        '**Confidence:** [High / Medium / Low]',
    };
    return map[intent] || map.targeted;
  }

  // ─── EVIDENCE BLOCK BUILDER ──────────────────────────────────────────────────
  // Formats the filtered chunks as clearly labelled reference blocks.
  // These are presented to the LLM as "evidence to reason from" — not as
  // content to copy. Each chunk is labelled with document, page, and section.

  _buildEvidenceBlock(chunks) {
    if (!chunks.length) return 'No relevant content retrieved from the document.';

    var byDoc = {};
    chunks.forEach(function(item) {
      var name = item.doc.name;
      if (!byDoc[name]) byDoc[name] = [];
      byDoc[name].push(item.chunk);
    });

    var parts = [];
    Object.entries(byDoc).forEach(function(entry) {
      var docName   = entry[0];
      var docChunks = entry[1];
      parts.push('Document: ' + docName);
      docChunks.forEach(function(chunk, idx) {
        var loc = 'Page ' + chunk.page +
          (chunk.section && chunk.section !== 'General' && chunk.section !== 'Main Content'
            ? ' | ' + chunk.section : '');
        parts.push('[Evidence ' + (idx + 1) + ' — ' + loc + ']\n' + chunk.text);
      });
    });

    return parts.join('\n\n');
  }
}

window.PromptBuilder = PromptBuilder;
