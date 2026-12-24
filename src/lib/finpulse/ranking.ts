import { coverage, requiredMetrics } from "./report-history.ts";
import type { Dashboard } from "./types";
export const fields: Record<string, string> = {
  regCapital: "Регуляторный капитал",
  capitalRatio: "Достаточность Н1.0",
  coreRatio: "Н1.1",
  tierOne: "Н1.2",
  profit: "Прибыль с начала года",
  equity: "Собственный капитал",
  assets: "Активы",
  liabilities: "Обязательства",
  roe: "ROE за период",
  roa: "ROA за период",
  instant: "Мгновенная ликвидность Н2",
  current: "Текущая ликвидность Н3",
  longTerm: "Долгосрочная ликвидность Н4",
  overdue: "Просрочка по счёту 458",
  reserves: "Резервы по счёту 458",
  openingAssets: "Активы на начало года",
  openingEquity: "Капитал на начало года",
};
export const sorts: Record<string, string> = {
  f: "FinPulse Score · банк",
  ...fields,
};
export function orderScore(
  a: number | null | undefined,
  b: number | null | undefined,
  ascending = false,
) {
  if (a == null) return b == null ? 0 : 1;
  if (b == null) return -1;
  return ascending ? a - b : b - a;
}
export function ranking(
  data: Dashboard,
  period: string,
  search: string,
  sort: string,
  ascending: boolean,
  filter: string,
) {
  const needle = search.toLowerCase().trim();
  return data.directory
    .flatMap((bank) => {
      const b = data.profiles[bank.id];
      if (!b || ![bank.name, bank.legal, bank.reg].some((v) => v?.toLowerCase().includes(needle)))
        return [];
      const row = b.reports.find((r) => r.period === period && r.scope === "РСБУ · банк · ЦБ РФ");
      const values: Record<string, number | null> = {
        ...row?.metrics,
        f: b.f.score,
        bank: b.bank,
      };
      if (
        (filter === "reports" && !row) ||
        (filter === "complete" && coverage(row) !== requiredMetrics.length) ||
        (filter === "partial" && (!row || coverage(row) === requiredMetrics.length)) ||
        (filter === "missing" && !!row) ||
        (filter === "ever" && !b.reports.some((r) => coverage(r) === requiredMetrics.length)) ||
        (filter === "available" && values[sort] == null) ||
        (filter === "positive" && !(Number(values.profit) > 0)) ||
        (filter === "rated" && b.f.score == null)
      )
        return [];
      return [{ ...bank, b, row, values }];
    })
    .sort(
      (a, b) =>
        orderScore(a.values[sort], b.values[sort], ascending) || a.name.localeCompare(b.name, "ru"),
    );
}
