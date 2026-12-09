/**
 * Lexio Worker - Dictionary lookup
 * ---------------------------------
 * The dictionary data lives as static files inside the frontend repository
 * (hosted on GitHub Pages):
 *
 *   data/ranges.json   -> [ {first, last, file}, ... ]  (sorted shard index)
 *   data/shards/s-N.json -> { "word": {phonetics, meanings, related, audio} }
 *
 * This module resolves a word to its shard with a binary search over the
 * ranges, then fetches that shard and reads the entry. Both the ranges
 * index and shards are cached (edge Cache API + in-isolate memory) so
 * repeated lookups are fast and GitHub is hit at most once per shard
 * per PoP per TTL.
 */

const RANGES_TTL = 86400; // 1 day
const SHARD_TTL = 86400; // 1 day
const MAX_MEMORY_SHARDS = 24;

const rangesMemory = { url: null, data: null, at: 0 };
const shardMemory = new Map(); // file -> parsed object (isolate lifetime)

export function normalizeWord(input) {
  return String(input || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[!?.;,:"“”'’]+$/g, "");
}

async function cachePut(ctx, url, response) {
  try {
    const cached = new Response(response.body, response);
    cached.headers.set("Cache-Control", `public, max-age=${SHARD_TTL}`);
    ctx.waitUntil(caches.default.put(url, cached));
  } catch {
    /* Cache API is a no-op on *.workers.dev - ignore */
  }
}

async function cacheMatch(url) {
  try {
    return await caches.default.match(url);
  } catch {
    return null;
  }
}

/** Load the shard index (binary-searchable ranges). */
export async function getRanges(env, ctx) {
  const base = String(env.DATA_BASE_URL || "").replace(/\/+$/, "");
  if (!base) {
    throw new Error("DATA_BASE_URL is not configured in the worker settings");
  }
  const url = `${base}/data/ranges.json`;

  // 1) in-isolate memory
  if (rangesMemory.url === url && rangesMemory.data && Date.now() - rangesMemory.at < RANGES_TTL * 1000) {
    return rangesMemory.data;
  }
  // 2) edge cache
  const cached = await cacheMatch(url);
  if (cached) {
    const data = await cached.json();
    Object.assign(rangesMemory, { url, data, at: Date.now() });
    return data;
  }
  // 3) origin (GitHub Pages)
  const res = await fetch(url, { cf: { cacheTtl: RANGES_TTL, cacheEverything: true } });
  if (!res.ok) throw new Error(`ranges.json fetch failed (${res.status})`);
  const clone = res.clone();
  const data = await res.json();
  Object.assign(rangesMemory, { url, data, at: Date.now() });
  cachePut(ctx, url, clone);
  return data;
}

function findRangeFile(ranges, word) {
  let low = 0;
  let high = ranges.length - 1;
  let found = null;
  while (low <= high) {
    const mid = (low + high) >> 1;
    const range = ranges[mid];
    if (word < range.first) {
      high = mid - 1;
    } else if (word > range.last) {
      low = mid + 1;
    } else {
      found = range.file;
      break;
    }
  }
  return found;
}

async function getShard(env, ctx, file) {
  const base = String(env.DATA_BASE_URL || "").replace(/\/+$/, "");
  const url = `${base}/data/${file}`;

  if (shardMemory.has(file)) return shardMemory.get(file);

  let res = await cacheMatch(url);
  if (!res) {
    res = await fetch(url, { cf: { cacheTtl: SHARD_TTL, cacheEverything: true } });
    if (!res.ok) throw new Error(`shard fetch failed (${res.status})`);
    cachePut(ctx, url, res.clone());
  }

  const data = await res.json();
  shardMemory.set(file, data);
  if (shardMemory.size > MAX_MEMORY_SHARDS) {
    shardMemory.delete(shardMemory.keys().next().value);
  }
  return data;
}

/**
 * Look up a word. Returns { found: true, word, entry } or { found: false }.
 */
export async function lookup(env, ctx, rawWord) {
  const word = normalizeWord(rawWord);
  if (!word) return { found: false, word };

  const ranges = await getRanges(env, ctx);
  const file = findRangeFile(ranges, word);
  if (!file) return { found: false, word };

  const shard = await getShard(env, ctx, file);
  const entry = shard[word];
  if (!entry) return { found: false, word };
  return { found: true, word, entry };
}

/** Damerau-Levenshtein (OSA) distance capped at `cap` (returns > cap when farther). */
function editDistanceCapped(a, b, cap = 2) {
  if (Math.abs(a.length - b.length) > cap) return cap + 1;
  const n = a.length;
  const m = b.length;
  let prev2 = null;
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    let rowMin = i;
    for (let j = 1; j <= m; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        v = Math.min(v, prev2[j - 2] + 1); // transposition
      }
      cur[j] = v;
      if (v < rowMin) rowMin = v;
    }
    if (rowMin > cap) return cap + 1; // early exit
    prev2 = prev;
    prev = cur;
  }
  return prev[m];
}

/** Can `query` be formed from the characters of `candidate` in order? */
function isSubsequence(query, candidate) {
  let i = 0;
  for (let j = 0; j < candidate.length && i < query.length; j++) {
    if (candidate[j] === query[i]) i++;
  }
  return i === query.length;
}

/** Build "did you mean" suggestions for a missing word. */
export async function suggest(env, ctx, rawWord, limit = 8) {
  const word = normalizeWord(rawWord);
  if (!word) return [];

  const base = String(env.DATA_BASE_URL || "").replace(/\/+$/, "");
  const url = `${base}/data/wordlist.json`;
  const cached = await cacheMatch(url);
  const res = cached || (await fetch(url, { cf: { cacheTtl: RANGES_TTL, cacheEverything: true } }));
  if (!cached) cachePut(ctx, url, res.clone());
  const words = await res.json();

  if (word.length < 3) {
    // short queries: prefix suggestions only
    const out = [];
    for (const candidate of words) {
      if (candidate.startsWith(word) && candidate !== word) out.push(candidate);
      if (out.length >= limit) break;
    }
    return out;
  }

  const prefixMatches = [];
  const fuzzy = []; // [word, distance, subseq?1:0]
  for (const candidate of words) {
    if (candidate === word) continue;
    if (candidate.startsWith(word)) {
      if (prefixMatches.length < 4) prefixMatches.push(candidate);
      continue;
    }
    const d = editDistanceCapped(word, candidate, 2);
    if (d <= 2) {
      fuzzy.push([candidate, d, isSubsequence(word, candidate) ? 0 : 1]);
    }
  }
  // distance, then words that read like the query, then similar length, then alphabetical
  fuzzy.sort(
    (x, y) =>
      x[1] - y[1] ||
      x[2] - y[2] ||
      Math.abs(x[0].length - word.length) - Math.abs(y[0].length - word.length) ||
      (x[0] < y[0] ? -1 : 1)
  );

  const out = [];
  const seen = new Set();
  for (const candidate of [...prefixMatches, ...fuzzy.map((f) => f[0])]) {
    if (seen.has(candidate)) continue;
    seen.add(candidate);
    out.push(candidate);
    if (out.length >= limit) return out;
  }
  // filler: words containing the query
  for (const candidate of words) {
    if (!seen.has(candidate) && candidate.includes(word)) {
      seen.add(candidate);
      out.push(candidate);
      if (out.length >= limit) return out;
    }
  }
  return out;
}
