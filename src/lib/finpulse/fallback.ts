import type { Quote } from "./types";

/** Last known live snapshot (19.09.2026) used only if every parser fails. */
export const FALLBACK_QUOTES: Omit<Quote, "name" | "class" | "currency">[] = [
  { symbol: "USD", sourceId: "fallback", asOf: "2026-09-19", price: 84.1975, prevPrice: 84.46, changePct: -0.31, open: null, high: null, low: null, volume: null },
  { symbol: "EUR", sourceId: "fallback", asOf: "2026-09-19", price: 96.6671, prevPrice: 97.48, changePct: -0.83, open: null, high: null, low: null, volume: null },
  { symbol: "CNY", sourceId: "fallback", asOf: "2026-09-19", price: 12.567, prevPrice: 12.6, changePct: -0.26, open: null, high: null, low: null, volume: null },
  { symbol: "GBP", sourceId: "fallback", asOf: "2026-09-19", price: 112.4289, prevPrice: 112.8, changePct: -0.33, open: null, high: null, low: null, volume: null },
  { symbol: "KEYRATE", sourceId: "fallback", asOf: "2026-09-18", price: 14, prevPrice: 14, changePct: 0, open: null, high: null, low: null, volume: null },
  { symbol: "IMOEX", sourceId: "fallback", asOf: "2026-09-19", price: 2262.13, prevPrice: 2278.06, changePct: -0.7, open: 2261.57, high: null, low: null, volume: null },
  { symbol: "SBER", sourceId: "fallback", asOf: "2026-09-19", price: 275.93, prevPrice: 276.73, changePct: -0.29, open: null, high: null, low: null, volume: null },
  { symbol: "GAZP", sourceId: "fallback", asOf: "2026-09-19", price: 95.47, prevPrice: 95.92, changePct: -0.47, open: null, high: null, low: null, volume: null },
  { symbol: "LKOH", sourceId: "fallback", asOf: "2026-09-19", price: 5225, prevPrice: 5248, changePct: -0.44, open: null, high: null, low: null, volume: null },
  { symbol: "YDEX", sourceId: "fallback", asOf: "2026-09-19", price: 3713, prevPrice: 3816, changePct: -2.7, open: null, high: null, low: null, volume: null },
  { symbol: "T", sourceId: "fallback", asOf: "2026-09-19", price: 253.3, prevPrice: 253.4, changePct: -0.04, open: null, high: null, low: null, volume: null },
  { symbol: "BTC", sourceId: "fallback", asOf: "2026-09-19", price: 81552, prevPrice: 80800, changePct: 0.93, open: null, high: null, low: null, volume: null },
  { symbol: "ETH", sourceId: "fallback", asOf: "2026-09-19", price: 2638.39, prevPrice: 2580, changePct: 2.27, open: null, high: null, low: null, volume: null },
  { symbol: "TON", sourceId: "fallback", asOf: "2026-09-19", price: 1.39, prevPrice: 1.37, changePct: 1.26, open: null, high: null, low: null, volume: null },
];
