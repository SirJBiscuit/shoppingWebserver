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

// Card text merges accessibility labels and prices into names
// ("Wahl … 9891-100$19.96 Was$24.96", "Current price: $1.59$159").
// Cut at the first $ (nothing after it is part of the product name),
// strip retail badge prefixes, then trim punctuation.
const cleanName = (s) => String(s || '')
  .replace(/\s+/g, ' ')
  .split('$')[0]
  .replace(/\b(current price|options from|you save|was|now)\b.*$/i, '')
  .replace(/^(best seller|rollback|clearance|sponsored|popular|new|members? price|only at \w+)[,:\s-]+/i, '')
  .replace(/^[\s•·*\-–—:|,]+|[\s•·*\-–—:|,]+$/g, '')
  .trim();

const plausibleName = (s) => {
  if (!s || s.length < 3 || s.length > 120) return false;
  if (!/[a-zA-Z]/.test(s)) return false;              // needs letters
  // price/boilerplate labels and fragments that leak in as "names"
  if (/^(save|sale|was|now|with|card|limit|price|ad|weekly|valid|offer|deal|current|options|free|arrives|shipping|you|get|buy|final|through|expires|ends|each|per|only|estimated|reg|regular|when|before|after)\b/i.test(s)) return false;
  // date fragments ("Sun, Dec 6"), "8.36 per package (estimated)"
  if (/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*,?\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i.test(s)) return false;
  if (/\bper (package|pack|lb|oz|each)\b|\bestimated\b/i.test(s)) return false;
  if (/\b(current price|options from|you save)\b/i.test(s)) return false;
  if ((s.match(/\d/g) || []).length > s.length / 2) return false; // mostly digits (skus, dates)
  return true;
};

const push = (map, name, price, category, icon = null, brand = null) => {
  name = cleanName(name);
  if (!plausibleName(name)) return;
  const key = name.toLowerCase();
  if (map.has(key)) return;
  map.set(key, {
    name,
    price: price != null && price !== '' && !Number.isNaN(parseFloat(price)) ? parseFloat(price) : null,
    category: category || null,
    icon: icon && /^https?:\/\//i.test(icon) ? icon : null,
    brand: brand || null,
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

// --- Strategy: embedded JSON blobs --------------------------------------
// Most chain ad pages are React/Next apps whose deal data never renders as
// plain HTML — it's serialized into script blobs (__NEXT_DATA__,
// application/json islands, window.__FOO__ = {...}). Walking those blobs
// for name+price objects extracts far more than text-regex when present.
const NAME_KEYS = ['name', 'title', 'itemName', 'item_name', 'productName', 'displayName', 'shortDescription', 'description'];
const PRICE_KEYS = ['price', 'salePrice', 'sale_price', 'currentPrice', 'promoPrice', 'offerPrice', 'regularPrice', 'unitPrice', 'amount', 'value', 'priceValue'];

const sanePrice = (v) => {
  const n = parseFloat(v);
  return Number.isFinite(n) && n > 0 && n < 9999 ? n : null;
};
const priceFrom = (v) => {
  const n = sanePrice(v);
  if (n != null) return n;
  if (v && typeof v === 'object') {
    for (const k of ['value', 'amount', 'price', 'current', 'sale', 'regular', 'lowPrice', 'min']) {
      const p = sanePrice(v[k]);
      if (p != null) return p;
    }
  }
  return null;
};

const walkBlob = (node, out, budget) => {
  if (budget.n <= 0 || !node || typeof node !== 'object') return;
  budget.n -= 1;
  if (Array.isArray(node)) { node.forEach((c) => walkBlob(c, out, budget)); return; }
  let name = null;
  for (const k of NAME_KEYS) { if (typeof node[k] === 'string' && node[k]) { name = node[k]; break; } }
  let price = null;
  for (const k of PRICE_KEYS) { const p = priceFrom(node[k]); if (p != null) { price = p; break; } }
  if (name && price != null) {
    const cat = typeof node.category === 'string' ? node.category : (node.category?.name || node.department || null);
    const icon = node.image_url || node.image || node.cutout_image_url || node.imageUrl || null;
    const brand = typeof node.brand === 'string' ? node.brand : null;
    push(out, name, price, cat, icon, brand);
  }
  for (const v of Object.values(node)) {
    if (v && typeof v === 'object') walkBlob(v, out, budget);
  }
};

const jsonBlobItems = ($, out) => {
  const budget = { n: 150000 }; // node cap — ad pages embed whole app state
  const tryWalk = (txt) => {
    if (!txt || txt.length > 3_000_000) return;
    try { walkBlob(JSON.parse(txt), out, budget); } catch { /* not JSON */ }
  };
  $('script#__NEXT_DATA__, script[type="application/json"]').each((_, el) => {
    tryWalk($(el).html());
  });
  // window.__INITIAL_STATE__ = {...}; — assignment at top level of a script
  $('script:not([src]):not([type="application/ld+json"]):not([type="application/json"])').each((_, el) => {
    const t = ($(el).html() || '').trim();
    if (t.length < 50 || t.length > 2_000_000 || !t.includes('=')) return;
    const m = t.match(/(?:window\.)?__[A-Z0-9_]+__\s*=\s*(\{[\s\S]+\})\s*;?\s*$/);
    if (m) tryWalk(m[1].replace(/;+\s*$/, ''));
  });
};

// --- Strategy: price-only element + adjacent name -----------------------
// Ad cards render "Organic Milk" and "$3.99" as sibling leaves — the
// line-regex misses them because price and name never share a text node.
// Find leaf elements whose ENTIRE text is a price, then take the closest
// sibling/parent text as the name.
const PRICE_ONLY = /^\s*\$?\s*\d{1,3}(?:\.\d{1,2})?\s*(?:each|ea|\/lb)?\s*$|^\d{1,2}\s*\/\s*\$\d{1,3}(?:\.\d{1,2})?$/i;

const pairedItems = ($, out) => {
  $('span, div, p, li, td, h3, h4, h5').each((_, el) => {
    const $el = $(el);
    if ($el.children().length > 0) return; // leaf only
    const raw = $el.text().replace(/\s+/g, ' ').trim();
    if (!PRICE_ONLY.test(raw)) return;
    let price = null;
    const multi = raw.match(/(\d{1,2})\s*\/\s*\$(\d{1,3}(?:\.\d{1,2})?)/);
    if (multi) price = (parseFloat(multi[2]) / parseFloat(multi[1])).toFixed(2);
    else {
      const dm = raw.match(/\d{1,3}(?:\.\d{1,2})?/);
      if (dm) price = dm[0];
    }
    if (!price) return;
    // nearest name: previous element siblings, then parent's own text,
    // then the parent's previous sibling (card title above price row).
    let name = '';
    let sib = el.prev;
    for (let hops = 0; sib && hops < 4 && !name; hops += 1) {
      const t = $(sib).text().replace(/\s+/g, ' ').trim();
      if (plausibleName(t)) name = t;
      sib = sib.prev;
    }
    if (!name) {
      const ownText = $el.parent().clone().children().remove().end().text().replace(/\s+/g, ' ').trim();
      if (plausibleName(ownText)) name = ownText;
    }
    if (!name) {
      const pt = $el.parent().prev().text().replace(/\s+/g, ' ').trim();
      if (plausibleName(pt)) name = pt;
    }
    if (name) push(out, name, price);
  });
};

// --- Strategy: Flipp circulars ------------------------------------------
// Most US grocery weekly ads are Flipp-powered (Kroger family, Publix,
// Meijer, Safeway/Albertsons, Aldi, Dollar General, CVS, Walgreens,
// Target…). The retailer's ad page is a JS shell, but the same flyer data
// sits on Flipp's public JSON API — no rendering needed:
//   items:  flyers-ng.flippback.com/api/flipp/flyers/{id}/flyer_items
//   lookup: backflipp.wishabi.com/flipp/flyers?postal_code={zip}
// Flyer ids are mined from the page (iframe srcs, inline scripts, data
// attrs); discovery falls back to a zip + merchant-name lookup.
const FLIPP_ITEMS_URL = (id) =>
  `https://flyers-ng.flippback.com/api/flipp/flyers/${id}/flyer_items?locale=en`;
const FLIPP_LIST_URL = (zip) =>
  `https://backflipp.wishabi.com/flipp/flyers?locale=en&postal_code=${encodeURIComponent(zip)}`;

const FLIPP_ID_PATTERNS = [
  /"flyer_id"\s*:\s*"?(\d{5,})/g,
  /flyer_id=["']?(\d{5,})/g,
  /data-flyer-id=["'](\d{5,})/g,
  /flipp\.com\/(?:flyers\/)?(\d{5,})/g,
  /flyers\/(\d{5,})[/?"'\s]/g,
];

const flippIdsFromHtml = (html) => {
  const ids = new Set();
  const text = typeof html === 'string' ? html : '';
  for (const re of FLIPP_ID_PATTERNS) {
    re.lastIndex = 0;
    let m;
    while ((m = re.exec(text)) !== null && ids.size < 6) ids.add(m[1]);
  }
  return [...ids];
};

const flippFetchOpts = {
  ...FETCH_OPTS,
  headers: { ...FETCH_OPTS.headers, Accept: 'application/json' },
};

const flippItems = async (flyerId, out) => {
  try {
    const { data } = await axios.get(FLIPP_ITEMS_URL(flyerId), flippFetchOpts);
    const list = Array.isArray(data) ? data : (data?.items || []);
    for (const it of list) {
      const price = sanePrice(it.price ?? it.current_price ?? it.sale_price);
      if (price != null) {
        push(out, it.name || it.item_name, price,
          it.category_name || it.brand,
          it.cutout_image_url || it.image_url,
          typeof it.brand === 'string' ? it.brand : null);
      }
    }
  } catch { /* flyer gone or endpoint blocked */ }
};

// Pick current Flipp flyers near a zip whose merchant name matches the
// store's chain/name. Normalized containment scores exact > contains >
// token overlap; soonest-expiring wins ties.
const flippFlyersForMerchant = async (zip, merchantHint) => {
  const { data } = await axios.get(FLIPP_LIST_URL(zip), flippFetchOpts);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const hint = norm(merchantHint);
  if (!hint) return [];
  const score = (m) => {
    const mn = norm(m);
    if (!mn) return 0;
    if (mn === hint) return 3;
    if (mn.includes(hint) || hint.includes(mn)) return 2;
    return hint.split(' ').some((t) => t.length > 2 && mn.includes(t)) ? 1 : 0;
  };
  return (data?.flyers || [])
    .map((f) => ({ f, s: score(f.merchant) }))
    .filter((x) => x.s > 0)
    .sort((a, b) => b.s - a.s || new Date(a.f.valid_to) - new Date(b.f.valid_to))
    .slice(0, 2)
    .map((x) => x.f);
};

/**
 * Scrape a weekly-ad page for sale-item candidates.
 * @param {string} url - flyer page URL
 * @returns {{items: Array, source: 'jsonld'|'flipp'|'jsonblob'|'text'|'iframe'|'none', elapsedMs: number}}
 */
async function scrapeFlyerUrl(url) {
  const started = Date.now();
  const response = await axios.get(url, FETCH_OPTS);
  const $ = cheerio.load(response.data);

  const out = new Map();
  ldItems($, out);
  let source = out.size ? 'jsonld' : 'none';
  if (!out.size) {
    // Flipp-powered pages: flyer ids embedded in scripts/iframes/attrs
    for (const id of flippIdsFromHtml(response.data).slice(0, 3)) {
      await flippItems(id, out);
      if (out.size >= MIN_ITEMS) break;
    }
    if (out.size) source = 'flipp';
  }
  if (!out.size) { jsonBlobItems($, out); if (out.size) source = 'jsonblob'; }
  if (!out.size) {
    textItems($, out);
    pairedItems($, out);
    if (out.size) source = 'text';
  }
  if (!out.size) {
    // Hosted-circular iframes — the page is a shell; follow the embed and
    // re-run the whole pipeline on the platform page (depth 1).
    const iframeUrls = [];
    $('iframe[src]').each((_, el) => {
      const src = $(el).attr('src');
      if (src && /flipp|wishabi|flyer|circular|weekly/i.test(src)) iframeUrls.push(src);
    });
    for (const src of iframeUrls.slice(0, 2)) {
      try {
        const abs = new URL(src, url).toString();
        const r2 = await axios.get(abs, FETCH_OPTS);
        const $2 = cheerio.load(r2.data);
        ldItems($2, out);
        if (!out.size) jsonBlobItems($2, out);
        if (!out.size) { textItems($2, out); pairedItems($2, out); }
        if (!out.size) {
          for (const id of flippIdsFromHtml(r2.data).slice(0, 2)) {
            await flippItems(id, out);
            if (out.size) break;
          }
        }
        if (out.size) { source = 'iframe'; break; }
      } catch { /* dead embed — try next */ }
    }
  }

  return {
    items: Array.from(out.values()).slice(0, 300),
    count: out.size,
    source,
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

  // Flipp merchant lookup — catches chains whose ad pages are pure JS
  // shells (nothing in the static HTML to mine). Needs a store zip to
  // scope the flyer list, then matches on merchant name.
  const zip = store.zip_code || store.zip;
  const merchantHint = store.chain || store.store_chain || store.name || store.store_name;
  if (zip && merchantHint) {
    try {
      for (const flyer of await flippFlyersForMerchant(zip, merchantHint)) {
        const out = new Map();
        await flippItems(flyer.id, out);
        if (out.size >= MIN_ITEMS) {
          return {
            url: `https://flipp.com/flyers/${flyer.id}`,
            items: Array.from(out.values()).slice(0, 300),
            count: out.size,
            source: 'flipp',
          };
        }
      }
    } catch { /* flipp unreachable — nothing found */ }
  }
  return null;
}

// Stored-item gate — raw item rows ({name, price, category, icon, brand})
// normalized through the extractor's own rules: name cleaning + junk
// rejection, price bounds, and dedupe by normalized name (richest row
// wins). Used by every flyer write path AND by the weekly-ads read path
// to clean already-saved data on the way out.
const sanitizeItems = (items, cap = 500) => {
  const list = Array.isArray(items) ? items : (Array.isArray(items?.items) ? items.items : []);
  const seen = new Map();
  for (const it of list) {
    const name = cleanName(it?.name || it?.item_name || '').slice(0, 160);
    if (!plausibleName(name)) continue;
    const p = it?.price != null && it.price !== '' ? parseFloat(it.price) : null;
    const row = {
      name,
      price: Number.isFinite(p) && p > 0 && p < 5000 ? p : null,
      category: it?.category ? String(it.category).slice(0, 80) : null,
      icon: it?.icon && /^https?:\/\//i.test(it.icon) ? String(it.icon).slice(0, 500) : null,
      brand: it?.brand ? String(it.brand).slice(0, 100) : null,
    };
    const key = name.toLowerCase();
    const prev = seen.get(key);
    if (!prev || (!prev.icon && row.icon) || (prev.price == null && row.price != null)) seen.set(key, row);
    if (seen.size >= cap) break;
  }
  return [...seen.values()];
};

// Exported so review/teach gates (stores.js cleanFlyerItems, mdlTeach)
// apply the exact same name rules the extractor does — one definition
// of "junk" for the whole flyer pipeline.
module.exports = { scrapeFlyerUrl, discoverFlyerUrl, cleanName, plausibleName, sanitizeItems };
