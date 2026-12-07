const endpoint = 'https://generativelanguage.googleapis.com/v1beta/models/';
const models = ['gemini-3.1-flash-lite', 'gemini-2.5-flash-lite'];

// Only a fixed diagnostic code is exposed to the site administrator.
function providerIssue(status, error) {
  const message = String(error?.message ?? '');
  if (
    /API_KEY_INVALID|API_KEY_SERVICE_BLOCKED/.test(JSON.stringify(error?.details ?? [])) ||
    /api key not valid|invalid api key|key was reported as leaked/i.test(message)
  )
    return 'invalid_key';
  if (/location is not supported|not available in your country/i.test(message))
    return 'unsupported_region';
  if (status === 429) return 'quota';
  if (status === 401 || status === 403) return 'access_denied';
  if (status === 404) return 'model_unavailable';
  if (status === 400) return 'invalid_request';
  return 'provider_unavailable';
}

/** @param {string} key @param {string} instructions @param {{role:string,text:string}[]} turns */
export async function generateGeminiResponse(key, instructions, turns, send = fetch, timeoutMs = 18000) {
  const body = JSON.stringify({
    systemInstruction: { parts: [{ text: instructions }] },
    contents: turns.map((turn) => ({
      role: turn.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: turn.text }],
    })),
    generationConfig: { maxOutputTokens: 600, temperature: 0.2 },
  });
  const timeout = AbortSignal.timeout(timeoutMs);
  try {
    for (const model of models) {
      const response = await send(endpoint + model + ':generateContent', {
        method: 'POST',
        redirect: 'error',
        cache: 'no-store',
        signal: timeout,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body,
      });
      if (!response.ok) {
        const result = await response.json().catch(() => null);
        const issue = providerIssue(response.status, result?.error);
        if (issue === 'model_unavailable' && model !== models.at(-1)) continue;
        return { text: null, issue };
      }
      const result = await response.json();
      const parts = result.candidates?.[0]?.content?.parts ?? [];
      const text = parts
        .filter((part) => !part.thought && typeof part.text === 'string')
        .map((part) => part.text)
        .join('\n')
        .trim();
      return text ? { text, issue: null } : { text: null, issue: 'no_answer' };
    }
  } catch {
    return { text: null, issue: timeout.aborted ? 'timeout' : 'connection' };
  }
  return { text: null, issue: 'model_unavailable' };
}
