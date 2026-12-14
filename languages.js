// Which of the app's languages (the files in locales/) matches the system's.
// Used by main.js.

// Chinese has two variants, one file each, named by script: zh-Hans
// (Simplified) and zh-Hant (Traditional). A tag without a script gets it
// from its region: Taiwan, Hong Kong and Macao write Traditional Chinese,
// the other regions (China, Singapore, none) Simplified.
const TRADITIONAL_REGIONS = ['TW', 'HK', 'MO'];

// The codes a system language tag can match, most specific first: the tag
// itself ("pt-BR"), the Chinese variant ("zh-Hans"), the base language ("pt").
function candidates(tag) {
  const [base, ...subtags] = tag.split(/[-_]/);
  const out = [tag];
  if (base.toLowerCase() === 'zh') {
    const script = subtags.find((s) => /^[a-z]{4}$/i.test(s));
    const region = subtags.find((s) => /^[a-z]{2}$/i.test(s));
    const variant = script ?? (region && TRADITIONAL_REGIONS.includes(region.toUpperCase()) ? 'Hant' : 'Hans');
    out.push(`zh-${variant}`);
  }
  out.push(base);
  return out;
}

// First of the system languages `tags` (in order of preference) available
// among `codes`, the codes of the app's languages; `fallback` if none is.
function matchLanguage(tags, codes, fallback) {
  for (const tag of tags) {
    for (const candidate of candidates(tag)) {
      const code = codes.find((c) => c.toLowerCase() === candidate.toLowerCase());
      if (code) return code;
    }
  }
  return fallback;
}

module.exports = { matchLanguage };
