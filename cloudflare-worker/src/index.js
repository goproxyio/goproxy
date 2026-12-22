import { languages, preferredLanguage } from "./languages.mjs";

const MODULE_MIRROR = "https://proxy.golang.org";

const SUMDB_UPSTREAMS = new Map([
  ["sum.golang.org", "https://sum.golang.org"],
  ["sum.golang.google.cn", "https://sum.golang.org"],
]);

const MODULE_PATH = /\/@(?:v\/|latest$)/;
const HOME_PATH = new RegExp(`^/(?:(${Object.keys(languages).join("|")})/)?(?:index\\.(?:html|md))?$`);
const SITE_HOSTS = new Set(["goproxy.io", "www.goproxy.io", "proxy.golang.com.cn"]);
const LEGACY_SECTIONS = new Map([
  ["getting-started", "setup"],
  ["GOPRIVATE-env", "private"],
  ["goproxyio-private", "private"],
  ["GOSUMDB-env", "sumdb"],
  ["GoLand-configuration-goproxy", "verify"],
  ["contact-us", "contact"],
  ["contributors", "contact"],
]);

// Workers Caching shares entries across hostnames. Keep redirects relative
// and never store a page containing a host-specific GOPROXY command.
function redirectTo(location) {
  return new Response(null, {
    status: 301,
    headers: { Location: location, "Cache-Control": "public, max-age=300" },
  });
}

function legacyRedirect(url) {
  if (Object.hasOwn(languages, url.pathname.slice(1))) {
    return redirectTo(url.pathname + "/" + url.search);
  }
  const match = url.pathname.match(/^\/(zh\/)?docs(?:\/([\w-]+)(?:\.html)?)?\/?$/);
  if (!match) return null;
  const section = LEGACY_SECTIONS.get(match[2]) || "faq";
  return redirectTo(`/${match[1] || ""}#${section}`);
}

// Only explicitly requested Markdown wins over HTML. Generic browser wildcards
// are not a request to change the representation.
function prefersMarkdown(accept) {
  const types = new Map();
  for (const item of accept.toLowerCase().split(",")) {
    const [type, ...params] = item.trim().split(/\s*;\s*/);
    const quality = params.find(p => p.startsWith("q="));
    types.set(type, quality ? Number(quality.slice(2)) : 1);
  }
  const md = types.get("text/markdown");
  return md > 0 && md >= (types.get("text/html") ?? 0);
}

async function sitePage(request, url, assets, code) {
  if (!["GET", "HEAD"].includes(request.method)) return methodNotAllowed();
  const host = SITE_HOSTS.has(url.hostname) ? url.hostname : "goproxy.io";
  const negotiate = url.pathname === "/" || url.pathname === "/index.html";
  const vary = negotiate ? "Accept, Accept-Language, Cookie" : "Accept";
  const home = "/" + code + "/";
  const full = url.pathname === "/llms-full.txt";
  const markdown = full || url.pathname.endsWith(".md") ||
    prefersMarkdown(request.headers.get("Accept") || "");
  if (negotiate && code !== "en" && !markdown) {
    return new Response(null, {
      status: 302,
      headers: { Location: home + url.search, "Cache-Control": "no-store", Vary: vary },
    });
  }

  // Fetch a fresh template. Its ETag is not a validator for the rendered page.
  const path = full ? "/llms-full.txt" : home + (markdown ? "index.md" : "index.html");
  const page = await assets.fetch(new URL(path, url));
  if (!page.ok) {
    return new Response("page unavailable\n", { status: 503, headers: { "Cache-Control": "no-store" } });
  }

  const headers = new Headers({
    "Cache-Control": "no-store",
    "Content-Language": full ? Object.values(languages).map(item => item.tag).join(", ") : languages[code].tag,
    "Content-Type": (full ? "text/plain" : markdown ? "text/markdown" : "text/html") + "; charset=utf-8",
    "Vary": vary,
    "Link": '</llms.txt>; rel="describedby", </agents.json>; rel="describedby"; type="application/json"',
  });
  if (markdown) {
    headers.set("Access-Control-Allow-Origin", "*");
    headers.set("X-Robots-Tag", "noindex");
  } else {
    headers.append("Link", `<${home}index.md>; rel="alternate"; type="text/markdown"`);
  }

  let body = null;
  if (request.method === "GET") {
    if (markdown) {
      body = (await page.text()).replaceAll("https://goproxy.io", "https://" + host);
    } else {
      body = new HTMLRewriter().on("[data-host]", {
        element(element) { element.setInnerContent(host); },
      }).transform(page).body;
    }
  }
  return withCachePolicy(new Response(body, { headers }), 0);
}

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

const ONE_YEAR = 365 * 24 * 60 * 60;
const FIVE_MINUTES = 5 * 60;

// Go proxy .info requests also accept moving branches and version prefixes.
// Only canonical versions (including pseudo-versions and +incompatible) are fixed.
function isFixedVersionInfo(pathname) {
  const match = /\/@v\/v(\d+\.\d+\.\d+)(?:-([^/+]+))?(?:(?:\+|%2[Bb])incompatible)?\.info$/.exec(pathname);
  if (!match) return false;
  const [, version, prerelease] = match;
  if (version.split(".").some(n => /^0\d/.test(n))) return false;
  if (!prerelease) return true;
  // Uppercase letters in Go proxy URLs are escaped as ! followed by lowercase.
  return prerelease.split(".").every(id =>
    /^(?:[a-zA-Z0-9-]|![a-z])+$/.test(id) && !/^0\d+$/.test(id));
}

function cacheTtl(pathname, kind) {
  if (kind === "module") {
    if (pathname.endsWith(".zip") || pathname.endsWith(".mod")) return ONE_YEAR;
    if (pathname.endsWith(".info")) return isFixedVersionInfo(pathname) ? ONE_YEAR : FIVE_MINUTES;
    if (pathname.endsWith("/@v/list")) return FIVE_MINUTES;
    return 60;
  }
  if (kind === "sumdb") {
    if (pathname === "/latest") return FIVE_MINUTES;
    // Complete tiles end in a three-digit index. Partial tiles append .p/<width>.
    if (/^\/tile\/\d+\/(?:\d+|data)\/(?:x\d{3}\/)*\d{3}$/.test(pathname)) return ONE_YEAR;
    return 10800;
  }
  return 0;
}

function responseCacheTtl(ttl, status) {
  if (status >= 200 && status < 300) return ttl;
  if (status === 404) return 60;
  if (status === 410) return 300;
  return 0;
}

function staticCacheTtl(pathname) {
  if (pathname === "/sw.js") return 0;
  if (pathname.endsWith("/") || pathname.endsWith(".html")) return 300;
  if (/[-.][a-f0-9]{16,}\.(?:css|js|map|png|jpe?g|gif|svg|webp|woff2?)$/i.test(pathname)) {
    return 31536000;
  }
  if (pathname.endsWith(".json")) return 300;
  return 3600;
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

async function fetchUpstream(request, url, ttl) {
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

function withCachePolicy(response, edgeTtl) {
  const headers = new Headers(response.headers);
  headers.delete("Set-Cookie");
  headers.delete("X-Goproxy-Upstream");
  if (edgeTtl !== undefined) {
    headers.set(
      "Cloudflare-CDN-Cache-Control",
      edgeTtl > 0 ? `public, max-age=${edgeTtl}` : "no-store",
    );
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

async function fetchOfficialUpstream(request, upstreamUrl, kind) {
  try {
    const ttl = cacheTtl(upstreamUrl.pathname, kind);
    const upstream = await fetchUpstream(request, upstreamUrl, ttl);
    const edgeTtl = responseCacheTtl(ttl, upstream.status);
    return withCachePolicy(upstream, edgeTtl);
  } catch {
    return new Response("upstream unavailable\n", {
      status: 502,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
      },
    });
  }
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
      },
    });
  }

  return fetchOfficialUpstream(request, new URL(`/${sumPath}`, base), "sumdb");
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const isSumdb = url.pathname.startsWith("/sumdb/");
    const isModule = MODULE_PATH.test(url.pathname);
    const isGithubHealthcheck =
      url.pathname === "/github.com" || url.pathname === "/github.com/";

    if (isGithubHealthcheck) {
      if (request.method !== "GET" && request.method !== "HEAD") {
        return methodNotAllowed();
      }
      return new Response(request.method === "HEAD" ? null : "ok\n", {
        status: 200,
        headers: {
          "Cache-Control": "public, max-age=300",
          "Cloudflare-CDN-Cache-Control": "public, max-age=300",
          "Content-Type": "text/plain; charset=utf-8",
        },
      });
    }

    if (!isSumdb && !isModule) {
      const redirect = legacyRedirect(url);
      if (redirect) return redirect;
      if (env?.ASSETS) {
        const home = HOME_PATH.exec(url.pathname);
        if (home || url.pathname === "/llms-full.txt") {
          const code = home?.[1] || (url.pathname.endsWith(".md") ? "en" : preferredLanguage(request.headers));
          return sitePage(request, url, env.ASSETS, code);
        }
        let assetRequest = request;
        if (url.pathname.endsWith("/")) {
          const assetUrl = new URL(url);
          assetUrl.pathname += "index.html";
          assetRequest = new Request(assetUrl, request);
        }
        const asset = await env.ASSETS.fetch(assetRequest);
        if (asset.status !== 404) {
          return withCachePolicy(
            asset,
            staticCacheTtl(url.pathname),
          );
        }

        // Revalidating the template can turn a 304 into an empty 404.
        const prefix = url.pathname.split("/")[1];
        const code = Object.hasOwn(languages, prefix) ? prefix : preferredLanguage(request.headers);
        const notFound = await env.ASSETS.fetch(new URL(`/${code}/404.html`, url));
        return withCachePolicy(new Response(request.method === "HEAD" ? null : notFound.body, {
          status: 404,
          headers: {
            "Content-Type": "text/html; charset=utf-8",
            "Content-Language": languages[code].tag,
            "Vary": "Accept-Language, Cookie",
            "Cache-Control": "no-store",
            "X-Robots-Tag": "noindex",
          },
        }), 0);
      }
      return new Response("static assets unavailable\n", {
        status: 503,
        headers: { "Content-Type": "text/plain; charset=utf-8" },
      });
    }
    if (request.method !== "GET" && request.method !== "HEAD") {
      return methodNotAllowed();
    }
    if (isSumdb) return handleSumdb(request, url.pathname);

    const upstream = new URL(url.pathname, MODULE_MIRROR);
    return fetchOfficialUpstream(request, upstream, "module");
  },
};
