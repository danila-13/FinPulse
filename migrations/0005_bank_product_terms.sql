alter table bank_products
  add column if not exists term_days integer;

alter table bank_products
  add column if not exists term_days_max integer;

alter table bank_products
  add constraint bank_products_term_days_positive
  check (term_days is null or term_days > 0);

alter table bank_products
  add constraint bank_products_term_days_max_valid
  check (
    term_days_max is null
    or (
      term_days_max > 0
      and (term_days is null or term_days_max >= term_days)
    )
  );
