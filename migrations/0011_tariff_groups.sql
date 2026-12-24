-- Explicit crosswalk. Unmapped variants retain their existing product key.
create table tariff_groups (
 source_url text primary key, bank_key text not null references fp_banks,
 currency text not null, product_name text not null, family_key text not null
);
create index tariff_family on tariff_groups(family_key);
insert into tariff_groups
select distinct b.source_url, b.bank_key,b.currency,b.product_name,
 md5(b.bank_key||':deposit:RUB:'||ids[1])
from bank_products b join (values
 (array['24214','26966']), (array['24585','25856','25816','25817','25029']),
 (array['26147','26149','26148']), (array['26029','26032','26031','26030','26033']),
 (array['25050','25616']), (array['25236','25953','26574']),
 (array['25510','26404','25928','26145'])) as families(ids)
 on substring(b.source_url from '^https://www[.]banki[.]ru/products/deposits/deposit/([0-9]+)/$')=any(ids)
where b.kind='deposit' and b.currency='RUB';
alter table score_daily add column methodology text not null default '2-preview';
alter table score_daily alter column methodology set default '2.0';
alter table score_daily drop constraint score_daily_pkey;
alter table score_daily add primary key(product_key,day,methodology);
alter table bank_products add column published_at timestamptz;
