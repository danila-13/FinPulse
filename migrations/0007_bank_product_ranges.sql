ALTER TABLE bank_products
  ADD COLUMN IF NOT EXISTS rate_min numeric,
  ADD COLUMN IF NOT EXISTS rate_max numeric,
  ADD COLUMN IF NOT EXISTS max_amount numeric;

ALTER TABLE bank_products
  ADD CONSTRAINT bank_products_rate_range_valid
  CHECK (
    (rate_min IS NULL OR rate_min >= 0)
    AND (rate_max IS NULL OR rate_max >= 0)
    AND (rate_min IS NULL OR rate_max IS NULL OR rate_max >= rate_min)
  );

ALTER TABLE bank_products
  ADD CONSTRAINT bank_products_amount_range_valid
  CHECK (
    max_amount IS NULL
    OR (
      max_amount >= 0
      AND (min_amount IS NULL OR max_amount >= min_amount)
    )
  );
