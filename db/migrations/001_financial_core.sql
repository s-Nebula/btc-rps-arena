BEGIN;

CREATE TABLE financial_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid TEXT REFERENCES app_users(firebase_uid),
  account_code TEXT NOT NULL,
  asset_code TEXT NOT NULL,
  network TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (
    account_type IN (
      'user_available',
      'user_reserved',
      'platform_clearing',
      'platform_fee'
    )
  ),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  CHECK (
    (account_type IN ('user_available', 'user_reserved')
      AND firebase_uid IS NOT NULL)
    OR
    (account_type IN ('platform_clearing', 'platform_fee')
      AND firebase_uid IS NULL)
  ),

  UNIQUE NULLS NOT DISTINCT (
    firebase_uid, account_code, asset_code, network
  ),
  UNIQUE (id, asset_code, network)
);

CREATE TABLE financial_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  idempotency_key TEXT NOT NULL UNIQUE,
  transaction_type TEXT NOT NULL CHECK (
    transaction_type IN (
      'deposit', 'withdrawal', 'wager_reserve',
      'wager_settlement', 'refund', 'fee', 'adjustment'
    )
  ),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'posted', 'failed', 'reversed')
  ),
  reference_id TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  posted_at TIMESTAMPTZ
);

CREATE TABLE financial_entries (
  id BIGSERIAL PRIMARY KEY,
  transaction_id UUID NOT NULL
    REFERENCES financial_transactions(id),
  account_id UUID NOT NULL,
  asset_code TEXT NOT NULL,
  network TEXT NOT NULL,
  direction TEXT NOT NULL CHECK (direction IN ('debit', 'credit')),
  amount_atomic NUMERIC(78,0) NOT NULL CHECK (amount_atomic > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),

  FOREIGN KEY (account_id, asset_code, network)
    REFERENCES financial_accounts(id, asset_code, network)
);

CREATE INDEX idx_financial_entries_account
  ON financial_entries(account_id, created_at DESC);

CREATE INDEX idx_financial_entries_transaction
  ON financial_entries(transaction_id);

-- Solo se pueden crear transacciones en estado pending.
-- Una transacción contabilizada o fallida no puede alterarse ni borrarse.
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
      RAISE EXCEPTION 'New financial transactions must start pending';
    END IF;
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    IF OLD.status <> 'pending' THEN
      RAISE EXCEPTION 'Only pending transactions may be deleted';
    END IF;
    RETURN OLD;
  END IF;

  IF OLD.status <> 'pending' THEN
    RAISE EXCEPTION 'Only pending transactions may be modified';
  END IF;

  IF NEW.status NOT IN ('pending', 'posted', 'failed') THEN
    RAISE EXCEPTION 'Invalid financial transaction transition';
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
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER financial_transaction_guard
BEFORE INSERT OR UPDATE OR DELETE
ON financial_transactions
FOR EACH ROW
EXECUTE FUNCTION guard_financial_transaction();

-- Bloquea la fila padre al insertar movimientos.
-- Así, una contabilización concurrente no puede saltarse la validación.
CREATE OR REPLACE FUNCTION guard_financial_entry_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  parent_status TEXT;
BEGIN
  SELECT status
  INTO parent_status
  FROM financial_transactions
  WHERE id = NEW.transaction_id
  FOR UPDATE;

  IF NOT FOUND OR parent_status <> 'pending' THEN
    RAISE EXCEPTION
      'Entries can only be added to pending transactions';
  END IF;

  RETURN NEW;
END;
$$;

CREATE TRIGGER financial_entry_insert_guard
BEFORE INSERT
ON financial_entries
FOR EACH ROW
EXECUTE FUNCTION guard_financial_entry_insert();

-- Los movimientos son append-only: nunca se editan ni eliminan.
CREATE OR REPLACE FUNCTION reject_financial_entry_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION
    'Financial entries are immutable; use a compensating transaction';
END;
$$;

CREATE TRIGGER financial_entry_immutable
BEFORE UPDATE OR DELETE
ON financial_entries
FOR EACH ROW
EXECUTE FUNCTION reject_financial_entry_mutation();

CREATE TABLE payment_intents (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid TEXT NOT NULL REFERENCES app_users(firebase_uid),
  idempotency_key TEXT NOT NULL UNIQUE,
  provider TEXT NOT NULL,
  provider_reference TEXT UNIQUE,
  direction TEXT NOT NULL CHECK (
    direction IN ('deposit', 'withdrawal')
  ),
  asset_code TEXT NOT NULL,
  network TEXT NOT NULL,
  amount_atomic NUMERIC(78,0) NOT NULL CHECK (amount_atomic > 0),
  status TEXT NOT NULL DEFAULT 'created' CHECK (
    status IN (
      'created', 'pending', 'confirmed',
      'failed', 'expired', 'cancelled'
    )
  ),
  destination TEXT,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_payment_intents_user
  ON payment_intents(firebase_uid, created_at DESC);

CREATE TABLE external_payment_events (
  id BIGSERIAL PRIMARY KEY,
  provider TEXT NOT NULL,
  event_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  payload_hash TEXT NOT NULL,
  processed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, event_id)
);

CREATE TABLE wallet_links (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid TEXT NOT NULL REFERENCES app_users(firebase_uid),
  network TEXT NOT NULL,
  wallet_address TEXT NOT NULL,
  verification_nonce TEXT,
  verified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (network, wallet_address)
);

CREATE INDEX idx_wallet_links_user
  ON wallet_links(firebase_uid);

COMMIT;
