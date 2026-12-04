const axios = require('axios');
const cheerio = require('cheerio');

/**
 * flyerScraper — extracts sale-item candidates from a store's weekly-ad
 * page so an admin can review them before saving into store_flyers.
 *
 * Two strategies, in order:
 *  1. JSON-LD Product / Offer / ItemList nodes (many store sites emit them)
 *  2. Text-line regex — lines ending in a dollar amount ("Milk 2.99",
 *     "Ground Beef $4.49/lb", "2/$5") become name + price pairs.
 *
 * Everything is returned as candidates — nothing is saved here; the admin
 * reviews the extracted lines in the Flyers tab before writing.
 */

const FETCH_OPTS = {
  headers: {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
    'Accept': 'text/html,application/xhtml+xml',
    'Accept-Language': 'en-US,en;q=0.9',
  },
  timeout: 15000,
  maxContentLength: 5 * 1024 * 1024,
  maxRedirects: 5,
};

const cleanName = (s) => String(s || '')
  .replace(/\s+/g, ' ')
  .replace(/^[\s•·*\-–—:|]+|[\s•·*\-–—:|]+$/g, '')
  .trim();

const plausibleName = (s) => {
  if (!s || s.length < 3 || s.length > 120) return false;
  if (!/[a-zA-Z]/.test(s)) return false;              // needs letters
  if (/^(save|sale|was|now|with|card|limit|price|ad|weekly|valid|offer|deal)\b/i.test(s)) return false; // boilerplate
  if ((s.match(/\d/g) || []).length > s.length / 2) return false; // mostly digits (skus, dates)
  return true;
};

const push = (map, name, price, category) => {
  name = cleanName(name);
  if (!plausibleName(name)) return;
  const key = name.toLowerCase();
  if (map.has(key)) return;
  map.set(key, {
    name,
    price: price != null && price !== '' && !Number.isNaN(parseFloat(price)) ? parseFloat(price) : null,
    category: category || null,
  });
};

// --- Strategy 1: JSON-LD ------------------------------------------------
const ldItems = ($, out) => {
  const nodes = $('script[type="application/ld+json"]');
  const walk = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) { node.forEach(walk); return; }
    const t = node['@type'];
    const types = Array.isArray(t) ? t : [t];
    if (types.includes('Product')) {
      const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
      push(out, node.name, offer?.price ?? offer?.lowPrice, node.category);
      return;
    }
    if (types.includes('Offer')) {
      const item = node.itemOffered;
      const name = node.name || item?.name;
      push(out, name, node.price ?? node.lowPrice);
      return;
    }
    if (types.includes('ItemList') && Array.isArray(node.itemListElement)) {
      node.itemListElement.forEach((el) => { walk(el && (el.item || el)); });
    }
    // containers like @graph / WebPage.mainEntity
    if (node['@graph']) walk(node['@graph']);
    if (node.mainEntity) walk(node.mainEntity);
  };
  for (let i = 0; i < nodes.length; i++) {
    try { walk(JSON.parse($(nodes[i]).html())); } catch { /* malformed ld+json */ }
  }
};

// --- Strategy 2: text-line "Name … $X.XX" -------------------------------
// Matches a trailing (or embedded) price: "$3.99", "3.99", "2/$5", "B1G1".
const TEXT_PRICE = /^(.*?)(?:\s*[-–—:|]\s*|\s+)\$?\s*(\d{1,3}(?:\.\d{1,2})?)(?:\s*(?:each|ea|\/lb|lb|limit\s*\d+|save.*))?\s*$/i;
const MULTI_PRICE = /^(.*?)(\d+)\s*\/\s*\$(\d{1,3}(?:\.\d{1,2})?)/;   // "Milk 2/$5"
const EMBEDDED_PRICE = /^(.*?)\$(\d{1,3}(?:\.\d{1,2})?)\s*(?:each|ea)?\s*$/i;

const textItems = ($, out) => {
  const seenLines = new Set();
  // Elements that commonly hold deal text; broad selector, dedupe via seenLines.
  $('li, p, span, div, h1, h2, h3, h4, h5, h6, td').each((_, el) => {
    // Only leaf-ish elements — skip ones whose children already produce text
    if ($(el).children().length > 1) return;
    const raw = $(el).text().replace(/\s+/g, ' ').trim();
    if (!raw || raw.length < 4 || raw.length > 200 || !/\$|\d/.test(raw)) return;
    if (seenLines.has(raw)) return;
    seenLines.add(raw);

    let m = raw.match(MULTI_PRICE);
    if (m?.[1]) { push(out, m[1], (parseFloat(m[3]) / parseFloat(m[2])).toFixed(2)); return; }
    m = raw.match(EMBEDDED_PRICE);
    if (m) { push(out, m[1], m[2]); return; }
    m = raw.match(TEXT_PRICE);
    if (m && m[1]) push(out, m[1], m[2]);
  });
};

/**
 * Scrape a weekly-ad page for sale-item candidates.
 * @param {string} url - flyer page URL
 * @returns {{items: Array, source: 'jsonld'|'text'|'none', elapsedMs: number}}
 */
async function scrapeFlyerUrl(url) {
  const started = Date.now();
  const response = await axios.get(url, FETCH_OPTS);
  const $ = cheerio.load(response.data);

  const out = new Map();
  ldItems($, out);
  const source = out.size ? 'jsonld' : 'text';
  if (!out.size) textItems($, out);

  return {
    items: Array.from(out.values()).slice(0, 300),
    count: out.size,
    source: out.size ? source : 'none',
    elapsedMs: Date.now() - started,
  };
}

module.exports = { scrapeFlyerUrl };
