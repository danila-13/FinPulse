import type { InstrumentClass } from "./types";

export type InstrumentDef = {
  symbol: string;
  name: string;
  class: InstrumentClass;
  currency: string;
  sourceId: string;
  cbrId?: string;
  geckoId?: string;
};

export const INSTRUMENTS: InstrumentDef[] = [
  {symbol:"CNYRUB_TOM",name:"CNY/RUB TOM",class:"exchange",currency:"RUB",sourceId:"moex-fx"},
  ...["USD","EUR","CNY"].flatMap((code):InstrumentDef[]=>[
    {symbol:code+"_BUY",name:code+" · покупка",class:"bank_buy",currency:"RUB",sourceId:"banki-currency"},
    {symbol:code+"_SELL",name:code+" · продажа",class:"bank_sell",currency:"RUB",sourceId:"banki-currency"},
  ]),
  { symbol: "USD", name: "Доллар США", class: "fx", currency: "RUB", sourceId: "cbr-daily", cbrId: "R01235" },
  { symbol: "EUR", name: "Евро", class: "fx", currency: "RUB", sourceId: "cbr-daily", cbrId: "R01239" },
  { symbol: "CNY", name: "Юань", class: "fx", currency: "RUB", sourceId: "cbr-daily", cbrId: "R01375" },
  { symbol: "GBP", name: "Фунт стерлингов", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "JPY", name: "Иена", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "CHF", name: "Швейцарский франк", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "TRY", name: "Турецкая лира", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "AED", name: "Дирхам ОАЭ", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "KZT", name: "Тенге", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "BYN", name: "Белорусский рубль", class: "fx", currency: "RUB", sourceId: "cbr-daily" },
  { symbol: "KEYRATE", name: "Ключевая ставка ЦБ", class: "rate", currency: "PCT", sourceId: "cbr-keyrate" },
  { symbol: "IMOEX", name: "Индекс Мосбиржи", class: "index", currency: "RUB", sourceId: "moex-index" },
  { symbol: "RTSI", name: "Индекс РТС", class: "index", currency: "USD", sourceId: "moex-index" },
  { symbol: "RGBI", name: "Индекс гособлигаций", class: "index", currency: "RUB", sourceId: "moex-index" },
  { symbol: "SBER", name: "Сбер Банк", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "GAZP", name: "Газпром", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "LKOH", name: "ЛУКОЙЛ", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "ROSN", name: "Роснефть", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "GMKN", name: "Норникель", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "NVTK", name: "Новатэк", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "MGNT", name: "Магнит", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "T", name: "Т-Технологии", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "VTBR", name: "ВТБ", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "YDEX", name: "Яндекс", class: "equity", currency: "RUB", sourceId: "moex-shares" },
  { symbol: "BTC", name: "Bitcoin", class: "crypto", currency: "USD", sourceId: "coingecko", geckoId: "bitcoin" },
  { symbol: "ETH", name: "Ethereum", class: "crypto", currency: "USD", sourceId: "coingecko", geckoId: "ethereum" },
  { symbol: "TON", name: "Toncoin", class: "crypto", currency: "USD", sourceId: "coingecko", geckoId: "the-open-network" },
];

export const HISTORY_SYMBOLS = ["USD", "EUR", "CNY", "GBP", "IMOEX", "SBER", "GAZP", "YDEX", "BTC", "KEYRATE"] as const;

export type BankTemplate = {
  bankName: string;
  productName: string;
  kind: "deposit" | "loan" | "mortgage";
  spread: number;
  termMonths: number;
  minAmount: number;
  features: string;
};

/** Typical public-market spreads vs the CBR key rate — normalized, not a bank API dump. */
export const BANK_TEMPLATES: BankTemplate[] = [
  { bankName: "СберБанк", productName: "СберВклад", kind: "deposit", spread: -2.4, termMonths: 12, minAmount: 100000, features: "пополнение, капитализация" },
  { bankName: "СберБанк", productName: "Лучший %", kind: "deposit", spread: -1.1, termMonths: 6, minAmount: 500000, features: "без пополнения, онлайн" },
  { bankName: "СберБанк", productName: "Ипотека на готовое", kind: "mortgage", spread: 6.4, termMonths: 240, minAmount: 600000, features: "первичный взнос от 20%" },
  { bankName: "СберБанк", productName: "Потребительский кредит", kind: "loan", spread: 9.9, termMonths: 36, minAmount: 30000, features: "без залога" },
  { bankName: "ВТБ", productName: "ВТБ-Вклад", kind: "deposit", spread: -2.1, termMonths: 12, minAmount: 10000, features: "капитализация, онлайн" },
  { bankName: "ВТБ", productName: "Накопительный счёт", kind: "deposit", spread: -3.6, termMonths: 1, minAmount: 1000, features: "снятие без потери %" },
  { bankName: "ВТБ", productName: "Ипотека", kind: "mortgage", spread: 6.1, termMonths: 240, minAmount: 500000, features: "семейная программа отдельно" },
  { bankName: "Альфа-Банк", productName: "Альфа-Вклад", kind: "deposit", spread: -1.4, termMonths: 12, minAmount: 10000, features: "надбавка за зарплатный счёт" },
  { bankName: "Альфа-Банк", productName: "Кредит наличными", kind: "loan", spread: 8.4, termMonths: 36, minAmount: 50000, features: "решение онлайн" },
  { bankName: "Альфа-Банк", productName: "Ипотека", kind: "mortgage", spread: 5.9, termMonths: 300, minAmount: 600000, features: "скидка за страховку" },
  { bankName: "Т-Банк", productName: "Вклад", kind: "deposit", spread: -0.9, termMonths: 12, minAmount: 50000, features: "ежемесячная выплата %" },
  { bankName: "Т-Банк", productName: "Накопительный счет", kind: "deposit", spread: -2.8, termMonths: 1, minAmount: 0, features: "до 3 переводов без комиссии" },
  { bankName: "Т-Банк", productName: "Кредит наличными", kind: "loan", spread: 7.8, termMonths: 24, minAmount: 20000, features: "без справок для своих" },
  { bankName: "Газпромбанк", productName: "Ваш успех", kind: "deposit", spread: -1.8, termMonths: 13, minAmount: 15000, features: "новые деньги" },
  { bankName: "Газпромбанк", productName: "Ипотека", kind: "mortgage", spread: 6.6, termMonths: 240, minAmount: 500000, features: "на вторичку" },
  { bankName: "Совкомбанк", productName: "Зимний процент", kind: "deposit", spread: -0.6, termMonths: 12, minAmount: 50000, features: "сезонная акция" },
  { bankName: "ПСБ", productName: "Сильный процент", kind: "deposit", spread: -1.6, termMonths: 12, minAmount: 10000, features: "для зарплатных клиентов" },
  { bankName: "Россельхозбанк", productName: "Доходный", kind: "deposit", spread: -2.0, termMonths: 12, minAmount: 3000, features: "пополнение" },
  { bankName: "Совкомбанк", productName: "Халва-кредит", kind: "loan", spread: 10.5, termMonths: 36, minAmount: 10000, features: "карта рассрочки" },
  { bankName: "ПСБ", productName: "Ипотека", kind: "mortgage", spread: 6.0, termMonths: 240, minAmount: 400000, features: "для IT-специалистов отдельно" },
];
