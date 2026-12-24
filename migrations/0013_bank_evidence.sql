alter table fp_banks add column reg_number text unique,
 add column ogrn text unique, add column legal_name text;
alter table bank_reports add column evidence jsonb not null default '{}';
create table bank_rating_history (
 bank_key text not null references fp_banks, period_end date not null,
 methodology text not null, calculated_on date not null,
 financial numeric check(financial between 0 and 100),
 loyalty numeric check(loyalty between 0 and 100),
 bank_score numeric check(bank_score between 0 and 100),
 parts jsonb not null,
 primary key(bank_key,period_end,methodology,calculated_on)
);
create index bank_feedback_recency on bank_feedback(bank_key,published desc);
