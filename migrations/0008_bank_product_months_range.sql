ALTER TABLE bank_products
  ADD COLUMN IF NOT EXISTS term_months_max integer;

ALTER TABLE bank_products
  ADD CONSTRAINT bank_products_term_months_positive
  CHECK (term_months IS NULL OR term_months > 0);

ALTER TABLE bank_products
  ADD CONSTRAINT bank_products_term_months_max_valid
  CHECK (
    term_months_max IS NULL
    OR (
      term_months_max > 0
      AND (term_months IS NULL OR term_months_max >= term_months)
    )
  );
