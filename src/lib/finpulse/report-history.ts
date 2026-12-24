import type { Report } from "./score";
export const requiredMetrics = [
  "regCapital",
  "capitalRatio",
  "profit",
  "instant",
  "current",
  "longTerm",
  "overdue",
  "reserves",
  "assets",
  "equity",
  "roa",
  "roe",
];
export function coverage(row?: Report) {
  return requiredMetrics.filter((k) => Number.isFinite(row?.metrics[k])).length;
}
export function history(rows: Report[], field: string, end: string) {
  if (!rows.length) return [];
  const scope = rows[0].scope;
  if (rows.some((r) => r.scope !== scope)) throw Error("Mixed statements");
  const year = ["profit", "roe", "roa"].includes(field);
  const byDate = new Map(rows.map((r) => [r.period, r]));
  const start = [...byDate.keys()].sort()[0];
  const last = new Date(end + "T00:00:00Z");
  function date(back: number) {
    return new Date(Date.UTC(last.getUTCFullYear(), last.getUTCMonth() + 1 - 3 * back, 0))
      .toISOString()
      .slice(0, 10);
  }
  const result = [];
  for (let i = 0; date(i) >= start; i++) {
    const day = date(i),
      previous = date(i + (year ? 4 : 1));
    const row = byDate.get(day),
      prev = byDate.get(previous);
    const value = row?.metrics[field],
      prior = prev?.metrics[field];
    const units = (r?: Report) => r?.evidence?.[field]?.unit;
    const delta =
      value != null && prior != null && units(row) === units(prev) ? value - prior : null;
    result.push({ day, row, value, delta, previous });
  }
  return result;
}
