-- Income Sources report (report only: never changes accounts or transactions)
-- Safe to re-run.

CREATE TABLE IF NOT EXISTS income_sources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name VARCHAR NOT NULL UNIQUE,
  -- Income transactions whose description or category contains this text
  -- (case-insensitive) count as received from this source.
  match_text VARCHAR NOT NULL,
  color VARCHAR NOT NULL DEFAULT '#268ddd',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- How much of an expense is paid from each source (whole or split).
CREATE TABLE IF NOT EXISTS expense_allocations (
  transaction_id UUID NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  source_id UUID NOT NULL REFERENCES income_sources(id) ON DELETE CASCADE,
  amount NUMERIC(10, 2) NOT NULL CHECK (amount > 0),
  PRIMARY KEY (transaction_id, source_id)
);

CREATE INDEX IF NOT EXISTS expense_allocations_source_idx
  ON expense_allocations (source_id);
