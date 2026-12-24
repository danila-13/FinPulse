import type { BankProduct as P, Dashboard } from "./types";
import { confirmed, forecast } from "./evidence.ts";
import { band, inBand, maturity } from "./filters.ts";
import { income, family, term, matches, termOptions } from "./matching.ts";
import { annuityPayment, eligible as loanAllowed } from "./calculations.ts";
export const productVersion = "4.0";
const round = (n: number) => Math.round(n * 100) / 100;
const clamp = (x: number) => Math.min(1, Math.max(0, x));
import { composite } from "./score.ts";
export const score11 = (f: number | null, p: number | null) => composite(f, p).fps;
export function defaultAmount(p: P) {
  return p.kind === "savings" && p.currency === "RUB" && p.minAmount != null
    ? Math.min(p.maxAmount ?? Infinity, Math.max(p.minAmount, 100000))
    : (p.minAmount ?? 0);
}
export function evaluate(
  p: P,
  sum = defaultAmount(p),
  t = p.kind === "savings" ? "m12" : term(p),
  promo = false,
  start = new Date(),
) {
  const rows: { label: string; weight: number; points: number | null; value: string }[] = [];
  const c = p.conditions,
    n = Number(t.slice(1)),
    years = n / (t.startsWith("d") ? 365 : 12);
  let gain: number | null = null;
  function part(label: string, w: number, v: number | null, value: string) {
    rows.push({ label, weight: w, value, points: v == null ? null : round(w * clamp(v)) });
  }
  if (confirmed(p) && sum > 0 && Number.isFinite(sum) && n > 0 && c) {
    if (p.kind === "deposit" || p.kind === "savings") {
      const savings = p.kind === "savings";
      const month = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 1));
      gain = savings
        ? t.startsWith("m")
          ? forecast(p, sum, n, month, promo)
          : null
        : income(p, t, sum);
      if (gain !== null) {
        const y = (gain / sum / years) * 100;
        part(
          "Доход за год в пересчёте",
          savings ? 80 : 90,
          y / 20,
          round(y) +
            "% · " +
            sum +
            " " +
            p.currency +
            " · " +
            n +
            (t.startsWith("d") ? " дн." : " мес."),
        );
        for (const [key, label] of [
          ["topUp", "Пополнение"],
          ["withdraw", "Снятие"],
        ] as const) {
          const v = c[key];
          part(
            label,
            savings ? 10 : 5,
            v == null ? null : v ? (key === "topUp" && c.refillOnly ? 0.5 : 1) : 0,
            v == null
              ? "Нет данных"
              : v
                ? key === "topUp" && c.refillOnly
                  ? "После снятия"
                  : "Да"
                : "Нет",
          );
        }
      }
    } else if (
      t.startsWith("m") &&
      loanAllowed(p, sum, n, false) &&
      p.rateMin === p.rateMax &&
      c.apr != null &&
      c.expensesPct != null &&
      c.unrestricted &&
      c.openProgram &&
      p.kind === "loan"
    ) {
      const pay = annuityPayment(sum, p.rateMin!, n);
      part(
        "ПСК",
        100,
        1 - c.apr / 60,
        c.apr + "% · платёж " + round(pay) + " ₽ · переплата " + round(pay * n - sum) + " ₽",
      );
    }
  }
  const coverage = rows.reduce((a, x) => a + (x.points == null ? 0 : x.weight), 0);
  const total = coverage === 100 ? round(rows.reduce((a, x) => a + x.points!, 0)) : null;
  return { gain, rows, total, coverage };
}
export const modes = [
  "Баланс доходности и устойчивости",
  "Максимальная доходность",
  "Финансовая устойчивость",
] as const;
export type Request11 = {
  kind: "deposit" | "savings";
  sum: number;
  t: string;
  currency: string;
  minF: number;
  banks: string[];
  payment: string;
  topUp: boolean;
  withdraw: boolean;
  cap: boolean;
  promo: boolean;
  simple: boolean;
  mode: number;
  goal?: string;
  target?: number;
  range?: string;
};
export function advise(data: Pick<Dashboard, "banks" | "profiles">, q: Request11) {
  const exclusions: Record<string, number> = {};
  function reject(reason: string): never[] {
    exclusions[reason] = (exclusions[reason] ?? 0) + 1;
    return [];
  }
  const all = data.banks
    .filter((p) => p.kind === q.kind)
    .filter((p) => !q.range || inBand(p, q.range))
    .flatMap((p) =>
      (q.t
        ? [q.t]
        : q.kind === "savings"
          ? q.goal === "target"
            ? Array.from({ length: 24 }, (_, i) => "m" + (i + 1))
            : ["m12"]
          : termOptions(p)
      ).map((duration) => ({
        p,
        duration,
      })),
    )
    .flatMap(({ p, duration }) => {
      if (q.range && q.kind === "deposit" && band(duration) !== Number(q.range))
        return reject("Срок вне диапазона");
      const c = p.conditions,
        f = data.profiles[p.bankKey]?.f.score ?? null;
      if (p.currency !== q.currency || (q.banks.length && !q.banks.includes(p.bankKey)))
        return reject("Банк или валюта");
      if (!confirmed(p)) return reject("Нет актуального подтверждения банка или Банки.ру");
      if (
        q.goal === "regular" &&
        (!/ежемесяч|каждый месяц|ежедневн|каждый день/i.test(c?.payment ?? "") ||
          /капитализ/i.test(c?.payment ?? ""))
      )
        return reject("Нет подтверждённой ежемесячной выплаты");
      if (q.goal === "access" && !c?.withdraw) return reject("Нет свободного снятия");
      if (!duration || q.sum <= 0 || !matches(p, q.kind === "deposit" ? duration : "", q.sum))
        return reject("Сумма или срок");
      if (f === null ? q.mode !== 1 || q.minF > 0 : f < q.minF)
        return reject("Банк ниже порога или недостаточно данных");
      if (
        (q.payment && q.payment !== c?.payment) ||
        (q.topUp && (!c?.topUp || c.refillOnly)) ||
        (q.withdraw && !c?.withdraw) ||
        (q.cap && (!c?.capitalization || c.capitalization === "нет")) ||
        (q.simple && (c?.newClient || c?.newMoney || c?.promoRule || c?.refillOnly || c?.fees))
      )
        return reject("Дополнительные условия");
      const calc = evaluate(p, q.sum, duration, q.promo && c?.welcome != null);
      const score = score11(f, calc.total);
      if (calc.gain == null || (q.mode === 0 && score == null))
        return reject("Недостаточно условий для расчёта");
      if (
        q.goal === "target" &&
        (!q.target ||
          q.target <= q.sum ||
          !Number.isFinite(q.target) ||
          q.target > q.sum + calc.gain)
      )
        return reject("Цель недостижима за срок тарифа");
      const fit = [
        score ?? -1,
        calc.gain / (Number(duration.slice(1)) / (duration.startsWith("d") ? 365 : 12)),
        f ?? -1,
      ];
      return [{ p, f, score, gain: calc.gain, fit, duration }];
    });
  const start = new Date(Date.now() + 10800000);
  const ordered = (i: number) =>
    [...all].sort(
      (a, b) =>
        (q.goal === "target" && !q.t
          ? maturity(a.duration, start) - maturity(b.duration, start)
          : 0) ||
        (i === 1 && q.t ? b.gain - a.gain : b.fit[i] - a.fit[i]) ||
        (b.score ?? -1) - (a.score ?? -1) ||
        (q.t ? b.gain - a.gain : 0) ||
        a.p.productKey.localeCompare(b.p.productKey),
    );
  const map = new Map<string, (typeof all)[number]>();
  for (const x of ordered(q.mode)) if (!map.has(family(x.p))) map.set(family(x.p), x);
  const result = [...map.values()];
  const horizon = q.t || result[0]?.duration;
  const same = all.filter((r) => r.duration === horizon);
  const leaders = new Map<string, { row: (typeof all)[number]; labels: string[] }>();
  for (const [field, name] of [
    ["score", "Оптимальный"],
    ["gain", "Максимальный доход"],
    ["f", "Приоритет рейтинга банка"],
  ] as const) {
    const row = same.filter((r) => r[field] != null).sort((a, b) => b[field]! - a[field]!)[0];
    if (!row) continue;
    const entry = leaders.get(row.p.productKey) ?? { row, labels: [] as string[] };
    entry.labels.push(name);
    leaders.set(row.p.productKey, entry);
  }
  return { result, exclusions, leaders: [...leaders.values()], horizon };
}
