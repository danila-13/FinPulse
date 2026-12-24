import type { Quote, UserAlert } from "./types";

const KEY = "finpulse.alerts.v1";
const WATCH = "finpulse.watch.v1";

export function loadAlerts(): UserAlert[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as UserAlert[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveAlerts(alerts: UserAlert[]): void {
  window.localStorage.setItem(KEY, JSON.stringify(alerts));
}

export function matchAlerts(alerts: UserAlert[], quotes: Quote[]) {
  const map = new Map(quotes.map((q) => [q.symbol, q]));
  return alerts
    .filter((a) => a.enabled)
    .map((a) => {
      const q = map.get(a.symbol);
      if (!q) return { alert: a, quote: null, fired: false as const };
      const fired = a.op === "gt" ? q.price > a.value : q.price < a.value;
      return { alert: a, quote: q, fired };
    });
}

export function loadWatch(): string[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(WATCH);
    if (!raw) return ["USD", "IMOEX"];
    const parsed = JSON.parse(raw) as string[];
    return Array.isArray(parsed) ? parsed : ["USD", "IMOEX"];
  } catch {
    return ["USD", "IMOEX"];
  }
}

export function saveWatch(symbols: string[]): void {
  window.localStorage.setItem(WATCH, JSON.stringify(symbols));
}

export function toggleWatch(symbol: string): string[] {
  const cur = loadWatch();
  const next = cur.includes(symbol) ? cur.filter((s) => s !== symbol) : [...cur, symbol];
  saveWatch(next);
  return next;
}
