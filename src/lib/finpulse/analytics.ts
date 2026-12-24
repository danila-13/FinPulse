import type { AnalyticsEvent, HistoryPoint, Quote } from "./types";

export function mean(values: number[]): number {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

export function stdev(values: number[]): number {
  if (values.length < 2) return 0;
  const m = mean(values);
  const v = values.reduce((acc, x) => acc + (x - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(v);
}

export function zScore(value: number, series: number[]): number | null {
  const s = stdev(series);
  if (s === 0) return null;
  return (value - mean(series)) / s;
}

export function changeSince(history: HistoryPoint[] | undefined, days: number): number | null {
  if (!history || history.length < 2) return null;
  const last = history[history.length - 1];
  if (!last?.price) return null;
  const end = new Date(`${last.asOf}T12:00:00Z`).getTime();
  if (Number.isNaN(end)) return null;
  const cutoff = end - days * 86_400_000;
  let prev: HistoryPoint | undefined;
  for (const p of history) {
    const ts = new Date(`${p.asOf}T12:00:00Z`).getTime();
    if (!Number.isNaN(ts) && ts <= cutoff) prev = p;
  }
  if (!prev?.price || prev.asOf === last.asOf) return null;
  return ((last.price - prev.price) / prev.price) * 100;
}

export function pulseFromQuotes(quotes: Quote[]): {
  score: number;
  label: string;
  detail: string;
  upCount: number;
  downCount: number;
} {
  const withChg = quotes.filter(
    (q) => q.changePct !== null && q.symbol !== "KEYRATE" && q.price > 0,
  );
  const upCount = withChg.filter((q) => (q.changePct ?? 0) > 0).length;
  const downCount = withChg.filter((q) => (q.changePct ?? 0) < 0).length;
  if (!withChg.length)
    return {
      score: 0,
      label: "Нет динамики",
      detail: "Недостаточно наблюдений для оценки рынка",
      upCount,
      downCount,
    };
  const n = withChg.length;
  const breadth = upCount / n;
  const avgAbs = mean(withChg.map((q) => Math.abs(q.changePct ?? 0)));
  // 50 = flat tape; breadth pushes up; turbulence pulls toward extremes.
  const score = Math.round(
    Math.max(8, Math.min(96, 50 + (breadth - 0.5) * 70 - Math.max(0, avgAbs - 1.2) * 6)),
  );
  let label = "Нейтральный пульс";
  let detail = "Рынок без выраженного направления — обычная дневная амплитуда.";
  if (score >= 68) {
    label = "Рынок в тонусе";
    detail = "Большинство инструментов растёт, аномалий немного.";
  } else if (score <= 38) {
    label = "Давление на рынке";
    detail = "Преобладают снижения, стоит смотреть события и новости.";
  } else if (avgAbs > 2) {
    label = "Высокая амплитуда";
    detail = "Движения шире обычного — полезно проверить аномалии.";
  }
  return { score, label, detail, upCount, downCount };
}

export function detectAnomalies(
  quotes: Quote[],
  history: Record<string, { asOf: string; price: number }[]>,
): Omit<AnalyticsEvent, "id" | "ts">[] {
  const events: Omit<AnalyticsEvent, "id" | "ts">[] = [];
  for (const q of quotes) {
    const chg = q.changePct;
    if (chg === null || !Number.isFinite(chg)) continue;
    if (q.class === "rate") continue;
    if (!Number.isFinite(q.price) || q.price <= 0) continue;
    if (Math.abs(chg) < 0.35) continue;
    const series = (history[q.symbol] ?? [])
      .map((p, i, arr) => {
        if (i === 0) return null;
        const prev = arr[i - 1].price;
        return prev ? ((p.price - prev) / prev) * 100 : null;
      })
      .filter((x): x is number => x !== null);
    const z = series.length >= 8 ? zScore(chg, series) : null;
    const fxThresh = q.class === "fx" ? 1.6 : q.class === "crypto" ? 6 : 3.2;
    const isMove = Math.abs(chg) >= fxThresh;
    const isZ = z !== null && Math.abs(z) >= 2;
    if (!isMove && !isZ) continue;
    const dir = chg > 0 ? "рост" : "снижение";
    events.push({
      kind: isZ ? "anomaly" : "move",
      symbol: q.symbol,
      title: `${q.symbol}: ${dir} ${chg > 0 ? "+" : ""}${chg.toFixed(2)}%`,
      detail: isZ
        ? `Z-оценка дневного изменения ${z!.toFixed(2)} при пороге ±2σ — статистически необычно относительно истории.`
        : `Дневное движение выше порога для класса «${q.class}».`,
      severity: isZ && Math.abs(z!) >= 2.8 ? "high" : "warn",
      score: z ?? chg,
    });
  }
  return events.sort((a, b) => Math.abs(b.score ?? 0) - Math.abs(a.score ?? 0)).slice(0, 8);
}
