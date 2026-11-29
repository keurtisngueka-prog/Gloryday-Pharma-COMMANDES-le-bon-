BEGIN;

WITH unreferenced_products AS (
  SELECT
    id,
    ROW_NUMBER() OVER (ORDER BY created_at ASC NULLS LAST, id ASC) AS sequence_number
  FROM public.products
  WHERE NULLIF(BTRIM(app_data->>'reference'), '') IS NULL
)
UPDATE public.products AS product
SET app_data = COALESCE(product.app_data, '{}'::JSONB)
  || JSONB_BUILD_OBJECT(
    'reference',
    'GP ' || LPAD(unreferenced_products.sequence_number::TEXT, 3, '0')
  )
FROM unreferenced_products
WHERE product.id = unreferenced_products.id;

CREATE UNIQUE INDEX IF NOT EXISTS products_reference_normalized_unique
  ON public.products ((LOWER(BTRIM(app_data->>'reference'))))
  WHERE NULLIF(BTRIM(app_data->>'reference'), '') IS NOT NULL;

COMMIT;
