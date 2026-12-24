import type { BankProduct } from "./types";
export const buckets = [
  "Все сроки",
  "До 3 месяцев",
  "3–6 месяцев",
  "6–12 месяцев",
  "1–2 года",
  "2–3 года",
  "Свыше 3 лет",
];
export function bucket(p: Pick<BankProduct, "termDays" | "termMonths">) {
  const n = p.termDays ?? p.termMonths;
  if (n == null || n <= 0) return -1;
  // Explicit day bands, no mutation or rounding of the actual term.
  const edges = p.termDays != null ? [90, 180, 365, 730, 1096] : [3, 6, 12, 24, 37];
  return edges.filter((x) => n >= x).length + 1;
}
export function verifiedLink(url: string | null | undefined, origin: string | null | undefined) {
  if (!url || !origin) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" &&
      !u.username &&
      !u.password &&
      u.origin === new URL(origin).origin &&
      u.pathname !== "/"
      ? u.href
      : null;
  } catch {
    return null;
  }
}
