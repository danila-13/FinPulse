-- FinPulse public market warehouse (unowned shared data).
create table if not exists data_sources (
  id text primary key,
  name text not null,
  kind text not null,
  url text not null,
  last_fetched_at timestamptz,
  last_status text,
  last_error text,
  rows_written integer not null default 0
);

create table if not exists instruments (
  symbol text primary key,
  name text not null,
  class text not null,
  currency text not null default 'RUB',
  source_id text not null
);

create table if not exists quotes (
  id serial primary key,
  symbol text not null references instruments(symbol),
  as_of date not null,
  ts timestamptz not null default now(),
  price numeric not null,
  prev_price numeric,
  change_pct numeric,
  open numeric,
  high numeric,
  low numeric,
  volume numeric,
  source_id text not null,
  unique (symbol, as_of, source_id)
);

create index if not exists quotes_symbol_as_of_idx on quotes (symbol, as_of desc);

create table if not exists news_items (
  id serial primary key,
  source_id text not null,
  external_id text not null,
  title text not null,
  summary text,
  url text,
  published_at timestamptz,
  sentiment text not null default 'neu',
  unique (source_id, external_id)
);

create index if not exists news_published_idx on news_items (published_at desc);

create table if not exists bank_products (
  id serial primary key,
  bank_name text not null,
  product_name text not null,
  kind text not null,
  rate numeric not null,
  key_rate numeric,
  spread numeric,
  term_months integer,
  min_amount numeric,
  currency text not null default 'RUB',
  features text,
  source_id text not null,
  fetched_at timestamptz not null default now()
);

create table if not exists analytics_events (
  id serial primary key,
  kind text not null,
  symbol text,
  title text not null,
  detail text,
  severity text not null default 'info',
  score numeric,
  ts timestamptz not null default now()
);

create table if not exists ingest_runs (
  id serial primary key,
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  sources_ok integer not null default 0,
  sources_fail integer not null default 0,
  rows_upserted integer not null default 0,
  notes text
);

insert into data_sources (id, name, kind, url) values
  ('cbr-daily', 'ЦБ РФ — официальные курсы', 'api', 'https://www.cbr-xml-daily.ru/daily_json.js'),
  ('cbr-dynamic', 'ЦБ РФ — динамика курсов XML', 'api', 'https://www.cbr.ru/scripts/XML_dynamic.asp'),
  ('cbr-keyrate', 'ЦБ РФ — ключевая ставка', 'scrape', 'https://www.cbr.ru/hd_base/KeyRate/'),
  ('moex-index', 'Мосбиржа — индексы', 'api', 'https://iss.moex.com/iss/engines/stock/markets/index/securities.json'),
  ('moex-shares', 'Мосбиржа — акции TQBR', 'api', 'https://iss.moex.com/iss/engines/stock/markets/shares/boards/TQBR/securities.json'),
  ('coingecko', 'CoinGecko — криптовалюты', 'api', 'https://api.coingecko.com/api/v3/simple/price'),
  ('rss-interfax', 'Интерфакс — RSS', 'rss', 'https://www.interfax.ru/rss'),
  ('rss-rbc', 'РБК — RSS', 'rss', 'https://rssexport.rbc.ru/rbcnews/news/30/full.rss'),
  ('rss-cbr', 'ЦБ РФ — пресс-релизы RSS', 'rss', 'https://www.cbr.ru/rss/RssPress/'),
  ('banks-norm', 'Банковские предложения (нормализация к ключевой ставке)', 'api', 'https://www.cbr.ru/hd_base/KeyRate/')
on conflict (id) do nothing;
