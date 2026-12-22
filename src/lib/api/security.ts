export async function readJsonObject(request: Request, maxBytes: number) {
  const contentLength = Number(request.headers.get("content-length") ?? "0");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) return { ok: false as const, error: "Request is too large.", status: 413 };
  if (!request.body) return { ok: false as const, error: "Request body is required.", status: 400 };
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) {
        await reader.cancel();
        return { ok: false as const, error: "Request is too large.", status: 413 };
      }
      chunks.push(value);
    }
    const merged = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) { merged.set(chunk, offset); offset += chunk.byteLength; }
    const value: unknown = JSON.parse(new TextDecoder().decode(merged));
    if (!value || typeof value !== "object" || Array.isArray(value)) return { ok: false as const, error: "Invalid request body.", status: 400 };
    return { ok: true as const, value: value as Record<string, unknown> };
  } catch {
    return { ok: false as const, error: "Request body is not valid JSON.", status: 400 };
  } finally {
    reader.releaseLock();
  }
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

export function rateLimitResponse(retryAfterSeconds: number) {
  return Response.json({ error: "Aap bahut jaldi requests bhej rahe hain. Thodi der baad try karein." }, {
    status: 429,
    headers: { "Retry-After": String(Math.max(1, retryAfterSeconds)), "Cache-Control": "no-store" },
  });
}
