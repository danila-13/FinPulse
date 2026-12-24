-- Identity independent of transient row IDs in the refreshed catalogue.
create function fp_bank_key(n text) returns text immutable language sql as $$
 select md5(regexp_replace(lower(replace(n,'ё','е')), '[^a-z0-9а-я]+','','g'))
$$;
create table fp_banks(bank_key text primary key, name text not null);
insert into fp_banks select fp_bank_key(bank_name),min(bank_name) from bank_products group by 1;
alter table bank_products add column bank_key text references fp_banks,
 add column product_key text, add column source_url text;
update bank_products set bank_key=fp_bank_key(bank_name),source_url=substring(features from 'https://www\.banki\.ru/[^ ]+$');
create function fp_product_key(b text,k text,n text,u text) returns text immutable language sql as $$
 select md5(fp_bank_key(b)||':'||k||':'||lower(trim(n))||':'||coalesce(u,''))
$$;
update bank_products set product_key=fp_product_key(bank_name,kind,product_name,source_url);
alter table bank_products alter column bank_key set not null, alter column product_key set not null;
create table bank_reports(
 bank_key text references fp_banks, period_end date, scope text, frequency text check(frequency in ('annual','quarter')),
 metrics jsonb not null, source text not null, published date, received timestamptz not null default now(),
 primary key(bank_key,period_end,scope,frequency));
create table bank_feedback(
 bank_key text references fp_banks, external_key text, stars int check(stars between 1 and 5) not null,
 published timestamptz not null, received timestamptz default now(), source text not null,
 resolved boolean, response_hours numeric check(response_hours>=0), duplicate boolean default false,
 primary key(bank_key,source,external_key));
create table product_links(
 bank_key text references fp_banks, kind text, name text, official text not null,
 application text, terms text, source text not null, checked timestamptz not null, branch_only boolean,
 primary key(bank_key,kind,name));
create table product_observations(
 product_key text,bank_key text references fp_banks,kind text,observed timestamptz,
 rate numeric, terms jsonb,source text,primary key(product_key,observed,terms));
create function fp_snapshot(category text) returns void language sql as $$
 insert into product_observations
 select product_key,bank_key,kind,fetched_at,rate,jsonb_build_array(term_days,term_days_max,term_months,term_months_max,min_amount,max_amount,rate_min,rate_max,conditions),source_url
 from bank_products where category is null or kind=category on conflict do nothing
$$;
select fp_snapshot(null);
create table score_daily(
 product_key text,day date,bank_key text references fp_banks, financial numeric,loyalty numeric,benefit numeric,fps numeric,
 primary key(product_key,day));
alter table bank_exchange add column details jsonb not null default '{}';
create table exchange_observations (like bank_exchange including defaults,
 primary key(source_id,bank,code,received_at));
insert into exchange_observations select * from bank_exchange;
