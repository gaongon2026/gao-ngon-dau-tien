// Bảng giá gạo đã kiểm chứng (giai đoạn 3 trong ARCHITECTURE.md).
// Quan sát giá được lưu trong Neon Postgres; dữ liệu hạt giống đã duyệt
// nằm ở data/seed-observations.json và được đồng bộ vào cơ sở dữ liệu.
// Chỉ giá qua được cổng kiểm chứng nhiều nguồn mới được công bố.

const { sql, ensureSchema } = require("../lib/db");
const { computePublished } = require("../lib/prices");
const seedObservations = require("../data/seed-observations.json");

let seedSynced = null;

function syncSeed() {
  if (!seedSynced) {
    seedSynced = (async () => {
      for (const obs of seedObservations) {
        await sql(
          `INSERT INTO price_observations
             (commodity, category, region, unit, price_low, price_high,
              source_name, source_url, observed_on)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
           ON CONFLICT DO NOTHING`,
          [
            obs.commodity, obs.category, obs.region, obs.unit,
            obs.price_low, obs.price_high,
            obs.source_name, obs.source_url, obs.observed_on
          ]
        );
      }
    })().catch((error) => {
      seedSynced = null;
      throw error;
    });
  }
  return seedSynced;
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
  try {
    await ensureSchema();
    await syncSeed();
    const observations = await sql(
      `SELECT commodity, category, region, unit, price_low, price_high,
              source_name, source_url, observed_on::text AS observed_on
       FROM price_observations
       WHERE observed_on >= CURRENT_DATE - INTERVAL '14 days'
       ORDER BY observed_on DESC`
    );
    const { published, pending } = computePublished(observations);
    return sendJson(
      res,
      200,
      {
        items: published,
        pending: pending.map(({ commodity, category, region, status, source_count, observed_on }) =>
          ({ commodity, category, region, status, source_count, observed_on })),
        generated_at: new Date().toISOString(),
        note: "Giá mang tính tham khảo tại thời điểm cập nhật và chỉ được công bố khi có ít nhất hai nguồn độc lập thống nhất. Vui lòng xác nhận lại trước khi giao dịch."
      },
      "public, s-maxage=300, stale-while-revalidate=3600"
    );
  } catch (error) {
    const status = error.code === "database_not_configured" ? 503 : 502;
    return sendJson(res, status, { error: "prices_unavailable" }, "no-store");
  }
}

module.exports = handler;
