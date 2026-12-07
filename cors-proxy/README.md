# cors-proxy

Cloudflare Worker that fetches images and videos for the app when the image
host doesn't send CORS headers. The app tries the URL directly first and only
falls back to this proxy on a network error (see docs/DONE.md, "Đưa ảnh vào board",
and docs/PLAN.md, "Bảo mật").

```
GET /?url=<encoded http(s) URL>
```

## Config

Everything lives in [wrangler.toml](wrangler.toml); it is the source of truth.
Changes made in the Cloudflare dashboard are overwritten on the next deploy.

| Key               | Meaning                                                                                                                                                                                       |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`            | Worker name; the URL becomes `https://<name>.<subdomain>.workers.dev`.                                                                                                                        |
| `ALLOWED_ORIGINS` | Comma-separated origins that may use the proxy. An origin is scheme + host (+ port), no path: a GitHub Pages project site at `https://<user>.github.io/zeref/` is `https://<user>.github.io`. |

Keep `http://localhost:5173` in `ALLOWED_ORIGINS` if `npm run dev` uses the
deployed Worker. A request from any other origin gets a 403.

The size limit (`MAX_BYTES`, 100 MB), the wait for the target to start
responding (`TIMEOUT_MS`, 30 s) and the upstream `User-Agent` are constants in
[index.ts](index.ts).

## Deploy

```sh
cd cors-proxy
npx wrangler login     # first time only
npx wrangler deploy    # prints the Worker URL
```

Then point the deployed app at it: in the GitHub repo, Settings → Secrets and
variables → Actions → Variables, add `VITE_CORS_PROXY_URL` (not a secret):

```
VITE_CORS_PROXY_URL=https://zeref-cors-proxy.<subdomain>.workers.dev
```

- The deploy workflow bakes it in at build time; rerun it after changing the
  variable. When it is unset, the app has no fallback.
- To use the deployed Worker from `npm run dev`, put the same line in
  `.env.local` and restart; Vite reads it at startup.
- The app's CSP already allows `connect-src https:`, so no CSP change is
  needed for a `workers.dev` or custom https domain.

Check it:

```sh
curl -s -o /dev/null -w "%{http_code}\n" \
  -H "Origin: http://localhost:5173" \
  "https://zeref-cors-proxy.<subdomain>.workers.dev/?url=https%3A%2F%2Fwww.google.com%2Fimages%2Fbranding%2Fgooglelogo%2F2x%2Fgooglelogo_color_272x92dp.png"
# 200
```

Live logs: `npx wrangler tail`.

## Local development

`npm run dev` in the repo root starts the Worker alongside Vite
(`npx wrangler dev`, http://localhost:8787, reloads on save). The app uses it
with `VITE_CORS_PROXY_URL=http://localhost:8787` in `.env.local` (git-ignored;
copy it from `.env.example`).

## Status codes

The proxy passes the host's error status through (e.g. 404) so the app can
show it. Its own:

| Status | When                                                                                           |
| ------ | ---------------------------------------------------------------------------------------------- |
| 400    | `url` missing or not http(s)                                                                   |
| 403    | `Origin` not in `ALLOWED_ORIGINS` (no CORS headers, so the browser reports it as a CORS error) |
| 405    | Not a GET                                                                                      |
| 413    | `Content-Length` over `MAX_BYTES`                                                              |
| 415    | Not `image/*` or `video/*`                                                                     |
| 502    | The host couldn't be reached                                                                   |

A response that turns out larger than `MAX_BYTES` while streaming ends just
past the limit, without an error. The app counts the bytes too, so it sees a
file over its own limit and reports it as too large.

## Limits (free plan)

- 100k requests per day.
- 10 ms CPU per request. Waiting on the network doesn't count, but the byte
  counter in the stream does; very large files may hit it.
- Hosts with bot protection may still block requests from Cloudflare's IPs.
  Requests from `wrangler dev` go out from your own IP, so a host that works
  locally may still fail once deployed.
