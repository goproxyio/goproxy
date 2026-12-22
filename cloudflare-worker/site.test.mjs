import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import { languages, preferredLanguage } from "./src/languages.mjs";

test("regional language tags, quality values and saved choices", () => {
  for (const [header, expected, cookie = ""] of [
    ["", "en"], ["*", "en"], ["zh-TW", "zh-tw"], ["zh-HK", "zh-tw"],
    ["zh-Hant-MO", "zh-tw"], ["zh-Hans-HK", "zh"], ["zh-SG", "zh"],
    ["pt-BR", "pt"], ["pt-PT", "pt"], ["fr-CA", "fr"], ["es-419", "es"],
    ["it,ru;q=0.5,ko;q=0.9", "ko"], ["en;q=0.1,de;q=0,vi;q=0.5", "vi"],
    ["ar-EG,ja", "ar"], ["es;q=0", "en"], ["it,fr;q=0.8", "fr"],
    ["ja-JP", "zh-tw", "id=1; goproxy_lang=zh-tw; v=2"],
    ["de", "de", "goproxy_lang=unknown"], ["pt", "en", "goproxy_lang=en"],
  ]) {
    assert.equal(preferredLanguage(new Headers({ "Accept-Language": header, Cookie: cookie })), expected, header);
  }
});

test("every translated page has a matching guide, language menu and canonical URL", async () => {
  const read = path => readFile(new URL(path, import.meta.url), "utf8");
  const config = JSON.parse(await read("./wrangler.jsonc"));
  const full = await read("./public/llms-full.txt");
  for (const [id, { tag }] of Object.entries(languages)) {
    const html = await read("./public/" + id + "/index.html");
    const md = await read("./public/" + id + "/index.md");
    assert.ok(config.assets.run_worker_first.includes("/" + id + "/*"));
    assert.ok(html.includes('lang="' + tag + '"'));
    assert.ok(html.includes('rel="canonical" href="https://goproxy.io/' + id + '/"'));
    assert.equal(html.match(/data-lang=/g).length, Object.keys(languages).length);
    assert.equal(html.match(/data-host/g).length, 5);
    assert.ok(full.includes(md));
    assert.ok(md.includes("go env -w GOPROXY=https://goproxy.io,direct"));
    assert.doesNotMatch(html + md, /undefined|cloudflare|\bworkers?\b|\{check\}|\{proxy\}/i);
  }
});
