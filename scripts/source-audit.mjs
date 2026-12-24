import { localDatabase } from "./local-db.mjs";
import { sites } from "../src/lib/finpulse/official-sites.ts";
import { load } from "cheerio";
import pg from "pg";
import { writeFileSync } from "node:fs";
const db = new pg.Client(localDatabase());
await db.connect();
const { rows: banks } = await db.query(
  "select reg_number,site,coalesce(brand,name) name from bank_gross_assets a join fp_banks b using(reg_number) where as_of=(select max(as_of) from bank_gross_assets) and license_status='Действующая' order by million_rub desc limit 30",
);
const { rows: feeds } = await db.query(
  "select name,url,last_fetched_at,last_status,last_error,candidates,rows_written from data_sources where id like 'rss-%' order by id",
);
await db.end();
const date = (d) => d?.toLocaleString("ru-RU", { timeZone: "Europe/Moscow" }) || "—";
const links = [];
async function page(url, root) {
  const res = await fetch(url, { signal: AbortSignal.timeout(6500) });
  if (!res.ok) throw Error("HTTP " + res.status);
  const $ = load(await res.text());
  const options = [],
    press = [];
  for (const e of $("link[href],a[href]")) {
    const a = $(e),
      href = a.attr("href");
    if (!href) continue;
    let u;
    try {
      u = new URL(href, res.url);
    } catch {
      continue;
    }
    if (
      u.protocol !== "https:" ||
      u.hostname.replace(/^www\./, "") !== root ||
      u.username ||
      u.password
    )
      continue;
    if (/rss|atom\+xml/i.test(a.attr("type") + " " + href + " " + a.text())) options.push(u.href);
    else if (
      /пресс[- ]?(центр|служба)|новости банка|^новости$|\/(press|news)(\/|$)/i.test(
        a.text().trim() + " " + u.pathname,
      )
    )
      press.push(u.href);
  }
  return { options, press: press.sort((a, b) => a.length - b.length) };
}
async function check(b) {
  const start = b.site || "https://" + sites[b.reg_number] + "/",
    root = new URL(start).hostname.replace(/^www\./, "");
  let url = start,
    result;
  try {
    const home = await page(start, root);
    let feeds = home.options;
    if (!feeds.length && home.press.length) {
      url = home.press[0];
      feeds = (await page(url, root)).options;
    }
    result = feeds.length
      ? [...new Set(feeds)].join(" ")
      : "Ссылок RSS/Atom в доступном HTML " +
        (url === start ? "главной страницы" : "раздела") +
        " не обнаружено";
  } catch (e) {
    result = e.cause?.code || e.message;
  }
  links.push([b.name, url, result]);
}
const q = [...banks];
await Promise.all(
  Array.from({ length: 4 }, async () => {
    while (q.length) await check(q.shift());
  }),
);
const line = (a) =>
  a
    .map((x) =>
      String(x ?? "—")
        .replaceAll("|", " / ")
        .replaceAll("\n", " "),
    )
    .join(" | ");
writeFileSync(
  "docs/SOURCE_AUDIT.md",
  [
    "# Проверка лент · " + date(new Date()) + " МСК",
    "",
    "Журнал последнего прохода. Нулевая запись при успешном ответе возможна при повторах или отсутствии финансовых тем.",
    "",
    "Источник | URL | Проверка МСК | Результат | Кандидаты | Изменено",
    "---|---|---|---|---|---",
    ...feeds.map((r) =>
      line([
        r.name,
        r.url,
        date(r.last_fetched_at),
        r.last_error || r.last_status,
        r.candidates,
        r.rows_written,
      ]),
    ),
    "",
    "## Сайты 30 крупнейших банков по доступному срезу активов",
    "",
    "Проверены страницы и доступные ссылки на пресс-центры в том же домене. Отсутствие машиночитаемой ссылки на проверенной странице не исключает существования отдельной ленты.",
    "",
    "Банк | Последний адрес | Проверка или адрес кандидата",
    "---|---|---",
    ...links.sort().map(line),
    "",
  ].join("\n"),
);
console.log(
  links.length,
  links.filter((x) => x[2].startsWith("https:")).map((x) => x[2].slice(0, 120)),
);
