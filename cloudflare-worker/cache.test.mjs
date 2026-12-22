import assert from "node:assert/strict";
import { test } from "node:test";
import worker from "./src/index.js";

const modulePath = "/golang.org/x/text/@v/";
const sumdb = "/sumdb/sum.golang.org";

test("upstream and Worker caches agree on freshness", async t => {
  const upstream = t.mock.method(globalThis, "fetch", async () =>
    new Response("ok", { headers: { "Cache-Control": "public, max-age=120" } }));

  for (const [path, ttl] of [
    [modulePath + "v0.14.0.info", 31536000],
    [modulePath + "v1.2.3-rc.1.info", 31536000],
    [modulePath + "v1.2.3-!r!c.1.info", 31536000],
    [modulePath + "v0.0.0-20240201123456-abcdef123456.info", 31536000],
    [modulePath + "v2.0.0+incompatible.info", 31536000],
    [modulePath + "v2.0.0%2Bincompatible.info", 31536000],
    [modulePath + "v0.14.0.mod", 31536000],
    [modulePath + "v0.14.0.zip", 31536000],
    [modulePath + "main.info", 300],
    [modulePath + "abcdef123456.info", 300],
    [modulePath + "v1.2.info", 300],
    [modulePath + "v1.02.3.info", 300],
    [modulePath + "v1.2.3-rc.01.info", 300],
    [modulePath + "v1.2.3-rc..1.info", 300],
    [modulePath + "v1.2.3+build.info", 300],
    [modulePath + "list", 300],
    ["/golang.org/x/text/@latest", 60],
    [sumdb + "/latest", 300],
    ["/sumdb/sum.golang.google.cn/latest", 300],
    [sumdb + "/tile/8/0/000", 31536000],
    [sumdb + "/tile/8/data/x001/x234/567", 31536000],
    ["/sumdb/sum.golang.google.cn/tile/8/2/x001/003", 31536000],
    [sumdb + "/tile/8/2/x001/003.p/111", 10800],
    [sumdb + "/lookup/golang.org/x/text@v0.14.0", 10800],
  ]) {
    const response = await worker.fetch(new Request("https://goproxy.io" + path));
    const [, options] = upstream.mock.calls.at(-1).arguments;
    assert.equal(options.cf.cacheTtlByStatus["200-299"], ttl, path);
    assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), "public, max-age=" + ttl, path);
    assert.equal(response.headers.get("Cache-Control"), "public, max-age=120", path);
  }
});

test("errors on immutable paths never inherit the successful response TTL", async t => {
  for (const [status, ttl] of [[404, 60], [410, 300], [429, 0], [503, 0]]) {
    const upstream = t.mock.method(globalThis, "fetch", async () => new Response(null, { status }));
    const response = await worker.fetch(new Request("https://goproxy.io" + modulePath + "v1.2.3.info"));
    const [, options] = upstream.mock.calls[0].arguments;
    assert.equal(options.cf.cacheTtlByStatus[status === 503 ? "500-599" : status], ttl);
    assert.equal(response.status, status);
    assert.equal(response.headers.get("Cloudflare-CDN-Cache-Control"), ttl ? "public, max-age=" + ttl : "no-store");
    upstream.mock.restore();
  }
});
