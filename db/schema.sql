CREATE TABLE IF NOT EXISTS app_users (
  firebase_uid TEXT PRIMARY KEY,
  display_name TEXT NOT NULL DEFAULT 'Player',
  demo_balance BIGINT NOT NULL DEFAULT 1000 CHECK (demo_balance >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS matches (
  id UUID PRIMARY KEY,
  player_a TEXT NOT NULL REFERENCES app_users(firebase_uid),
  player_b TEXT NOT NULL REFERENCES app_users(firebase_uid),
  CHECK (player_a <> player_b),
  stake BIGINT NOT NULL CHECK (stake > 0),
  move_a TEXT CHECK (move_a IN ('rock','paper','scissors')),
  move_b TEXT CHECK (move_b IN ('rock','paper','scissors')),
  commitment_a TEXT,
  commitment_b TEXT,
  winner_uid TEXT,
  status TEXT NOT NULL CHECK (status IN ('playing','finished','cancelled')) DEFAULT 'playing',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  finished_at TIMESTAMPTZ
);
CREATE TABLE IF NOT EXISTS demo_ledger (
  id BIGSERIAL PRIMARY KEY,
  firebase_uid TEXT NOT NULL REFERENCES app_users(firebase_uid),
  match_id UUID,
  delta BIGINT NOT NULL,
  reason TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_matches_player_a ON matches(player_a, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_matches_player_b ON matches(player_b, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_ledger_user ON demo_ledger(firebase_uid, created_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS uq_demo_ledger_user_match
ON demo_ledger (firebase_uid, match_id)
WHERE match_id IS NOT NULL;
