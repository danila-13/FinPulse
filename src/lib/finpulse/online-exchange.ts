import type { ExchangeOffer, ExchangeTier } from "./types";
export const onlineUrl = "https://www.gazprombank.ru/personal/courses/";

function tiers(rows: unknown, base: unknown): ExchangeTier[] | null {
  if (!Array.isArray(rows) || !rows.length) return null;
  const result: ExchangeTier[] = [];
  for (const r of rows) {
    const rate = Number(r?.rate),
      from = r?.sumFrom,
      reverse = r?.reverseSumFrom;
    if (
      !Number.isFinite(rate) ||
      rate <= 0 ||
      !Number.isFinite(from) ||
      !Number.isFinite(reverse) ||
      from < 0 ||
      reverse < 0
    )
      return null;
    const prev = result.at(-1);
    if (
      prev
        ? from <= prev.from || reverse <= prev.reverse
        : from !== 0 || reverse !== 0 || rate !== Number(base)
    )
      return null;
    result.push({ from, reverse, rate });
  }
  return result;
}

// Match the bank's explicitly labelled non-geographic retail internet table only.
export function onlineRows(html: string, now = Date.now()): ExchangeOffer[] {
  const source = "gpb-online";
  const fragment = html
    .replaceAll("&quot;", '"')
    .match(
      /"name":"Курсы в интернет банке","showCity":false,"isSegmentRates":false,"content":\[\{"id":\d+,"name":"Курсы интернет банка","items":(\[(?:[^\[\]]|\[[^\[\]]*\])*\])/s,
    );
  if (!fragment) return [];
  let items;
  try {
    items = JSON.parse(fragment[1]);
  } catch {
    return [];
  }
  const result: ExchangeOffer[] = [];
  for (const row of items) {
    const code = row?.ticker;
    if (
      !["USD", "EUR", "CNY", "GBP", "CHF", "TRY", "KZT", "HKD"].includes(code) ||
      row.currency !== "RUR" ||
      row.unit !== 1 ||
      row.isCrossCourse !== false
    )
      continue;
    const buyTiers = tiers(row.buyRates, row.buy),
      sellTiers = tiers(row.sellRates, row.sell);
    if (!buyTiers || !sellTiers || Number(row.buy) > Number(row.sell)) continue;
    if (!/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.rateDate)) continue;
    const stamp = Date.parse(row.rateDate.replace(" ", "T") + "+03:00");
    if (!Number.isFinite(stamp) || stamp > now + 60000 || now - stamp > 86400000) continue;
    if (result.some((o) => o.code === code)) return [];
    result.push({
      bank: "Газпромбанк",
      source,
      code,
      mode: "cashless",
      online: true,
      branch: false,
      buy: Number(row.buy),
      sell: Number(row.sell),
      buyTiers,
      sellTiers,
      feePct: null,
      url: onlineUrl,
      official: onlineUrl,
      receivedAt: new Date(now).toISOString(),
      quotedAt: new Date(stamp).toISOString(),
    });
  }
  return result;
}
