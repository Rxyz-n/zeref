// CORS proxy for images and videos from user-given URLs (docs/DONE.md, "Đưa
// ảnh vào board"). The app fetches a URL directly first and only comes here
// when the browser blocks it. Usage: GET /?url=<encoded http(s) URL>.

interface Env {
  // Comma-separated origins allowed to use the proxy, e.g.
  // "https://example.github.io,http://localhost:5173".
  ALLOWED_ORIGINS: string;
}

// Larger responses are cut off with an error.
const MAX_BYTES = 100 * 1024 * 1024;

// How long to wait for the target to start responding.
const TIMEOUT_MS = 30_000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    // Browsers always send Origin on cross-origin fetches. Other clients can
    // fake it, so this only stops other websites from using the proxy.
    const origin = request.headers.get("Origin") ?? "";
    const allowed = env.ALLOWED_ORIGINS.split(",").map((o) => o.trim());
    if (!allowed.includes(origin)) return new Response(null, { status: 403 });

    const cors = { "Access-Control-Allow-Origin": origin, Vary: "Origin" };
    const fail = (status: number) =>
      new Response(null, { status, headers: cors });

    if (request.method !== "GET") return fail(405);
    const target = parseHttpUrl(new URL(request.url).searchParams.get("url"));
    if (!target) return fail(400);

    // Give up on hosts that never answer (e.g. an unroutable IP), or the app
    // waits forever. Only until the response starts: a large file may still
    // stream for longer.
    const timeout = new AbortController();
    const timer = setTimeout(() => timeout.abort(), TIMEOUT_MS);
    let upstream: Response;
    try {
      upstream = await fetch(target, {
        signal: timeout.signal,
        headers: {
          // Name ourselves as a tool. Bot protection (e.g. Cloudflare on
          // cdn.donmai.us) challenges a browser User-Agent sent from a
          // non-browser client, and some hosts refuse an empty one.
          "User-Agent": "zeref-cors-proxy/1.0",
          Accept: "image/*,video/*",
        },
      });
    } catch {
      return fail(timeout.signal.aborted ? 504 : 502);
    } finally {
      clearTimeout(timer);
    }
    // Pass the status through so the app can show it.
    if (!upstream.ok) return fail(upstream.status);

    const type = upstream.headers.get("Content-Type") ?? "";
    if (!type.startsWith("image/") && !type.startsWith("video/"))
      return fail(415);
    const length = Number(upstream.headers.get("Content-Length") ?? 0);
    if (length > MAX_BYTES) return fail(413);

    // Content-Length may be missing or wrong, so count while streaming. Past
    // the cap, send the chunk that crossed it and end the body cleanly: the
    // app sees more than its own cap and reports "too large", where an error
    // would only reach it as a network failure.
    let received = 0;
    const limit = new TransformStream<Uint8Array, Uint8Array>({
      transform(chunk, controller) {
        received += chunk.byteLength;
        controller.enqueue(chunk);
        if (received > MAX_BYTES) controller.terminate();
      },
    });

    return new Response(upstream.body?.pipeThrough(limit), {
      headers: {
        ...cors,
        "Content-Type": type,
        // Responses are served from the proxy's own origin: never let one
        // (e.g. an SVG with a script) run as a page there.
        "Content-Security-Policy": "default-src 'none'; sandbox",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "public, max-age=86400",
      },
    });
  },
};

// Returns the URL if it is http(s), otherwise null.
function parseHttpUrl(value: string | null): string | null {
  if (!value || !URL.canParse(value)) return null;
  const url = new URL(value);
  return url.protocol === "http:" || url.protocol === "https:" ? value : null;
}
