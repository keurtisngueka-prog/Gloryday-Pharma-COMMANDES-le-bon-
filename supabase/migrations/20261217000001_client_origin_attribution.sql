-- Separate who introduced a client from the employee who currently manages the account.
-- NULL origin_type stays meaningful: these are historical records whose source is not known.

BEGIN;

ALTER TABLE public.app_client_records
  ADD COLUMN IF NOT EXISTS originated_by_staff_id TEXT,
  ADD COLUMN IF NOT EXISTS originated_by_staff_name TEXT,
  ADD COLUMN IF NOT EXISTS origin_type TEXT;

ALTER TABLE public.app_client_records
  DROP CONSTRAINT IF EXISTS app_client_records_origin_type_check;

ALTER TABLE public.app_client_records
  ADD CONSTRAINT app_client_records_origin_type_check
  CHECK (origin_type IS NULL OR origin_type IN ('staff', 'company', 'unknown'));

CREATE INDEX IF NOT EXISTS app_client_records_origin_staff_idx
  ON public.app_client_records (originated_by_staff_id)
  WHERE originated_by_staff_id IS NOT NULL;

COMMIT;
