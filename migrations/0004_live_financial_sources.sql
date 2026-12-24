-- Stop exposing generated rate templates as if they were observed bank offers.
delete from bank_products where source_id = 'banks-norm';

insert into data_sources (id, name, kind, url) values
  ('banki-products', 'Банки.ру — вклады, кредиты и ипотека', 'scrape', 'https://www.banki.ru/products/'),
  ('banki-currency', 'Банки.ру — курсы валют', 'scrape', 'https://www.banki.ru/products/currency/'),
  ('profinance-market', 'ProFinance — рыночные котировки', 'scrape', 'https://www.profinance.ru/?t')
on conflict (id) do update set name = excluded.name, kind = excluded.kind, url = excluded.url;

update data_sources
set name = 'Банки.ру — RSS новостей', url = 'https://www.banki.ru/news.rss'
where id = 'rss-banki';
update data_sources
set name = 'ProFinance — RSS новостей', url = 'https://www.profinance.ru/rss/'
where id = 'rss-profinance';

update data_sources set name = 'ЦБ РФ — официальные курсы', url = 'https://www.cbr.ru/scripts/XML_daily.asp' where id = 'cbr-daily';

delete from news_items where source_id = 'fallback';
delete from quotes where source_id = 'fallback';
