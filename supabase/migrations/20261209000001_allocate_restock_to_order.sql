BEGIN;

-- Links a stock receipt to the order that triggered it. The receipt, stock
-- reservation, order-line allocation, and lot movements commit atomically.
CREATE TABLE IF NOT EXISTS public.stock_order_replenishments (
  receipt_movement_id UUID PRIMARY KEY REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  allocation_movement_id UUID UNIQUE REFERENCES public.stock_movements(id) ON DELETE RESTRICT,
  order_id TEXT NOT NULL REFERENCES public.orders(id) ON DELETE RESTRICT,
  product_id TEXT NOT NULL REFERENCES public.products(id) ON DELETE RESTRICT,
  quantity_received INTEGER NOT NULL CHECK (quantity_received > 0),
  quantity_allocated INTEGER NOT NULL CHECK (quantity_allocated >= 0 AND quantity_allocated <= quantity_received),
  quantity_to_order INTEGER NOT NULL CHECK (quantity_to_order >= 0),
  performed_by_id TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

ALTER TABLE public.stock_order_replenishments ENABLE ROW LEVEL SECURITY;
REVOKE ALL PRIVILEGES ON TABLE public.stock_order_replenishments FROM PUBLIC, anon, authenticated;
GRANT ALL PRIVILEGES ON TABLE public.stock_order_replenishments TO service_role;

CREATE OR REPLACE FUNCTION public.app_receive_stock_for_order(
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
  p_order_id TEXT
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_receipt JSONB;
  v_existing public.stock_order_replenishments%ROWTYPE;
  v_order public.orders%ROWTYPE;
  v_order_data JSONB;
  v_item JSONB;
  v_updated_items JSONB := '[]'::JSONB;
  v_line RECORD;
  v_quantity INTEGER;
  v_allocated_before INTEGER;
  v_delivered_without_stock INTEGER;
  v_capacity INTEGER;
  v_line_allocation INTEGER;
  v_receipt_allocation_remaining INTEGER;
  v_allocated_total INTEGER := 0;
  v_quantity_to_order INTEGER := 0;
  v_stock_data JSONB;
  v_product_name TEXT;
  v_current_stock INTEGER;
  v_expired_stock INTEGER;
  v_usable_stock INTEGER;
  v_new_stock INTEGER;
  v_final_status TEXT;
  v_allocation_movement_id UUID;
  v_allocation_movement public.stock_movements%ROWTYPE;
  v_order_reference TEXT;
BEGIN
  IF p_movement_id IS NULL OR NULLIF(trim(p_product_id), '') IS NULL
     OR p_quantity IS NULL OR p_quantity < 1 OR p_quantity > 1000000
     OR p_reason IS NULL OR length(trim(p_reason)) NOT BETWEEN 3 AND 500
     OR NULLIF(trim(p_performed_by_id), '') IS NULL
     OR NULLIF(trim(p_performed_by), '') IS NULL
     OR NULLIF(trim(p_performed_by_role), '') IS NULL
     OR NULLIF(trim(p_order_id), '') IS NULL THEN
    RAISE EXCEPTION 'Données de réception liée à une commande invalides.' USING ERRCODE = '22023';
  END IF;

  -- Lock the order before the stock function locks the product. Cancellation
  -- uses the same order-then-product lock order, avoiding a receipt/cancel
  -- deadlock. All writes still roll back together if any later check fails.
  SELECT * INTO v_order
  FROM public.orders
  WHERE id = p_order_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Commande introuvable pour l’affectation du réapprovisionnement.' USING ERRCODE = 'P0002';
  END IF;

  v_order_data := COALESCE(v_order.app_data, '{}'::JSONB);
  v_order_reference := COALESCE(NULLIF(v_order_data->>'reference', ''), v_order.reference);
  IF v_order.status = 'Annulée' OR v_order_data->>'status' = 'Annulée' THEN
    RAISE EXCEPTION 'Une commande annulée ne peut pas recevoir de réapprovisionnement affecté.' USING ERRCODE = '23514';
  END IF;
  IF v_order_data->>'isDemoOrder' = 'true' THEN
    RAISE EXCEPTION 'Une commande de démonstration ne peut pas réserver le stock réel.' USING ERRCODE = '23514';
  END IF;

  SELECT * INTO v_existing
  FROM public.stock_order_replenishments
  WHERE receipt_movement_id = p_movement_id;
  IF FOUND THEN
    IF v_existing.order_id <> p_order_id OR v_existing.product_id <> p_product_id
       OR v_existing.quantity_received <> p_quantity THEN
      RAISE EXCEPTION 'Cette réception est déjà rattachée à une autre commande ou quantité.' USING ERRCODE = '23505';
    END IF;
    -- Re-read the idempotent receipt and its current batch without allocating it
    -- a second time.
    v_receipt := public.app_receive_product_stock_with_batch(
      p_movement_id, p_product_id, p_quantity, p_reason, p_lot_number,
      p_performed_by_id, p_performed_by, p_performed_by_role,
      p_expiry_date, p_supplier_name, p_supplier_reference, p_purchase_price
    );
    RETURN jsonb_build_object(
      'movement', v_receipt->'movement',
      'batch', v_receipt->'batch',
      'allocationMovement', CASE WHEN v_existing.allocation_movement_id IS NULL THEN NULL ELSE (SELECT to_jsonb(m) FROM public.stock_movements m WHERE m.id = v_existing.allocation_movement_id) END,
      'quantityAvailable', v_receipt->'quantityAvailable',
      'status', v_receipt->'status',
      'allocatedQuantity', v_existing.quantity_allocated,
      'remainingQuantity', v_existing.quantity_to_order,
      'order', COALESCE(v_order.app_data, '{}'::JSONB),
      'alreadyApplied', TRUE
    );
  END IF;

  -- The receipt and order allocation are atomic. A failed eligibility or stock
  -- check below rolls back both the receipt and its batch.
  v_receipt := public.app_receive_product_stock_with_batch(
    p_movement_id, p_product_id, p_quantity, p_reason, p_lot_number,
    p_performed_by_id, p_performed_by, p_performed_by_role,
    p_expiry_date, p_supplier_name, p_supplier_reference, p_purchase_price
  );

  SELECT name, COALESCE(app_data, '{}'::JSONB)
    INTO v_product_name, v_stock_data
  FROM public.products
  WHERE id = p_product_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Produit introuvable pendant l’affectation du réapprovisionnement.' USING ERRCODE = 'P0002';
  END IF;
  IF COALESCE(v_stock_data->>'quantityAvailable', '') ~ '^-?[0-9]+$' THEN
    v_current_stock := (v_stock_data->>'quantityAvailable')::INTEGER;
  ELSIF COALESCE(v_stock_data->>'stockQuantity', '') ~ '^-?[0-9]+$' THEN
    v_current_stock := (v_stock_data->>'stockQuantity')::INTEGER;
  ELSE
    v_current_stock := 0;
  END IF;

  v_receipt_allocation_remaining := p_quantity;
  IF jsonb_typeof(v_order_data->'items') <> 'array' THEN
    RAISE EXCEPTION 'Les lignes de la commande sont introuvables.' USING ERRCODE = '23514';
  END IF;

  FOR v_line IN
    SELECT item, ordinality
    FROM jsonb_array_elements(v_order_data->'items') WITH ORDINALITY AS lines(item, ordinality)
    ORDER BY ordinality
  LOOP
    v_item := v_line.item;
    IF v_item->>'productId' = p_product_id
       AND v_item->>'isDeferredStock' = 'true'
       AND v_item->>'isQuote' IS DISTINCT FROM 'true'
       AND COALESCE(v_item->>'price', '') ~ '^[0-9]+$'
       AND (v_item->>'price')::INTEGER > 0 THEN
      v_quantity := CASE WHEN COALESCE(v_item->>'quantity', '') ~ '^[0-9]+$' THEN (v_item->>'quantity')::INTEGER ELSE 0 END;
      v_allocated_before := CASE WHEN COALESCE(v_item->>'stockAllocatedQuantity', '') ~ '^[0-9]+$' THEN (v_item->>'stockAllocatedQuantity')::INTEGER ELSE 0 END;
      SELECT COALESCE(sum(CASE WHEN (delivery_line->>'quantity') ~ '^[0-9]+$' THEN (delivery_line->>'quantity')::INTEGER ELSE 0 END), 0)::INTEGER
        INTO v_delivered_without_stock
      FROM jsonb_array_elements(COALESCE(v_order_data->'deliveryFulfillments', '[]'::JSONB)) AS fulfillment
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE(fulfillment->'lines', '[]'::JSONB)) AS delivery_line
      WHERE COALESCE(delivery_line->>'itemIndex', '') ~ '^[0-9]+$'
        AND (delivery_line->>'itemIndex')::INTEGER = v_line.ordinality::INTEGER - 1
        AND delivery_line->>'soldWithoutStockReservation' = 'true';

      v_quantity_to_order := v_quantity_to_order + GREATEST(0, v_quantity - v_allocated_before - v_delivered_without_stock);
      v_capacity := GREATEST(0, v_quantity - v_allocated_before - v_delivered_without_stock);
      v_line_allocation := LEAST(v_receipt_allocation_remaining, v_capacity);
      IF v_line_allocation > 0 THEN
        v_item := jsonb_set(v_item, '{stockAllocatedQuantity}', to_jsonb(v_allocated_before + v_line_allocation), TRUE);
        v_receipt_allocation_remaining := v_receipt_allocation_remaining - v_line_allocation;
        v_allocated_total := v_allocated_total + v_line_allocation;
      END IF;
    END IF;
    v_updated_items := v_updated_items || jsonb_build_array(v_item);
  END LOOP;

  IF v_quantity_to_order = 0 THEN
    RAISE EXCEPTION 'Cette commande n’a plus de quantité en reliquat pour ce produit.' USING ERRCODE = '23514';
  END IF;

  v_expired_stock := 0;
  SELECT COALESCE(sum(quantity_remaining), 0)::INTEGER
    INTO v_expired_stock
  FROM public.stock_batches
  WHERE product_id = p_product_id
    AND status = 'disponible'
    AND quantity_remaining IS NOT NULL
    AND quantity_remaining > 0
    AND expiry_date IS NOT NULL
    AND expiry_date < CURRENT_DATE;
  v_usable_stock := GREATEST(0, v_current_stock - v_expired_stock);
  IF v_allocated_total > v_usable_stock THEN
    RAISE EXCEPTION 'Le stock vendable ne couvre plus la quantité à affecter. Actualisez la commande puis recommencez.' USING ERRCODE = '23514';
  END IF;

  v_new_stock := v_current_stock - v_allocated_total;
  v_stock_data := jsonb_set(v_stock_data, '{quantityAvailable}', to_jsonb(v_new_stock), TRUE);
  v_stock_data := jsonb_set(v_stock_data, '{stockQuantity}', to_jsonb(v_new_stock), TRUE);
  UPDATE public.products
  SET app_data = v_stock_data,
      status = CASE WHEN v_new_stock > 0 THEN 'disponible' ELSE 'rupture' END,
      updated_at = now()
  WHERE id = p_product_id;

  IF v_allocated_total > 0 THEN
    v_allocation_movement_id := gen_random_uuid();
    INSERT INTO public.stock_movements (
      id, product_id, product_name, movement_type, quantity,
      previous_quantity, new_quantity, reason, reference,
      performed_by_id, performed_by, performed_by_role
    ) VALUES (
      v_allocation_movement_id, p_product_id, v_product_name, 'sortie_commande', v_allocated_total,
      v_current_stock, v_new_stock,
      format('Réapprovisionnement affecté à la commande %s', v_order_reference), v_order_reference,
      trim(p_performed_by_id), trim(p_performed_by), trim(p_performed_by_role)
    ) RETURNING * INTO v_allocation_movement;
  END IF;

  -- The stock-batch trigger may isolate expired lots while recording the
  -- allocation. Return the aggregate quantity after that trigger has finished.
  SELECT COALESCE(app_data, '{}'::JSONB), status
    INTO v_stock_data, v_final_status
  FROM public.products
  WHERE id = p_product_id;
  IF COALESCE(v_stock_data->>'quantityAvailable', '') ~ '^-?[0-9]+$' THEN
    v_new_stock := (v_stock_data->>'quantityAvailable')::INTEGER;
  ELSIF COALESCE(v_stock_data->>'stockQuantity', '') ~ '^-?[0-9]+$' THEN
    v_new_stock := (v_stock_data->>'stockQuantity')::INTEGER;
  END IF;

  v_order_data := jsonb_set(v_order_data, '{items}', v_updated_items, TRUE);
  v_order_data := jsonb_set(v_order_data, '{stockReserved}', to_jsonb(COALESCE(v_order_data->>'stockReserved', 'false') = 'true' OR v_allocated_total > 0), TRUE);
  v_order_data := jsonb_set(
    v_order_data,
    '{stockReplenishmentReceiptIds}',
    COALESCE(v_order_data->'stockReplenishmentReceiptIds', '[]'::JSONB) || jsonb_build_array(p_movement_id::TEXT),
    TRUE
  );
  UPDATE public.orders
  SET app_data = v_order_data,
      updated_at = now()
  WHERE id = v_order.id;

  INSERT INTO public.stock_order_replenishments (
    receipt_movement_id, allocation_movement_id, order_id, product_id,
    quantity_received, quantity_allocated, quantity_to_order, performed_by_id
  ) VALUES (
    p_movement_id, v_allocation_movement_id, p_order_id, p_product_id,
    p_quantity, v_allocated_total, GREATEST(0, v_quantity_to_order - v_allocated_total), trim(p_performed_by_id)
  );

  v_receipt := jsonb_set(
    v_receipt,
    '{batch}',
    (SELECT to_jsonb(batch_row) FROM public.stock_batches AS batch_row WHERE batch_row.id = p_movement_id::TEXT),
    TRUE
  );

  RETURN jsonb_build_object(
    'movement', v_receipt->'movement',
    'batch', v_receipt->'batch',
    'allocationMovement', CASE WHEN v_allocation_movement.id IS NULL THEN NULL ELSE to_jsonb(v_allocation_movement) END,
    'quantityAvailable', v_new_stock,
    'status', COALESCE(v_final_status, CASE WHEN v_new_stock > 0 THEN 'disponible' ELSE 'rupture' END),
    'allocatedQuantity', v_allocated_total,
    'remainingQuantity', GREATEST(0, v_quantity_to_order - v_allocated_total),
    'order', v_order_data,
    'alreadyApplied', FALSE
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_receive_stock_for_order(UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, TEXT)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_receive_stock_for_order(UUID, TEXT, INTEGER, TEXT, TEXT, TEXT, TEXT, TEXT, DATE, TEXT, TEXT, BIGINT, TEXT)
  TO service_role;

CREATE OR REPLACE FUNCTION public.app_restore_allocated_restock_on_cancel()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_order_data JSONB;
  v_line RECORD;
  v_delivered_reserved INTEGER;
  v_return_quantity INTEGER;
  v_product_data JSONB;
  v_product_name TEXT;
  v_current INTEGER;
  v_new_quantity INTEGER;
  v_reference TEXT;
BEGIN
  IF OLD.status = 'Annulée' OR NEW.status <> 'Annulée' THEN
    RETURN NEW;
  END IF;
  v_order_data := COALESCE(NEW.app_data, '{}'::JSONB);
  IF v_order_data->>'isDemoOrder' = 'true' THEN
    RETURN NEW;
  END IF;
  v_reference := COALESCE(NULLIF(v_order_data->>'reference', ''), NEW.reference);

  FOR v_line IN
    SELECT item, ordinality
    FROM jsonb_array_elements(COALESCE(v_order_data->'items', '[]'::JSONB)) WITH ORDINALITY AS lines(item, ordinality)
    WHERE item->>'isDeferredStock' = 'true'
      AND COALESCE(item->>'stockAllocatedQuantity', '') ~ '^[0-9]+$'
      AND (item->>'stockAllocatedQuantity')::INTEGER > 0
    ORDER BY item->>'productId', ordinality
  LOOP
    SELECT COALESCE(sum(CASE WHEN (delivery_line->>'quantity') ~ '^[0-9]+$' THEN (delivery_line->>'quantity')::INTEGER ELSE 0 END), 0)::INTEGER
      INTO v_delivered_reserved
    FROM jsonb_array_elements(COALESCE(v_order_data->'deliveryFulfillments', '[]'::JSONB)) AS fulfillment
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(fulfillment->'lines', '[]'::JSONB)) AS delivery_line
    WHERE COALESCE(delivery_line->>'itemIndex', '') ~ '^[0-9]+$'
      AND (delivery_line->>'itemIndex')::INTEGER = v_line.ordinality::INTEGER - 1
      AND delivery_line->>'soldWithoutStockReservation' IS DISTINCT FROM 'true';

    v_return_quantity := GREATEST(0,
      (v_line.item->>'stockAllocatedQuantity')::INTEGER - v_delivered_reserved
    );
    IF v_return_quantity = 0 THEN CONTINUE; END IF;

    SELECT name, COALESCE(app_data, '{}'::JSONB)
      INTO v_product_name, v_product_data
    FROM public.products
    WHERE id = v_line.item->>'productId'
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Produit introuvable pendant la restitution du réapprovisionnement affecté.' USING ERRCODE = 'P0002';
    END IF;

    IF COALESCE(v_product_data->>'quantityAvailable', '') ~ '^-?[0-9]+$' THEN
      v_current := (v_product_data->>'quantityAvailable')::INTEGER;
    ELSIF COALESCE(v_product_data->>'stockQuantity', '') ~ '^-?[0-9]+$' THEN
      v_current := (v_product_data->>'stockQuantity')::INTEGER;
    ELSE
      v_current := 0;
    END IF;
    IF v_current < 0 OR v_current + v_return_quantity > 2147483647 THEN
      RAISE EXCEPTION 'La restitution du stock affecté dépasserait la limite autorisée.' USING ERRCODE = '22003';
    END IF;
    v_new_quantity := v_current + v_return_quantity;
    v_product_data := jsonb_set(v_product_data, '{quantityAvailable}', to_jsonb(v_new_quantity), TRUE);
    v_product_data := jsonb_set(v_product_data, '{stockQuantity}', to_jsonb(v_new_quantity), TRUE);
    UPDATE public.products
    SET app_data = v_product_data, status = 'disponible', updated_at = now()
    WHERE id = v_line.item->>'productId';

    INSERT INTO public.stock_movements (
      id, product_id, product_name, movement_type, quantity,
      previous_quantity, new_quantity, reason, reference,
      performed_by_id, performed_by, performed_by_role
    ) VALUES (
      gen_random_uuid(), v_line.item->>'productId', COALESCE(v_product_name, v_line.item->>'productName'),
      'retour', v_return_quantity, v_current, v_new_quantity,
      format('Restitution du réapprovisionnement affecté à la commande %s', v_reference), v_reference,
      COALESCE(NULLIF(v_order_data->>'updatedByUserId', ''), 'system'),
      COALESCE(NULLIF(v_order_data->>'updatedByName', ''), 'Équipe Gloryday Pharma'),
      'Super-Admin'
    );
  END LOOP;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_restore_allocated_restock_on_cancel ON public.orders;
CREATE TRIGGER trg_restore_allocated_restock_on_cancel
AFTER UPDATE OF status ON public.orders
FOR EACH ROW
WHEN (OLD.status IS DISTINCT FROM NEW.status)
EXECUTE FUNCTION public.app_restore_allocated_restock_on_cancel();

REVOKE ALL ON FUNCTION public.app_restore_allocated_restock_on_cancel() FROM PUBLIC, anon, authenticated, service_role;

COMMIT;
