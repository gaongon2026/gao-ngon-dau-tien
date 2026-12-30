// API tin tức giá gạo (giai đoạn 2 trong ARCHITECTURE.md).
// Máy chủ gọi Google News RSS thay trình duyệt, bỏ proxy công cộng.
// Cache 15 phút phía máy chủ/CDN, giới hạn tần suất theo IP,
// nguồn tin lỗi thì trả bản lưu cũ (stale) thay vì lỗi trắng.

const CACHE_TTL_MS = 15 * 60 * 1000;
const STALE_TTL_MS = 6 * 60 * 60 * 1000;
const UPSTREAM_TIMEOUT_MS = 8000;
const MAX_ITEMS = 30;
const ALLOWED_WHEN = new Set(["1d", "7d", "30d"]);

// Token bucket theo IP: sức chứa 60, nạp lại 1 token/giây.
// Serverless có thể chạy nhiều instance nên đây là giới hạn mềm;
// lớp bảo vệ chính là cache CDN ở header Cache-Control bên dưới.
const BUCKET_CAPACITY = 60;
const BUCKET_REFILL_PER_MS = 1 / 1000;
const buckets = new Map();
const cache = new Map();

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.length) {
    return forwarded.split(",")[0].trim();
  }
  return req.socket?.remoteAddress || "unknown";
}

function takeToken(ip, now) {
  let bucket = buckets.get(ip);
  if (!bucket) {
    bucket = { tokens: BUCKET_CAPACITY, updatedAt: now };
    buckets.set(ip, bucket);
  }
  const elapsed = now - bucket.updatedAt;
  bucket.tokens = Math.min(BUCKET_CAPACITY, bucket.tokens + elapsed * BUCKET_REFILL_PER_MS);
  bucket.updatedAt = now;
  if (bucket.tokens < 1) {
    return Math.ceil((1 - bucket.tokens) / BUCKET_REFILL_PER_MS / 1000);
  }
  bucket.tokens -= 1;
  return 0;
}

function decodeEntities(text) {
  return text
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
    .trim();
}

function tagText(block, tag) {
  const match = block.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</${tag}>`, "i"));
  return match ? decodeEntities(match[1]) : "";
}

function parseRss(xmlText) {
  const seen = new Set();
  const items = [];
  for (const match of xmlText.matchAll(/<item>([\s\S]*?)<\/item>/gi)) {
    const block = match[1];
    const title = tagText(block, "title") || "Tin giá gạo";
    const link = tagText(block, "link");
    const source = tagText(block, "source");
    const pubDate = tagText(block, "pubDate");
    if (!/^https?:\/\//i.test(link)) continue;
    const dedupeKey = link.toLowerCase();
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    items.push({ title, link, source, pubDate });
  }
  items.sort((a, b) => new Date(b.pubDate || 0) - new Date(a.pubDate || 0));
  return items.slice(0, MAX_ITEMS);
}

async function fetchUpstream(query, when) {
  const q = encodeURIComponent(`${query} when:${when}`);
  const url = `https://news.google.com/rss/search?q=${q}&hl=vi&gl=VN&ceid=VN:vi`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const response = await fetch(url, {
      signal: controller.signal,
      headers: { "user-agent": "gao-ngon-dau-tien/2.0 (+https://gao-ngon-dau-tien.vercel.app)" }
    });
    if (!response.ok) throw new Error(`upstream ${response.status}`);
    const text = await response.text();
    const items = parseRss(text);
    if (!items.length) throw new Error("upstream empty");
    return items;
  } finally {
    clearTimeout(timer);
  }
}

function sendJson(res, status, body, cacheControl) {
  res.statusCode = status;
  res.setHeader("content-type", "application/json; charset=utf-8");
  res.setHeader("access-control-allow-origin", "*");
  res.setHeader("cache-control", cacheControl);
  res.end(JSON.stringify(body));
}

async function handler(req, res) {
  if (req.method !== "GET") {
    res.setHeader("allow", "GET");
    return sendJson(res, 405, { error: "method_not_allowed" }, "no-store");
  }

  const url = new URL(req.url, "https://gao-ngon-dau-tien.vercel.app");
  const query = (url.searchParams.get("q") || "giá gạo hôm nay").trim().slice(0, 120);
  const when = url.searchParams.get("when") || "7d";
  if (!query || !ALLOWED_WHEN.has(when)) {
    return sendJson(res, 400, { error: "invalid_query" }, "no-store");
  }

  const now = Date.now();
  const retryAfter = takeToken(clientIp(req), now);
  if (retryAfter > 0) {
    res.setHeader("retry-after", String(retryAfter));
    return sendJson(res, 429, { error: "rate_limited", retry_after: retryAfter }, "no-store");
  }

  const key = `${when}:${query.toLowerCase()}`;
  const entry = cache.get(key);
  if (entry && now - entry.savedAt < CACHE_TTL_MS) {
    return sendJson(
      res,
      200,
      { items: entry.items, cached_at: new Date(entry.savedAt).toISOString(), stale: false },
      "public, s-maxage=900, stale-while-revalidate=3600"
    );
  }

  try {
    const items = await fetchUpstream(query, when);
    cache.set(key, { items, savedAt: now });
    return sendJson(
      res,
      200,
      { items, cached_at: new Date(now).toISOString(), stale: false },
      "public, s-maxage=900, stale-while-revalidate=3600"
    );
  } catch (error) {
    if (entry && now - entry.savedAt < STALE_TTL_MS) {
      return sendJson(
        res,
        200,
        { items: entry.items, cached_at: new Date(entry.savedAt).toISOString(), stale: true },
        "public, s-maxage=60, stale-while-revalidate=3600"
      );
    }
    return sendJson(res, 502, { error: "upstream_unavailable" }, "no-store");
  }
}

module.exports = handler;
module.exports._test = { parseRss, decodeEntities, takeToken };
