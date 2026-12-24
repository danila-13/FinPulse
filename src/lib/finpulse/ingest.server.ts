import { listings } from "./listings";
import { load } from "cheerio";
import { syncAtb } from "./atb.server";
import { createHash } from "node:crypto";
import { canonical, bankMatcher } from "./news-index.server";
import { onlineRows, onlineUrl } from "./online-exchange";
import { tariffs } from "./tariffs";
import { rubRange } from "./calculations";
import { cashRows, cashUrl } from "./cash";
import { bounds, depositRows, titleTerm, detailTerm } from "./deposit";
import { replaceCategory, type ScrapedProduct } from "./bank-batch";
import { getSql } from "@/lib/db";
import { isoDate, num } from "@/lib/utils";
import { detectAnomalies } from "./analytics";
import { INSTRUMENTS } from "./catalog";
import { cleanHtml } from "./format";
import { isFinancialNews, scoreSentiment } from "./sentiment";

type Sql = Awaited<ReturnType<typeof getSql>>;

type QuoteDraft = {
  symbol: string;
  asOf: string;
  price: number;
  prevPrice?: number | null;
  changePct?: number | null;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  volume?: number | null;
  sourceId: string;
};

type NewsDraft = {
  sourceId: string;
  externalId: string;
  title: string;
  summary: string;
  url: string;
  publishedAt: string | null;
  sentiment: "pos" | "neu" | "neg";
};

type SourceResult = {
  added?: number;
  changed?: number;
  skipped?: number;
  id: string;
  ok: boolean;
  rows: number;
  error?: string;
};

const g = globalThis as typeof globalThis & {
  __fpIngest?: Promise<SourceResult[]>;
  __fpIngestAt?: number;
};

function todayISO(): string {
  return isoDate(new Date());
}

async function fetchBuf(url: string, timeoutMs = 7000, init?: RequestInit): Promise<ArrayBuffer> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      signal: ctrl.signal,
      headers: {
        "user-agent": "FinPulse/1.0 academic-research aggregator",
        accept: "*/*",
        ...(init?.headers ?? {}),
      },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.arrayBuffer();
  } catch (e) {
    const code = (e as { cause?: { code?: string } }).cause?.code;
    if (code) throw Error(new URL(url).hostname + " · " + code);
    throw e;
  } finally {
    clearTimeout(t);
  }
}

export async function fetchText(url: string, timeoutMs = 7000, encoding?: string): Promise<string> {
  const buf = await fetchBuf(url, timeoutMs);
  try {
    return new TextDecoder(
      encoding ??
        (/windows-1251|cp1251/i.test(new TextDecoder().decode(buf.slice(0, 300)))
          ? "windows-1251"
          : "utf-8"),
    ).decode(buf);
  } catch {
    return new TextDecoder("utf-8").decode(buf);
  }
}

async function fetchJson<T>(url: string, timeoutMs = 7000): Promise<T> {
  const text = await fetchText(url, timeoutMs);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw Error("Invalid JSON from " + new URL(url).hostname);
  }
}

function tag(xml: string, name: string): string {
  const re = new RegExp(
    `<${name}[^>]*>\\s*(?:<!\\[CDATA\\[([\\s\\S]*?)\\]\\]>|([\\s\\S]*?))\\s*</${name}>`,
    "i",
  );
  const m = xml.match(re);
  return (m?.[1] ?? m?.[2] ?? "").trim();
}

function decodeEntities(s: string): string {
  return cleanHtml(s);
}

function dmyToIso(dmy: string): string {
  const m = dmy.trim().match(/^(\d{2})[./](\d{2})[./](\d{4})/);
  if (!m) return todayISO();
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function parseRuNumber(raw: string): number {
  return num(raw.replace(/\s/g, "").replace(",", "."));
}

type IssBlock = { columns: string[]; data: unknown[][] };

function issRows(block: IssBlock | undefined): Record<string, unknown>[] {
  if (!block?.columns || !block.data) return [];
  return block.data.map((row) => {
    const o: Record<string, unknown> = {};
    block.columns.forEach((c, i) => {
      o[c] = row[i];
    });
    return o;
  });
}

async function markSource(
  sql: Sql,
  id: string,
  status: string,
  rows: number,
  error?: string,
  candidates: number | null = null,
): Promise<void> {
  await sql`
    update data_sources
    set last_fetched_at = now(),
        last_status = ${status},
        last_error = ${error ?? null},
        last_success_at=case when ${status}='ok' then now() else last_success_at end,
        candidates=${candidates}, rejected=${candidates == null ? null : candidates - rows},
        rows_written = ${rows}
    where id = ${id}
  `;
}

async function upsertInstruments(sql: Sql): Promise<void> {
  await sql`
    insert into data_sources (id, name, kind, url) values
      ('rss-vedomosti', 'Ведомости — RSS', 'rss', 'https://www.vedomosti.ru/rss/news'),
      ('rss-profinance', 'ProFinance — RSS', 'rss', 'https://www.profinance.ru/forex.xml'),
      ('rss-banki', 'Банки.ру — RSS', 'rss', 'https://www.banki.ru/news.rss'),
      ('banki-products', 'Банки.ру — финансовые продукты', 'scrape', 'https://www.banki.ru/products/'),
      ('gpb-online','Газпромбанк · интернет-банк','scrape',${onlineUrl}),
      ('banki-currency', 'Банки.ру — курсы валют', 'scrape', 'https://www.banki.ru/products/currency/'),
      ('moex-fx','MOEX · CNY/RUB TOM','api','https://iss.moex.com/iss/engines/currency/markets/selt/boards/CETS/securities/CNYRUB_TOM.json')
    on conflict (id) do nothing
  `;
  await sql`
    update data_sources set url = 'https://www.cbr.ru/rss/RssPress' where id = 'rss-cbr'
  `;
  await sql`
    update data_sources set name = 'ЦБ РФ — официальные курсы', url = 'https://www.cbr.ru/scripts/XML_daily.asp' where id = 'cbr-daily'
  `;
  for (const i of INSTRUMENTS) {
    await sql`
      insert into instruments (symbol, name, class, currency, source_id)
      values (${i.symbol}, ${i.name}, ${i.class}, ${i.currency}, ${i.sourceId})
      on conflict (symbol) do update set
        name = excluded.name,
        class = excluded.class,
        currency = excluded.currency,
        source_id = excluded.source_id
    `;
  }
}

async function upsertQuote(sql: Sql, q: QuoteDraft): Promise<void> {
  if (!Number.isFinite(q.price) || q.price <= 0) return;
  if (q.symbol === "KEYRATE" && (q.price < 1 || q.price > 40)) return;
  const change =
    q.changePct ??
    (q.prevPrice && q.prevPrice !== 0 ? ((q.price - q.prevPrice) / q.prevPrice) * 100 : null);
  await sql`
    insert into quotes (symbol, as_of, ts, price, prev_price, change_pct, open, high, low, volume, source_id)
    values (
      ${q.symbol}, ${q.asOf}::date, now(), ${q.price}, ${q.prevPrice ?? null},
      ${change}, ${q.open ?? null}, ${q.high ?? null}, ${q.low ?? null},
      ${q.volume ?? null}, ${q.sourceId}
    )
    on conflict (symbol, as_of, source_id) do update set
      ts = now(),
      price = excluded.price,
      prev_price = excluded.prev_price,
      change_pct = excluded.change_pct,
      open = excluded.open,
      high = excluded.high,
      low = excluded.low,
      volume = excluded.volume
  `;
}

async function ingestCbrDaily(sql: Sql): Promise<SourceResult> {
  const id = "cbr-daily";
  try {
    // Prefer the Bank of Russia's official XML endpoint. Its response is Windows-1251.
    const xml = await fetchText("https://www.cbr.ru/scripts/XML_daily.asp", 10000, "windows-1251");
    const dateMatch = xml.match(/<ValCurs[^>]*Date=["']([^"']+)["']/i);
    const asOf = dateMatch ? dmyToIso(dateMatch[1]) : todayISO();
    const wanted = new Set(INSTRUMENTS.filter((i) => i.class === "fx").map((i) => i.symbol));
    let rows = 0;
    for (const block of xml.matchAll(/<Valute\b[^>]*>([\s\S]*?)<\/Valute>/gi)) {
      const body = block[1];
      const symbol = tag(body, "CharCode");
      if (!wanted.has(symbol)) continue;
      const nominal = parseRuNumber(tag(body, "Nominal")) || 1;
      const price = parseRuNumber(tag(body, "Value")) / nominal;
      if (!(price > 0)) continue;
      await upsertQuote(sql, { symbol, asOf, price, sourceId: id });
      rows++;
    }
    if (!rows) throw new Error("В официальном XML ЦБ РФ не найдены поддерживаемые валюты");
    await markSource(sql, id, "ok", rows, undefined);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function ingestCbrHistory(sql: Sql): Promise<SourceResult> {
  const id = "cbr-dynamic";
  try {
    const existing = await sql<{ c: number }>`
      select count(*)::int as c from quotes where symbol = 'USD' and source_id = 'cbr-daily'
    `;
    if (num(existing[0]?.c) > 40) {
      await markSource(sql, id, "ok", num(existing[0]?.c));
      return { id, ok: true, rows: 0 };
    }
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 75);
    const fmt = (d: Date) =>
      `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}/${d.getFullYear()}`;
    const pairs = INSTRUMENTS.filter((i) => i.cbrId);
    let rows = 0;
    for (const inst of pairs) {
      const url = `https://www.cbr.ru/scripts/XML_dynamic.asp?date_req1=${fmt(start)}&date_req2=${fmt(end)}&VAL_NM_RQ=${inst.cbrId}`;
      let xml = "";
      try {
        xml = await fetchText(url, 8000, "windows-1251");
      } catch {
        continue;
      }
      const records = xml.split(/<Record\b/i).slice(1);
      let prev: number | null = null;
      for (const rec of records) {
        const dateM = rec.match(/Date="([^"]+)"/);
        const valueM = rec.match(/<Value>([^<]+)<\/Value>/i);
        const nomM = rec.match(/<Nominal>([^<]+)<\/Nominal>/i);
        if (!dateM || !valueM) continue;
        const nominal = parseRuNumber(nomM?.[1] ?? "1") || 1;
        const price = parseRuNumber(valueM[1]) / nominal;
        const asOf = dmyToIso(dateM[1]);
        if (asOf >= todayISO()) continue;
        await upsertQuote(sql, {
          symbol: inst.symbol,
          asOf,
          price,
          prevPrice: prev,
          changePct: prev ? ((price - prev) / prev) * 100 : null,
          sourceId: "cbr-daily",
        });
        prev = price;
        rows += 1;
      }
    }
    await markSource(sql, id, "ok", rows);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function ingestKeyRate(sql: Sql): Promise<SourceResult> {
  const id = "cbr-keyrate";
  try {
    const end = new Date();
    const start = new Date();
    start.setDate(end.getDate() - 140);
    const fmt = (d: Date) =>
      `${String(d.getDate()).padStart(2, "0")}.${String(d.getMonth() + 1).padStart(2, "0")}.${d.getFullYear()}`;
    const url = `https://www.cbr.ru/hd_base/KeyRate/?UniDbQuery.Posted=True&UniDbQuery.From=${fmt(start)}&UniDbQuery.To=${fmt(end)}`;
    const html = await fetchText(url, 9000);
    const samples: { asOf: string; value: number }[] = [];
    const seen = new Set<string>();
    const rowRe =
      /<tr>\s*<td[^>]*>(\d{2}\.\d{2}\.\d{4})<\/td>\s*<td[^>]*>([0-9\s]+,[0-9]+)<\/td>/gi;
    for (const m of html.matchAll(rowRe)) {
      const value = parseRuNumber(m[2]);
      if (value < 1 || value > 40) continue;
      const asOf = dmyToIso(m[1]);
      if (seen.has(asOf)) continue;
      seen.add(asOf);
      samples.push({ asOf, value });
    }
    if (!samples.length) throw new Error("не удалось разобрать таблицу ключевой ставки");
    samples.sort((a, b) => b.asOf.localeCompare(a.asOf));

    let rows = 0;
    for (let i = 0; i < samples.length; i += 1) {
      const cur = samples[i];
      const prev = samples[i + 1]?.value ?? samples[i].value;
      await upsertQuote(sql, {
        symbol: "KEYRATE",
        asOf: cur.asOf,
        price: cur.value,
        prevPrice: prev,
        changePct: prev ? ((cur.value - prev) / prev) * 100 : 0,
        sourceId: id,
      });
      rows += 1;
    }
    await markSource(sql, id, "ok", rows);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function ingestMoexHistory(
  sql: Sql,
  engine: string,
  market: string,
  board: string,
  symbol: string,
  sourceId: string,
): Promise<number> {
  const existing = await sql<{ c: number; span: string | number | null }>`
    select count(*)::int as c, (max(price) - min(price)) as span from quotes where symbol = ${symbol}
  `;
  const count = num(existing[0]?.c);
  const span = num(existing[0]?.span);
  if (count > 45 && span > 1) return 0;
  const from = new Date();
  from.setDate(from.getDate() - 75);
  const hist = await fetchJson<{ history?: IssBlock }>(
    `https://iss.moex.com/iss/history/engines/${engine}/markets/${market}/boards/${board}/securities/${symbol}.json?iss.meta=off&from=${isoDate(from)}`,
  );
  const ordered = issRows(hist.history).sort((a, b) =>
    String(a.TRADEDATE ?? "").localeCompare(String(b.TRADEDATE ?? "")),
  );
  let prev: number | null = null;
  let rows = 0;
  for (const r of ordered) {
    const close = num(r.CLOSE);
    const asOf = String(r.TRADEDATE ?? "").slice(0, 10);
    if (!close || !asOf) continue;
    await upsertQuote(sql, {
      symbol,
      asOf,
      price: close,
      prevPrice: prev,
      changePct: prev ? ((close - prev) / prev) * 100 : null,
      sourceId,
    });
    prev = close;
    rows += 1;
  }
  return rows;
}

async function ingestMoexIndex(sql: Sql): Promise<SourceResult> {
  const id = "moex-index";
  try {
    const json = await fetchJson<{ marketdata?: IssBlock }>(
      "https://iss.moex.com/iss/engines/stock/markets/index/securities.json?iss.meta=off&iss.only=marketdata&securities=IMOEX,RTSI,RGBI",
    );
    const asOf = todayISO();
    let rows = 0;
    for (const r of issRows(json.marketdata)) {
      const symbol = String(r.SECID ?? "");
      if (!INSTRUMENTS.some((i) => i.symbol === symbol)) continue;
      const price = num(r.CURRENTVALUE ?? r.LASTVALUE);
      if (!price) continue;
      const change = num(r.LASTCHANGEPRC ?? r.LASTCHANGETOOPENPRC, Number.NaN);
      await upsertQuote(sql, {
        symbol,
        asOf,
        price,
        prevPrice: num(r.LASTVALUE) || null,
        changePct: Number.isFinite(change) ? change : null,
        open: num(r.OPENVALUE) || null,
        high: num(r.HIGH) || null,
        low: num(r.LOW) || null,
        volume: num(r.VALTODAY) || null,
        sourceId: id,
      });
      rows += 1;
    }
    if (!rows) throw Error("MOEX не вернула индексы");
    rows += await ingestMoexHistory(sql, "stock", "index", "SNDX", "IMOEX", id);
    await markSource(sql, id, "ok", rows);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function ingestMoexShares(sql: Sql): Promise<SourceResult> {
  const id = "moex-shares";
  try {
    const secs = INSTRUMENTS.filter((i) => i.class === "equity")
      .map((i) => i.symbol)
      .join(",");
    const json = await fetchJson<{ marketdata?: IssBlock }>(
      `https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json?iss.meta=off&iss.only=marketdata&securities=${secs}`,
    );
    const asOf = todayISO();
    let rows = 0;
    for (const r of issRows(json.marketdata)) {
      const symbol = String(r.SECID ?? "");
      const price = num(r.LAST ?? r.LCURRENTPRICE ?? r.MARKETPRICE);
      if (!secs.split(",").includes(symbol) || !price) continue;
      const change = num(r.LASTTOPREVPRICE, Number.NaN);
      await upsertQuote(sql, {
        symbol,
        asOf,
        price,
        changePct: Number.isFinite(change) ? change : null,
        open: num(r.OPEN) || null,
        high: num(r.HIGH) || null,
        low: num(r.LOW) || null,
        volume: num(r.VALTODAY) || null,
        sourceId: id,
      });
      rows += 1;
    }
    if (!rows) throw Error("MOEX не вернула цены акций");
    rows += await ingestMoexHistory(sql, "stock", "shares", "TQBR", "SBER", id);
    rows += await ingestMoexHistory(sql, "stock", "shares", "TQBR", "GAZP", id);
    rows += await ingestMoexHistory(sql, "stock", "shares", "TQBR", "YDEX", id);
    await markSource(sql, id, "ok", rows);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function ingestCrypto(sql: Sql): Promise<SourceResult> {
  const id = "coingecko";
  try {
    type Gecko = Record<string, { usd: number; usd_24h_change?: number }>;
    const data = await fetchJson<Gecko>(
      "https://api.coingecko.com/api/v3/simple/price?ids=bitcoin,ethereum,the-open-network&vs_currencies=usd&include_24hr_change=true",
    );
    const asOf = todayISO();
    let rows = 0;
    for (const inst of INSTRUMENTS.filter((i) => i.geckoId)) {
      const row = data[inst.geckoId!];
      if (!row?.usd) continue;
      const chg = row.usd_24h_change ?? null;
      const prev = chg !== null ? row.usd / (1 + chg / 100) : null;
      await upsertQuote(sql, {
        symbol: inst.symbol,
        asOf,
        price: row.usd,
        prevPrice: prev,
        changePct: chg,
        sourceId: id,
      });
      rows += 1;
    }
    await markSource(sql, id, "ok", rows);
    return { id, ok: true, rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);

    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

function externalId(url: string, title: string, publishedAt: string, summary: string) {
  const id =
    canonical(url) +
    "|" +
    title +
    "|" +
    publishedAt +
    "|" +
    (summary.match(/\d+(?:[.,]\d+)?/g) ?? []).join(",");
  return Buffer.byteLength(id) > 1800 ? createHash("sha256").update(id).digest("hex") : id;
}
export function parseRss(xml: string, sourceId: string): NewsDraft[] {
  const $ = load(xml, { xml: true });
  return $("item,entry")
    .slice(0, 50)
    .toArray()
    .flatMap((el) => {
      const node = $(el),
        get = (selector: string) => node.find(selector).first().text().trim();
      const plain = (s: string) => {
        const page = load(s);
        page("script,style,noscript").remove();
        return cleanHtml(page.text()).trim();
      };
      const title = plain(get("title")).slice(0, 400);
      const summary = plain(get("description,summary,content,content\\:encoded")).slice(0, 520);
      const url =
        node.find('link[rel="alternate"],link:not([rel])').first().attr("href") ||
        get("link") ||
        get("guid");
      const date = Date.parse(get("pubDate,published,dc\\:date") || get("updated"));
      if (
        !title ||
        !/^https?:\/\//i.test(url) ||
        !Number.isFinite(date) ||
        date > Date.now() + 60000
      )
        return [];
      const publishedAt = new Date(date).toISOString();
      return [
        {
          title,
          summary,
          url,
          publishedAt,
          sourceId,
          externalId: externalId(url, title, publishedAt, summary),
          sentiment: scoreSentiment(title, summary),
        },
      ];
    });
}

export function articleData(html: string, sourceId: string): NewsDraft[] {
  const $ = load(html);
  const out: NewsDraft[] = [];
  for (const tag of $('script[type="application/ld+json"]').toArray()) {
    let doc;
    try {
      doc = JSON.parse($(tag).text());
    } catch {
      continue;
    }
    const items = doc?.["@graph"] ?? doc?.itemListElement ?? [doc];
    if (!Array.isArray(items)) continue;
    for (const item of items) {
      const url = item?.url,
        date = Date.parse(item?.datePublished);
      if (
        item?.["@type"] !== "NewsArticle" ||
        typeof item.headline !== "string" ||
        typeof url !== "string" ||
        !Number.isFinite(date) ||
        date > Date.now() + 60000 ||
        date < Date.now() - 30 * 86400000 ||
        !(
          sourceId === "rss-banki"
            ? /^https:\/\/www\.banki\.ru\/news\/lenta\/\?id=\d+$/
            : /^https:\/\/www\.sravni\.ru\/(?:novost|text)\//
        ).test(url)
      )
        continue;
      const title = cleanHtml(item.headline).trim().slice(0, 400);
      if (!title) continue;
      const summary = cleanHtml(String(item.description ?? "")).slice(0, 520),
        publishedAt = new Date(date).toISOString();
      out.push({
        sourceId,
        url,
        publishedAt,
        title,
        summary,
        externalId: externalId(url, title, publishedAt, summary),
        sentiment: scoreSentiment(title, summary),
      });
    }
  }
  return out;
}
const articleSources: Record<string, string> = {
  "rss-banki": "https://www.banki.ru/news/lenta/",
  "rss-sravni": "https://www.sravni.ru/mag/rubrika/novosti/",
};
async function articles(id: string) {
  const html = await fetchText(articleSources[id], 15000);
  if (id === "rss-sravni") return articleData(html, id);
  const $ = load(html);
  const links = [
    ...new Set(
      $("a[href]")
        .toArray()
        .map((a) => $(a).attr("href")!)
        .filter((h) => /^\/news\/lenta\/\?id=\d+$/.test(h)),
    ),
  ].slice(0, 5);
  const items: NewsDraft[] = [];
  for (const href of links) {
    await new Promise((r) => setTimeout(r, 850));
    const url = new URL(href, articleSources[id]).href;
    try {
      items.push(...articleData(await fetchText(url, 6500), id).filter((n) => n.url === url));
    } catch (e) {
      if (/HTTP (403|429)/.test(String(e))) throw e;
    }
  }
  return items;
}
async function ingestRss(
  sql: Sql,
  id: string,
  url: string,
  financeOnly: boolean,
  find: (text: string) => string[],
): Promise<SourceResult> {
  try {
    let unavailable = "RSS не содержит публикаций";
    let items: NewsDraft[] = [];
    if (articleSources[id]) {
      items = await articles(id);
      if (items.length && url !== articleSources[id])
        await sql`update data_sources set url=${articleSources[id]},name=${id === "rss-banki" ? "Банки.ру · Новости" : "Сравни · Новости"} where id=${id}`;
      if (!items.length) throw Error("Нет проверенных публикаций JSON-LD");
    } else
      try {
        items = parseRss(await fetchText(url, 20000), id);
      } catch (e) {
        unavailable = "HTTP 404";
        if (!String(e).includes("HTTP 404") || !["rss-profinance", "rss-banki"].includes(id))
          throw e;
      }
    if (!items.length && ["rss-profinance", "rss-banki"].includes(id)) {
      const home = new URL("/", url);
      const html = await fetchText(home.href, 8000);
      for (const [tag] of html.matchAll(/<link\b[^>]+>/gi)) {
        if (!/type=["']application\/rss\+xml["']/i.test(tag)) continue;
        const href = tag.match(/href=["']([^"']+)/i)?.[1];
        if (!href) continue;
        const feed = new URL(href, home);
        if (feed.origin !== home.origin || feed.username || feed.password) continue;
        items = parseRss(await fetchText(feed.href, 8000), id);
        if (items.length) await sql`update data_sources set url=${feed.href} where id=${id}`;
        break;
      }
    }
    if (!items.length) throw Error(unavailable);
    const candidates = items.length;
    if (financeOnly) {
      const fin = items.filter(
        (n) => isFinancialNews(n.title, n.summary) || find(n.title + " " + n.summary).length > 0,
      );
      items = fin;
    }
    items = items.slice(0, 50);
    let rows = 0;
    let added = 0,
      changed = 0;
    for (const n of items) {
      const [saved] = await sql<{ added: boolean }>`
        insert into news_items (source_id, external_id, title, summary, url, published_at, sentiment)
        values (${n.sourceId}, ${n.externalId}, ${n.title}, ${n.summary}, ${n.url}, ${n.publishedAt}, ${n.sentiment})
        on conflict (source_id, external_id) do update set
          title = excluded.title,
          summary = excluded.summary,
          published_at = excluded.published_at,
          sentiment = excluded.sentiment,analysis=null
          where (news_items.title,news_items.summary) is distinct from (excluded.title,excluded.summary)
          returning (xmax=0) added
      `;
      if (saved) {
        rows++;
        if (saved.added) added++;
        else changed++;
      }
    }
    await markSource(sql, id, "ok", rows, undefined, candidates);
    return { id, ok: true, rows, added, changed, skipped: candidates - rows };
  } catch (err) {
    const error = err instanceof Error ? err.message : String(err);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

function normalizeProductIdentity(value: string): string {
  return value
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/g, " ");
}

function getProductDedupKey(product: ScrapedProduct): string {
  const n = (value: number | null) => (value === null ? "" : String(value));

  return [
    product.kind,
    normalizeProductIdentity(product.bankName),
    normalizeProductIdentity(product.productName),
    n(product.rate),
    n(product.rateMin),
    n(product.rateMax),
    n(product.termMonths),
    n(product.termMonthsMax),
    n(product.termDays),
    n(product.termDaysMax),
    n(product.minAmount),
    n(product.maxAmount),
    product.sourceUrl,
    JSON.stringify(product.conditions ?? {}),
  ].join("|");
}

export function extractStructuredProducts(
  html: string,
  kind: ScrapedProduct["kind"],
  pageUrl: string,
): ScrapedProduct[] {
  const results: ScrapedProduct[] = [];

  const extras = tariffs(kind === "loan" || kind === "mortgage" ? html : "");
  const details = kind === "deposit" ? depositRows(html) : new Map();
  const scripts =
    html.match(/<script\b[^>]*type=["']application\/ld\+json["'][^>]*>[\s\S]*?<\/script>/gi) ?? [];

  const toNumber = (value: unknown): number | null => {
    if (typeof value === "number") {
      return Number.isFinite(value) ? value : null;
    }

    if (typeof value !== "string") return null;

    const cleaned = value
      .replace(/\s/g, "")
      .replace(",", ".")
      .replace(/[^\d.-]/g, "");

    if (!cleaned) return null;

    const parsed = Number(cleaned);
    return Number.isFinite(parsed) ? parsed : null;
  };

  const getRate = (value: any): number | null => {
    if (value == null) return null;

    if (typeof value === "object") {
      const min = toNumber(value.minValue);
      if (min !== null) return min;

      const direct = toNumber(value.value);
      if (direct !== null) return direct;

      const label = String(value.name ?? value.value ?? "");
      const match = label.match(/\d+(?:[.,]\d+)?/);
      return match ? toNumber(match[0]) : null;
    }

    return toNumber(value);
  };

  const getMinAmount = (amount: any): number | null => {
    if (amount == null) return null;

    const parseFirstAmount = (value: unknown): number | null => {
      if (typeof value === "number") {
        return Number.isFinite(value) && value >= 0 ? value : null;
      }

      if (typeof value !== "string") return null;

      const match = value.trim().match(/\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?/);
      if (!match) return null;

      const normalized = match[0].replace(/[\s\u00a0\u202f]/g, "").replace(",", ".");

      const parsed = Number(normalized);
      return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
    };

    if (typeof amount === "object") {
      const min = parseFirstAmount(amount.minValue);
      if (min !== null) return min;

      const direct = parseFirstAmount(amount.value);
      if (direct !== null) return direct;

      return null;
    }

    return parseFirstAmount(amount);
  };
  const getMaxAmount = (amount: any): number | null => {
    if (!amount || typeof amount !== "object") return null;

    const value = amount.maxValue ?? rubRange(amount.value)?.max;
    if (typeof value === "number") {
      return Number.isFinite(value) && value >= 0 ? value : null;
    }

    if (typeof value !== "string") return null;

    const match = value.trim().match(/\d[\d\s\u00a0\u202f]*(?:[.,]\d+)?/);
    if (!match) return null;

    const parsed = Number(match[0].replace(/[\s\u00a0\u202f]/g, "").replace(",", "."));

    return Number.isFinite(parsed) && parsed >= 0 ? parsed : null;
  };

  const getTermBounds = (
    term: any,
  ): {
    termMonths: number | null;
    termMonthsMax: number | null;
    termDays: number | null;
    termDaysMax: number | null;
  } => {
    const empty = {
      termMonths: null,
      termMonthsMax: null,
      termDays: null,
      termDaysMax: null,
    };

    if (!term || typeof term !== "object") return empty;

    const unit = String(term.unitCode ?? term.unitText ?? "").toUpperCase();

    const min = toNumber(term.minValue) ?? toNumber(term.value);

    const max = toNumber(term.maxValue) ?? toNumber(term.value);
    if (!min || !max) return empty;
    return (
      (unit === "ANN" || unit.startsWith("YEAR")
        ? bounds("MON", min * 12, max * 12)
        : bounds(unit, min, max)) ?? empty
    );
  };

  const getAbsoluteUrl = (value: unknown): string => {
    if (typeof value !== "string" || !value.trim()) {
      return pageUrl;
    }

    try {
      return new URL(value, pageUrl).toString();
    } catch {
      return pageUrl;
    }
  };

  const bankNamesById = new Map<string, string>();

  const collectBankNames = (node: any): void => {
    if (!node || typeof node !== "object") return;

    if (Array.isArray(node)) {
      for (const item of node) collectBankNames(item);
      return;
    }

    if (typeof node["@id"] === "string" && typeof node.name === "string" && node.name.trim()) {
      bankNamesById.set(node["@id"], node.name.trim());
    }

    for (const value of Object.values(node)) {
      collectBankNames(value);
    }
  };

  // Первый проход: сбораем идентификаторы организаций из JSON-LD-блоков.
  for (const script of scripts) {
    const jsonMatch = script.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);

    if (!jsonMatch) continue;

    try {
      const parsed: any = JSON.parse(jsonMatch[1].trim());
      const roots: any[] = Array.isArray(parsed) ? parsed : [parsed];

      for (const root of roots) collectBankNames(root);
    } catch {
      continue;
    }
  }
  for (const script of scripts) {
    const jsonMatch = script.match(/<script\b[^>]*>([\s\S]*?)<\/script>/i);

    if (!jsonMatch) continue;

    let parsed: any;

    try {
      parsed = JSON.parse(jsonMatch[1].trim());
    } catch {
      continue;
    }

    const roots: any[] = Array.isArray(parsed) ? parsed : [parsed];
    const objects: any[] = [];

    for (const root of roots) {
      if (!root || typeof root !== "object") continue;

      objects.push(root);

      if (Array.isArray(root["@graph"])) {
        objects.push(...root["@graph"]);
      }
    }

    for (const root of objects) {
      const rootTypes = Array.isArray(root["@type"]) ? root["@type"] : [root["@type"]];

      if (!rootTypes.includes("Product")) continue;

      const offerRoot = root.offers;
      if (!offerRoot) continue;

      const nestedOffers = offerRoot.offers;
      let offers: any[] = [];

      if (Array.isArray(nestedOffers)) {
        offers = nestedOffers;
      } else if (nestedOffers?.itemListElement) {
        offers = Array.isArray(nestedOffers.itemListElement)
          ? nestedOffers.itemListElement
          : [nestedOffers.itemListElement];
      } else if (nestedOffers) {
        offers = [nestedOffers];
      } else if (offerRoot.itemListElement) {
        offers = Array.isArray(offerRoot.itemListElement)
          ? offerRoot.itemListElement
          : [offerRoot.itemListElement];
      }

      for (const offer of offers) {
        if (!offer || typeof offer !== "object") continue;

        const product = offer.itemOffered ?? offer;

        const productName = String(product.name ?? offer.name ?? "").trim();

        if (
          !productName ||
          (product.currency ?? product.amount?.currency ?? offer.priceCurrency ?? "RUB") !== "RUB"
        )
          continue;

        const resolveOrganizationName = (organization: any): string => {
          if (!organization || typeof organization !== "object") return "";

          const directName = typeof organization.name === "string" ? organization.name.trim() : "";

          if (directName) return directName;

          const id = typeof organization["@id"] === "string" ? organization["@id"] : "";

          return id ? (bankNamesById.get(id) ?? "") : "";
        };

        const bankName =
          resolveOrganizationName(product.provider) ||
          resolveOrganizationName(product.broker) ||
          resolveOrganizationName(offer.provider) ||
          resolveOrganizationName(offer.broker);

        if (!bankName) continue;

        if (kind === "mortgage" && /ндфлка/i.test(`${bankName} ${productName}`)) {
          continue;
        }

        // The deposit listing reports the selected tier in annualPercentageRate.
        // interestRate can cover unrelated terms for the same product.
        const rateObject =
          kind === "deposit"
            ? (product.annualPercentageRate ?? product.interestRate)
            : (product.interestRate ?? product.annualPercentageRate);
        let rate = getRate(rateObject);

        if (rate === null && rateObject && typeof rateObject === "object") {
          rate = getRate(rateObject.name);
        }

        if (rate === null || !Number.isFinite(rate) || rate < 0.1 || rate > 100) {
          continue;
        }

        const rateMin = getRate(rateObject) ?? rate;
        const parsedRateMax =
          typeof rateObject === "object"
            ? toNumber(rateObject.maxValue ?? rateObject.value)
            : toNumber(rateObject);

        const rateMax = parsedRateMax !== null && parsedRateMax >= rateMin ? parsedRateMax : null;

        const rateDescription =
          rateMax !== null && Math.abs(rateMin - rateMax) > 0.0001
            ? `Ставка от ${rateMin}% до ${rateMax}%`
            : `Ставка ${rateMin}%`;

        const sourceUrl = getAbsoluteUrl(product.url ?? offer.url);

        const t = extras.get(sourceUrl);
        const tariff =
          t?.bank === bankName &&
          t.name === productName &&
          (kind === "mortgage" || (t.min === rateMin && t.max === rateMax))
            ? t
            : undefined;
        const termBounds = tariff?.months
          ? bounds("MON", ...tariff.months)!
          : getTermBounds(product.loanTerm);
        const row = details.get(sourceUrl);
        const same =
          row?.bank === bankName &&
          row?.name === productName &&
          row.min === rateMin &&
          row.max === rateMax;
        const savings =
          kind === "deposit" &&
          (pageUrl.includes("nakopitelnyie_scheta") ||
            row?.savings === true ||
            /накопительн[а-яё]*\s+сч[её]т/i.test(productName));
        const raw = product.depositTerm ?? product.loanTerm;
        const depositTerm =
          (same ? row.term : null) ??
          bounds(
            raw?.unitCode ?? raw?.unitText ?? "",
            raw?.minValue ?? raw?.value,
            raw?.maxValue ?? raw?.value ?? null,
          ) ??
          titleTerm(productName);
        const terms =
          kind === "deposit"
            ? ((savings ? null : depositTerm) ?? {
                termMonths: null,
                termMonthsMax: null,
                termDays: null,
                termDaysMax: null,
              })
            : termBounds;
        const minAmount =
          getMinAmount(product.amount) ?? (same && row.amount > 0 ? row.amount : null);
        const maxAmount =
          getMaxAmount(product.amount) ??
          (same && row.ceiling != null && row.ceiling > 0 ? row.ceiling : null);

        results.push({
          bankName,
          productName,
          kind: savings ? "savings" : kind,
          calendarTiers:
            same &&
            !savings &&
            kind === "deposit" &&
            row.amount === minAmount &&
            (row.ceiling ?? null) === maxAmount
              ? row.calendarTiers
              : undefined,
          conditions: {
            ...(pageUrl.includes("/autocredits/")
              ? {
                  purpose: "Автокредит",
                  carState: /подержан|с пробегом/i.test(productName)
                    ? "С пробегом"
                    : /новые авто/i.test(productName)
                      ? "Новый"
                      : undefined,
                }
              : {}),
            ...(kind === "loan" && /обучен|образован/i.test(productName)
              ? { purpose: "Образование" }
              : {}),
            ...(same ? row.conditions : {}),
            sourceList: pageUrl,
            structured: true,
            topUp: same ? row.topUp : undefined,
            withdraw: same ? row.withdraw : undefined,
            aprOnly: (kind === "loan" || kind === "mortgage") && !product.interestRate && !tariff,
            ...((kind === "loan" || kind === "mortgage") &&
            product.annualPercentageRate?.minValue != null
              ? { aprMin: toNumber(product.annualPercentageRate.minValue) ?? undefined }
              : {}),
            ...tariff?.conditions,
            ...((kind === "mortgage" || kind === "loan") &&
            product.annualPercentageRate?.maxValue != null
              ? { apr: toNumber(product.annualPercentageRate.maxValue) ?? undefined }
              : {}),
            variable:
              kind === "deposit" &&
              (!!(same && row.conditions.variable) ||
                /лестничн|плавающ|переменн|по периодам/i.test(product.description ?? "")),
          },
          rate,
          rateMin,
          rateMax,
          sourceUrl,
          ...terms,
          minAmount,
          maxAmount,
          features: `${rateDescription}. ${typeof product.description === "string" ? cleanHtml(product.description).slice(0, 480) : ""} Источник: ${sourceUrl}`,
        });
      }
    }
  }

  const unique = new Map<string, ScrapedProduct>();

  for (const product of results) {
    const key = getProductDedupKey(product);

    if (!unique.has(key)) {
      unique.set(key, product);
    }
  }

  return [...unique.values()];
}
async function ingestBankiProducts(sql: Sql, category: string): Promise<SourceResult> {
  const id = "banki-products-" + category;
  let stats = { added: 0, changed: 0, skipped: 0 };
  const pages: { url: string; kind: ScrapedProduct["kind"] }[] = [
    {
      url:
        "https://www.banki.ru/products/deposits/" +
        (category === "savings" ? "catalogue/nakopitelnyie_scheta/" : ""),
      kind: "deposit",
    },
    { url: "https://www.banki.ru/products/credits/", kind: "loan" },
    { url: "https://www.banki.ru/products/hypothec/", kind: "mortgage" },
  ];
  const errors: string[] = [];
  let rows = 0,
    candidates = 0;
  for (const { kind, url } of pages) {
    if (kind !== (category === "savings" ? "deposit" : category)) continue;
    await sql.query(
      "insert into data_sources(id,name,kind,url) values($1,$2,'scrape',$3) on conflict(id) do update set url=excluded.url",
      [id, "Банки.ру · " + category, url],
    );
    try {
      const batch = await listings(
        category as ScrapedProduct["kind"],
        async (link) => {
          await new Promise((r) => setTimeout(r, 950));
          return fetchText(link, 12000);
        },
        extractStructuredProducts,
      );
      const products = batch.products;
      candidates = products.length;
      for (const p of products
        .filter(
          (p) =>
            p.kind === "deposit" &&
            !p.calendarTiers?.length &&
            !p.termDays &&
            !p.termMonths &&
            p.rateMin === p.rateMax,
        )
        .slice(0, 15)) {
        try {
          await new Promise((r) => setTimeout(r, 950));
          const term = detailTerm(
            await fetchText(p.sourceUrl, 6000),
            p.sourceUrl,
            p.productName,
            p.rate,
          );
          if (term) Object.assign(p, term);
        } catch (e) {
          if (!String(e).includes("404")) break;
        }
      }
      stats = await replaceCategory(sql, category as ScrapedProduct["kind"], products);
      rows = products.length;
      errors.push(
        ...batch.failures.filter((s) => !s.endsWith("нет строк") || !s.includes("/bank/")),
      );
    } catch (err) {
      errors.push(kind + ": " + (err instanceof Error ? err.message : String(err)));
    }
  }
  const error = errors.length ? errors.join("; ").slice(0, 1000) : undefined;
  await markSource(sql, id, error ? (rows ? "partial" : "fail") : "ok", rows, error, candidates);
  return { id, ok: !error, rows, error, ...stats };
}

async function ingestOnline(sql: Sql): Promise<SourceResult> {
  const id = "gpb-online";
  try {
    const offers = onlineRows(await fetchText(onlineUrl, 10000));
    if (!offers.length) throw Error("Нет проверяемых курсов интернет-банка за последние сутки");
    await sql.transaction(async (tx) => {
      for (const { bank, code, buy, sell, feePct, receivedAt, source, ...details } of offers) {
        const params = [bank, code, buy, sell, feePct, source, receivedAt, JSON.stringify(details)];
        await tx.query(
          `insert into bank_exchange(bank,code,buy,sell,fee_pct,source_id,received_at,details)
 values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)
 on conflict(source_id,bank,code) do update set buy=excluded.buy,sell=excluded.sell,fee_pct=excluded.fee_pct,received_at=excluded.received_at,details=excluded.details
 where (excluded.details->>'quotedAt')::timestamptz >= (bank_exchange.details->>'quotedAt')::timestamptz`,
          params,
        );
        await tx.query(
          "insert into exchange_observations select * from bank_exchange where source_id=$1 and code=$2 and received_at=$3 on conflict do nothing",
          [source, code, receivedAt],
        );
      }
    });
    await markSource(sql, id, "ok", offers.length);
    return { id, ok: true, rows: offers.length };
  } catch (e) {
    const error = e instanceof Error ? e.message : "Ошибка обновления интернет-банка";
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}
async function ingestCurrency(sql: Sql, id: "moex-fx" | "banki-currency"): Promise<SourceResult> {
  try {
    const rates = new Map<string, number>();
    if (id === "moex-fx") {
      const json = await fetchJson<{ marketdata?: IssBlock }>(
        "https://iss.moex.com/iss/engines/currency/markets/selt/boards/CETS/securities/CNYRUB_TOM.json?iss.meta=off&iss.only=marketdata",
      );
      const row = issRows(json.marketdata).find(
        (r) => r.SECID === "CNYRUB_TOM" && r.BOARDID === "CETS",
      );
      if (row && num(row.LAST) > 0) rates.set("CNYRUB_TOM", num(row.LAST));
    } else {
      let total = 0;
      const missing: string[] = [];
      for (const code of ["USD", "EUR", "CNY"]) {
        try {
          const offers = cashRows(await fetchText(cashUrl(code), 10000), code);
          if (!offers.length) throw Error("Нет подтверждённых офисов");
          await sql.transaction(async (tx) => {
            const [{ n }] = await tx.query<{ n: number }>(
              "select count(*)::int n from bank_exchange where code=$1 and source_id like 'banki-currency%'",
              [code],
            );
            if (offers.length < n * 0.5) throw Error("Неполная выдача");
            await tx.query(
              "delete from bank_exchange where code=$1 and source_id like 'banki-currency%'",
              [code],
            );
            for (const { bank, buy, sell, feePct, source, receivedAt, ...details } of offers)
              await tx.query(
                "insert into bank_exchange(bank,code,buy,sell,fee_pct,source_id,received_at,details) values ($1,$2,$3,$4,$5,$6,$7,$8::jsonb)",
                [bank, code, buy, sell, feePct, source, receivedAt, JSON.stringify(details)],
              );
            await tx.query(
              "insert into exchange_observations select * from bank_exchange where code=$1 and source_id like 'banki-currency:%' on conflict do nothing",
              [code],
            );
          });
          total += offers.length;
        } catch (e) {
          missing.push(code + " " + String(e));
        }
      }
      const error = missing.join("; ") || undefined;
      await markSource(sql, id, total ? (error ? "partial" : "ok") : "fail", total, error);
      return { id, ok: !!total, rows: total, error };
    }
    if (!rates.size) throw Error("Нет подтверждённых котировок");
    for (const [symbol, price] of rates)
      await upsertQuote(sql, { symbol, price, asOf: todayISO(), sourceId: id });
    await markSource(sql, id, "ok", rates.size);
    return { id, ok: true, rows: rates.size };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await markSource(sql, id, "fail", 0, error);
    return { id, ok: false, rows: 0, error };
  }
}

async function seedFallback(sql: Sql): Promise<number> {
  // Do not manufacture prices or headlines. An empty live source should remain empty
  // and be reported as unavailable rather than presented as real market data.
  await upsertInstruments(sql);
  await sql`delete from news_items where source_id = 'fallback'`;
  return 0;
}

async function rebuildAnalytics(sql: Sql): Promise<void> {
  await sql`delete from analytics_events`;
  const quoteRows = await sql<{
    symbol: string;
    name: string;
    class: "fx" | "equity" | "crypto" | "index" | "rate";
    currency: string;
    source_id: string;
    as_of: string;
    price: string | number;
    prev_price: string | number | null;
    change_pct: string | number | null;
    open: string | number | null;
    high: string | number | null;
    low: string | number | null;
    volume: string | number | null;
  }>`
    select distinct on (q.symbol)
      q.symbol, i.name, i.class, i.currency, q.source_id, q.as_of::text as as_of,
      q.price, q.prev_price, q.change_pct, q.open, q.high, q.low, q.volume
    from quotes q
    join instruments i on i.symbol = q.symbol and i.source_id = q.source_id
    order by q.symbol, q.as_of desc, q.ts desc
  `;
  const quotes = quoteRows.map((r) => ({
    symbol: r.symbol,
    name: r.name,
    class: r.class,
    currency: r.currency,
    sourceId: r.source_id,
    asOf: r.as_of,
    price: num(r.price),
    prevPrice: r.prev_price === null ? null : num(r.prev_price),
    changePct: r.change_pct === null ? null : num(r.change_pct),
    open: r.open === null ? null : num(r.open),
    high: r.high === null ? null : num(r.high),
    low: r.low === null ? null : num(r.low),
    volume: r.volume === null ? null : num(r.volume),
  }));
  const histRows = await sql<{ symbol: string; as_of: string; price: string | number }>`
    select symbol, as_of::text as as_of, price from quotes q where exists (select 1 from instruments i where i.symbol=q.symbol and i.source_id=q.source_id) order by symbol, as_of
  `;
  const history: Record<string, { asOf: string; price: number }[]> = {};
  for (const r of histRows) {
    (history[r.symbol] ??= []).push({ asOf: r.as_of, price: num(r.price) });
  }
  const events = detectAnomalies(quotes, history);
  for (const e of events) {
    await sql`
      insert into analytics_events (kind, symbol, title, detail, severity, score)
      values (${e.kind}, ${e.symbol}, ${e.title}, ${e.detail}, ${e.severity}, ${e.score})
    `;
  }
  const key = quotes.find((q) => q.symbol === "KEYRATE");
  const deposits = await sql<{ rate: string | number; bank_name: string; product_name: string }>`
    select rate, bank_name, product_name from bank_products where kind = 'deposit' and currency='RUB' and source_id='bank-reviewed' and fetched_at>=now()-interval '7 days' and conditions->>'review' is null and conditions->>'promoRule' is null and conditions->>'newMoney' is distinct from 'true' and conditions->>'newClient' is distinct from 'true' and conditions->>'variable'='false' and rate_min=rate_max order by rate desc limit 1
  `;
  if (key && deposits[0]) {
    const best = num(deposits[0].rate);
    await sql`
      insert into analytics_events (kind, symbol, title, detail, severity, score)
      values (
        ${"spread"},
        ${"KEYRATE"},
        ${`Лучший вклад ${best.toFixed(2)}% при ключевой ${key.price.toFixed(2)}%`},
        ${`${deposits[0].bank_name} — ${deposits[0].product_name}. Спред к ключевой ставке ${(best - key.price).toFixed(2)} п.п.`},
        ${"info"},
        ${best - key.price}
      )
    `;
  }
}

export async function prepareSources() {
  const sql = await getSql();
  await upsertInstruments(sql);
  for (const [id, name, url] of [
    ["ria", "РИА Новости", "https://ria.ru/export/rss2/index.xml"],
    ["tass", "ТАСС", "https://tass.ru/rss/v2.xml"],
    ["kommersant", "Коммерсантъ", "https://www.kommersant.ru/RSS/section-economics.xml"],
    ["minfin", "Минфин", "https://minfin.gov.ru/rss_news?mod=news&lim=50"],
    ["rosstat", "Росстат", "https://rosstat.gov.ru/rss/news"],
    ["finmarket", "Финмаркет", "https://www.finmarket.ru/rss/mainnews.asp"],
    ["sravni", "Сравни", "https://www.sravni.ru/novost/rss/"],
    ["cbr-news", "Банк России · новости", "https://www.cbr.ru/rss/eventrss"],
  ])
    await sql`insert into data_sources(id,name,url,kind)values(${"rss-" + id},${name},${url},'rss') on conflict(id) do update set url=excluded.url where data_sources.url in ('https://minfin.gov.ru/ru/rss/','https://ria.ru/export/rss2/economy/index.xml')`;
}
export async function executeJob(category: string, retry?: string[]): Promise<SourceResult[]> {
  const sql = await getSql();
  if (category === "news") {
    const find = await bankMatcher(sql);
    const feeds = await sql<{
      id: string;
      url: string;
    }>`select id,url from data_sources where id like 'rss-%' and id not in(select source_id from fp_source_control where paused)`;
    const results = await Promise.all(
      feeds
        .filter((f) => !retry?.length || retry.includes(f.id))
        .map((f) => ingestRss(sql, f.id, f.url, !f.id.startsWith("rss-cbr"), find)),
    );
    const { classifyNewsBatch } = await import("./classification.server");
    for (let i = 0; i < 20; i++) if ((await classifyNewsBatch(200)).processed < 200) break;
    const { indexNews } = await import("./news-index.server");
    await indexNews(sql);
    return results;
  }
  if (category === "cash") return [await ingestCurrency(sql, "banki-currency")];
  if (category === "rate") return [await ingestKeyRate(sql)];
  if (category === "fx") return Promise.all([ingestCbrDaily(sql), ingestCbrHistory(sql)]);
  if (category === "market") {
    const result = await Promise.all([
      ingestMoexIndex(sql),
      ingestMoexShares(sql),
      ingestCrypto(sql),
      ingestCurrency(sql, "moex-fx"),
    ]);
    await rebuildAnalytics(sql);
    return result;
  }
  if (!["deposit", "loan", "mortgage", "savings"].includes(category))
    throw Error("Unknown category");
  const source = await ingestBankiProducts(sql, category);
  if (category === "loan" || category === "mortgage") {
    const id = "atb-" + category;
    try {
      await syncAtb(sql, category, fetchText);
      return [source, { id, ok: true, rows: 1 }];
    } catch (e) {
      return [source, { id, ok: false, rows: 0, error: e instanceof Error ? e.message : "АТБ" }];
    }
  }
  return [source];
}
