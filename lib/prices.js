// Logic kiểm chứng bảng giá theo skill "Bảng giá gạo nhiều nguồn":
// chỉ công bố khi có ít nhất 2 nguồn độc lập, cùng loại/đơn vị/khu vực,
// quan sát trong vòng 3 ngày và giá giữa các nguồn chênh không quá 5%.
// Nguồn chênh vượt ngưỡng: không công bố, báo trạng thái đang kiểm chứng.

const WINDOW_DAYS = 3;
const MAX_SPREAD = 0.05;

function midpoint(obs) {
  return (Number(obs.price_low) + Number(obs.price_high)) / 2;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function groupKey(obs) {
  return [obs.commodity, obs.category, obs.region, obs.unit].join("|");
}

function computePublished(observations) {
  const groups = new Map();
  for (const obs of observations) {
    const key = groupKey(obs);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(obs);
  }

  const published = [];
  const pending = [];

  for (const group of groups.values()) {
    const sorted = [...group].sort(
      (a, b) => new Date(b.observed_on) - new Date(a.observed_on)
    );
    const latest = new Date(sorted[0].observed_on);
    const windowObs = sorted.filter(
      (obs) => (latest - new Date(obs.observed_on)) / 86400000 <= WINDOW_DAYS
    );

    // Mỗi nguồn chỉ tính một lần, lấy quan sát mới nhất của nguồn đó.
    const bySource = new Map();
    for (const obs of windowObs) {
      if (!bySource.has(obs.source_name)) bySource.set(obs.source_name, obs);
    }
    const sources = [...bySource.values()];
    const base = {
      commodity: sorted[0].commodity,
      category: sorted[0].category,
      region: sorted[0].region,
      unit: sorted[0].unit,
      observed_on: String(sorted[0].observed_on).slice(0, 10),
      source_count: sources.length
    };

    if (sources.length < 2) {
      pending.push({ ...base, status: "single_source" });
      continue;
    }

    const mids = sources.map(midpoint);
    const spread = (Math.max(...mids) - Math.min(...mids)) / median(mids);
    if (spread > MAX_SPREAD) {
      pending.push({ ...base, status: "source_conflict" });
      continue;
    }

    // Giá công bố là phần giao nhau của các khoảng giá các nguồn.
    // Không giao nhau thì chưa đủ khớp để công bố, dù chênh lệch nhỏ.
    const overlapLow = Math.max(...sources.map((o) => Number(o.price_low)));
    const overlapHigh = Math.min(...sources.map((o) => Number(o.price_high)));
    if (overlapLow > overlapHigh) {
      pending.push({ ...base, status: "source_conflict" });
      continue;
    }
    const priceLow = overlapLow;
    const priceHigh = overlapHigh;

    published.push({
      ...base,
      price_low: priceLow,
      price_high: priceHigh,
      sources: sources.map((o) => ({
        name: o.source_name,
        url: o.source_url,
        observed_on: String(o.observed_on).slice(0, 10),
        price_low: Number(o.price_low),
        price_high: Number(o.price_high)
      }))
    });
  }

  published.sort((a, b) =>
    a.category.localeCompare(b.category, "vi") ||
    a.commodity.localeCompare(b.commodity, "vi"));
  pending.sort((a, b) =>
    a.category.localeCompare(b.category, "vi") ||
    a.commodity.localeCompare(b.commodity, "vi"));
  return { published, pending };
}

module.exports = { computePublished, WINDOW_DAYS, MAX_SPREAD };
