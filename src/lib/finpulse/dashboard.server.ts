import { confirmed, prioritizeOfficial, distinctOffers } from "./evidence";
import { sites } from "./official-sites";
import { evaluate, score11, productVersion } from "./advisor";
import { premiumScore, cbrScope, scoreVersion, validReport, profile, type Report } from "./score";

import { getSql } from "@/lib/db";
import { num } from "@/lib/utils";
import { pulseFromQuotes } from "./analytics";

import { isFinancialNews } from "./sentiment";

import type {
  AnalyticsEvent,
  BankProduct,
  Dashboard,
  HistoryPoint,
  NewsItem,
  Quote,
  SourceStatus,
} from "./types";

function asQuote(r: {
  symbol: string;
  name: string;
  class: Quote["class"];
  currency: string;
  source_id: string;
  received_at: string;
  as_of: string;
  price: string | number;
  prev_price: string | number | null;
  change_pct: string | number | null;
  open: string | number | null;
  high: string | number | null;
  low: string | number | null;
  volume: string | number | null;
}): Quote {
  return {
    symbol: r.symbol,
    name: r.name,
    class: r.class,
    currency: r.currency,
    sourceId: r.source_id,
    receivedAt: new Date(r.received_at).toISOString(),
    pair: ["fx", "bank_buy", "bank_sell", "exchange", "crypto"].includes(r.class)
      ? r.symbol.slice(0, 3) + "/" + r.currency
      : undefined,
    asOf: r.as_of,
    price: num(r.price),
    prevPrice: r.prev_price === null ? null : num(r.prev_price),
    changePct: r.change_pct === null ? null : num(r.change_pct),
    open: r.open === null ? null : num(r.open),
    high: r.high === null ? null : num(r.high),
    low: r.low === null ? null : num(r.low),
    volume: r.volume === null ? null : num(r.volume),
  };
}

export async function loadDashboard(recordHistory = false, auditAll = false): Promise<Dashboard> {
  const sql = await getSql();
  const quoteRows = await sql<{
    symbol: string;
    name: string;
    class: Quote["class"];
    currency: string;
    source_id: string;
    received_at: string;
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
      q.symbol, i.name, i.class, i.currency, q.source_id, q.ts as received_at, q.as_of::text as as_of,
      q.price, q.prev_price, q.change_pct, q.open, q.high, q.low, q.volume
    from quotes q
    join instruments i on i.symbol = q.symbol and i.source_id = q.source_id
    order by q.symbol, q.as_of desc, q.ts desc
  `;
  const quotes = quoteRows.map(asQuote);
  const fxOrder = ["USD", "EUR", "CNY", "GBP"];
  const fx = quotes
    .filter((q) => q.class === "fx")
    .sort((a, b) => {
      const ia = fxOrder.indexOf(a.symbol);
      const ib = fxOrder.indexOf(b.symbol);
      if (ia === -1 && ib === -1) return a.symbol.localeCompare(b.symbol);
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  const market = quotes
    .filter((q) => q.class === "equity" || q.class === "index")
    .sort((a, b) => (b.changePct ?? 0) - (a.changePct ?? 0));
  const crypto = quotes.filter((q) => q.class === "crypto");
  const keyRate = quotes.find((q) => q.symbol === "KEYRATE") ?? null;

  const newsRows = await sql<{
    id: number;
    source_id: string;
    title: string;
    summary: string | null;
    url: string | null;
    published_at: string | null;
    banks: string[];
    tone: NewsItem["bankTone"];
    topics: string[] | null;
    sentiment: NewsItem["sentiment"];
  }>`
    select id, source_id, title, summary, url, published_at, sentiment,
    array(select bank_key from fp_news_banks b where b.news_id=n.id) banks,
    (select jsonb_object_agg(b.bank_key,b.sentiment) from fp_news_banks b where b.news_id=n.id) tone,analysis->'topics' topics from news_items n
    where duplicate_of is null and published_at between now()-interval '30 days' and now() and source_id<>'fallback'
    order by published_at desc,id desc
  `;
  const categoryRows = await sql<{
    news_id: number;
    category_id: string;
    category_title: string;
    confidence: string | number;
  }>`
    select
      l.news_id,
      c.id as category_id,
      c.title as category_title,
      l.confidence
    from news_classification_labels l
    join news_categories c on c.id = l.category_id
    where c.is_active = true
      and l.news_id in (
        select id
        from news_items
        where duplicate_of is null and published_at>=now()-interval '30 days'
      )
    order by l.news_id, l.confidence desc
  `;

  const categoriesByNews = new Map<number, { id: string; title: string; confidence: number }[]>();

  for (const row of categoryRows) {
    const categories = categoriesByNews.get(row.news_id) ?? [];
    categories.push({
      id: row.category_id,
      title: row.category_title,
      confidence: Number(row.confidence),
    });
    categoriesByNews.set(row.news_id, categories);
  }

  const news: NewsItem[] = newsRows
    .map((n) => ({
      id: n.id,
      sourceId: n.source_id,
      title: n.title,
      summary: n.summary,
      url: n.url,
      publishedAt: n.published_at,
      sentiment: n.sentiment,
      bankIds: n.banks,
      bankTone: n.tone ?? {},
      topics: n.topics ?? [],
      categories: categoriesByNews.get(n.id) ?? [],
    }))
    .filter(
      (n) =>
        n.sourceId.startsWith("rss-cbr") ||
        n.bankIds.length > 0 ||
        isFinancialNews(n.title, n.summary ?? ""),
    );

  const bankRows = await sql<{
    id: number;
    source_id: string;
    family: string;
    bank_key: string;
    product_key: string;
    source_url: string | null;
    updated: string;
    links: BankProduct["links"];
    observations: BankProduct["observations"];
    bank_name: string;
    product_name: string;
    kind: BankProduct["kind"];
    rate: string | number;
    rate_min: string | number | null;
    rate_max: string | number | null;
    key_rate: string | number | null;
    spread: string | number | null;
    term_months: number | null;
    term_months_max: number | null;
    term_days: number | null;
    term_days_max: number | null;
    min_amount: string | number | null;
    max_amount: string | number | null;
    currency: string;
    conditions: BankProduct["conditions"];
    features: string | null;
  }>`
    select
      id,
      b.source_id,coalesce(b.conditions->>'catalogFamily',(select family_key from tariff_groups t where b.kind='deposit' and t.source_url=b.source_url and t.bank_key=b.bank_key and t.product_name=b.product_name and t.currency=b.currency),product_key) family,bank_key,product_key,source_url,fetched_at::text as updated,
 (select to_jsonb(l) from product_links l where l.bank_key=b.bank_key and l.name=b.product_name and l.kind=b.kind and checked>now()-interval '30 days') links,
 (select coalesce(jsonb_agg(jsonb_build_object('day',d.day,'rate',d.rate) order by d.day),'[]') from
 (select distinct on ((observed at time zone 'Europe/Moscow')::date) (observed at time zone 'Europe/Moscow')::date as day,rate from product_observations where product_key=b.product_key order by 1 desc,observed desc limit 90) d) observations,
      bank_name,
      product_name,
      kind,
      rate,
      rate_min,
      rate_max,
      key_rate,
      spread,
      term_months,
      term_months_max,
      term_days,
      term_days_max,
      min_amount,
      max_amount,
      currency,
      features,conditions
    from bank_products b where (conditions->>'validUntil' is null or (conditions->>'validUntil')::date>=current_date)
    order by kind, rate desc
  `;

  const allProducts: BankProduct[] = bankRows.map((b) => ({
    id: b.id,
    bankName: b.bank_name,
    familyKey: b.family,
    bankKey: b.bank_key,
    productKey: b.product_key,
    sourceId: b.source_id,
    sourceUrl: b.source_url,
    updated: b.updated,
    links: b.links,
    observations: b.observations,
    productName: b.product_name,
    kind: b.kind,
    rate: num(b.rate),
    rateMin: b.rate_min === null ? null : num(b.rate_min),
    rateMax: b.rate_max === null ? null : num(b.rate_max),
    keyRate: b.key_rate === null ? null : num(b.key_rate),
    spread: b.spread === null ? null : num(b.spread),
    termMonths: b.term_months,
    termMonthsMax: b.term_months_max,
    termDays: b.term_days,
    termDaysMax: b.term_days_max,
    minAmount: b.min_amount === null ? null : num(b.min_amount),
    maxAmount: b.max_amount === null ? null : num(b.max_amount),
    currency: b.currency,
    features: b.features,
    conditions:
      b.links?.terms === "https://rencredit.ru/upload/docs/RenKopilka%2B.pdf" &&
      b.conditions?.sourceDate === "2026-12-16"
        ? { ...b.conditions, forecast: true, promoCap: 1500000 }
        : b.conditions,
  }));

  const reports = await sql<
    Report & { bank_key: string }
  >`select bank_key,period_end::text as period,scope,frequency,source,published::text,received::text,metrics,evidence,issues from bank_reports left join fp_report_checks using(bank_key,period_end,scope,frequency) order by period_end`;
  const [latestImport] = await sql<{
    updated: string | null;
  }>`select max(finished_at)::text updated from bank_report_imports where status='complete' and added+revised>0`;
  const directory = await sql<
    Dashboard["directory"][number]
  >`select b.bank_key id,coalesce(b.brand,b.name) name,b.reg_number reg,b.legal_name legal,b.registry_name short,b.license_status status,
 b.checked_on::text checked,b.ogrn,b.inn,b.site,b.systemic_on::text systemic,b.succession,
 array(select alias from bank_aliases a where a.reg_number=b.reg_number order by alias) aliases,
 g.million_rub::float8 gross,g.as_of::text "assetDate",g.source "assetSource",p.million_rub::float8 previous,p.as_of::text "priorDate",
 (select count(*)::int from bank_exchange_registry x where x.reg_number=b.reg_number and x.source_id not like 'gpb-online%') "fxCount"
 from fp_banks b
 left join bank_gross_assets g on g.reg_number=b.reg_number and g.as_of=(select max(as_of) from bank_gross_assets)
 left join lateral (select million_rub,as_of from bank_gross_assets a where a.reg_number=b.reg_number and a.as_of<g.as_of order by a.as_of desc limit 1) p on true
 where b.reg_number is not null or exists(select 1 from bank_products bp where bp.bank_key=b.bank_key) order by name`;
  for (const b of directory)
    if (!b.site && b.reg && sites[b.reg]) b.site = "https://" + sites[b.reg] + "/";
  const licensed = new Set(directory.filter((b) => b.status === "Действующая").map((b) => b.id));
  for (const p of allProducts) p.activeBank = licensed.has(p.bankKey);
  prioritizeOfficial(allProducts);
  const banks = auditAll ? allProducts : distinctOffers(allProducts);
  const reportingDate =
    reports
      .filter((r) => r.scope === cbrScope && validReport(r, Date.now()))
      .map((r) => r.period)
      .sort()
      .at(-1) ?? "";
  const profiles: Dashboard["profiles"] = {};
  const premium = new Map(
    (
      await sql<{
        bank_key: string;
        evidence: Parameters<typeof premiumScore>[0];
      }>`select bank_key,evidence from fp_premium join fp_banks using(reg_number) where fp_premium.checked_on between current_date-90 and current_date and source like 'https://%'`
    ).map((r) => [r.bank_key, premiumScore(r.evidence)]),
  );
  const bankHistoryRows = [];
  for (const { id } of directory) {
    const b = (profiles[id] = profile(
      reports.filter((r) => r.bank_key === id),
      reportingDate || undefined,
      premium.get(id),
    ));
    if (reportingDate && b.f.score != null)
      bankHistoryRows.push({
        id,
        f: b.f.score,
        total: b.bank,
        parts: { f: b.f.parts },
      });
  }
  if (recordHistory && process.env.FINPULSE_DEMO_READONLY !== "1" && bankHistoryRows.length)
    await sql`insert into bank_rating_history(bank_key,period_end,methodology,calculated_on,financial,bank_score,parts)
    select id,${reportingDate}::date,${scoreVersion},(now() at time zone 'Europe/Moscow')::date,f,total,parts
    from jsonb_to_recordset(${JSON.stringify(bankHistoryRows)}::jsonb) s(id text,f numeric,total numeric,parts jsonb)
    on conflict(bank_key,period_end,methodology,calculated_on) do update set financial=excluded.financial,bank_score=excluded.bank_score,parts=excluded.parts
    where (bank_rating_history.financial,bank_rating_history.parts) is distinct from (excluded.financial,excluded.parts)`;
  // File digests stay in PostgreSQL. Public profiles need only the source and observation metadata.
  for (const report of reports)
    for (const item of Object.values(report.evidence ?? {})) Reflect.deleteProperty(item, "sha256");
  const scores = [];
  for (const p of banks) {
    const b = profiles[p.bankKey];
    const value = evaluate(p).total;
    scores.push({
      product_key: p.productKey,
      bank_key: p.bankKey,
      financial: b?.f.score ?? null,
      benefit: value,
      fps: score11(b?.f.score ?? null, value),
    });
  }
  if (recordHistory && process.env.FINPULSE_DEMO_READONLY !== "1" && scores.length)
    await sql`insert into score_daily(product_key,bank_key,day,financial,benefit,fps,methodology)
 select distinct on(product_key) product_key,bank_key,(now() at time zone 'Europe/Moscow')::date,financial,benefit,fps,${productVersion}
 from jsonb_to_recordset(${JSON.stringify(scores)}::jsonb) as s(product_key text,bank_key text,financial numeric,benefit numeric,fps numeric)
 where benefit is not null or financial is not null order by product_key,benefit desc nulls last
 on conflict(product_key,day,methodology) do update set financial=excluded.financial,benefit=excluded.benefit,fps=excluded.fps
 where (score_daily.financial,score_daily.benefit,score_daily.fps) is distinct from (excluded.financial,excluded.benefit,excluded.fps)`;
  const scoreHistory = await sql<
    Dashboard["scoreHistory"][number]
  >`select product_key product,day::text as day,fps::float8,benefit::float8 from score_daily where methodology=${productVersion} and day>=current_date-90 order by day`;
  if (recordHistory && process.env.FINPULSE_DEMO_READONLY !== "1") {
    for (const kind of ["deposit", "savings", "loan", "mortgage"]) {
      const ps = banks.filter(
        (p) => p.kind === kind && p.currency === "RUB" && confirmed(p) && !p.conditions?.aprOnly,
      );
      if (!ps.length) continue;
      const rates = ps.map((p) => p.rateMin!).sort((a, b) => a - b);
      const mid =
        (rates[Math.floor((rates.length - 1) / 2)] + rates[Math.floor(rates.length / 2)]) / 2;
      await sql`insert into bank_rate_daily(day,kind,median_rate,offers)
    values((now() at time zone 'Europe/Moscow')::date,${kind},${mid},${rates.length})
    on conflict(day,kind) do update set median_rate=excluded.median_rate,offers=excluded.offers`;
    }
  }
  const dailyRates = await sql<
    Dashboard["dailyRates"][number]
  >`select day::text as day,kind,median_rate::float8 as median,offers from bank_rate_daily where day>=current_date-365 order by day`;
  const exchangeHistory = await sql<
    Dashboard["exchangeHistory"][number]
  >`select bank,source_id as source,code,received_at::text as at,md5(jsonb_build_array(fee_pct,details->'feeFixedRub',details->'restrictions',details->'restricted',details->'banknoteTerms'->'feeKind',details->'banknoteTerms'->'newFee',details->'min',details->'max',details->'limitCurrency')::text) tariff,buy::float8,sell::float8,details->>'seriesNote' as series,details->'banknoteTerms' as terms
    from exchange_observations where details->>'mode'='cash' and received_at>=now()-interval '365 days' order by received_at`;
  const exchange = await sql<
    Dashboard["exchange"][number]
  >`select details,bank,code,buy::float8,sell::float8,fee_pct::float8 as "feePct",source_id as source,received_at::text as "receivedAt" from bank_exchange where details->>'mode'='cash' order by bank`;
  const eventRows = await sql<{
    id: number;
    kind: string;
    symbol: string | null;
    title: string;
    detail: string | null;
    severity: AnalyticsEvent["severity"];
    score: string | number | null;
    ts: string;
  }>`
    select id, kind, symbol, title, detail, severity, score, ts
    from analytics_events
    order by ts desc
    limit 12
  `;
  const events: AnalyticsEvent[] = eventRows.map((e) => ({
    id: e.id,
    kind: e.kind,
    symbol: e.symbol,
    title: e.title,
    detail: e.detail,
    severity: e.severity,
    score: e.score === null ? null : num(e.score),
    ts: e.ts,
  }));

  const sourceRows = await sql<{
    id: string;
    name: string;
    kind: string;
    url: string;
    last_success_at: string | null;
    candidates: number | null;
    rejected: number | null;
    last_fetched_at: string | null;
    last_status: string | null;
    last_error: string | null;
    rows_written: number;
  }>`
    select id, name, kind, url, last_success_at, candidates,rejected,last_fetched_at, last_status, last_error, rows_written
    from data_sources
    order by id
  `;
  const sources: SourceStatus[] = sourceRows.map((s) => ({
    id: s.id,
    name: s.name,
    kind: s.kind,
    url: s.url,
    lastSuccess: s.last_success_at,
    candidates: s.candidates,
    rejected: s.rejected,
    lastFetchedAt: s.last_fetched_at,
    lastStatus: s.last_status,
    lastError: s.last_error,
    rowsWritten: s.rows_written,
  }));

  const run = await sql<{
    finished_at: string | null;
    sources_ok: number;
    sources_fail: number;
    rows_upserted: number;
    notes: string | null;
  }>`
    select finished_at, sources_ok, sources_fail, rows_upserted, notes
    from ingest_runs
    where finished_at is not null
    order by id desc
    limit 1
  `;

  const histRows = await sql<{ symbol: string; as_of: string; price: string | number }>`
    select symbol, as_of::text as as_of, price
    from quotes q
    where exists (select 1 from instruments i where i.symbol=q.symbol and i.source_id=q.source_id)
    order by symbol, as_of
  `;
  const history: Record<string, HistoryPoint[]> = {};
  for (const r of histRows) {
    (history[r.symbol] ??= []).push({ asOf: r.as_of, price: num(r.price) });
  }

  const statsRows = await sql<{ quotes: number; news: number; inst: number }>`
    select
      (select count(*)::int from quotes) as quotes,
      (select count(*)::int from news_items) as news,
      (select count(*)::int from instruments) as inst
  `;

  const pulseBase = pulseFromQuotes(quotes);
  return {
    generatedAt: new Date().toISOString(),
    ingest: {
      lastAt: run[0]?.finished_at ?? null,
      sourcesOk: run[0]?.sources_ok ?? 0,
      sourcesFail: run[0]?.sources_fail ?? 0,
      rowsUpserted: run[0]?.rows_upserted ?? 0,
      notes: run[0]?.notes ?? null,
    },
    sources,
    keyRate,
    pulse: {
      ...pulseBase,
      anomalyCount: events.filter((e) => e.kind === "anomaly" || e.kind === "move").length,
    },
    fx,
    bankFx: quotes.filter((q) => q.class === "bank_buy" || q.class === "bank_sell"),
    exchangeFx: quotes.filter((q) => q.class === "exchange"),
    market,
    crypto,
    news,
    banks,
    directory,
    reportingDate,
    reportUpdated: latestImport?.updated ?? null,
    profiles,
    scoreHistory,
    exchangeHistory,
    dailyRates,
    exchange: exchange.map((o) => ({ ...o, ...(o as any).details })),
    events,
    history,
    stats: {
      quotePoints: statsRows[0]?.quotes ?? 0,
      newsCount: statsRows[0]?.news ?? 0,
      instrumentCount: statsRows[0]?.inst ?? 0,
    },
  };
}
