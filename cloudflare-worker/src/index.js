const MODULE_MIRROR = "https://proxy.golang.org";
const ORIGIN_FALLBACK = "https://www.goproxy.io";

const SUMDB_UPSTREAMS = new Map([
  ["sum.golang.org", "https://sum.golang.org"],
  ["sum.golang.google.cn", "https://sum.golang.org"],
]);

const MODULE_PATH = /\/@(?:v\/|latest$)/;

function upstreamHeaders(request) {
  const headers = new Headers();
  for (const name of [
    "Accept",
    "If-Modified-Since",
    "If-None-Match",
    "Range",
    "User-Agent",
  ]) {
    const value = request.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  return headers;
}

function cacheTtl(pathname, kind) {
  if (kind === "module") {
    if (pathname.endsWith(".zip") || pathname.endsWith(".mod")) {
      return 31536000;
    }
    if (pathname.endsWith(".info")) return 10800;
    return 60;
  }
  if (kind === "sumdb") return 10800;
  return 0;
}

async function fetchHeadersWithTimeout(url, options, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchUpstream(request, url, kind) {
  const ttl = cacheTtl(url.pathname, kind);
  return fetchHeadersWithTimeout(url, {
    method: request.method,
    headers: upstreamHeaders(request),
    redirect: "follow",
    cf: {
      cacheEverything: true,
      cacheTtlByStatus: {
        "200-299": ttl,
        "404": 60,
        "410": 300,
        "429": 0,
        "500-599": 0,
      },
    },
  }, 15000);
}

async function fetchOrigin(request) {
  const incoming = new URL(request.url);
  const origin = new URL(incoming.pathname + incoming.search, ORIGIN_FALLBACK);
  return fetchHeadersWithTimeout(origin, {
    method: request.method,
    headers: upstreamHeaders(request),
    redirect: "manual",
    cf: { cacheEverything: false },
  }, 8000);
}

function withDiagnosticHeader(response, upstream) {
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  headers.set("X-Goproxy-Upstream", upstream);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function withOriginFallback(request, upstreamUrl, kind) {
  let upstream;
  try {
    upstream = await fetchUpstream(request, upstreamUrl, kind);
  } catch {
    return withDiagnosticHeader(await fetchOrigin(request), "tencent-origin");
  }

  if (
    upstream.status !== 404 &&
    upstream.status !== 410 &&
    upstream.status !== 429 &&
    upstream.status < 500
  ) {
    return withDiagnosticHeader(upstream, new URL(upstreamUrl).hostname);
  }

  try {
    const fallback = await fetchOrigin(request);
    if (fallback.ok) {
      upstream.body?.cancel();
      return withDiagnosticHeader(fallback, "tencent-origin");
    }
    fallback.body?.cancel();
  } catch {
    // Return the authoritative upstream response when the fallback is unavailable.
  }
  return withDiagnosticHeader(upstream, new URL(upstreamUrl).hostname);
}

function methodNotAllowed() {
  return new Response("method not allowed\n", {
    status: 405,
    headers: { Allow: "GET, HEAD", "Content-Type": "text/plain; charset=utf-8" },
  });
}

async function handleSumdb(request, pathname) {
  const match = pathname.match(/^\/sumdb\/([^/]+)\/(.+)$/);
  if (!match) return new Response("unsupported db\n", { status: 410 });

  const [, database, sumPath] = match;
  const base = SUMDB_UPSTREAMS.get(database);
  if (!base) return new Response("unsupported db\n", { status: 410 });
  if (sumPath === "supported") {
    return new Response(null, {
      status: 200,
      headers: {
        "Cache-Control": "public, max-age=86400",
        "X-Goproxy-Upstream": "worker",
      },
    });
  }

  return withOriginFallback(request, new URL(`/${sumPath}`, base), "sumdb");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isSumdb = url.pathname.startsWith("/sumdb/");
    const isModule = MODULE_PATH.test(url.pathname);

    if (!isSumdb && !isModule) {
      if (env?.ASSETS) {
        const assetRequest = url.pathname === "/"
          ? new Request(new URL("/index.html", url), request)
          : request;
        const asset = await env.ASSETS.fetch(assetRequest);
        if (asset.status !== 404) {
          return withDiagnosticHeader(asset, "cloudflare-assets");
        }

        const notFound = await env.ASSETS.fetch(
          new Request(new URL("/404.html", url), request),
        );
        const headers = new Headers(notFound.headers);
        headers.set("X-Goproxy-Upstream", "cloudflare-assets");
        return new Response(notFound.body, { status: 404, headers });
      }
      return withDiagnosticHeader(await fetchOrigin(request), "tencent-origin");
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed();
    }
    if (isSumdb) return handleSumdb(request, url.pathname);

    const upstream = new URL(url.pathname, MODULE_MIRROR);
    return withOriginFallback(request, upstream, "module");
  },
};
