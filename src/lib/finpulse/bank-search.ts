import type { Dashboard } from "./types";
export type Entry = Dashboard["directory"][number];
export function normalizeBank(s: string) {
  return s
    .toLowerCase()
    .replaceAll("ё", "е")
    .replace(/[^а-яa-z0-9]/g, "");
}
const latin: Record<string, string> = Object.fromEntries(
  [..."абвгдежзийклмнопрстуфхцчшщъыьэюя"].map((c, i) => [
    c,
    "a b v g d e zh z i y k l m n o p r s t u f kh ts ch sh shch _ y _ e yu ya"
      .split(" ")
      [i].replace("_", ""),
  ]),
);
export function translit(s: string) {
  return [...normalizeBank(s)].map((c) => latin[c] ?? c).join("");
}
export function findBanks(banks: Entry[], text: string) {
  const query = normalizeBank(text);
  if (!query) return [];
  return banks
    .flatMap((bank) => {
      if (!bank.reg || bank.status !== "Действующая") return [];
      const variants = [bank.reg, bank.name, ...bank.aliases, bank.short, bank.legal].filter(
        (v): v is string => !!v,
      );
      let score = Infinity,
        match = "";
      for (const v of variants) {
        for (const term of [normalizeBank(v), translit(v)]) {
          const index = term.indexOf(query);
          if (index < 0) continue;
          const cost = term === query ? (v === bank.reg ? -5 : 0) : index === 0 ? 10 : 30 + index;
          if (cost < score) {
            score = cost;
            match = v;
          }
        }
      }
      return match ? [{ bank, match, score }] : [];
    })
    .sort(
      (a, b) =>
        a.score - b.score ||
        (b.bank.gross ?? 0) - (a.bank.gross ?? 0) ||
        a.bank.name.localeCompare(b.bank.name, "ru"),
    );
}
export function topAssets(banks: Entry[]) {
  const active = banks.filter(
    (b) => b.status === "Действующая" && b.reg && b.gross != null && b.gross > 0,
  );
  const date = active
    .map((b) => b.assetDate)
    .sort()
    .at(-1);
  return active
    .filter((b) => b.assetDate === date)
    .sort((a, b) => b.gross! - a.gross! || Number(a.reg) - Number(b.reg))
    .slice(0, 50);
}
