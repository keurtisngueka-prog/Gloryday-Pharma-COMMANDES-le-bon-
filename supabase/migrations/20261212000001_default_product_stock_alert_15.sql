-- Keep a 15-unit safety alert for every product record without changing stock,
-- availability, orders, or stock movements.
BEGIN;

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS alert_threshold INTEGER NOT NULL DEFAULT 15;

ALTER TABLE public.products
  ALTER COLUMN alert_threshold SET DEFAULT 15;

UPDATE public.products AS product
SET alert_threshold = 15,
    app_data = jsonb_set(
      COALESCE(product.app_data, '{}'::jsonb),
      '{lowStockAlertThreshold}',
      '15'::jsonb,
      TRUE
    )
WHERE product.alert_threshold IS DISTINCT FROM 15
   OR product.app_data->>'lowStockAlertThreshold' IS DISTINCT FROM '15';

ALTER TABLE public.products
  ALTER COLUMN alert_threshold SET NOT NULL;

COMMIT;
