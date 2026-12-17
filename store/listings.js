// Generates store/listings.csv, the Store listings in the format of Partner
// Center's "Import listings", from the texts of store/listing/<lang>.md.
//
//   node store/listings.js     (npm run store-listings)
//
// The CSV itself is the template: its rows, IDs and the fields not written
// here (DevStudio, logos...) are kept; the fields taken from the listings
// are rewritten in every language column, and a column is added for a new
// listing. See store/README.md.

const fs = require('node:fs');
const path = require('node:path');

const LISTING_DIR = path.join(__dirname, 'listing');
const CSV_FILE = path.join(__dirname, 'listings.csv');
const BOM = '\uFEFF';
const FIXED_COLUMNS = 4; // Field, ID, Type, default

// The limits of Partner Center (store/README.md).
const LIMITS = {
  title: 256,
  description: 10000,
  releaseNotes: 1500,
  features: 20,
  feature: 200,
  screenshots: 10,
  caption: 200,
  shortDescription: 1000,
  searchTerms: 7,
  searchTerm: 30,
  searchWords: 21,
  copyright: 200,
  licenseTerms: 10000,
};

// --- CSV (RFC 4180) ---

function parseCsv(text) {
  if (text.startsWith(BOM)) text = text.slice(1);
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\r' && text[i + 1] === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; i++; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += c;
  }
  if (quoted) throw new Error('CSV: unterminated quoted cell');
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

// Like Partner Center's export: BOM, CRLF between records, cells quoted only
// when needed.
function formatCsv(rows) {
  const cell = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return BOM + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

// --- Listing texts (store/listing/<lang>.md) ---

function sections(md) {
  const out = {};
  let name = null;
  for (const line of md.replace(/\r\n/g, '\n').split('\n')) {
    const h = /^## (.+)$/.exec(line);
    if (h) { name = h[1].trim(); out[name] = []; } else if (name) out[name].push(line);
  }
  for (const k of Object.keys(out)) out[k] = out[k].join('\n').trim();
  return out;
}

function numbered(text, section) {
  return text.split('\n').filter((l) => l.trim()).map((l, i) => {
    const m = /^(\d+)\. (.+)$/.exec(l.trim());
    if (!m || Number(m[1]) !== i + 1) throw new Error(`${section}: expected item ${i + 1}, found "${l}"`);
    return m[2].trim();
  });
}

function parseListing(md) {
  const s = sections(md);
  const get = (name) => {
    if (!(name in s)) throw new Error(`missing section "## ${name}"`);
    return s[name];
  };
  const screenshots = get('Screenshots').split('\n').filter((l) => /^\d+\. /.test(l.trim()));
  return {
    title: get('Product name'),
    description: get('Description'),
    releaseNotes: get("What's new in this version"),
    features: numbered(get('Product features'), 'Product features'),
    screenshots: numbered(screenshots.join('\n'), 'Screenshots').map((item) => {
      const m = /^`([^`]+)`\s*:\s*(.+)$/.exec(item);
      if (!m) throw new Error(`Screenshots: expected "\`file\`: caption", found "${item}"`);
      return { file: m[1], caption: m[2].trim() };
    }),
    shortDescription: get('Short description'),
    searchTerms: numbered(get('Search terms'), 'Search terms'),
    copyright: get('Copyright and trademark info'),
    licenseTerms: get('Additional license terms'),
  };
}

// The problems of a listing against the limits of Partner Center.
function checkListing(l) {
  const errors = [];
  const max = (what, text, n) => { if ([...text].length > n) errors.push(`${what}: ${[...text].length} characters, at most ${n}`); };
  const empty = (what, text) => { if (!text) errors.push(`${what}: empty`); };
  empty('Product name', l.title);
  empty('Description', l.description);
  empty('Short description', l.shortDescription);
  max('Product name', l.title, LIMITS.title);
  max('Description', l.description, LIMITS.description);
  max("What's new in this version", l.releaseNotes, LIMITS.releaseNotes);
  if (l.features.length > LIMITS.features) errors.push(`Product features: ${l.features.length}, at most ${LIMITS.features}`);
  l.features.forEach((f, i) => max(`Product feature ${i + 1}`, f, LIMITS.feature));
  if (!l.screenshots.length) errors.push('Screenshots: none');
  if (l.screenshots.length > LIMITS.screenshots) errors.push(`Screenshots: ${l.screenshots.length}, at most ${LIMITS.screenshots}`);
  l.screenshots.forEach((s, i) => max(`Screenshot caption ${i + 1}`, s.caption, LIMITS.caption));
  max('Short description', l.shortDescription, LIMITS.shortDescription);
  if (l.searchTerms.length > LIMITS.searchTerms) errors.push(`Search terms: ${l.searchTerms.length}, at most ${LIMITS.searchTerms}`);
  l.searchTerms.forEach((t, i) => max(`Search term ${i + 1}`, t, LIMITS.searchTerm));
  const words = l.searchTerms.reduce((n, t) => n + t.split(/\s+/).filter(Boolean).length, 0);
  if (words > LIMITS.searchWords) errors.push(`Search terms: ${words} words, at most ${LIMITS.searchWords}`);
  max('Copyright and trademark info', l.copyright, LIMITS.copyright);
  max('Additional license terms', l.licenseTerms, LIMITS.licenseTerms);
  return errors;
}

// --- CSV from the listings ---

// The value of every field taken from a listing; the numbered fields not
// used (Feature13...) are emptied.
function listingFields(lang, l, rowNames) {
  const fields = {
    Title: l.title,
    Description: l.description,
    ReleaseNotes: l.releaseNotes,
    ShortDescription: l.shortDescription,
    CopyrightTrademarkInformation: l.copyright,
    AdditionalLicenseTerms: l.licenseTerms,
  };
  const list = (prefix, values) => {
    const rows = rowNames.filter((n) => new RegExp(`^${prefix}\\d+$`).test(n));
    if (values.length > rows.length) throw new Error(`${lang}: ${values.length} values for ${prefix}, the CSV has ${rows.length} rows`);
    for (const n of rows) fields[n] = values[Number(n.slice(prefix.length)) - 1] || '';
  };
  list('Feature', l.features);
  list('SearchTerm', l.searchTerms);
  // Relative to the folder of the CSV, uploaded with it.
  list('DesktopScreenshot', l.screenshots.map((s) => `screenshots/${lang}/${s.file}`));
  list('DesktopScreenshotCaption', l.screenshots.map((s) => s.caption));
  return fields;
}

// rows: the CSV as it is; listings: { 'en-US': listing, ... }. Returns the
// new rows.
function buildCsv(rows, listings) {
  const header = rows[0].slice();
  if (header[0] !== 'Field' || header.length < FIXED_COLUMNS) throw new Error('CSV: not a Partner Center listings export');
  const out = rows.map((r) => r.slice());
  const langs = Object.keys(listings);
  const columnOf = (lang) => header.findIndex((h, i) => i >= FIXED_COLUMNS && h.toLowerCase() === lang.toLowerCase());
  for (let i = FIXED_COLUMNS; i < header.length; i++) {
    if (!langs.some((l) => l.toLowerCase() === header[i].toLowerCase())) throw new Error(`CSV: column "${header[i]}" has no listing in store/listing/`);
  }
  // A new language: a new column, with the other fields copied from the first language.
  for (const lang of langs) {
    if (columnOf(lang) >= 0) continue;
    header.push(lang.toLowerCase());
    out[0] = header.slice();
    for (let r = 1; r < out.length; r++) out[r].push(out[r][FIXED_COLUMNS] || '');
  }
  const rowNames = out.map((r) => r[0]);
  for (const lang of langs) {
    const col = columnOf(lang);
    for (const [name, value] of Object.entries(listingFields(lang, listings[lang], rowNames))) {
      const r = rowNames.indexOf(name);
      if (r < 0) throw new Error(`CSV: no row "${name}"`);
      out[r][col] = value;
    }
  }
  return out;
}

function readListings(dir = LISTING_DIR) {
  const listings = {};
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.md')).sort()) {
    const lang = file.slice(0, -3);
    try {
      listings[lang] = parseListing(fs.readFileSync(path.join(dir, file), 'utf8'));
    } catch (err) {
      throw new Error(`${file}: ${err.message}`);
    }
  }
  // English first, like Partner Center.
  const order = Object.keys(listings).sort((a, b) => (a === 'en-US' ? -1 : b === 'en-US' ? 1 : 0));
  return Object.fromEntries(order.map((l) => [l, listings[l]]));
}

function generate(csvFile = CSV_FILE, dir = LISTING_DIR) {
  const listings = readListings(dir);
  const errors = Object.entries(listings).flatMap(([lang, l]) => checkListing(l).map((e) => `${lang}: ${e}`));
  if (errors.length) throw new Error(errors.join('\n'));
  return formatCsv(buildCsv(parseCsv(fs.readFileSync(csvFile, 'utf8')), listings));
}

if (require.main === module) {
  try {
    fs.writeFileSync(CSV_FILE, generate());
    console.log(`Written ${path.relative(process.cwd(), CSV_FILE)}`);
  } catch (err) {
    console.error(err.message);
    process.exit(1);
  }
}

module.exports = { parseCsv, formatCsv, parseListing, checkListing, buildCsv, readListings, generate, LIMITS, CSV_FILE, LISTING_DIR };
