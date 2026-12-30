BEGIN;

-- Persist order rows only when their current version still matches the one
-- loaded by this application instance. This keeps two Vercel instances from
-- silently replacing each other's order, payment, or delivery changes.
CREATE OR REPLACE FUNCTION public.app_save_order_versioned(
  p_order JSONB,
  p_items JSONB,
  p_expected_updated_at TIMESTAMPTZ
)
RETURNS TIMESTAMPTZ
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  order_id_value TEXT;
  next_updated_at TIMESTAMPTZ;
  affected_rows INTEGER;
BEGIN
  order_id_value := NULLIF(p_order->>'id', '');
  IF order_id_value IS NULL THEN
    RAISE EXCEPTION 'Order id is required.' USING ERRCODE = '22023';
  END IF;

  next_updated_at := COALESCE(NULLIF(p_order->>'updated_at', '')::TIMESTAMPTZ, clock_timestamp());

  INSERT INTO public.orders (
    id, reference, client_id, facility_name, contact_name, phone, facility_type,
    delivery_mode, payment_method, delivery_address, neighborhood_id,
    neighborhood_name, delivery_zone, delivery_fee, delivery_estimated,
    order_type, has_quote_items, estimated_total, status, is_paid, delivery_stage,
    cancellation_reason, notes, pdf_url, courier_name, courier_phone,
    courier_vehicle, courier_matricule, courier_current_zone, app_data,
    created_at, updated_at
  )
  SELECT
    row_data.id, row_data.reference, row_data.client_id, row_data.facility_name,
    row_data.contact_name, row_data.phone, row_data.facility_type,
    row_data.delivery_mode, row_data.payment_method, row_data.delivery_address,
    row_data.neighborhood_id, row_data.neighborhood_name, row_data.delivery_zone,
    row_data.delivery_fee, row_data.delivery_estimated, row_data.order_type,
    row_data.has_quote_items, row_data.estimated_total, row_data.status,
    row_data.is_paid, row_data.delivery_stage, row_data.cancellation_reason,
    row_data.notes, row_data.pdf_url, row_data.courier_name, row_data.courier_phone,
    row_data.courier_vehicle, row_data.courier_matricule,
    row_data.courier_current_zone, COALESCE(row_data.app_data, '{}'::JSONB),
    COALESCE(row_data.created_at, NOW()), next_updated_at
  FROM jsonb_to_record(p_order) AS row_data(
    id TEXT, reference TEXT, client_id UUID, facility_name TEXT, contact_name TEXT,
    phone TEXT, facility_type TEXT, delivery_mode TEXT, payment_method TEXT,
    delivery_address TEXT, neighborhood_id TEXT, neighborhood_name TEXT,
    delivery_zone TEXT, delivery_fee BIGINT, delivery_estimated TEXT,
    order_type TEXT, has_quote_items BOOLEAN, estimated_total BIGINT,
    status TEXT, is_paid BOOLEAN, delivery_stage TEXT,
    cancellation_reason TEXT, notes TEXT, pdf_url TEXT, courier_name TEXT,
    courier_phone TEXT, courier_vehicle TEXT, courier_matricule TEXT,
    courier_current_zone TEXT, app_data JSONB, created_at TIMESTAMPTZ,
    updated_at TIMESTAMPTZ
  )
  ON CONFLICT (id) DO UPDATE SET
    reference = EXCLUDED.reference,
    client_id = EXCLUDED.client_id,
    facility_name = EXCLUDED.facility_name,
    contact_name = EXCLUDED.contact_name,
    phone = EXCLUDED.phone,
    facility_type = EXCLUDED.facility_type,
    delivery_mode = EXCLUDED.delivery_mode,
    payment_method = EXCLUDED.payment_method,
    delivery_address = EXCLUDED.delivery_address,
    neighborhood_id = EXCLUDED.neighborhood_id,
    neighborhood_name = EXCLUDED.neighborhood_name,
    delivery_zone = EXCLUDED.delivery_zone,
    delivery_fee = EXCLUDED.delivery_fee,
    delivery_estimated = EXCLUDED.delivery_estimated,
    order_type = EXCLUDED.order_type,
    has_quote_items = EXCLUDED.has_quote_items,
    estimated_total = EXCLUDED.estimated_total,
    status = EXCLUDED.status,
    is_paid = EXCLUDED.is_paid,
    delivery_stage = EXCLUDED.delivery_stage,
    cancellation_reason = EXCLUDED.cancellation_reason,
    notes = EXCLUDED.notes,
    pdf_url = EXCLUDED.pdf_url,
    courier_name = EXCLUDED.courier_name,
    courier_phone = EXCLUDED.courier_phone,
    courier_vehicle = EXCLUDED.courier_vehicle,
    courier_matricule = EXCLUDED.courier_matricule,
    courier_current_zone = EXCLUDED.courier_current_zone,
    app_data = EXCLUDED.app_data,
    updated_at = EXCLUDED.updated_at
  WHERE p_expected_updated_at IS NOT NULL
    AND public.orders.updated_at = p_expected_updated_at;

  GET DIAGNOSTICS affected_rows = ROW_COUNT;
  IF affected_rows <> 1 THEN
    RAISE EXCEPTION 'This order was changed by another application instance.'
      USING ERRCODE = '40001';
  END IF;

  PERFORM public.app_replace_order_items(order_id_value, COALESCE(p_items, '[]'::JSONB));
  RETURN next_updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.app_save_order_versioned(JSONB, JSONB, TIMESTAMPTZ) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_save_order_versioned(JSONB, JSONB, TIMESTAMPTZ) TO service_role;

COMMIT;
