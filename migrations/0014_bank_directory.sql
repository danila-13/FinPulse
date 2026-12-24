alter table fp_banks
 add column registry_name text,
 add column brand text,
 add column inn text unique check(inn ~ '^[0-9]{10}$'),
 add column site text,
 add column license_status text,
 add column checked_on date,
 add column systemic_on date,
 add column succession jsonb;
create index fp_banks_legal on fp_banks(lower(legal_name));
create index fp_banks_registry on fp_banks(lower(registry_name));
create table bank_aliases(
 reg_number text references fp_banks(reg_number),
 alias text not null,
 normalized text not null,
 primary key(reg_number,alias)
);
create index bank_alias_lookup on bank_aliases(lower(alias));
create index bank_alias_normal on bank_aliases(normalized text_pattern_ops);
create table bank_gross_assets(
 reg_number text references fp_banks(reg_number),
 as_of date not null,
 million_rub bigint not null check(million_rub>0),
 source text not null,
 primary key(reg_number,as_of)
);
create index bank_gross_order on bank_gross_assets(as_of,million_rub desc);
create table bank_exchange_identity(
 source_key text primary key,
 reg_number text not null references fp_banks(reg_number),
 expected_name text not null
);
create view bank_exchange_registry as
 select x.*,i.reg_number from bank_exchange x left join bank_exchange_identity i
 on i.source_key=case when x.source_id like 'banki-currency:%' then split_part(x.source_id,':',2) else x.source_id end and i.expected_name=x.bank;
