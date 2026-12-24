import { band, lengths } from "./filters.ts";
import type { BankProduct as P } from "./types";
export const descriptions = {
  official: "Подтверждено банком",
  banki: "Подтверждено Банки.ру",
  aggregator: "Данные агрегатора · требуется проверка",
  review: "Требует проверки",
  stale: "Устаревшие условия",
  conflict: "Противоречивые условия",
};
export function evidence(p: P, now = Date.now()): keyof typeof descriptions {
  const c = p.conditions;

  if (
    c?.conflict ||
    c?.review?.includes("две тарифные") ||
    (p.rateMin != null && p.rateMax != null && p.rateMin > p.rateMax) ||
    (p.minAmount != null && p.maxAmount != null && p.minAmount > p.maxAmount)
  )
    return "conflict";
  const published = c?.review?.match(/на (\d+) ([а-я]+) (\d{4})/);
  if (Date.parse(p.updated) > now) return "review";
  const age =
    now -
    Math.min(
      Date.parse(p.updated),
      published
        ? Date.UTC(
            +published[3],
            "января февраля марта апреля мая июня июля августа сентября октября ноября декабря"
              .split(" ")
              .indexOf(published[2]),
            +published[1],
          )
        : Infinity,
    );
  if (!Number.isFinite(age) || age < 0) return "review";
  if (
    c?.archived ||
    age > 7 * 86400000 ||
    (c?.validUntil && c.validUntil < new Date(now + 10800000).toISOString().slice(0, 10))
  )
    return "stale";
  if (!p.sourceUrl?.startsWith("https://")) return "review";
  if (c?.review) return c.review.startsWith("По данным агрегатора на ") ? "aggregator" : "review";
  if (p.superseded) return "conflict";
  if (p.activeBank === false) return "review";
  if (p.sourceId === "banki-products") {
    if (!c?.structured) return "aggregator";
    const route =
      p.kind === "loan"
        ? /^(?:auto)?credits\/credit\/\d+\/$/
        : p.kind === "mortgage"
          ? /^hypothec\/card\/mortgage\/\d+\/$/
          : /^deposits\/deposit\/\d+\/$/;
    const prefix = "https://www.banki.ru/products/";
    const term = p.termDays ?? p.termMonths;
    const high = p.termDays ? p.termDaysMax : p.termMonthsMax;
    if (
      !p.activeBank ||
      !p.bankName?.trim() ||
      !p.productName?.trim() ||
      !p.sourceUrl.startsWith(prefix) ||
      !route.test(p.sourceUrl.slice(prefix.length)) ||
      !c.sourceList?.startsWith(prefix) ||
      !c.sourceList.startsWith(prefix + p.sourceUrl.slice(prefix.length).split("/")[0] + "/") ||
      !/^(deposits|credits|autocredits|hypothec)\//.test(c.sourceList.slice(prefix.length)) ||
      c.aprOnly ||
      !p.currency ||
      p.minAmount == null ||
      !Number.isFinite(p.minAmount) ||
      p.minAmount < 0 ||
      p.rateMin == null ||
      !Number.isFinite(p.rateMin) ||
      p.rateMin <= 0 ||
      p.rateMin > 100 ||
      (p.maxAmount != null && !Number.isFinite(p.maxAmount)) ||
      p.rateMax == null ||
      !Number.isFinite(p.rateMax) ||
      p.rateMax > 100 ||
      (p.kind !== "savings" &&
        (!term || !Number.isSafeInteger(term) || term < 1 || (high != null && high < term))) ||
      (p.kind === "savings" && !c.basis)
    )
      return "review";
    return "banki";
  }
  if (
    p.rateMin == null ||
    !["bank-reviewed", "official-savings"].includes(p.sourceId ?? "") ||
    p.links?.official !== p.sourceUrl ||
    !Number.isFinite(p.rateMin) ||
    p.rateMin < 0
  )
    return "review";
  return "official";
}
export function eligible(p: P, now = Date.now()) {
  return confirmed(p, now);
}
export function confirmed(p: P, now = Date.now()) {
  const e = evidence(p, now);
  return e === "official" || e === "banki";
}
export function level(p: P, now = Date.now()) {
  const e = evidence(p, now);
  return e === "official" ? "A" : e === "banki" ? "B" : e === "stale" ? "D" : "C";
}
// A rate disagreement must not shadow a different term or balance tier.
export function prioritizeOfficial(items: P[], now = Date.now()) {
  const identity = (p: P) =>
    JSON.stringify([
      p.bankKey,
      p.kind,
      p.currency,
      p.productName.trim().toLowerCase().replaceAll("ё", "е"),
      p.minAmount,
      p.maxAmount,
      p.termDays,
      p.termDaysMax ?? p.termDays,
      p.termMonths,
      p.termMonthsMax ?? p.termMonths,
      p.conditions?.basis,
    ]);
  const verified = new Set(items.filter((p) => evidence(p, now) === "official").map(identity));
  for (const p of items)
    if (p.sourceId === "banki-products") p.superseded = verified.has(identity(p));
  return items;
}
// Keep every original product_key in PostgreSQL. Collapse only equivalent
// active Banki cards, never two different terms or an unverified bank record.
export function distinctOffers(items: P[]) {
  const rows = new Map<string, P>();
  for (const p of items) {
    const { sourceList, ...conditions } = p.conditions ?? {};
    const key =
      evidence(p) === "banki"
        ? JSON.stringify([
            p.bankKey,
            p.kind,
            p.productName,
            p.currency,
            p.minAmount,
            p.maxAmount,
            p.termDays,
            p.termDaysMax,
            p.termMonths,
            p.termMonthsMax,
            p.rateMin,
            p.rateMax,
            conditions,
          ])
        : p.productKey;
    const previous = rows.get(key);
    if (!previous || previous.id > p.id) rows.set(key, p);
  }
  return [...rows.values()];
}
const labels = lengths;
export function termBands(options: string[], start = new Date(Date.now() + 10800000)) {
  const bands = labels.map((name) => ({ name, terms: [] as string[] }));
  for (const v of new Set(options)) {
    bands[band(v, false, start)].terms.push(v);
  }
  for (const b of bands)
    b.terms.sort((a, b) => a[0].localeCompare(b[0]) || +a.slice(1) - +b.slice(1));
  return bands.filter((b) => b.terms.length);
}
// Постоянный остаток. Выплата на отдельный счёт без реинвестирования.
export function forecastParts(p: P, amount: number, months: number, start: Date, promo: boolean) {
  const c = p.conditions;
  if (
    !eligible(p) ||
    p.kind !== "savings" ||
    !c?.forecast ||
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > 36 ||
    c.base == null ||
    p.minAmount == null ||
    amount < p.minAmount ||
    !Number.isFinite(start.getTime()) ||
    start.getUTCDate() !== 1
  )
    return null;
  if (p.maxAmount != null && amount > p.maxAmount) return null;
  if (promo && (c.welcome == null || !c.promoMonths || c.promoCap == null)) return null;
  const principal = Math.min(amount, c.balanceCap ?? amount);
  let interest = 0,
    welcome = 0;
  for (let i = 0; i < months; i++) {
    const y = start.getUTCFullYear(),
      m = start.getUTCMonth() + i;
    const days = (Date.UTC(y, m + 1, 1) - Date.UTC(y, m, 1)) / 86400000;
    const year = new Date(Date.UTC(y, m, 1)).getUTCFullYear();
    const length = (Date.UTC(year + 1, 0, 1) - Date.UTC(year, 0, 1)) / 86400000;
    const special = promo && i < c.promoMonths! ? Math.min(principal, c.promoCap!) : 0;
    const part =
      (((principal - special) * c.base + special * (c.welcome ?? c.base)) * days) / length;
    interest += Math.round(part);
    welcome += Math.round((special * (c.welcome ?? 0) * days) / length);
  }
  return {
    total: interest / 100,
    base: (interest - welcome) / 100,
    welcome: welcome / 100,
    final: amount + interest / 100,
  };
}

export function forecast(...args: Parameters<typeof forecastParts>) {
  return forecastParts(...args)?.total ?? null;
}
