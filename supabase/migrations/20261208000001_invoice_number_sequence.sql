BEGIN;

CREATE TABLE IF NOT EXISTS public.invoice_number_counters (
  document_type TEXT NOT NULL CHECK (document_type IN ('facture', 'avoir')),
  issue_year SMALLINT NOT NULL CHECK (issue_year BETWEEN 2000 AND 2099),
  last_sequence INTEGER NOT NULL CHECK (last_sequence > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (document_type, issue_year)
);

ALTER TABLE public.invoice_number_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.invoice_number_counters FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.app_allocate_invoice_number(
  p_document_type TEXT,
  p_issue_date DATE
)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_prefix TEXT;
  v_sequence INTEGER;
BEGIN
  IF p_document_type IS NULL OR p_document_type NOT IN ('facture', 'avoir') OR p_issue_date IS NULL THEN
    RAISE EXCEPTION 'Type or issue date for invoice number is invalid';
  END IF;

  v_prefix := CASE p_document_type WHEN 'facture' THEN 'F' ELSE 'A' END;

  INSERT INTO public.invoice_number_counters (
    document_type, issue_year, last_sequence, updated_at
  ) VALUES (
    p_document_type,
    EXTRACT(YEAR FROM p_issue_date)::SMALLINT,
    1,
    NOW()
  )
  ON CONFLICT (document_type, issue_year)
  DO UPDATE SET
    last_sequence = public.invoice_number_counters.last_sequence + 1,
    updated_at = NOW()
  RETURNING last_sequence INTO v_sequence;

  RETURN FORMAT(
    '%s%s-%s',
    v_prefix,
    TO_CHAR(p_issue_date, 'YY'),
    LPAD(v_sequence::TEXT, 3, '0')
  );
END;
$$;

REVOKE ALL ON FUNCTION public.app_allocate_invoice_number(TEXT, DATE) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.app_allocate_invoice_number(TEXT, DATE) TO service_role;

COMMIT;
