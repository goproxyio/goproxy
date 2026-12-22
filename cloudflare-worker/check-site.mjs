// Run explicitly after a deployment with "node cloudflare-worker/check-site.mjs".
// Test raw HTML without client-side corrections, alternating the production hosts
// on the same path so a shared Worker cache entry cannot hide a hostname mix-up.
import { languages } from "./src/languages.mjs";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const config = JSON.parse(await readFile(new URL("./wrangler.jsonc", import.meta.url)));
const origins = config.routes.filter(route => route.custom_domain)
  .map(route => new URL("https://" + route.pattern));
assert.ok(origins.length);

async function request(origin, path, status = 200, headers = {}) {
  const url = new URL(path, origin);
  const response = await fetch(url, { headers, redirect: "manual", signal: AbortSignal.timeout(15000) });
  assert.equal(response.status, status, url.href);
  assert.doesNotMatch(response.headers.get("x-goproxy-upstream") || "", /cloudflare|worker/i, url.href);
  return response;
}

async function readText(origin, path) {
  const response = await request(origin, path);
  return publicText(response);
}

async function publicText(response) {
  const text = await response.text();
  assert.doesNotMatch(text, /cloudflare|\bworkers?\b/i, response.url);
  return text;
}

for (const [id, {tag}] of Object.entries(languages)) {
  const path = "/" + id + "/";
  await Promise.all(origins.map(async origin => {
    const response = await request(origin, path, 200, {"Accept-Language": "fr-CA"});
    assert.equal(response.headers.get("content-language"), tag);
    const html = await publicText(response);
    assert.ok(html.includes(`rel="canonical" href="https://goproxy.io${path}"`));
    assert.match(response.headers.get("link"), /llms\.txt/);
    const graph = JSON.parse(html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/)[1]);
    assert.ok(graph["@graph"].some(item => item["@type"] === "WebPage"));
    assert.ok(html.includes(`lang="${tag}"`));
    assert.equal(html.includes('<html lang="ar" dir="rtl">'), id === "ar");
    assert.equal(html.match(/hreflang=/g).length, Object.keys(languages).length * 2 + 1);
    const hosts = [...html.matchAll(/<span data-host[^>]*>([^<]+)<\/span>/g)];
    assert.ok(hosts.length > 0, response.url);
    for (const [, hostname] of hosts) assert.equal(hostname, origin.hostname, response.url);
    assert.ok(html.replace(/<[^>]*>/g, "").includes(`go env -w GOPROXY=${origin.origin},direct`));
    const md = await request(origin, path, 200, { Accept: "text/markdown" });
    assert.match(md.headers.get("content-type"), /^text\/markdown/);
    const guide = await publicText(md);
    assert.ok(guide.includes(`go env -w GOPROXY=${origin.origin},direct`));
    assert.equal(guide, await readText(origin, path + "index.md"));
  }));
  console.log("OK", tag, "HTML and Markdown on all hosts");
}

for (const origin of origins) {
  const home = await request(origin, "/", 200, { "Accept-Language": "en-US" });
  assert.equal(home.headers.get("content-language"), "en");
  await home.text();
  for (const [preference, expected, cookie = ""] of [
    ["zh-HK,zh;q=0.8", "zh-tw"], ["zh-SG", "zh"], ["pt-BR", "pt"],
    ["it-IT,ja;q=0.3,de;q=0.8", "de"], ["ar", "ko", "goproxy_lang=ko"],
  ]) {
    const redirect = await request(origin, "/", 302, { "Accept-Language": preference, Cookie: cookie });
    assert.equal(redirect.headers.get("location"), "/" + expected + "/");
    assert.match(redirect.headers.get("cache-control"), /no-store/);
  }
  const agents = await request(origin, "/agents.json");
  assert.equal(agents.headers.get("access-control-allow-origin"), "*");
  const [skill] = JSON.parse(await publicText(agents)).skills;
  assert.ok((await readText(origin, "/agents.txt")).includes(skill.url));
  assert.match(await readText(origin, new URL(skill.url).pathname), /^---\nname:/);
  const index = await readText(origin, "/llms.txt");
  assert.match(index, /^# goproxy\.io/);
  const full = await readText(origin, "/llms-full.txt");
  const sitemap = await readText(origin, "/sitemap.xml");
  for (const id of Object.keys(languages)) {
    assert.ok(index.includes("/" + id + "/index.md"));
    assert.ok(sitemap.includes("<loc>https://goproxy.io/" + id + "/</loc>"));
    assert.ok(full.includes(origin.origin + "/" + id + "/#sponsor"));
  }
  assert.match(await readText(origin, "/robots.txt"), /Sitemap: https:\/\/goproxy\.io\/sitemap\.xml/);
  for (const [path, target] of [
    ["/docs/getting-started.html", "/#setup"],
    ["/zh/docs/GOPRIVATE-env.html", "/zh/#private"],
  ]) {
    const response = await request(origin, path, 301);
    assert.equal(new URL(response.headers.get("location"), origin).href, origin.origin + target, response.url);
  }
  assert.equal((await readText(origin, "/github.com")).trim(), "ok");
  const version = await request(origin, "/golang.org/x/text/@latest");
  assert.ok((await version.json()).Version);
  const checksum = await request(origin, "/sumdb/sum.golang.org/latest");
  assert.match(await checksum.text(), /^go\.sum database tree\n/);
  const missing = await request(origin, "/missing-page-404", 404, { "If-None-Match": "*", "Accept-Language": "zh-CN" });
  assert.equal(missing.headers.get("x-robots-tag"), "noindex");
  assert.match(await publicText(missing), /页面不存在/);
  console.log("OK", origin.hostname, "discovery, redirects, edge, module proxy and SumDB");
}
