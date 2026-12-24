import type { BankProduct, ExchangeOffer, Quote } from "./types";
export const categories = {
  deposit: "Вклады",
  loan: "Кредиты",
  mortgage: "Ипотека",
  savings: "Накопительные счета",
};

export function scoreProduct(p: BankProduct, products: BankProduct[]) {
  const peers = products.filter((x) => x.kind === p.kind && x.currency === p.currency);
  const rows: { label: string; value: string; points: number; weight: number }[] = [];
  const deposit = p.kind === "deposit";
  const add = (label: string, weight: number, value: string | undefined, fraction: number) => {
    rows.push({
      label,
      value: value ?? "нет данных",
      weight,
      points: value === undefined ? 0 : Math.round(weight * fraction),
    });
  };
  const metric = (
    label: string,
    weight: number,
    get: (x: BankProduct) => number | null | undefined,
    unit: string,
    higher = false,
  ) => {
    const n = get(p);
    const pool = peers
      .map(get)
      .filter((v): v is number => v != null && Number.isFinite(v) && v >= 0);
    if (n == null || !Number.isFinite(n) || n < 0 || !pool.length)
      return add(label, weight, undefined, 0);
    const low = Math.min(...pool),
      high = Math.max(...pool);
    const position = high === low ? 0.5 : (n - low) / (high - low);
    add(label, weight, n.toLocaleString("ru-RU") + " " + unit, higher ? position : 1 - position);
  };
  const flag = (name: string, w: number, v?: boolean) =>
    add(name, w, v == null ? undefined : v ? "да" : "нет", v ? 1 : 0);
  if (p.kind === "savings") return { total: 0, rows };
  const mortgage = p.kind === "mortgage";
  metric(
    deposit ? "Нижняя ставка ↑" : "Верхняя ставка ↓",
    deposit ? 30 : 25,
    (x) => (deposit ? x.rateMin : x.conditions?.aprOnly ? null : x.rateMax),
    "%",
    deposit,
  );
  metric("Минимум ↓", 15, (x) => x.minAmount, "₽");
  metric("Максимум ↑", 10, (x) => x.maxAmount, "₽", true);
  const days = p.termDays != null;
  metric(
    deposit ? "Срок до ↓" : "Срок до ↑",
    15,
    (x) => (days ? x.termDaysMax : x.termMonthsMax),
    days ? "дн." : "мес.",
    !deposit,
  );
  const c = p.conditions;
  if (deposit) {
    flag("Пополнение", 15, c?.topUp);
    flag("Частичное снятие", 15, c?.withdraw);
  } else if (mortgage) {
    metric("Первый взнос ↓", 20, (x) => x.conditions?.downPct, "%");
    flag("Без спецпрограммы", 15, c?.openProgram);
  } else {
    metric("Верхняя ПСК ↓", 20, (x) => x.conditions?.apr, "%");
    flag("Без доп. ограничений", 15, c?.unrestricted);
  }
  return { total: rows.reduce((s, r) => s + r.points, 0), rows };
}
export function officialAmount(fx: Quote[], from: string, to: string, amount: number) {
  if (!(amount > 0 && Number.isFinite(amount)) || from === to) return null;
  const find = (s: string) =>
    fx.find(
      (q) =>
        q.class === "fx" && q.symbol === s && q.sourceId === "cbr-daily" && q.currency === "RUB",
    );
  const a = find(from),
    b = find(to);
  if (a && b && a.asOf !== b.asOf) return null;
  const x = from === "RUB" ? 1 : a?.price,
    y = to === "RUB" ? 1 : b?.price;
  return x && y && x > 0 && y > 0 && Number.isFinite((amount * x) / y) ? (amount * x) / y : null;
}
export function offersFor(rows: ExchangeOffer[], from: string, to: string, amount: number) {
  if (!(amount > 0 && Number.isFinite(amount)) || from === to || ![from, to].includes("RUB"))
    return [];
  const selling = from === "RUB";
  return rows
    .filter(
      (r) =>
        r.code === (selling ? to : from) &&
        r.bank.trim() &&
        r.buy > 0 &&
        r.sell >= r.buy &&
        Number.isFinite(r.sell) &&
        (r.feePct === null || (r.feePct >= 0 && r.feePct <= 100)),
    )
    .map((r) => {
      const gross = selling ? amount / r.sell : amount * r.buy;
      return { ...r, gross, net: r.feePct === null ? null : gross * (1 - r.feePct / 100) };
    })
    .filter((r) => Number.isFinite(r.gross))
    .sort((a, b) => b.gross - a.gross);
}
