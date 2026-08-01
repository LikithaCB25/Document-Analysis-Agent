/**
 * apiClient.js
 * LLM API Service.
 */

class ApiClient {
  constructor() {
    this._apiKey      = '';
    this._activeModel = Config.ACTIVE_MODEL;
    this._bobEndpoint = this._detectBobEndpoint();
  }

  setApiKey(key) { this._apiKey = (key || '').trim(); }
  setModel(model) { this._activeModel = model; }

  get hasCredentials() {
    return !!this._bobEndpoint || this._apiKey.length > 10;
  }

  async chat(system, context, userQuery, callbacks) {
    var onChunk = callbacks.onChunk;
    var onDone  = callbacks.onDone;
    var onError = callbacks.onError;

    // `context` from PromptBuilder.build() is already the complete user message
    // (evidence + question + task scaffold). Pass it as the user turn directly.
    var messages = [
      { role: 'system', content: system },
      { role: 'user',   content: context },
    ];

    var body = {
      model:       this._activeModel,
      messages:    messages,
      temperature: Config.LLM_TEMPERATURE,
      max_tokens:  Config.LLM_MAX_TOKENS,
      stream:      Config.LLM_STREAM,
    };

    try {
      if (this._bobEndpoint) {
        await this._streamRequest(this._bobEndpoint, null, body, { onChunk: onChunk, onDone: onDone, onError: onError });
        return;
      }
      if (this._apiKey.length > 10) {
        var url = 'https://api.openai.com/v1/chat/completions';
        await this._streamRequest(url, this._apiKey, body, { onChunk: onChunk, onDone: onDone, onError: onError });
        return;
      }
      throw new Error('NO_CREDENTIALS: No API key configured and IBM Bob proxy not detected.');
    } catch (err) {
      if (onError) onError(err);
    }
  }

  async _streamRequest(url, apiKey, body, callbacks) {
    var onChunk = callbacks.onChunk;
    var onDone  = callbacks.onDone;
    var onError = callbacks.onError;

    var headers = { 'Content-Type': 'application/json' };
    if (apiKey) headers['Authorization'] = 'Bearer ' + apiKey;

    var res = await fetch(url, { method: 'POST', headers: headers, body: JSON.stringify(body) });

    if (!res.ok) {
      var errData = await res.json().catch(function() { return {}; });
      throw new Error((errData.error && errData.error.message) || 'HTTP ' + res.status);
    }

    if (!Config.LLM_STREAM || !res.body) {
      var data = await res.json();
      var text = (data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content) || '';
      if (onChunk) onChunk(text);
      if (onDone)  onDone(text);
      return;
    }

    var reader  = res.body.getReader();
    var decoder = new TextDecoder('utf-8');
    var fullText = '';
    var buffer   = '';

    while (true) {
      var result = await reader.read();
      if (result.done) break;

      buffer += decoder.decode(result.value, { stream: true });
      var lines = buffer.split('\n');
      buffer = lines.pop();

      for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (!line.startsWith('data: ')) continue;
        var payload = line.slice(6).trim();
        if (payload === '[DONE]') { if (onDone) onDone(fullText); return; }
        try {
          var json  = JSON.parse(payload);
          var delta = (json.choices && json.choices[0] && json.choices[0].delta && json.choices[0].delta.content) || '';
          if (delta) {
            fullText += delta;
            if (onChunk) onChunk(delta);
          }
        } catch (_) { /* skip malformed */ }
      }
    }

    if (onDone) onDone(fullText);
  }

  _detectBobEndpoint() {
    return null;
  }
}

window.ApiClient = ApiClient;
