import { eligible } from "./evidence.ts";
import type { BankProduct } from "./types";
export type Report = {
  issues?: string[];
  period: string;
  frequency: "annual" | "quarter";
  scope: string;
  source: string;
  published: string | null;
  received: string;
  metrics: Record<string, number>;
  evidence?: Record<
    string,
    {
      unit: string;
      url: string;
      received: string;
      published: string | null;
      field: string;
      period: string;
      profitSource?: string;
    }
  >;
};
export type Feedback = {
  key: string;
  stars: number;
  published: string;
  received: string;
  source: string;
  duplicate: boolean;
  resolved: boolean | null;
  hours: number | null;
};
const clamp = (n: number) => Math.min(1, Math.max(0, n));
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / a.length;
const round = (n: number) => Math.round(n * 100) / 100;
const median = (x: number[]) => {
  const a = [...x].sort((a, b) => a - b);
  return (a[Math.floor(a.length / 2)] + a[Math.ceil(a.length / 2) - 1]) / 2;
};
const required = [
  "equity",
  "capitalRatio",
  "capitalMinimum",
  "profit",
  "roe",
  "roa",
  "assets",
  "liabilities",
  "auditClean",
  "loans",
  "overdue",
  "reserves",
  "concentrationPct",
  "licensed",
  "materialBreach",
  "liquidityRatio",
  "liquidityMinimum",
];
export const cbrScope = "РСБУ · банк · ЦБ РФ";
export const scoreVersion = "4.0";
export const componentNames = [
  "Собственный капитал",
  "Достаточность капитала",
  "Ликвидность",
  "Активы",
  "Прибыль и рентабельность",
  "Динамика капитала",
  "Качество портфеля",
];
export const weights = [30, 25, 10, 8, 10, 7, 7, 3];
export const sizeScore = (value: number, min: number, max: number) =>
  clamp(Math.log(value / min) / Math.log(max / min));
export function premiumScore(e: {
  absentConfirmed?: boolean;
  balance: number;
  fee: number;
  manager: boolean;
  benefits: string[];
}) {
  if (e.absentConfirmed === true) return 0;
  if (
    ![e.balance, e.fee].every((v) => Number.isFinite(v) && v >= 0) ||
    typeof e.manager !== "boolean" ||
    !Array.isArray(e.benefits)
  )
    return null;
  return (
    25 *
    (clamp(1 - e.balance / 5000000) +
      clamp(1 - e.fee / 5000) +
      Number(e.manager) +
      clamp(new Set(e.benefits).size / 2))
  );
}
export const customerNames = ["Оценки", "Доля положительных", "Динамика", "Решение и ответ"];
export function quarterEnd(end: string, back: number) {
  const d = new Date(end + "T00:00:00Z");
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1 - 3 * back, 0))
    .toISOString()
    .slice(0, 10);
}
export function validReport(r: Report, now: number) {
  const end = Date.parse(r.period),
    received = Date.parse(r.received);
  return (
    Number.isFinite(end) &&
    end <= now &&
    new Date(end).toISOString().slice(0, 10) === r.period &&
    r.source.startsWith("https://") &&
    Number.isFinite(received) &&
    received >= end &&
    received <= now &&
    (r.published === null ||
      (Date.parse(r.published) >= end && Date.parse(r.published) <= received))
  );
}
const cbrFields = [
  "regCapital",
  "capitalRatio",
  "instant",
  "current",
  "longTerm",
  "overdue",
  "reserves",
  "profit",
];
export function publicFinancial(
  rows: Report[],
  end: string,
  now = Date.now(),
  premium: number | null = null,
) {
  const relevant = rows.filter(
    (r) => r.scope === cbrScope && r.frequency === "quarter" && validReport(r, now),
  );
  const dates = Number.isFinite(Date.parse(end))
    ? Array.from({ length: 5 }, (_, i) => quarterEnd(end, i))
    : [];
  const series = dates.map((day) => {
    const found = relevant.filter((r) => r.period === day);
    return found.length === 1 ? found[0] : undefined;
  });
  const q = series.slice(0, 4),
    previous = series[4];
  const available = (r: Report | undefined, k: string) => {
    const evidence = r?.evidence?.[k];
    return (
      !!r &&
      Number.isFinite(r.metrics[k]) &&
      evidence?.period === r.period &&
      Date.parse(evidence.received) >= Date.parse(r.period) &&
      Date.parse(evidence.received) <= now &&
      evidence.url.startsWith("https://www.cbr.ru/") &&
      evidence.unit ===
        (["instant", "current", "longTerm", "capitalRatio"].includes(k) ? "%" : "тыс. ₽")
    );
  };
  const fields =
    q.reduce((sum, r) => sum + cbrFields.filter((k) => available(r, k)).length, 0) +
    ["regCapital", "profit"].filter((k) => available(previous, k)).length;
  const need = 4 * cbrFields.length + 2;
  const fullPeriod =
    dates.length === 5 &&
    dates[0] === end &&
    [2, 5, 8, 11].includes(new Date(end).getUTCMonth()) &&
    now - Date.parse(end) <= 200 * 86400000;
  const valid = (r: Report | undefined, k: string) =>
    available(r, k) &&
    (k === "profit" ||
      r!.metrics[k] >= (["equity", "assets", "regCapital"].includes(k) ? Number.MIN_VALUE : 0));
  const every = (keys: string[], rs = q) =>
    rs.length > 0 && rs.every((r) => keys.every((k) => valid(r, k)));
  const size = q
    .slice(0, 2)
    .find(
      (r) => valid(r, "equity") && valid(r, "assets") && r!.metrics.assets >= r!.metrics.equity,
    );
  const ready = [
    !!size,
    every(["capitalRatio"]),
    every(["instant", "current", "longTerm"]),
    !!size,
    every(["profit", "regCapital"], series),
    valid(q[0], "regCapital") && valid(previous, "regCapital"),
    every(["regCapital", "overdue", "reserves"]),
  ].map((x) => fullPeriod && x);
  ready.push(premium != null && Number.isFinite(premium) && premium >= 0 && premium <= 100);
  const base = {
    ready,
    preliminary: null as number | null,
    scope: cbrScope,
    periods: q.filter(Boolean).length,
    need: 4,
    completeness: Math.round((100 * fields) / need),
    end,
  };
  const empty = { ...base, score: null, parts: null, balanceDate: null };
  if (
    !previous ||
    fields !== need ||
    dates[0] !== end ||
    ![2, 5, 8, 11].includes(new Date(end).getUTCMonth()) ||
    now - Date.parse(end) > 200 * 86400000
  )
    return empty;
  const m = series.map((r) => r!.metrics);
  if (
    m.some((x) => x.regCapital <= 0) ||
    m
      .slice(0, 4)
      .some((x) =>
        ["instant", "current", "longTerm", "overdue", "reserves", "capitalRatio"].some(
          (k) => x[k] < 0,
        ),
      )
  )
    return empty;
  // Form 102 is cumulative within a calendar year. Recover disjoint quarters.
  const quarters = q.map((r, i) =>
    r!.period.endsWith("03-31") ? m[i].profit : m[i].profit - m[i + 1].profit,
  );
  const latest = m.slice(0, 4);
  const capital = clamp((median(latest.map((x) => x.capitalRatio)) - 8) / 6);
  const growth = clamp(0.5 + 2 * (m[0].regCapital / m[4].regCapital - 1));
  const returns = quarters.map((v, i) => v / ((m[i].regCapital + m[i + 1].regCapital) / 2));
  const profit =
    0.7 * clamp(median(returns) / 0.05) + 0.3 * mean(quarters.map((v) => Number(v > 0)));
  const liquidity = mean(latest.map((x) => (clamp(x.instant / 40) + clamp(x.current / 100)) / 2));
  const risk = mean(
    latest.map(
      (x) =>
        0.7 * clamp(1 - x.overdue / x.regCapital) +
        0.3 * (x.overdue === 0 ? 1 : clamp(x.reserves / x.overdue)),
    ),
  );
  const maturity = mean(latest.map((x) => clamp((120 - x.longTerm) / 60)));
  const balance = size;
  if (
    !balance ||
    balance.metrics.equity <= 0 ||
    balance.metrics.assets < balance.metrics.equity ||
    (premium != null && !ready[7])
  )
    return empty;
  const fractions = [
    sizeScore(balance.metrics.equity, 1599072, 9113463732),
    capital,
    0.8 * liquidity + 0.2 * maturity,
    sizeScore(balance.metrics.assets, 9236978, 65118630214),
    profit,
    growth,
    risk,
  ];
  const parts = fractions.map((f, i) => f * weights[i]);
  return {
    ...base,
    balanceDate: balance.period,
    score:
      premium == null
        ? null
        : round(parts.reduce((a, b) => a + b, 0) + (premium * weights[7]) / 100),
    preliminary: premium == null ? round(parts.reduce((a, b) => a + b, 0) / 0.97) : null,
    parts: parts.slice(0, 7).map(round),
  };
}
export function financial(rows: Report[], now = Date.now(), end?: string) {
  if (end || rows.some((r) => r.scope === cbrScope)) {
    const cutoff =
      end ??
      rows
        .filter((r) => r.scope === cbrScope && validReport(r, now))
        .map((r) => r.period)
        .sort()
        .at(-1) ??
      "";
    return publicFinancial(rows, cutoff, now);
  }
  const sets = new Map<string, Report[]>();
  for (const r of rows) {
    const k = r.scope + "-" + r.frequency;
    if (!r.source || !(Date.parse(r.period) <= now)) continue;
    const g = sets.get(k) ?? [];
    if (!g.some((x) => x.period === r.period)) g.push(r);
    sets.set(k, g);
  }
  const candidates = [...sets.values()].map((g) =>
    g
      .sort((a, b) => b.period.localeCompare(a.period))
      .slice(0, g[0].frequency === "annual" ? 3 : 4),
  );
  const g =
    candidates.sort(
      (a, b) =>
        Number(b.length === (b[0].frequency === "annual" ? 3 : 4)) -
          Number(a.length === (a[0].frequency === "annual" ? 3 : 4)) ||
        b[0].period.localeCompare(a[0].period),
    )[0] ?? [];
  const need = g[0]?.frequency === "quarter" ? 4 : 3;
  const m = g.map((r) => r.metrics);
  const completeness = Math.round(
    (100 * m.reduce((s, x) => s + required.filter((k) => Number.isFinite(x[k])).length, 0)) /
      (need * required.length),
  );
  const base = { periods: g.length, scope: g[0]?.scope, completeness, need };
  const invalid = m.some(
    (x) =>
      required.some((k) => !Number.isFinite(x[k])) ||
      x.liquidityMinimum <= 0 ||
      x.loans <= 0 ||
      x.assets <= 0 ||
      x.capitalMinimum <= 0 ||
      x.overdue < 0 ||
      x.overdue > x.loans ||
      x.reserves < 0 ||
      x.concentrationPct < 0 ||
      x.concentrationPct > 100 ||
      ["auditClean", "licensed", "materialBreach"].some((k) => ![0, 1].includes(x[k])),
  );
  const gap = need === 3 ? 12 : 3;
  const month = (s: string) => Number(s.slice(0, 4)) * 12 + Number(s.slice(5, 7));
  if (
    g.length < need ||
    invalid ||
    g.some(
      (r, i) =>
        !r.published ||
        Date.parse(r.published) > now ||
        (i > 0 && month(g[i - 1].period) - month(r.period) !== gap),
    ) ||
    now - Date.parse(g[0].period) > (need === 3 ? 550 : 200) * 86400000
  )
    return { ...base, score: null, parts: null };
  const latest = m[0],
    first = m.at(-1)!;
  const capital =
    0.8 * clamp((median(m.map((x) => x.capitalRatio / x.capitalMinimum)) - 1) / 0.75) +
    0.2 * clamp(0.5 + (latest.equity - first.equity) / Math.max(1, Math.abs(first.equity)));
  const profit =
    0.35 * clamp(median(m.map((x) => x.roa)) / 3) +
    0.35 * clamp(median(m.map((x) => x.roe)) / 25) +
    0.2 * mean(m.map((x) => Number(x.profit > 0))) +
    0.1 * Number(latest.profit >= first.profit);
  const reporting = mean(
    m.map(
      (x) =>
        (Number(Math.abs(x.assets - x.liabilities - x.equity) <= 0.01 * x.assets) + x.auditClean) /
        2,
    ),
  );
  const quality = mean(
    m.map(
      (x) =>
        0.2 * clamp(x.liquidityRatio / x.liquidityMinimum / 1.5) +
        0.3 * clamp(1 - x.overdue / x.loans / 0.15) +
        0.3 * (x.overdue ? clamp(x.reserves / x.overdue) : 1) +
        0.2 * clamp(1 - x.concentrationPct / 100),
    ),
  );
  const regulation = latest.licensed * (1 - latest.materialBreach);
  const parts = [30 * capital, 30 * profit, 20 * reporting, 15 * quality, 5 * regulation];
  return {
    ...base,
    score: latest.licensed ? round(parts.reduce((a, b) => a + b, 0)) : 0,
    parts: parts.map(round),
  };
}
export function loyalty(rows: Feedback[], now = Date.now()) {
  const seen = new Set<string>();
  const sample = rows.flatMap((r) => {
    const id = r.source + "|" + r.key,
      age = (now - Date.parse(r.published)) / 86400000;
    if (
      !r.source ||
      !r.key ||
      r.duplicate ||
      seen.has(id) ||
      !(age >= 0 && age <= 365) ||
      !Number.isInteger(r.stars) ||
      r.stars < 1 ||
      r.stars > 5
    )
      return [];
    seen.add(id);
    return [{ ...r, age, w: 2 ** (-age / 90) }];
  });
  const recent = sample.filter((x) => x.age <= 90),
    old = sample.filter((x) => x.age > 90);
  const cases = sample.filter((x) => x.resolved !== null && x.hours !== null && x.hours >= 0);
  const confidence = round(sample.reduce((s, x) => s + x.w, 0));
  const stats = { count: sample.length, cases: cases.length, confidence };
  if (
    sample.length < 30 ||
    recent.length < 5 ||
    old.length < 5 ||
    cases.length < 5 ||
    confidence < 10
  )
    return { ...stats, score: null, trend: null, parts: null };
  const posterior = (group: typeof sample, f: (r: (typeof sample)[number]) => number) =>
    (5 + group.reduce((s, x) => s + x.w * f(x), 0)) / (10 + group.reduce((s, x) => s + x.w, 0));
  const stars = (x: Feedback) => (x.stars - 1) / 4;
  const trend = posterior(recent, stars) - posterior(old, stars);
  const parts = [
    35 * posterior(sample, stars),
    25 * posterior(sample, (x) => Number(x.stars >= 4)),
    20 * clamp(0.5 + trend),
    20 * posterior(cases, (x) => 0.7 * Number(x.resolved) + 0.3 * 2 ** (-x.hours! / 48)),
  ];
  return {
    ...stats,
    trend: round(100 * trend),
    score: round(parts.reduce((a, b) => a + b, 0)),
    parts: parts.map(round),
  };
}
export function composite(f: number | null, p: number | null) {
  const ok = (x: number | null): x is number =>
    x != null && Number.isFinite(x) && x >= 0 && x <= 100;
  return { bank: ok(f) ? f : null, fps: ok(f) && ok(p) ? round((70 * f + 30 * p) / 100) : null };
}
export function benefit(p: BankProduct, items: BankProduct[]) {
  const peers = items.filter((x) => x.kind === p.kind && x.currency === p.currency && eligible(x));
  const rows: { label: string; weight: number; points: number | null; value: string }[] = [];
  if (!eligible(p)) return { rows, coverage: 0, total: null };
  function add(label: string, weight: number, fraction: number | null, value = "Нет данных") {
    rows.push({
      label,
      weight,
      points: fraction === null ? null : round(weight * clamp(fraction)),
      value,
    });
  }
  function metric(
    label: string,
    w: number,
    get: (p: BankProduct) => number | null | undefined,
    up: boolean,
    unit: string,
  ) {
    const x = get(p),
      values = peers.map(get).filter((v): v is number => v != null && Number.isFinite(v));
    if (x == null || !Number.isFinite(x) || values.length < 2)
      return add(label, w, null, x == null ? undefined : x + unit + " · нет сравнения");
    const min = Math.min(...values),
      max = Math.max(...values);
    const relative = max === min ? 0.5 : (x - min) / (max - min);
    add(label + (up ? " ↑" : " ↓"), w, up ? relative : 1 - relative, x + unit);
  }
  const c = p.conditions,
    deposit = p.kind === "deposit",
    loan = p.kind === "loan";
  if (p.kind === "savings") {
    metric("Базовая ставка без промо", 40, (x) => x.conditions?.base, true, "%");
    metric("Минимальный остаток", 10, (x) => x.minAmount, false, " ₽");
    add("Ежедневный остаток", 15, c?.basis ? Number(/ежеднев/i.test(c.basis)) : null, c?.basis);
    add(
      "Снятие",
      10,
      c?.withdraw == null ? null : Number(c.withdraw),
      c?.withdraw == null ? undefined : c.withdraw ? "Да" : "Нет",
    );
    metric("Расходы за год", 15, (x) => x.conditions?.expensesPct, false, "%");
    const count = [p.maxAmount, c?.payment, c?.fees, c?.promoRule, c?.promoMonths].filter(
      (v) => v != null,
    ).length;
    add("Раскрытие условий", 10, count / 5, count + " из 5");
  } else {
    metric(
      deposit ? "Эффективная ставка" : "ПСК",
      deposit ? 40 : loan ? 45 : 40,
      (x) =>
        deposit
          ? x.conditions?.newClient ||
            x.conditions?.newMoney ||
            x.conditions?.promoRule ||
            x.conditions?.variable ||
            /щедрый процент/i.test(x.productName)
            ? null
            : (x.conditions?.effective ??
              (x.conditions?.capitalization === "нет" &&
              x.conditions?.payment === "в конце срока" &&
              x.rateMin === x.rateMax &&
              !x.conditions.variable
                ? x.rateMin
                : null))
          : x.conditions?.apr,
      deposit,
      "%",
    );
    const days = p.termDays != null;
    metric(
      "Гибкость срока",
      deposit ? 20 : loan ? 15 : 10,
      (x) => {
        const a = days ? x.termDays : x.termMonths,
          b = days ? x.termDaysMax : x.termMonthsMax;
        return a == null || b == null ? null : b - a;
      },
      true,
      days ? " дн." : " мес.",
    );
    if (deposit || loan) metric("Минимальная сумма", 10, (x) => x.minAmount, false, " ₽");
    else metric("Первый взнос", 15, (x) => x.conditions?.downPct, false, "%");
    if (deposit) {
      for (const [label, v] of [
        ["Пополнение", c?.topUp],
        ["Частичное снятие", c?.withdraw],
      ] as const)
        add(label, 7.5, v == null ? null : Number(v), v == null ? undefined : v ? "Да" : "Нет");
    } else metric("Доп. расходы", 20, (x) => x.conditions?.expensesPct, false, "%");
    if (deposit || loan) {
      const known = [
        p.sourceUrl,
        p.rateMin,
        p.rateMax,
        p.minAmount,
        p.maxAmount,
        p.termDays ?? p.termMonths,
        p.termDaysMax ?? p.termMonthsMax,
        deposit ? c?.early : c?.unrestricted,
      ].filter((v) => v != null && v !== "").length;
      add("Раскрытие условий", deposit ? 15 : 10, known / 8, known + " из 8 полей");
    } else
      add(
        "Без спецпрограммы",
        15,
        c?.openProgram == null ? null : Number(c.openProgram),
        c?.openProgram == null ? undefined : c.openProgram ? "Да" : "Нет",
      );
  }
  const coverage = rows.reduce((a, r) => a + (r.points == null ? 0 : r.weight), 0);
  return {
    rows,
    coverage,
    total:
      eligible(p) && coverage === 100 && rows[0].points != null && !c?.variable
        ? round(rows.reduce((s, r) => s + (r.points ?? 0), 0))
        : null,
  };
}
export function profile(reports: Report[], end?: string, premium: number | null = null) {
  const f = publicFinancial(reports, end ?? "", Date.now(), premium);
  return { f, bank: f.score, reports };
}
export type Profile = ReturnType<typeof profile>;
