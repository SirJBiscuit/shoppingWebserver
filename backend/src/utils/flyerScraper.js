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

// ---------------------------------------------------------------------------
// Discovery — find a store's weekly-ad URL automatically.
// ---------------------------------------------------------------------------

// Known-chain weekly-ad pages, keyed on a substring of the store's
// chain/name (lowercase, longest match wins). Best-effort — many pages
// are JS-rendered; discovery only "finds" an ad when scrapeFlyerUrl
// extracts at least MIN_ITEMS.
const CHAIN_AD_URLS = {
  'walmart': 'https://www.walmart.com/weeklyad',
  'kroger': 'https://www.kroger.com/weeklyad',
  'ralphs': 'https://www.ralphs.com/weeklyad',
  'fred meyer': 'https://www.fredmeyer.com/weeklyad',
  'king soopers': 'https://www.kingsoopers.com/weeklyad',
  'publix': 'https://www.publix.com/savings/weekly-ad',
  'aldi': 'https://www.aldi.us/en/weekly-specials/',
  'target': 'https://weeklyad.target.com/',
  'meijer': 'https://mperks.meijer.com/weeklyad/',
  'safeway': 'https://www.safeway.com/foru/weeklyad.html',
  'albertsons': 'https://local.albertsons.com/weeklyad',
  'heb': 'https://www.heb.com/weekly-ad',
  'h-e-b': 'https://www.heb.com/weekly-ad',
  'food lion': 'https://www.foodlion.com/weekly-specials/',
  'shoprite': 'https://www.shoprite.com/weekly-circular',
  'wegmans': 'https://www.wegmans.com/weekly-ad',
  'whole foods': 'https://www.wholefoodsmarket.com/sales-flyer',
  'trader joe': 'https://www.traderjoes.com/fearless-flyer',
  'cvs': 'https://www.cvs.com/weeklyad',
  'walgreens': 'https://www.walgreens.com/offers/weeklyad',
  'rite aid': 'https://www.riteaid.com/weeklyad',
  'dollar general': 'https://www.dollargeneral.com/weekly-ad',
  'giant': 'https://giantfood.com/savings/weekly-ad',
  'stop & shop': 'https://stopandshop.com/savings/weekly-ad',
  'piggly wiggly': 'https://www.pigglywiggly.com/weekly-ad',
};

const AD_LINK_HINT = /weekly[\s-]*(?:ad|special|flyer|circular)|flyer|circular|weeklyad|sale[s]?-flyer|\bdeals?\b|\bsavings?\b/i;
const MIN_ITEMS = 3;

const slugify = (s) => String(s || '').toLowerCase().replace(/&/g, 'and')
  .replace(/[^a-z0-9]+/g, '').trim(); // "Stop & Shop" -> "stopandshop"

const chainKey = (store) => {
  const hay = `${store.chain || store.store_chain || ''} ${store.name || store.store_name || ''}`.toLowerCase();
  // longest key that appears in chain/name wins (e.g. "fred meyer" > "meyer")
  return Object.keys(CHAIN_AD_URLS).sort((a, b) => b.length - a.length)
    .find((k) => hay.includes(k));
};

// Pull ad-ish links off a homepage: hrefs + link text hinting at the flyer.
const homepageAdLinks = async (homepageUrl) => {
  try {
    const response = await axios.get(homepageUrl, FETCH_OPTS);
    const $ = cheerio.load(response.data);
    const links = new Set();
    $('a[href]').each((_, el) => {
      const href = $(el).attr('href');
      const text = $(el).text();
      if (!href) return;
      if (AD_LINK_HINT.test(href) || AD_LINK_HINT.test(text)) {
        try { links.add(new URL(href, homepageUrl).toString()); } catch { /* bad href */ }
      }
    });
    return Array.from(links).slice(0, 5);
  } catch {
    return [];
  }
};

/**
 * Discover a store's weekly-ad page: try the known-chain URL, then
 * ad-ish links found on the store's homepage, then common ad paths.
 * Returns the first URL whose scrape yields >= MIN_ITEMS candidates.
 * @param {{name?, store_name?, chain?, store_chain?}} store
 * @returns {Promise<{url, items, count, source}|null>}
 */
async function discoverFlyerUrl(store) {
  const key = chainKey(store);
  const candidates = new Set();
  if (key) candidates.add(CHAIN_AD_URLS[key]);

  const slug = slugify(store.chain || store.store_chain || store.name || store.store_name);
  if (slug) {
    const home = `https://www.${slug}.com`;
    // ad-ish links straight off the homepage (e.g. nav "Weekly Ad")
    (await homepageAdLinks(home)).forEach((l) => { candidates.add(l); });
    // blind path guesses as the last resort
    ['/weekly-ad', '/weeklyad', '/weekly-specials', '/flyer', '/circular', '/deals']
      .forEach((p) => { candidates.add(home + p); });
  }

  for (const url of Array.from(candidates).slice(0, 8)) {
    try {
      const r = await scrapeFlyerUrl(url);
      if (r.count >= MIN_ITEMS) {
        return { url, items: r.items, count: r.count, source: r.source };
      }
    } catch { /* unreachable page — try next */ }
  }
  return null;
}

module.exports = { scrapeFlyerUrl, discoverFlyerUrl };
