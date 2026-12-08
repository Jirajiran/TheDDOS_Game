export const MAX_SVG_RESPONSE_BYTES = 1024 * 1024;

function oversizedError(source, size) {
  return new Error(
    `${source} exceeds the ${MAX_SVG_RESPONSE_BYTES}-byte SVG limit (${size} bytes)`
  );
}

async function cancelBody(body, source) {
  try {
    await body.cancel();
  } catch (error) {
    console.warn(`[svg] Could not cancel oversized response for ${source}:`, error);
  }
}

/**
 * Read an SVG response with a byte limit before decoding or parsing it.
 * @param {Response} response
 * @param {string} [source]
 * @returns {Promise<string>}
 */
export async function readSvgText(response, source = 'SVG asset') {
  if (!response || !('body' in response)) {
    throw new Error(`Response streaming is unavailable for ${source}`);
  }

  const body = response.body;
  const rawContentLength =
    response.headers && response.headers.get('content-length');
  const contentLength =
    rawContentLength == null || rawContentLength.trim() === ''
      ? NaN
      : Number(rawContentLength);

  if (Number.isFinite(contentLength) && contentLength > MAX_SVG_RESPONSE_BYTES) {
    if (body) await cancelBody(body, source);
    throw oversizedError(source, contentLength);
  }
  if (body === null) return '';
  if (!body || typeof body.getReader !== 'function') {
    throw new Error(`Streaming response bodies are required to read ${source} safely`);
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  const chunks = [];
  let bytesRead = 0;

  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;

      bytesRead += result.value.byteLength;
      if (bytesRead > MAX_SVG_RESPONSE_BYTES) {
        await reader.cancel().catch((error) => {
          console.warn(`[svg] Could not cancel oversized response for ${source}:`, error);
        });
        throw oversizedError(source, bytesRead);
      }

      chunks.push(decoder.decode(result.value, { stream: true }));
    }

    chunks.push(decoder.decode());
    return chunks.join('');
  } finally {
    reader.releaseLock();
  }
}
