// Wrangler runs this dependency-free generator before local development and deploy.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { languages } from "../src/languages.mjs";

process.chdir(fileURLToPath(new URL("../", import.meta.url)));
const origin = "https://goproxy.io";
const git = "https://github.com/goproxyio/goproxy";
const entries = Object.entries(languages);
const read = path => readFileSync("site/" + path, "utf8");
const wallets = JSON.parse(read("wallets.json"));
const icons = read("icons.svg");
const icon = id => `<svg class="icon ${id}" aria-hidden="true"><use href="#i-${id}"/></svg>`;
const host = "<span data-host>goproxy.io</span>";
const proxy = `https://${host},direct`;
const alternatives = entries.map(([id, {tag}]) =>
  `rel="alternate" hreflang="${tag}" href="${origin}/${id}/"`
).concat(`rel="alternate" hreflang="x-default" href="${origin}/"`);

function escape(text) {
  return text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;").replaceAll('"', "&quot;");
}

function validate(reference, item, key) {
  if (typeof reference === "string") {
    assert.ok(typeof item === "string" && item.trim(), `Missing translation: ${key}`);
    const tokens = str => str.match(/\{\w+\}|\[|\]/g)?.sort();
    assert.deepEqual(tokens(item), tokens(reference), key);
    return;
  }
  assert.deepEqual(Object.keys(item).sort(), Object.keys(reference).sort(), key);
  for (const name of Object.keys(reference)) validate(reference[name], item[name], key + "." + name);
}

function writePages(id, lang, t) {
  const home = "/" + id + "/";
  const dir = id === "ar" ? "rtl" : "ltr";
  const url = origin + home;
  const title = "goproxy.io · " + t.title;
  const output = (file, body) => writeFileSync("public" + home + file, body.trim() + "\n");
  mkdirSync("public" + home, { recursive: true });

  const graph = {
    "@context": "https://schema.org",
    "@graph": [
      { "@type": "WebSite", "@id": origin + "/#website", name: "goproxy.io",
        url: origin + "/", inLanguage: entries.map(([, item]) => item.tag) },
      { "@type": "WebPage", name: title, description: t.description, url, inLanguage: lang.tag,
        isPartOf: { "@id": origin + "/#website" }, mainEntity: { "@id": origin + "/#service" } },
      { "@type": "Service", "@id": origin + "/#service", name: "goproxy.io",
        url: origin + "/", serviceType: "Go module proxy", isAccessibleForFree: true },
    ],
  };
  const nav = [["status", t.status], ["setup", t.start], ["faq", t.faq], ["sponsor", icon("heart") + t.sponsor]];
  const probes = [
    ["globe", t.connection, "/github.com"],
    ["box", t.proxy, "/golang.org/x/text/@latest"],
    ["shield", t.checksum, "/sumdb/sum.golang.org/latest"],
  ];
  const setup = [
    ["Go CLI", t.save, "go env -w GOPROXY=" + proxy],
    ["Bash / Zsh", t.bash, "export GOPROXY=" + proxy],
    ["PowerShell", t.shell, '$env:GOPROXY = "' + proxy + '"'],
    [t.private, t.privateHint, "go env -w GOPRIVATE=git.example.com"],
    [t.reset, t.resetHint, "go env -u GOPROXY"],
  ];
  const brand = `<a class="brand" href="${home}" dir="ltr"><img src="/assets/logo.svg" alt="" width="33" height="36">goproxy.io</a>`;
  const command = (text, terminal = true) => `<div class="command" dir="ltr">
    ${terminal ? '<span aria-hidden="true">$</span>' : ''}<code>${text.replace("https://", "<wbr>https://").replace(",direct", "<wbr>,direct")}</code>
    <button hidden class="copy-btn" aria-label="${t.copy}">${icon("copy")}${icon("tick")}</button></div>`;
  const faq = Object.entries(t.faqItems);
  const format = text => escape(text)
    .replaceAll("{check}", '<code dir="ltr">go env GOPROXY</code>')
    .replaceAll("{proxy}", `<code dir="ltr">${proxy}</code>`)
    .replace(/\[([^\]]+)\]/, `<a href="${git}/issues">$1</a>`);
  const picker = entries.map(([key, item]) =>
    `<a href="/${key}/" data-lang="${key}" lang="${item.tag}" hreflang="${item.tag}" dir="auto"${key === id ? ' aria-current="page"' : ''}>${item.name}</a>`
  ).join("\n");
  const start = `<!doctype html>
<html lang="${lang.tag}" dir="${dir}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <link rel="icon" href="/assets/logo.svg">
  <link rel="stylesheet" href="/assets/style.css?v=12">`;

  output("404.html", `${start}
  <title>404 · ${t.notFound}</title>
  <meta name="robots" content="noindex">
</head>
<body><main class="wrap hero"><div class="intro">
  ${brand}<h1>404</h1><p>${t.notFound}</p><a href="${home}">${t.home}</a>
</div></main></body></html>`);

  output("index.html", `${start}
  <title>${escape(title)}</title>
  <meta name="description" content="${escape(t.description)}">
  <link rel="canonical" href="${url}">
  ${alternatives.map(attrs => `<link ${attrs}>`).join("\n  ")}
  <link rel="alternate" type="text/markdown" href="${home}index.md">
  <link rel="describedby" href="/llms.txt">
  <link rel="describedby" type="application/json" href="/agents.json">
  <meta property="og:type" content="website">
  <meta property="og:site_name" content="goproxy.io">
  <meta property="og:locale" content="${lang.locale}">
  ${entries.filter(([key]) => key !== id).map(([,item]) => `<meta property="og:locale:alternate" content="${item.locale}">`).join("\n  ")}
  <meta property="og:title" content="${escape(title)}">
  <meta property="og:description" content="${escape(t.description)}">
  <meta property="og:url" content="${url}">
  <meta property="og:image" content="${origin}/assets/social.png">
  <meta property="og:image:alt" content="goproxy.io">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <script type="application/ld+json">${JSON.stringify(graph).replaceAll("<", "\\u003c")}</script>
  <script type="application/json" id="messages">${JSON.stringify(t.messages).replaceAll("<", "\\u003c")}</script>
  <script>try{document.documentElement.dataset.theme=localStorage.getItem('theme')||''}catch{}</script>
  <script defer src="/assets/main.js?v=12"></script>
  <script defer src="/assets/globe.js"></script>
</head>
<body>
  ${icons}
  <header><div class="wrap bar">
    ${brand}
    <nav id="nav">${nav.map(([key, text]) => `<a href="#${key}">${text}</a>`).join("")}</nav>
    <div class="tools">
      <a href="${git}" aria-label="GitHub">${icon("github")}<span>GitHub</span></a>
      <details class="locale">
        <summary aria-label="${t.language} · ${lang.name}">${icon("globe")}<bdi>${lang.name}</bdi></summary>
        <div>${picker}</div>
      </details>
      <button id="theme" hidden aria-label="${t.theme}">${icon("sun")}${icon("moon")}</button>
      <button id="menu" hidden aria-expanded="false" aria-controls="nav" aria-label="${t.menu}">${icon("menu")}</button>
    </div>
  </div></header>
  <main class="wrap">
    <section class="hero">
      <div class="intro">
        <a href="#status" class="indicator" hidden><i></i><span></span></a>
        <h1>${t.headline[0]}<br><em>${t.headline[1]}</em></h1>
        <p>${t.intro}</p>
        ${command(setup[0][2])}
        <div class="platforms"><bdi dir="ltr">macOS · Linux · Windows</bdi><a href="#setup">${t.more}${icon("down")}</a></div>
      </div>
      <div class="art" aria-hidden="true"><canvas width="1400" height="1300"></canvas></div>
    </section>
    <section id="status" hidden>
      <div class="status-title"><h2>${t.network}</h2>
        <button id="refresh">${icon("refresh")}${t.refresh}</button>
      </div>
      <div class="metrics">
        ${probes.map(([key, label, path]) => `<div class="metric" data-path="${path}"><div>${icon(key)}${label}</div><strong dir="ltr">—</strong><small></small></div>`).join("\n        ")}
      </div>
      <p class="caption">${t.measured} <time></time></p>
    </section>
    <section id="setup" class="split">
      <h2>${t.start}</h2>
      <div class="group">
        ${setup.map(([name, hint, cmd]) => `<article><h3>${name}</h3><p>${hint}</p>${command(cmd)}</article>`).join("\n")}
      </div>
    </section>
    <section id="faq" class="split">
      <h2>${t.faq}</h2>
      <div>
        ${faq.map(([key, [q, a]]) => `<details id="${key}"><summary>${q}</summary><p>${format(a)}</p></details>`).join("\n")}
      </div>
    </section>
    <section id="sponsor" class="split">
      <div><h2>${t.sponsor}</h2><p>${t.support}</p></div>
      <div class="group">
        ${wallets.map(({name,src,address}) => `<article><h3>${name}</h3><div class="wallet"><img width="112" height="112" loading="lazy" src="${src}" alt="${t.qr}">${command(address, false)}</div></article>`).join("\n")}
      </div>
    </section>
  </main>
  <footer class="wrap" id="contact">${brand}<a href="mailto:admin@goproxy.io">${t.contact}</a><a href="${git}">GitHub</a><a href="${git}/blob/master/LICENSE">${t.license}</a></footer>
  <output role="status"></output>
</body>
</html>`);

  const md = [
    "# " + title, t.intro, "## " + t.start,
    ...setup.flatMap(([name, hint, cmd]) => ["### " + name, hint, "```\n" + cmd.replace(host,"goproxy.io") + "\n```"]),
    "## " + t.faq,
    ...faq.flatMap(([, [q, a]]) => ["### " + q, a.replace("{check}", "`go env GOPROXY`")
      .replace("{proxy}", "`https://goproxy.io,direct`").replace(/\[([^\]]+)\]/, `[$1](${git}/issues)`)]),
    "## " + t.network, t.measured,
    probes.map(([,label,path]) => `- ${label} — GET \`${path}\``).join("\n"),
    `[${t.home}](${url}) · [${t.sponsor}](${url}#sponsor) · [GitHub](${git}) · [${t.contact}](mailto:admin@goproxy.io)`,
  ];
  output("index.md", md.join("\n\n"));
}

const english = JSON.parse(read("locales/en.json"));
for (const [id, lang] of entries) {
  const t = JSON.parse(read("locales/" + id + ".json"));
  validate(english, t, id);
  writePages(id, lang, t);
}

writeFileSync("public/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">
${entries.map(([id]) => `  <url>
    <loc>${origin}/${id}/</loc>
    ${alternatives.map(attrs => `<xhtml:link ${attrs}/>`).join("\n    ")}
  </url>`).join("\n")}
</urlset>
`);

writeFileSync("public/llms.txt", `# goproxy.io

> A free, open-source proxy for downloading public Go modules with Go checksum database support.

Use the guide on the requested host for the matching GOPROXY command. Keep private module paths out of public requests.

## Setup and troubleshooting

${entries.map(([id, lang]) => `- [${lang.name}](/${id}/index.md)`).join("\n")}
- [All languages](/llms-full.txt)
- [Agent skill](/skills/configure-goproxy/SKILL.md)

## Optional

- [Capabilities](/agents.json)
- [Source and issues](${git})
- [Go module proxy protocol](https://go.dev/ref/mod#goproxy-protocol)
`);

writeFileSync("public/llms-full.txt", entries.map(([id]) =>
  readFileSync("public/" + id + "/index.md", "utf8")
).join("\n---\n\n"));
