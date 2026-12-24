// Срез опубликованных условий. Индексированные фрагменты не входят в прогноз.
const received = "2026-12-22T22:56:00+03:00";
const atb = "https://www.atb.su/";
const account = {
  topUp: true,
  withdraw: true,
  capitalization: "ежемесячно",
  payment: "ежемесячно",
  forecast: true,
};
export const priority = [
  ...[
    [12.5, 12.3, 11.5, 10.5, 8.5, 7.5, 6.5],
    [12.37, 12.12, 11.23, 10.15, 8.19, 7.01, 5.95],
  ].map((rates, i) => ({
    reg: "1810",
    name: "Пополняемый · стандартный",
    program: "Пополняемый · стандартный",
    url: atb + "vklady-i-scheta/popolnyaemyj/",
    terms: atb + "upload/doc/vklady/pasport/pasport-produkta-popolnyaemyy.pdf",
    steps: [92, 122, 182, 273, 367, 731, 1098].map((n, j) => [n, rates[j], 50000, 1000000]),
    conditions: {
      topUp: true,
      withdraw: false,
      variable: false,
      capitalization: "нет",
      payment: i ? "ежемесячно на отдельный счёт" : "в конце срока",
      early: "При снятии договор прекращается, ставка 0,01%",
      basis: "Для всех клиентов. Общий лимит срочных вкладов в банке 2 млрд ₽.",
    },
  })),
  {
    reg: "1810",
    name: "АТБ.Счёт+",
    url: atb + "more-money/bank-deposits/savings-accounts/",
    savings: [8, 11.5],
    min: 0.01,
    conditions: {
      ...account,
      basis:
        "Ежедневный остаток. При обороте свыше двойного максимального остатка учитывается минимум каждого дня.",
      promoRule:
        "При покупках от 10 тыс. ₽ ставка 10%, от 50 тыс. ₽ — 11,5% в пределах 3 млн ₽. Прогноз без надбавок.",
    },
  },
  {
    reg: "1810",
    name: "Первый",
    url: atb + "vklady-i-scheta/nakopitelnyj-schet-pervyj/",
    savings: [6, 15],
    min: 0.01,
    conditions: {
      ...account,
      basis:
        "Минимальный остаток за месяц. При нулевом остатке за один из дней проценты за месяц не начисляются.",
      welcome: 15,
      promoMonths: 2,
      promoCap: 1000000,
      promoRule:
        "Первые два периода до 1 млн ₽ для новых клиентов. Проверьте историю накопительных счетов за 180 дней и дату начала первого периода.",
    },
  },
  {
    reg: "1481",
    name: "Накопительный счёт Премиум",
    url: "https://www.sberbank.ru/ru/person/premium/premium_ns",
    indexed: true,
    savings: [null, 14.5],
    min: 0,
    conditions: {
      topUp: true,
      withdraw: true,
      basis:
        "Минимальный или ежедневный остаток. Повышенная ставка для первого счёта с премиальным обслуживанием.",
    },
  },
  {
    reg: "3349",
    name: "Моя копилка",
    url: "https://www.rshb.ru/natural/deposits/my-moneybox",
    indexed: true,
    savings: [7.5, 7.5],
    min: 1,
    max: 10000000,
    conditions: { basis: "Минимальный остаток за месяц. Проверьте применимость ставки и тарифы." },
  },
  {
    reg: "2673",
    name: "СмартВклад · без пополнения",
    url: "https://www.tbank.ru/about/news/07122026-t-bank-is-updating-the-terms-for-deposits-in-rubles-and-yuan/",
    indexed: true,
    months: [
      [5, 12],
      [6, 12],
    ],
    conditions: {
      topUp: false,
      basis: "Публикация об условиях с 8 декабря. Сверьте действующую таблицу.",
    },
  },
  ...[12.5, 11.25].map((base, i) => ({
    reg: "354",
    name: "ГПБ-счёт · " + (i ? "ежедневный" : "минимальный") + " остаток",
    indexed: true,
    url: "https://www.gazprombank.ru/press/8179185/",
    savings: [base, i ? base : 15],
    conditions: {
      topUp: true,
      withdraw: true,
      basis: "Публикация от 30 ноября. Проценты в первый рабочий день следующего месяца.",
      ...(!i
        ? {
            welcome: 15,
            promoMonths: 2,
            promoRule: "Для новых клиентов без вкладов и счетов последние 90 дней.",
          }
        : {}),
    },
  })),
  {
    reg: "1326",
    name: "Альфа-Счёт · минимальный остаток",
    indexed: true,
    url: "https://alfabank.ru/news/t/release/alfa-bank-povishaet-stavku-po-nakopitelnomu-alfa-schyotu-do-15-godovikh/",
    savings: [null, 15],
    conditions: {
      basis:
        "Приветственная ставка по сообщению банка от 23 ноября. Для ранее открытых счетов условия отличаются.",
      validUntil: "2027-01-31",
    },
  },
].map((o) => ({ ...o, checked: "2026-12-22", received }));
export { sites } from "../src/lib/finpulse/official-sites.ts";
