insert into data_sources (id, name, kind, url) values
  ('rss-vedomosti', 'Ведомости — RSS', 'rss', 'https://www.vedomosti.ru/rss/news')
on conflict (id) do nothing;

update data_sources
  set url = 'https://www.cbr.ru/rss/RssPress'
  where id = 'rss-cbr';
