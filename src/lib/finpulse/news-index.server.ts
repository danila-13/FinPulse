import { analyze, normalize, sentimentVersion } from "./sentiment";
import type { Sql } from "../db";
type Bank = { id: string; reg: string; names: string[] };
export function recognize(banks: Bank[]) {
  const aliases: Record<string, string[]> = {
    "2673": ["Тинькофф", "Tinkoff", "T Bank", "Т-Банк"],
    "1481": ["Сбер", "Sberbank"],
    "1000": ["ВТБ", "VTB"],
    "1326": ["Альфа Банк", "Alfa Bank"],
    "354": ["Газпромбанк", "ГПБ"],
    "963": ["Совкомбанк"],
    "3251": ["ПСБ", "Промсвязьбанк"],
    "1810": ["АТБ"],
    "3349": ["РСХБ"],
    "2312": ["Банк Дом РФ"],
  };
  const keys = banks.map((b) => ({
    id: b.id,
    words: [
      ...new Set(
        [...b.names, ...(aliases[b.reg] ?? [])]
          .filter(Boolean)
          .map((n) => normalize(n.replace(/^(пао|ао|ооо|публичное акционерное общество)\s+/i, "")))
          .filter(
            (k) =>
              k.length >= 3 &&
              !/^(газпр|мтс|ак барс|банк|росс|открыт|дом рф|почт|союз|мир|центр|восток|перв|стандарт|солид|примор|зенит|российск)$/u.test(
                k,
              ),
          ),
      ),
    ],
  }));
  return (text: string) => {
    const t = " " + normalize(text.replace(/банк[а-я]*\s+россии/gi, "ЦБ")) + " ";
    return keys
      .filter(
        (b) =>
          b.id !== "" &&
          b.words.some(
            (k) =>
              k !== "банк росс" &&
              k !== "росс банк" &&
              t.includes(" " + k + " ") &&
              (/банк|bank|тинькофф|tinkoff|сбер|втб|vtb|рсхб|псб|гпб|атб/.test(k) ||
                t.includes(" банк " + k + " ") ||
                t.includes(" " + k + " банк ")),
          ),
      )
      .map((b) => b.id);
  };
}
export function canonical(url: string) {
  try {
    const u = new URL(url);
    u.hash = "";
    for (const k of [...u.searchParams.keys()])
      if (/^(utm_|from$|ref$|yclid)/i.test(k)) u.searchParams.delete(k);
    return u.host + u.pathname.replace(/\/$/, "") + u.search;
  } catch {
    return "";
  }
}
export async function bankMatcher(sql: Sql) {
  return recognize(
    await sql<Bank>`select bank_key id,reg_number reg,array[name,brand,registry_name,legal_name]||array(select alias from bank_aliases a where a.reg_number=b.reg_number) names from fp_banks b where license_status='Действующая'`,
  );
}
export async function indexNews(sql: Sql) {
  const find = await bankMatcher(sql);
  const rows = await sql<{
    id: number;
    title: string;
    summary: string;
    url: string;
    published_at: Date;
    analysis: unknown;
    duplicate_of: number | null;
  }>`select id,title,coalesce(summary,'') summary,url,published_at,analysis,duplicate_of from news_items order by id`;
  const seen = new Map<string, number>();
  for (const n of rows) {
    const body = n.title + ". " + n.summary,
      banks = find(body).sort();
    const stamp = +new Date(n.published_at);
    const suffix = [
      Math.floor(stamp / 86400000),
      banks.join(),
      body.match(/\d+(?:[.,]\d+)?/g)?.join(),
    ].join("|");
    const url = canonical(n.url),
      keys = [normalize(n.title) + "|" + suffix, ...(url ? [url + "|" + suffix] : [])];
    const duplicate = keys.map((k) => seen.get(k)).find(Boolean) ?? null;
    if (!duplicate) for (const k of keys) seen.set(k, n.id);
    if (
      n.analysis &&
      n.duplicate_of === duplicate &&
      JSON.stringify((n.analysis as { banks: string[] }).banks) === JSON.stringify(banks) &&
      (n.analysis as { version: string }).version === sentimentVersion
    )
      continue;
    const analysis = analyze(n.title, n.summary);
    await sql.transaction(async (tx) => {
      await tx.query("update news_items set analysis=$1,sentiment=$2,duplicate_of=$3 where id=$4", [
        JSON.stringify({ ...analysis, banks }),
        analysis.sentiment,
        duplicate,
        n.id,
      ]);
      await tx.query("delete from fp_news_banks where news_id=$1", [n.id]);
      for (const id of banks) {
        const related = (text: string) =>
          text
            .split(/[.!?;]/)
            .filter((s) => find(s).includes(id))
            .join(". ");
        await tx.query("insert into fp_news_banks values($1,$2,$3)", [
          n.id,
          id,
          analyze(related(n.title), related(n.summary)).sentiment,
        ]);
      }
    });
  }
}
