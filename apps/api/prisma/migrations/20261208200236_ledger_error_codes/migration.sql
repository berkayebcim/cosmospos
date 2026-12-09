-- Append-only triggers previously raised SQLSTATE 23001 (restrict_violation),
-- which client libraries report as a foreign-key error and hides the reason.
-- Raise a dedicated application error instead so the API can map it to a
-- clear 409 response ("financial records are permanent").

CREATE OR REPLACE FUNCTION cosmospos_forbid_delete() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'COSMOSPOS_IMMUTABLE: rows in % are permanent financial/audit records and cannot be deleted', TG_TABLE_NAME
    USING ERRCODE = 'raise_exception', HINT = 'Create a compensating record (refund, reversal, void) instead.';
END;
$$;

CREATE OR REPLACE FUNCTION cosmospos_forbid_update() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'COSMOSPOS_IMMUTABLE: rows in % are immutable ledger entries; write a compensating entry instead', TG_TABLE_NAME
    USING ERRCODE = 'raise_exception', HINT = 'Ledger rows are append-only.';
END;
$$;
