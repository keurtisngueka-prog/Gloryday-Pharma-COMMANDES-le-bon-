BEGIN;

ALTER TABLE public.stock_batches
  ADD COLUMN IF NOT EXISTS expiry_not_applicable BOOLEAN NOT NULL DEFAULT FALSE;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.stock_batches'::REGCLASS
      AND conname = 'stock_batches_expiry_not_applicable_check'
  ) THEN
    ALTER TABLE public.stock_batches
      ADD CONSTRAINT stock_batches_expiry_not_applicable_check
      CHECK (NOT expiry_not_applicable OR expiry_date IS NULL);
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.app_adjust_product_stock_with_batch(
  p_movement_id UUID,
  p_product_id TEXT,
  p_target_quantity INTEGER,
  p_status TEXT,
  p_reason TEXT,
  p_performed_by_id TEXT,
  p_performed_by TEXT,
  p_performed_by_role TEXT,
  p_lot_number TEXT,
  p_expiry_date DATE,
  p_expiry_not_applicable BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_product_name TEXT;
  v_product_data JSONB;
  v_product_status TEXT;
  v_current NUMERIC;
  v_delta INTEGER;
  v_new_status TEXT;
  v_existing public.stock_movements%ROWTYPE;
  v_created public.stock_movements%ROWTYPE;
  v_batch public.stock_batches%ROWTYPE;
  v_lot RECORD;
  v_remaining INTEGER;
  v_allocated INTEGER;
BEGIN
  IF p_movement_id IS NULL
     OR NULLIF(trim(p_product_id), '') IS NULL
     OR p_target_quantity IS NULL OR p_target_quantity < 0
     OR p_target_quantity > 2147483647
     OR p_status IS NULL OR p_status NOT IN ('disponible', 'rupture')
     OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500
     OR NULLIF(trim(p_performed_by_id), '') IS NULL
     OR NULLIF(trim(p_performed_by), '') IS NULL
     OR NULLIF(trim(p_performed_by_role), '') IS NULL
     OR (p_lot_number IS NOT NULL AND length(trim(p_lot_number)) > 100)
     OR (p_expiry_not_applicable IS NULL)
     OR (p_expiry_not_applicable AND p_expiry_date IS NOT NULL)
     OR (p_expiry_date IS NOT NULL AND p_expiry_date < CURRENT_DATE) THEN
    RAISE EXCEPTION 'Données de correction de stock invalides.' USING ERRCODE = '22023';
  END IF;

  SELECT name, COALESCE(app_data, '{}'::JSONB), status
    INTO v_product_name, v_product_data, v_product_status
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produit introuvable.' USING ERRCODE = 'P0002';
  END IF;

  IF COALESCE(v_product_data->>'quantityAvailable', '') ~ '^-?[0-9]+$' THEN
    v_current := (v_product_data->>'quantityAvailable')::NUMERIC;
  ELSIF COALESCE(v_product_data->>'stockQuantity', '') ~ '^-?[0-9]+$' THEN
    v_current := (v_product_data->>'stockQuantity')::NUMERIC;
  ELSE
    v_current := 0;
  END IF;
  IF v_current < 0 OR v_current > 2147483647 OR v_current <> trunc(v_current) THEN
    RAISE EXCEPTION 'La quantité actuelle du produit est invalide.' USING ERRCODE = '22003';
  END IF;

  SELECT * INTO v_existing FROM public.stock_movements WHERE id = p_movement_id;
  IF FOUND THEN
    IF v_existing.product_id <> p_product_id
       OR v_existing.movement_type <> 'ajustement'
       OR v_existing.new_quantity <> p_target_quantity THEN
      RAISE EXCEPTION 'Cet identifiant de mouvement a déjà été utilisé.' USING ERRCODE = '23505';
    END IF;
    SELECT * INTO v_batch FROM public.stock_batches WHERE id = p_movement_id::TEXT;
    IF FOUND AND (
      v_batch.product_id <> p_product_id
      OR v_batch.quantity_received <> v_existing.quantity
      OR v_batch.lot_number IS DISTINCT FROM NULLIF(trim(p_lot_number), '')
      OR v_batch.expiry_date IS DISTINCT FROM p_expiry_date
      OR v_batch.expiry_not_applicable IS DISTINCT FROM p_expiry_not_applicable
    ) THEN
      RAISE EXCEPTION 'Cet identifiant de mouvement existe déjà avec un lot différent.' USING ERRCODE = '23505';
    END IF;
    RETURN jsonb_build_object(
      'movement', to_jsonb(v_existing),
      'batch', CASE WHEN v_batch.id IS NULL THEN NULL ELSE to_jsonb(v_batch) END,
      'quantityAvailable', v_current,
      'status', v_product_status
    );
  END IF;

  v_delta := p_target_quantity - v_current::INTEGER;
  IF v_delta > 0 AND p_expiry_date IS NULL AND NOT p_expiry_not_applicable THEN
    RAISE EXCEPTION 'Ajoutez une date de péremption ou confirmez son absence.' USING ERRCODE = '22023';
  END IF;

  v_new_status := CASE WHEN p_target_quantity = 0 THEN 'rupture' ELSE p_status END;
  v_product_data := jsonb_set(v_product_data, '{quantityAvailable}', to_jsonb(p_target_quantity), TRUE);
  v_product_data := jsonb_set(v_product_data, '{stockQuantity}', to_jsonb(p_target_quantity), TRUE);
  UPDATE public.products
  SET app_data = v_product_data,
      status = v_new_status,
      updated_at = now()
  WHERE id = p_product_id;

  IF v_delta <> 0 THEN
    INSERT INTO public.stock_movements (
      id, product_id, product_name, movement_type, quantity,
      previous_quantity, new_quantity, reason, lot_number,
      performed_by_id, performed_by, performed_by_role
    ) VALUES (
      p_movement_id, p_product_id, v_product_name, 'ajustement',
      abs(v_delta), v_current::INTEGER, p_target_quantity, trim(p_reason),
      CASE WHEN v_delta > 0 THEN NULLIF(trim(p_lot_number), '') ELSE NULL END,
      trim(p_performed_by_id), trim(p_performed_by), trim(p_performed_by_role)
    ) RETURNING * INTO v_created;
  END IF;

  IF v_delta > 0 THEN
    INSERT INTO public.stock_batches (
      id, product_id, product_name, receipt_movement_id, lot_number, expiry_date,
      expiry_not_applicable, quantity, quantity_received, quantity_remaining,
      received_date, received_at, received_by_id, received_by, created_at
    ) VALUES (
      p_movement_id::TEXT, p_product_id, v_product_name, p_movement_id,
      NULLIF(trim(p_lot_number), ''), p_expiry_date, p_expiry_not_applicable,
      v_delta, v_delta, v_delta, CURRENT_DATE, now(), trim(p_performed_by_id),
      trim(p_performed_by), now()
    ) RETURNING * INTO v_batch;
  ELSIF v_delta < 0 THEN
    v_remaining := abs(v_delta);
    FOR v_lot IN
      SELECT id, quantity_remaining
      FROM public.stock_batches
      WHERE product_id = p_product_id
        AND status = 'disponible'
        AND quantity_remaining > 0
      ORDER BY expiry_date ASC NULLS LAST, received_at ASC, id ASC
      FOR UPDATE
    LOOP
      EXIT WHEN v_remaining <= 0;
      v_allocated := LEAST(v_remaining, v_lot.quantity_remaining);
      UPDATE public.stock_batches
      SET quantity_remaining = quantity_remaining - v_allocated
      WHERE id = v_lot.id;
      INSERT INTO public.stock_batch_movements (stock_movement_id, batch_id, direction, quantity)
      VALUES (p_movement_id, v_lot.id, 'sortie', v_allocated);
      v_remaining := v_remaining - v_allocated;
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'movement', CASE WHEN v_created.id IS NULL THEN NULL ELSE to_jsonb(v_created) END,
    'batch', CASE WHEN v_batch.id IS NULL THEN NULL ELSE to_jsonb(v_batch) END,
    'quantityAvailable', p_target_quantity,
    'status', v_new_status
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_adjust_product_stock_with_batch(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_adjust_product_stock_with_batch(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, BOOLEAN
) TO service_role;

COMMIT;
