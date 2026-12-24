-- FinPulse: news classification schema.

create table if not exists news_categories (
  id text primary key,
  title text not null,
  description text not null default '',
  is_active boolean not null default true
);

insert into news_categories (id, title, description) values
  ('banks', 'Банки', 'Банки, банковские организации и банковский сектор.'),
  ('central-bank', 'ЦБ и денежно-кредитная политика', 'Банк России, ключевая ставка и денежно-кредитная политика.'),
  ('markets', 'Финансовые рынки', 'Биржи, котировки, акции, облигации и рыночные индексы.'),
  ('macroeconomics', 'Экономика и макроэкономика', 'Инфляция, ВВП, бюджет, занятость и экономическая статистика.'),
  ('credit', 'Кредиты и ипотека', 'Кредитование, ипотека, займы и долговая нагрузка.'),
  ('savings', 'Вклады и сбережения', 'Банковские вклады, накопительные счета и сбережения.'),
  ('investments', 'Инвестиции', 'Инвестиционные продукты, фонды, дивиденды и инвестиционная деятельность.'),
  ('fintech', 'Финансовые технологии', 'Финтех, платежи, цифровые финансовые сервисы и технологии.'),
  ('international-finance', 'Международные финансы', 'Валюты, международные финансовые отношения и внешние рынки.')
on conflict (id) do update set
  title = excluded.title,
  description = excluded.description;

create table if not exists news_classifications (
  news_id integer primary key references news_items(id) on delete cascade,
  text_hash text not null,
  classifier_version text not null,
  status text not null default 'pending'
    check (status in ('pending', 'processing', 'completed', 'failed')),
  attempts integer not null default 0 check (attempts >= 0),
  error text,
  locked_at timestamptz,
  processed_at timestamptz,
  updated_at timestamptz not null default now()
);

create index if not exists news_classifications_status_idx
  on news_classifications (status, updated_at);

create index if not exists news_classifications_version_idx
  on news_classifications (classifier_version, text_hash);

create table if not exists news_classification_labels (
  news_id integer not null
    references news_classifications(news_id) on delete cascade,
  category_id text not null
    references news_categories(id) on delete cascade,
  confidence numeric(5,4) not null
    check (confidence >= 0 and confidence <= 1),
  primary key (news_id, category_id)
);

create index if not exists news_classification_labels_category_idx
  on news_classification_labels (category_id, news_id);
