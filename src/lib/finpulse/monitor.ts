import { evaluate, defaultAmount } from "./advisor.ts";
import { family, term, type Saved } from "./matching.ts";
import { evidence } from "./evidence.ts";
import type { BankProduct as P } from "./types";

const rate = (p: P, promo: boolean) =>
  p.kind === "savings" ? ((promo ? p.conditions?.welcome : p.conditions?.base) ?? null) : p.rateMin;
const fingerprint = (p: P) =>
  JSON.stringify([
    p.currency,
    p.minAmount,
    p.maxAmount,
    p.rateMin,
    p.rateMax,
    p.termDays,
    p.termDaysMax,
    p.termMonths,
    p.termMonthsMax,
    ...(
      [
        "base",
        "welcome",
        "promoMonths",
        "promoCap",
        "balanceCap",
        "withdraw",
        "refillOnly",
        "topUp",
        "payment",
        "capitalization",
        "early",
        "fees",
        "promoRule",
        "basis",
        "newMoney",
        "newClient",
        "variable",
      ] as const
    ).map((k) => p.conditions?.[k]),
  ]);
export function snapshot(
  p: P,
  amount?: number,
  t?: string,
  promo = false,
  now = new Date(),
): Saved {
  const sum = amount && amount > 0 ? amount : defaultAmount(p) || p.minAmount || null;
  const duration = t || (p.kind === "savings" ? "m12" : term(p));
  return {
    key: family(p),
    tariff: p.productKey,
    title: p.bankName + " · " + p.productName,
    watch: {
      added: now.toISOString(),
      sum,
      t: duration,
      promo,
      currency: p.currency,
      rate: rate(p, promo),
      gain: sum ? evaluate(p, sum, duration, promo, now).gain : null,
      conditions: fingerprint(p),
      status: evidence(p, now.getTime()),
    },
  };
}
export function monitor(s: Saved, p?: P) {
  const w = s.watch;
  if (!p || p.productKey !== s.tariff || !w) return null;
  const current = rate(p, w.promo);
  const delta =
    w.rate != null && current != null ? Math.round((current - w.rate) * 10000) / 10000 : null;
  // Keep the original calendar window, including leap days, when comparing two terms.
  const gain =
    w.sum && p.currency === w.currency
      ? evaluate(p, w.sum, w.t, w.promo, new Date(w.added)).gain
      : null;
  const difference =
    gain != null && w.gain != null ? Math.round((gain - w.gain) * 100) / 100 : null;
  const status = evidence(p);
  return {
    current,
    delta,
    gain,
    difference,
    status,
    changed: w.conditions !== fingerprint(p) || status !== w.status,
  };
}
