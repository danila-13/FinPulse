create table fp_jobs(
 category text primary key, cadence text not null, requested_at timestamptz,
 slot timestamptz, last_success timestamptz, attempts int not null default 0,
 retry_at timestamptz, status text not null default 'pending');
insert into fp_jobs(category,cadence) values
 ('deposit','weekly'),('savings','weekly'),('loan','weekly'),('mortgage','weekly'),
 ('cash','quarter'),('news','quarter'),('fx','daily'),('market','daily'),
 ('rate','monthly'),('reports','monthly'),('directory','monthly'),('backup','daily');
create table fp_job_runs(id bigserial primary key, category text references fp_jobs,
 started_at timestamptz default now(), finished_at timestamptz, status text, results jsonb);
alter table news_items add column analysis jsonb, add column duplicate_of integer references news_items(id);
create table fp_news_banks(news_id integer references news_items on delete cascade, bank_key text references fp_banks,sentiment text,primary key(news_id,bank_key));
create index news_bank_lookup on fp_news_banks(bank_key,news_id);
create table fp_premium(reg_number text primary key references fp_banks(reg_number), checked_on date not null, source text not null, evidence jsonb not null);
