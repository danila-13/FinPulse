alter table data_sources
  add column last_success_at timestamptz,
  add column candidates integer check(candidates >= 0),
  add column rejected integer check(rejected >= 0);
update data_sources set last_success_at=last_fetched_at where last_status='ok';
update data_sources set last_status='ok',last_fetched_at=s.at,last_success_at=s.at,
 rows_written=s.n,candidates=s.n,rejected=0
from (select max(fetched_at) as at,count(*)::int n from bank_products where source_id='official-savings') s
where id='official-savings' and s.n>0;
