import type { BankProduct as P } from "./types";
export const lengths = [
  "До месяца",
  "1–3 месяца",
  "3–6 месяцев",
  "6–12 месяцев",
  "1–2 года",
  "2–3 года",
  "3–5 лет",
  "Свыше 5 лет",
];
export const creditLengths = [
  "До года",
  "1–3 года",
  "3–5 лет",
  "5–10 лет",
  "10–15 лет",
  "15–20 лет",
  "20–25 лет",
  "25–30 лет",
  "Свыше 30 лет",
];
function end(start: Date, n: number, days: boolean) {
  const y = start.getUTCFullYear(),
    m = start.getUTCMonth(),
    d = start.getUTCDate();
  return days
    ? Date.UTC(y, m, d + n)
    : Date.UTC(y, m + n, Math.min(d, new Date(Date.UTC(y, m + n + 1, 0)).getUTCDate()));
}
export function maturity(t: string, start: Date) {
  return end(start, +t.slice(1), t.startsWith("d"));
}
export function band(t: string, credit = false, start = new Date(Date.now() + 10800000)) {
  const until = end(start, +t.slice(1), t.startsWith("d"));
  const bounds = credit ? [12, 36, 60, 120, 180, 240, 300, 360] : [1, 3, 6, 12, 24, 36, 60];
  return bounds.filter((n, i) =>
    i === bounds.length - 1 ? until > end(start, n, false) : until >= end(start, n, false),
  ).length;
}
export function inBand(p: P, b: string, start = new Date(Date.now() + 10800000)) {
  if (b === "") return true;
  const lo = p.termDays ?? p.termMonths,
    hi = p.termDays ? p.termDaysMax : p.termMonthsMax;
  if (!lo) return false;
  const prefix = p.termDays ? "d" : "m",
    credit = p.kind !== "deposit";
  const a = band(prefix + lo, credit, start),
    z = band(prefix + (hi || lo), credit, start);
  return a === +b || z === +b || !!((p.conditions?.continuous || credit) && a < +b && +b < z);
}
export const programs = [
  "Рыночная",
  "Семейная",
  "Дальневосточная",
  "Арктическая",
  "IT",
  "Сельская",
  "Военная",
  "Другие льготные",
];
export const properties = [
  "Новостройка",
  "Вторичное жильё",
  "ИЖС",
  "Загородная недвижимость",
  "Земельный участок",
];
export const purposes = [
  "Нецелевой",
  "Автокредит",
  "Образование",
  "Рефинансирование",
  "Под залог",
  "Ремонт",
  "Другой целевой",
];
export const methods = ["Ежедневный остаток", "Минимальный за месяц", "Среднемесячный остаток"];
export function tags(p: P) {
  const n = p.productName + " " + (p.features ?? "").split("Источник:")[0],
    c = p.conditions;
  const program = programs.filter((_, i) =>
    [
      /стандартн|рыночн/i,
      /семейн/i,
      /дальневосточ/i,
      /арктическ/i,
      /(?:^|[^а-яa-z])(ит|it)(?:[^а-яa-z]|$)/i,
      /сельск/i,
      /военн/i,
      /льготн|господдерж/i,
    ][i].test(n),
  );
  if (program.length > 1 && program.includes(programs[7]))
    program.splice(program.indexOf(programs[7]), 1);
  if (!program.length && c?.openProgram) program.push(programs[0]);
  const property = properties.filter((_, i) =>
    [
      /новостро|первичн|строящ/i,
      /вторичн|готовое жиль/i,
      /ижс|строительство (?:жилого )?дома/i,
      /загородн|частный дом|коттедж/i,
      /земельн|участ(?:ок|к)/i,
    ][i].test(n),
  );
  const purpose = c?.purpose
    ? c.purpose
    : /автокредит|покупк[ау] авто|приобретение авто/i.test(n)
      ? purposes[1]
      : /образован|обучен/i.test(n)
        ? purposes[2]
        : /рефинансир/i.test(n)
          ? purposes[3]
          : /залог/i.test(n)
            ? purposes[4]
            : /ремонт/i.test(n)
              ? purposes[5]
              : /наличными|любые цели|потребительск/i.test(n) || c?.unrestricted
                ? purposes[0]
                : /целевой|партнерский/i.test(n)
                  ? purposes[6]
                  : "";
  const basis = c?.basis ?? "";
  return {
    program,
    property,
    purpose,
    method: methods.filter((_, i) =>
      [/ежедневн|каждый день/i, /минимальн/i, /среднемесячн|средний остаток/i][i].test(basis),
    ),
  };
}
