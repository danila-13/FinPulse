alter table bank_products add column conditions jsonb not null default '{}';

create table bank_rate_daily (
  day date not null, kind text not null, median_rate numeric not null,
  offers integer not null, primary key (day,kind)
);
create view current_bank_medians as
select (max(fetched_at) at time zone 'Europe/Moscow')::date as day, kind,
 percentile_cont(0.5) within group (order by rate_min)::numeric as median_rate,
 count(*)::integer as offers
from bank_products where currency='RUB' and rate_min is not null and source_id='banki-products'
group by kind;
insert into bank_rate_daily select * from current_bank_medians;

create table bank_exchange (
 bank text not null, code text not null, buy numeric not null check(buy>0),
 sell numeric not null check(sell>=buy), fee_pct numeric check(fee_pct between 0 and 100),
 source_id text not null, received_at timestamptz not null default now(),
 primary key (source_id,bank,code)
);
