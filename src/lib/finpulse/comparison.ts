import type { Dashboard } from "./types";
import { cbrScope, scoreVersion } from "./score.ts";
import { coverage } from "./report-history.ts";
export const indicators = [
  "assets",
  "equity",
  "regCapital",
  "profit",
  "roa",
  "roe",
  "instant",
  "current",
  "longTerm",
  "capitalRatio",
  "F",
  "coverage",
];
export function compareBanks(data: Dashboard, ids: string[], period: string) {
  return [...new Set(ids.filter(Boolean))].slice(0, 3).flatMap((id) => {
    const bank = data.directory.find((x) => x.id === id && x.status === "Действующая");
    const profile = data.profiles[id];
    if (!bank || !profile) return [];
    const row = profile.reports.find(
      (r) => r.period === period && r.scope === cbrScope && r.frequency === "quarter",
    );
    const values: Record<string, number | null> = {
      ...row?.metrics,
      F: profile.f.score,
      preliminary: profile.f.preliminary ?? null,
      coverage: coverage(row),
    };
    return [{ bank, row, values, version: scoreVersion }];
  });
}
