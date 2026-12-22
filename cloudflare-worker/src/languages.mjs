export const languages = {
  en: { tag: "en", locale: "en_US", name: "English" },
  zh: { tag: "zh-Hans", locale: "zh_CN", name: "简体中文" },
  "zh-tw": { tag: "zh-Hant", locale: "zh_TW", name: "繁體中文" },
  pt: { tag: "pt", locale: "pt_PT", name: "Português" },
  de: { tag: "de", locale: "de_DE", name: "Deutsch" },
  es: { tag: "es", locale: "es_ES", name: "Español" },
  ja: { tag: "ja", locale: "ja_JP", name: "日本語" },
  ar: { tag: "ar", locale: "ar_SA", name: "العربية" },
  vi: { tag: "vi", locale: "vi_VN", name: "Tiếng Việt" },
  ru: { tag: "ru", locale: "ru_RU", name: "Русский" },
  fr: { tag: "fr", locale: "fr_FR", name: "Français" },
  ko: { tag: "ko", locale: "ko_KR", name: "한국어" },
};

export function preferredLanguage(headers) {
  const saved = headers.get("Cookie")?.match(/(?:^|;\s*)goproxy_lang=([a-z-]+)(?:;|$)/)?.[1];
  if (Object.hasOwn(languages, saved)) return saved;

  let best = "en";
  let quality = 0;
  for (const range of (headers.get("Accept-Language") || "").split(",")) {
    const [tag, weight] = range.trim().toLowerCase().split(/\s*;\s*/);
    const [base, ...parts] = tag.split("-");
    const traditional = parts.includes("hant") ||
      (!parts.includes("hans") && parts.some(part => ["tw", "hk", "mo"].includes(part)));
    const code = base === "zh" && traditional ? "zh-tw" : base;
    if (!Object.hasOwn(languages, code)) continue;
    const q = weight === undefined ? 1 : Number(weight.match(/^q\s*=\s*([\d.]+)$/)?.[1]);
    if (q > quality && q <= 1) {
      best = code;
      quality = q;
    }
  }
  return best;
}
