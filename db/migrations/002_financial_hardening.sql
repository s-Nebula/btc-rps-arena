BEGIN;

-- Una cuenta financiera es permanente: no se modifica ni se elimina.
CREATE OR REPLACE FUNCTION guard_financial_account()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'Financial accounts are immutable; create a new account instead';
END;
$$;

CREATE TRIGGER financial_account_immutable
BEFORE UPDATE OR DELETE
ON financial_accounts
FOR EACH ROW
EXECUTE FUNCTION guard_financial_account();


-- "reversed" no es un estado válido.
-- Las correcciones se registran mediante transacciones compensatorias.
ALTER TABLE financial_transactions
  DROP CONSTRAINT financial_transactions_status_check;

ALTER TABLE financial_transactions
  ADD CONSTRAINT financial_transactions_status_check
  CHECK (status IN ('pending', 'posted', 'failed'));


-- Refuerza la identidad y las transiciones de las transacciones.
CREATE OR REPLACE FUNCTION guard_financial_transaction()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  group_count BIGINT;
  unbalanced_count BIGINT;
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.status <> 'pending' OR NEW.posted_at IS NOT NULL THEN
      RAISE EXCEPTION
        'New financial transactions must start pending';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION
        'Only pending transactions may be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION
      'Only pending transactions may be modified';
  END IF;

  IF NEW.id IS DISTINCT FROM OLD.id
     OR NEW.idempotency_key IS DISTINCT FROM OLD.idempotency_key
     OR NEW.transaction_type IS DISTINCT FROM OLD.transaction_type
     OR NEW.created_at IS DISTINCT FROM OLD.created_at THEN
    RAISE EXCEPTION
      'Financial transaction identity fields are immutable';
  END IF;

  IF NEW.status NOT IN ('pending', 'posted', 'failed') THEN
    RAISE EXCEPTION
      'Invalid financial transaction transition';
  END IF;

  IF NEW.status = 'posted' THEN
    SELECT
      COUNT(*),
      COUNT(*) FILTER (WHERE debit_total <> credit_total)
    INTO group_count, unbalanced_count
    FROM (
      SELECT
        asset_code,
        network,
        COALESCE(
          SUM(amount_atomic) FILTER (WHERE direction = 'debit'), 0
        ) AS debit_total,
        COALESCE(
          SUM(amount_atomic) FILTER (WHERE direction = 'credit'), 0
        ) AS credit_total
      FROM financial_entries
      WHERE transaction_id = OLD.id
      GROUP BY asset_code, network
    ) totals;

    IF group_count = 0 OR unbalanced_count > 0 THEN
      RAISE EXCEPTION
        'Cannot post transaction %: missing or unbalanced entries',
        OLD.id;
    END IF;

    NEW.posted_at := now();
  ELSE
    NEW.posted_at := NULL;
  END IF;

  RETURN NEW;
END;
$$;

COMMIT;
