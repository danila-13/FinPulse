import { eligible } from "./evidence.ts";
import type { BankProduct as P, Dashboard } from "./types";
export type Saved = {
  key: string;
  tariff: string;
  title: string;
  watch?: {
    added: string;
    sum: number | null;
    t: string;
    promo: boolean;
    currency: string;
    rate: number | null;
    gain: number | null;
    conditions: string;
    status: string;
  };
};
export const family = (p: P) => p.familyKey || p.productKey;
export const term = (p: P) =>
  p.termDays ? "d" + p.termDays : p.termMonths ? "m" + p.termMonths : "";
export const label = (s: string) =>
  s ? s.slice(1) + (s[0] === "d" ? " дн." : " мес.") : "Срок не указан";
export function termOptions(p: P) {
  const start = term(p),
    lo = Number(start.slice(1)),
    hi = p.termDays ? p.termDaysMax : p.termMonthsMax;
  if (!start) return [];
  if (!hi || hi === lo) return [start];
  if (!p.conditions?.continuous || hi < lo) return [];
  return hi - lo > 730
    ? [start, start[0] + hi]
    : Array.from({ length: hi - lo + 1 }, (_, i) => start[0] + (lo + i));
}
export function span(p: P) {
  const t = term(p),
    end = p.termDays ? p.termDaysMax : p.termMonthsMax;
  return end && end > Number(t.slice(1)) ? t.slice(1) + "–" + label(t[0] + end) : label(t);
}
export function matches(p: P, t: string, sum: number) {
  if (
    !Number.isFinite(sum) ||
    sum < 0 ||
    (sum > 0 &&
      (p.minAmount == null || sum < p.minAmount || (p.maxAmount != null && sum > p.maxAmount)))
  )
    return false;
  if (!t) return true;
  const n = Number(t.slice(1)),
    start = term(p),
    end = p.termDays ? p.termDaysMax : p.termMonthsMax;
  return (
    Number.isSafeInteger(n) &&
    n > 0 &&
    start[0] === t[0] &&
    ((t === start && (!end || end === n)) ||
      (!!p.conditions?.continuous && !!end && n >= Number(start.slice(1)) && n <= end))
  );
}
export function fixed(p: P) {
  const c = p.conditions;
  return eligible(p) &&
    p.kind === "deposit" &&
    c?.variable === false &&
    !c.review &&
    !c.aprOnly &&
    !c.newClient &&
    !c.newMoney &&
    !c.promoRule &&
    !/щедрый процент/i.test(p.productName) &&
    p.rateMin != null &&
    p.rateMin === p.rateMax
    ? p.rateMin
    : null;
}
export function income(p: P, t: string, sum: number) {
  const rate = fixed(p),
    n = Number(t.slice(1)),
    cap = p.conditions?.capitalization;
  const steps = p.conditions?.steps;
  if (steps?.length) {
    if (
      !eligible(p) ||
      !matches(p, t, sum) ||
      p.maxAmount == null ||
      sum <= 0 ||
      !t.startsWith("d") ||
      cap !== "нет" ||
      steps.reduce((v, x) => v + x.days, 0) !== n ||
      steps.some(
        (x) =>
          !Number.isSafeInteger(x.days) || x.days <= 0 || !Number.isFinite(x.rate) || x.rate < 0,
      )
    )
      return null;
    return Math.round(steps.reduce((v, x) => v + (sum * x.days * x.rate) / 365, 0)) / 100;
  }
  if (p.maxAmount == null || !t || !matches(p, t, sum) || sum <= 0 || rate == null || !cap)
    return null;
  const years = n / (t[0] === "d" ? 365 : 12);
  const periods =
    cap === "ежемесячно" && t[0] === "m" ? 12 : cap === "ежедневно" && t[0] === "d" ? 365 : 0;
  const result =
    cap === "нет"
      ? (sum * years * rate) / 100
      : periods
        ? sum * ((1 + rate / (100 * periods)) ** n - 1)
        : NaN;
  return Number.isFinite(result) ? Math.round(result * 100) / 100 : null;
}
export function groups(items: P[]) {
  const m = new Map<string, P[]>();
  for (const p of items) {
    const k = family(p),
      a = m.get(k) ?? [];
    if (!a.some((x) => x.productKey === p.productKey)) a.push(p);
    m.set(k, a);
  }
  return [...m.values()];
}
export function similar(a: P, b: P, profiles: Dashboard["profiles"]) {
  const ta = term(a),
    tb = term(b),
    fa = profiles[a.bankKey],
    fb = profiles[b.bankKey];
  let coverage = 0,
    d = 0;
  const reasons: string[] = [];
  function pair(w: number, x: unknown, y: unknown, reason: string, scale = 0) {
    if (x == null || y == null) return;
    const delta =
      typeof x === "number" && typeof y === "number"
        ? Math.min(1, Math.abs(x - y) / (scale || Math.max(1, x, y)))
        : Number(x !== y);
    coverage += w;
    d += w * delta;
    if (delta <= 0.1) reasons.push(reason);
  }
  if (
    a.currency !== b.currency ||
    !ta ||
    !tb ||
    ta[0] !== tb[0] ||
    span(a) !== label(ta) ||
    span(b) !== label(tb) ||
    fixed(a) == null ||
    fixed(b) == null
  )
    return null;
  pair(25, fixed(a), fixed(b), "Близкая ставка", 10);
  pair(20, +ta.slice(1), +tb.slice(1), "Похожий срок");
  pair(30, fa?.f.score, fb?.f.score, "Сопоставимая устойчивость", 100);
  pair(5, a.maxAmount, b.maxAmount, "Похожая максимальная сумма");
  pair(5, a.minAmount, b.minAmount, "Похожая минимальная сумма");
  pair(5, a.conditions?.topUp, b.conditions?.topUp, "Те же условия пополнения");
  pair(5, a.conditions?.withdraw, b.conditions?.withdraw, "Те же условия снятия");
  pair(5, a.conditions?.capitalization, b.conditions?.capitalization, "Та же капитализация");
  const shared = Math.max(a.minAmount ?? 0, b.minAmount ?? 0);
  const ia = income(a, ta, shared),
    ib = income(b, tb, shared);
  if (ia != null && ib != null && ia > 0 && ib > 0) {
    const difference = Math.min(1, Math.abs(ia - ib) / Math.max(ia, ib));
    if (difference <= 0.1)
      reasons.push(
        "Близкий расчётный доход при сумме " + shared.toLocaleString("ru-RU") + " " + a.currency,
      );
    d += 5 * Math.max(0, difference - Math.min(1, Math.abs(fixed(a)! - fixed(b)!) / 10));
  }
  return coverage < 50 || ((a.minAmount == null || b.minAmount == null) && coverage < 55)
    ? null
    : {
        p: b,
        coverage,
        similarity: Math.round(100 * (1 - d / coverage)),
        rank: coverage - d,
        reasons,
        seed: a,
      };
}
export function recommend(
  items: P[],
  saved: Saved[],
  profiles: Dashboard["profiles"],
  now = Date.now(),
) {
  const live = items.filter(
    (x) =>
      x.kind === "deposit" &&
      Date.parse(x.updated) <= now &&
      eligible(x, now) &&
      now - Date.parse(x.updated) < (x.sourceId ? 7 : 1) * 86400000,
  );
  const excluded = new Set(saved.flatMap((x) => [x.key, x.tariff]));
  const candidates = live.filter(
    (x) =>
      profiles[x.bankKey]?.f.score != null &&
      !excluded.has(family(x)) &&
      !excluded.has(x.productKey),
  );
  const queues = saved.map((s) => {
    const seed = live.find((x) => x.productKey === s.tariff);
    const floor = seed ? profiles[seed.bankKey]?.f.score : null;
    return seed
      ? candidates
          .filter(
            (p) =>
              p.bankKey !== seed.bankKey &&
              (!s.watch?.sum || matches(p, "", s.watch.sum)) &&
              (floor == null || (profiles[p.bankKey]?.f.score ?? -1) >= floor - 10),
          )
          .map((b) => similar(seed, b, profiles))
          .filter((x) => x != null && x.similarity >= 65 && x.reasons.length > 0)
          .sort(
            (a, b) =>
              b!.rank - a!.rank ||
              (profiles[b!.p.bankKey]?.f.score ?? 0) - (profiles[a!.p.bankKey]?.f.score ?? 0),
          )
      : [];
  });
  const result: NonNullable<ReturnType<typeof similar>>[] = [];
  while (result.length < 5) {
    const before = result.length;
    for (const q of queues) {
      const x = q.find((x) => x && !excluded.has(family(x.p)));
      if (x) {
        result.push(x);
        excluded.add(family(x.p));
      }
      if (result.length === 5) break;
    }
    if (before === result.length) break;
  }
  return result;
}

export function creditCandidates(
  items: P[],
  profiles: Dashboard["profiles"],
  request: {
    kind: "loan" | "mortgage";
    currency: string;
    months: number;
    amount: number;
    downPct?: number;
    eligible: ReadonlySet<string>;
  },
  now: number,
) {
  const { kind, currency, months, amount, downPct, eligible } = request;
  if (!Number.isInteger(months) || months <= 0 || !Number.isFinite(amount) || amount <= 0)
    return [];
  return items
    .flatMap((p) => {
      const c = p.conditions,
        bank = profiles[p.bankKey],
        age = now - Date.parse(p.updated);
      if (
        p.kind !== kind ||
        p.currency !== currency ||
        p.maxAmount == null ||
        !matches(p, "m" + months, amount) ||
        !(age >= 0 && age < 86400000) ||
        bank?.f.score == null
      )
        return [];
      if (
        !c ||
        c.apr == null ||
        !Number.isFinite(c.apr) ||
        c.apr < 0 ||
        c.variable !== false ||
        c.openProgram === false
      )
        return [];
      if (c.validUntil && !(Date.parse(c.validUntil) >= now)) return [];
      if (!(c.openProgram && c.unrestricted) && !eligible.has(p.productKey)) return [];
      if (
        kind === "mortgage" &&
        (downPct == null ||
          c.downPct == null ||
          !(downPct >= c.downPct && downPct <= 100 && c.downPct >= 0))
      )
        return [];
      return [
        {
          product: p,
          apr: c.apr,
          f: bank.f.score,
          fees: c.fees ?? null,
          extraExpenses: c.expensesPct ?? null,
        },
      ];
    })
    .sort((a, b) => a.apr - b.apr || b.f - a.f);
}
