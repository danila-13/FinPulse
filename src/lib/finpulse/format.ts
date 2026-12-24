import { format, formatDistanceToNow } from "date-fns";
import { ru } from "date-fns/locale";

const ENTITY: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  nbsp: " ",
  apos: "'",
};

export function cleanHtml(s: string | null | undefined): string {
  if (!s) return "";
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&([a-z]+);/gi, (raw, name: string) => ENTITY[name.toLowerCase()] ?? raw)
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n)))
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function formatPrice(value: number, currency: string): string {
  if (currency === "PCT") {
    return `${value.toLocaleString("ru-RU", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
  }
  const digits = value >= 1000 ? 2 : value >= 10 ? 2 : value >= 1 ? 3 : 4;
  const n = value.toLocaleString("ru-RU", {
    minimumFractionDigits: Math.min(digits, 2),
    maximumFractionDigits: digits,
  });
  if (currency === "USD") return `$${n}`;
  if (currency === "RUB") return `${n} ₽`;
  return `${n} ${currency}`;
}

export function formatPct(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toLocaleString("ru-RU", { minimumFractionDigits: digits, maximumFractionDigits: digits })}%`;
}

export function formatWhen(iso: string | null | undefined): string {
  if (!iso) return "нет данных";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "нет данных";
  return formatDistanceToNow(d, { addSuffix: true, locale: ru });
}

export function formatDay(iso: string | null | undefined): string {
  if (!iso) return "—";
  const d = new Date(iso.length === 10 ? `${iso}T12:00:00Z` : iso);
  if (Number.isNaN(d.getTime())) return iso;
  return format(d, "d MMM", { locale: ru });
}

export function sourceLabel(id: string): string {
  const map: Record<string, string> = {
    "cbr-daily": "ЦБ РФ",
    "cbr-dynamic": "ЦБ РФ XML",
    "cbr-keyrate": "ЦБ РФ",
    "moex-fx": "MOEX",
    "moex-index": "MOEX",
    "moex-shares": "MOEX",
    coingecko: "CoinGecko",
    "rss-interfax": "Интерфакс",
    "rss-rbc": "РБК",
    "rss-tass":"ТАСС","rss-finmarket":"Финмаркет","rss-kommersant":"Коммерсантъ","rss-cbr-news":"Банк России","rss-ria":"РИА Новости","rss-cbr": "ЦБ РФ",
    "rss-vedomosti": "Ведомости",
    "rss-profinance": "ProFinance",
    "rss-banki": "Банки.ру",
    "banks-norm": "демонстрационные данные",
    "banki-products": "Банки.ру",
    "banki-currency": "Банки.ру",
    "profinance-market": "ProFinance",
    fallback: "резерв",
  };
  return map[id] ?? id;
}
