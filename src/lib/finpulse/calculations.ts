import { confirmed } from "./evidence.ts";
import type { BankProduct } from "./types";
export function eligible(p: BankProduct, amount: number, term: number, days: boolean) {
  const min = days ? p.termDays : p.termMonths,
    max = days ? p.termDaysMax : p.termMonthsMax;
  return (
    ((!p.sourceId && !p.productKey) || confirmed(p)) &&
    p.kind !== "savings" &&
    p.currency === "RUB" &&
    !variableRate(p) &&
    !p.conditions?.aprOnly &&
    !p.conditions?.deferPrincipal &&
    p.conditions?.purpose !== "Образование" &&
    !p.conditions?.conflict &&
    !(
      p.kind === "deposit" &&
      /лестничн|плавающ|переменн|с капитализацией/i.test(p.productName + " " + (p.features ?? ""))
    ) &&
    (p.kind === "deposit" || (!days && p.termDays === null)) &&
    Number.isFinite(amount) &&
    amount > 0 &&
    Number.isSafeInteger(term) &&
    term > 0 &&
    min !== null &&
    max !== null &&
    min > 0 &&
    term >= min &&
    term <= max &&
    p.minAmount !== null &&
    p.maxAmount !== null &&
    p.minAmount >= 0 &&
    amount >= p.minAmount &&
    amount <= p.maxAmount &&
    p.rateMin !== null &&
    p.rateMax !== null &&
    p.rateMin >= 0 &&
    p.rateMax >= p.rateMin &&
    p.rateMax <= 100
  );
}
export function annuityPayment(principal: number, annualRate: number, months: number) {
  const r = annualRate / 1200;
  return r === 0 ? principal / months : (principal * r) / -Math.expm1(-months * Math.log1p(r));
}
export function income(amount: number, rate: number, term: number, days: boolean) {
  return (amount * (rate / 100) * term) / (days ? 365 : 12);
}
export function mortgagePrincipal(price: number, down: number) {
  return Number.isFinite(down) && down >= 0 && down < price ? price - down : 0;
}

export function rubRange(value: unknown) {
  if (typeof value !== "string") return null;
  const m = value.match(/^\s*(\d[\d\s]*)\s*[-–—]\s*(\d[\d\s]*)\s*(?:₽|RUB|руб\.?)?\s*$/i);
  if (!m) return null;
  const min = Number(m[1].replace(/\s/g, "")),
    max = Number(m[2].replace(/\s/g, ""));
  return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min <= max ? { min, max } : null;
}

export function variableRate(p: BankProduct) {
  return (
    p.conditions?.variable === true ||
    (/быстробанк/i.test(p.bankName) && /щедрый процент/i.test(p.productName))
  );
}

export function schedule(amount: number, rate: number, months: number) {
  if (
    !Number.isFinite(amount) ||
    amount <= 0 ||
    !Number.isFinite(rate) ||
    rate < 0 ||
    !Number.isInteger(months) ||
    months < 1 ||
    months > 600
  )
    return [];
  let debt = Math.round(amount * 100);
  const payment = Math.round(annuityPayment(amount, rate, months) * 100);
  return Array.from({ length: months }, (_, i) => {
    const interest = Math.round((debt * rate) / 1200);
    const principal = i === months - 1 ? debt : Math.min(debt, Math.max(0, payment - interest));
    debt -= principal;
    return {
      month: i + 1,
      interest: interest / 100,
      principal: principal / 100,
      payment: (principal + interest) / 100,
      debt: debt / 100,
    };
  });
}
