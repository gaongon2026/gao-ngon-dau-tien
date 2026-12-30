// Kết nối Neon Postgres qua HTTP (không cần thêm thư viện).
// Chuỗi kết nối lấy từ biến môi trường DATABASE_URL do Vercel gắn sẵn,
// không bao giờ ghi ra code hay nhật ký.

function neonEndpoint(connectionString) {
  const url = new URL(connectionString);
  const labels = url.hostname.split(".");
  labels[0] = "api";
  return `https://${labels.join(".")}/sql`;
}

async function sql(query, params = []) {
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) {
    const error = new Error("database_not_configured");
    error.code = "database_not_configured";
    throw error;
  }
  const response = await fetch(neonEndpoint(connectionString), {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "neon-connection-string": connectionString
    },
    body: JSON.stringify({ query, params })
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(`neon_http_${response.status}`);
  }
  return data.rows || [];
}

let schemaReady = null;

function ensureSchema() {
  if (!schemaReady) {
    schemaReady = (async () => {
      await sql(`
        CREATE TABLE IF NOT EXISTS price_observations (
          id SERIAL PRIMARY KEY,
          commodity TEXT NOT NULL,
          category TEXT NOT NULL,
          region TEXT NOT NULL,
          unit TEXT NOT NULL DEFAULT 'đồng/kg',
          price_low INTEGER NOT NULL CHECK (price_low > 0),
          price_high INTEGER NOT NULL CHECK (price_high >= price_low),
          source_name TEXT NOT NULL,
          source_url TEXT NOT NULL,
          observed_on DATE NOT NULL,
          collected_at TIMESTAMPTZ NOT NULL DEFAULT now(),
          UNIQUE (commodity, category, region, unit, observed_on, source_name, price_low, price_high)
        )`);
      await sql(`
        CREATE INDEX IF NOT EXISTS price_observations_group_idx
        ON price_observations (commodity, category, region, observed_on DESC)`);
      await sql(`
        CREATE TABLE IF NOT EXISTS articles (
          id SERIAL PRIMARY KEY,
          title TEXT NOT NULL,
          link TEXT NOT NULL UNIQUE,
          source TEXT,
          published_at TIMESTAMPTZ,
          collected_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )`);
    })().catch((error) => {
      schemaReady = null;
      throw error;
    });
  }
  return schemaReady;
}

module.exports = { sql, ensureSchema };
