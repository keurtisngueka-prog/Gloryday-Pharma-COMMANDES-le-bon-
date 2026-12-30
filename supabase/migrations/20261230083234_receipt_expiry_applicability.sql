BEGIN;

CREATE OR REPLACE FUNCTION public.app_receive_product_stock_with_batch_v2(
  p_movement_id UUID,
  p_product_id TEXT,
  p_quantity INTEGER,
  p_reason TEXT,
  p_lot_number TEXT,
  p_performed_by_id TEXT,
  p_performed_by TEXT,
  p_performed_by_role TEXT,
  p_expiry_date DATE,
  p_supplier_name TEXT,
  p_supplier_reference TEXT,
  p_purchase_price BIGINT,
  p_expiry_not_applicable BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
  v_batch public.stock_batches%ROWTYPE;
BEGIN
  IF p_expiry_not_applicable IS NULL
     OR (p_expiry_not_applicable AND p_expiry_date IS NOT NULL)
     OR (NOT p_expiry_not_applicable AND p_expiry_date IS NULL)
     OR (p_expiry_date IS NOT NULL AND p_expiry_date < CURRENT_DATE) THEN
    RAISE EXCEPTION 'Indiquez une date de péremption valide ou confirmez son absence.' USING ERRCODE = '22023';
  END IF;

  v_result := public.app_receive_product_stock_with_batch(
    p_movement_id, p_product_id, p_quantity, p_reason, p_lot_number,
    p_performed_by_id, p_performed_by, p_performed_by_role, p_expiry_date,
    p_supplier_name, p_supplier_reference, p_purchase_price
  );

  SELECT * INTO v_batch
  FROM public.stock_batches
  WHERE id = p_movement_id::TEXT
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le lot n’a pas été créé avec la réception.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT p_expiry_not_applicable AND v_batch.expiry_not_applicable THEN
    RAISE EXCEPTION 'Cette réception existe déjà avec une autre indication de péremption.' USING ERRCODE = '23505';
  END IF;

  IF p_expiry_not_applicable THEN
    UPDATE public.stock_batches
    SET expiry_not_applicable = TRUE
    WHERE id = p_movement_id::TEXT
    RETURNING * INTO v_batch;
  END IF;

  RETURN v_result || jsonb_build_object('batch', to_jsonb(v_batch));
END;
$$;

CREATE OR REPLACE FUNCTION public.app_receive_stock_for_order_v2(
  p_movement_id UUID,
  p_product_id TEXT,
  p_quantity INTEGER,
  p_reason TEXT,
  p_lot_number TEXT,
  p_performed_by_id TEXT,
  p_performed_by TEXT,
  p_performed_by_role TEXT,
  p_expiry_date DATE,
  p_supplier_name TEXT,
  p_supplier_reference TEXT,
  p_purchase_price BIGINT,
  p_order_id TEXT,
  p_expiry_not_applicable BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_result JSONB;
  v_batch public.stock_batches%ROWTYPE;
BEGIN
  IF p_expiry_not_applicable IS NULL
     OR (p_expiry_not_applicable AND p_expiry_date IS NOT NULL)
     OR (NOT p_expiry_not_applicable AND p_expiry_date IS NULL)
     OR (p_expiry_date IS NOT NULL AND p_expiry_date < CURRENT_DATE) THEN
    RAISE EXCEPTION 'Indiquez une date de péremption valide ou confirmez son absence.' USING ERRCODE = '22023';
  END IF;

  v_result := public.app_receive_stock_for_order(
    p_movement_id, p_product_id, p_quantity, p_reason, p_lot_number,
    p_performed_by_id, p_performed_by, p_performed_by_role, p_expiry_date,
    p_supplier_name, p_supplier_reference, p_purchase_price, p_order_id
  );

  SELECT * INTO v_batch
  FROM public.stock_batches
  WHERE id = p_movement_id::TEXT
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Le lot n’a pas été créé avec la réception de commande.' USING ERRCODE = 'P0002';
  END IF;
  IF NOT p_expiry_not_applicable AND v_batch.expiry_not_applicable THEN
    RAISE EXCEPTION 'Cette réception existe déjà avec une autre indication de péremption.' USING ERRCODE = '23505';
  END IF;

  IF p_expiry_not_applicable THEN
    UPDATE public.stock_batches
    SET expiry_not_applicable = TRUE
    WHERE id = p_movement_id::TEXT
    RETURNING * INTO v_batch;
  END IF;

  RETURN v_result || jsonb_build_object('batch', to_jsonb(v_batch));
END;
$$;

REVOKE ALL ON FUNCTION public.app_receive_product_stock_with_batch_v2(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_receive_product_stock_with_batch_v2(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, BOOLEAN
) TO service_role;

REVOKE ALL ON FUNCTION public.app_receive_stock_for_order_v2(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, TEXT, BOOLEAN
) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_receive_stock_for_order_v2(
  UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, TEXT, BOOLEAN
) TO service_role;

COMMIT;
