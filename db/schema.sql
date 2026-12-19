-- Campus Loop starter schema. The Vercel API also creates these tables and
-- seeds the starter guide on its first successful request.
CREATE TABLE IF NOT EXISTS sorting_items (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  emoji TEXT NOT NULL,
  stream TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'household',
  bin TEXT NOT NULL,
  reason TEXT NOT NULL,
  steps JSONB NOT NULL,
  source TEXT NOT NULL,
  keywords TEXT[] NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE sorting_items ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'household';

CREATE TABLE IF NOT EXISTS collection_points (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  details TEXT NOT NULL,
  location TEXT NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS item_lookups (
  id BIGSERIAL PRIMARY KEY,
  item_id TEXT REFERENCES sorting_items(id) ON DELETE SET NULL,
  matched BOOLEAN NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS item_lookups_created_at_idx ON item_lookups (created_at DESC);
CREATE INDEX IF NOT EXISTS sorting_items_keywords_gin_idx ON sorting_items USING GIN (keywords);

CREATE TABLE IF NOT EXISTS feedback_submissions (
  id BIGSERIAL PRIMARY KEY,
  type TEXT NOT NULL CHECK (type IN ('suggest', 'flag')),
  item_id TEXT REFERENCES sorting_items(id) ON DELETE SET NULL,
  item_name TEXT,
  message TEXT NOT NULL,
  visitor_hash CHAR(64) NOT NULL,
  status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS feedback_created_at_idx ON feedback_submissions (created_at DESC);
CREATE INDEX IF NOT EXISTS feedback_visitor_created_at_idx ON feedback_submissions (visitor_hash, created_at DESC);
