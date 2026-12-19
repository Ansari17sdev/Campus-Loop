import { createHash } from 'node:crypto';
import pg from 'pg';
import { itemCategories, seedItems, seedStations } from '../lib/catalog.mjs';

const { Pool } = pg;
let databaseReady;
let databasePool;

function getConnectionString() {
  return process.env.DATABASE_URL_POOLED || process.env.CAMPUS_LOOP_DATABASE_DATABASE_URL_POOLED ||
    process.env.DATABASE_URL || process.env.CAMPUS_LOOP_DATABASE_DATABASE_URL ||
    process.env.POSTGRES_URL || process.env.NEON_DATABASE_URL;
}

function getPool() {
  const connectionString = getConnectionString();
  if (!connectionString) throw new Error('DATABASE_NOT_CONFIGURED');
  if (!databasePool) {
    databasePool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 20_000,
      connectionTimeoutMillis: 8_000,
      keepAlive: true,
      allowExitOnIdle: true
    });
  }
  return databasePool;
}

function createSqlTag(pool) {
  return (strings, ...values) => {
    const text = strings.reduce((query, part, index) =>
      query + part + (index < values.length ? `$${index + 1}` : ''), '');
    return pool.query({ text, values, query_timeout: 8_000 }).then(result => result.rows);
  };
}

async function initializeDatabase() {
  const pool = getPool();
  const sql = createSqlTag(pool);

  await sql`CREATE TABLE IF NOT EXISTS sorting_items (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, emoji TEXT NOT NULL, stream TEXT NOT NULL,
    category TEXT NOT NULL DEFAULT 'household', bin TEXT NOT NULL, reason TEXT NOT NULL, steps JSONB NOT NULL,
    source TEXT NOT NULL, keywords TEXT[] NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`ALTER TABLE sorting_items ADD COLUMN IF NOT EXISTS category TEXT NOT NULL DEFAULT 'household'`;
  await sql`CREATE TABLE IF NOT EXISTS collection_points (
    id TEXT PRIMARY KEY, name TEXT NOT NULL, details TEXT NOT NULL,
    location TEXT NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS item_lookups (
    id BIGSERIAL PRIMARY KEY, item_id TEXT REFERENCES sorting_items(id) ON DELETE SET NULL,
    matched BOOLEAN NOT NULL, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS feedback_submissions (
    id BIGSERIAL PRIMARY KEY,
    type TEXT NOT NULL CHECK (type IN ('suggest', 'flag')),
    item_id TEXT REFERENCES sorting_items(id) ON DELETE SET NULL,
    item_name TEXT, message TEXT NOT NULL,
    visitor_hash CHAR(64) NOT NULL,
    status TEXT NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'reviewed', 'resolved')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE INDEX IF NOT EXISTS item_lookups_created_at_idx ON item_lookups (created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS feedback_created_at_idx ON feedback_submissions (created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS feedback_visitor_created_at_idx ON feedback_submissions (visitor_hash, created_at DESC)`;
  await sql`CREATE INDEX IF NOT EXISTS sorting_items_keywords_gin_idx ON sorting_items USING GIN (keywords)`;

  await pool.query({ text: `INSERT INTO sorting_items (id,name,emoji,stream,category,bin,reason,steps,source,keywords)
    SELECT seed.id,seed.name,seed.emoji,seed.stream,seed.category,seed.bin,seed.reason,seed.steps,seed.source,
      ARRAY(SELECT jsonb_array_elements_text(seed.keywords))
    FROM jsonb_to_recordset($1::jsonb) AS seed(
      id text,name text,emoji text,stream text,category text,bin text,reason text,steps jsonb,source text,keywords jsonb
    ) ON CONFLICT (id) DO UPDATE SET category=EXCLUDED.category`, values: [JSON.stringify(seedItems)], query_timeout: 8_000 });

  await pool.query({ text: `INSERT INTO collection_points (id,name,details,location)
    SELECT id,name,details,location
    FROM jsonb_to_recordset($1::jsonb) AS seed(id text,name text,details text,location text)
    ON CONFLICT (id) DO NOTHING`, values: [JSON.stringify(seedStations)], query_timeout: 8_000 });
  return sql;
}

function getDatabase() {
  if (!databaseReady) {
    databaseReady = initializeDatabase().catch(error => {
      databaseReady = undefined;
      throw error;
    });
  }
  return databaseReady;
}

function json(data, status = 200) {
  return Response.json(data, {
    status,
    headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }
  });
}

async function readJson(request) {
  const length = Number(request.headers.get('content-length') || 0);
  if (length > 8192) throw Object.assign(new Error('Request is too large.'), { status: 413 });
  try { return await request.json(); }
  catch { throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 }); }
}

function normalize(value) {
  return String(value || '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, ' ').replace(/\s+/g, ' ').trim();
}

function itemMatches(query, keywords) {
  return keywords.some(keyword => {
    const key = normalize(keyword);
    return query === key || (key.length >= 4 && query.includes(key));
  });
}

function feedbackVisitorHash(visitorId) {
  if (typeof visitorId !== 'string' || visitorId.length < 16 || visitorId.length > 80) return null;
  return createHash('sha256').update(visitorId).digest('hex');
}

async function getMetrics(sql) {
  const [summary] = await sql`SELECT
    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days')::int AS lookups_7d,
    COUNT(*) FILTER (WHERE created_at >= NOW() - INTERVAL '7 days' AND NOT matched)::int AS unmatched_7d,
    (SELECT COUNT(*)::int FROM feedback_submissions WHERE created_at >= NOW() - INTERVAL '7 days') AS feedback_7d
    FROM item_lookups`;
  const daily = await sql`SELECT TO_CHAR(day, 'Dy') AS label, TO_CHAR(day, 'YYYY-MM-DD') AS day,
    COALESCE(counts.total, 0)::int AS total
    FROM generate_series(CURRENT_DATE - INTERVAL '6 days', CURRENT_DATE, INTERVAL '1 day') AS day
    LEFT JOIN (
      SELECT DATE(created_at) AS date, COUNT(*) AS total FROM item_lookups
      WHERE created_at >= CURRENT_DATE - INTERVAL '6 days' GROUP BY DATE(created_at)
    ) counts ON counts.date = DATE(day) ORDER BY day`;
  const [topItem] = await sql`SELECT i.name, i.stream, COUNT(l.id)::int AS count
    FROM item_lookups l JOIN sorting_items i ON i.id = l.item_id
    WHERE l.created_at >= NOW() - INTERVAL '7 days'
    GROUP BY i.name, i.stream ORDER BY count DESC, i.name ASC LIMIT 1`;
  const [topStream] = await sql`SELECT i.stream, COUNT(l.id)::int AS count
    FROM item_lookups l JOIN sorting_items i ON i.id = l.item_id
    WHERE l.created_at >= NOW() - INTERVAL '7 days'
    GROUP BY i.stream ORDER BY count DESC LIMIT 1`;
  return {
    lookups7Days: summary?.lookups_7d || 0,
    unmatched7Days: summary?.unmatched_7d || 0,
    feedback7Days: summary?.feedback_7d || 0,
    topItem: topItem?.name || null,
    topStream: topStream?.stream || null,
    daily
  };
}

async function handle(request) {
  const url = new URL(request.url);
  const route = url.searchParams.get('route');
  const path = route ? `/api/${route.replace(/^\/+/, '')}` : url.pathname.replace(/\/+$/, '') || '/';

  if (request.method === 'GET' && path === '/api/health') {
    try {
      const sql = await getDatabase();
      const [result] = await sql`SELECT 1 AS connected`;
      return json({ ok: true, database: result.connected === 1 ? 'connected' : 'unavailable' });
    } catch (error) {
      const missing = error.message === 'DATABASE_NOT_CONFIGURED';
      return json({ ok: false, database: missing ? 'not_configured' : 'unavailable', message: missing ? 'A Postgres database must be connected to this Vercel project.' : 'The database could not be reached.' }, missing ? 503 : 503);
    }
  }

  const sql = await getDatabase();

  if (request.method === 'GET' && path === '/api/bootstrap') {
    const items = await sql`SELECT id,name,emoji,stream,category,bin,reason,steps,source,keywords FROM sorting_items ORDER BY name`;
    const stations = await sql`SELECT id,name,details,location FROM collection_points ORDER BY name`;
    const metrics = await getMetrics(sql);
    return json({ items, stations, categories: itemCategories, metrics, service: 'connected' });
  }

  if (request.method === 'POST' && path === '/api/lookup') {
    const body = await readJson(request);
    const query = normalize(body.query);
    if (!query || query.length > 120) return json({ error: 'Enter an item name under 120 characters.' }, 400);
    const itemId = typeof body.itemId === 'string' && body.itemId.length <= 60 ? body.itemId : null;
    await sql`INSERT INTO item_lookups (item_id, matched)
      SELECT id, TRUE FROM sorting_items WHERE id = ${itemId}
      UNION ALL
      SELECT NULL::text, FALSE WHERE NOT EXISTS (SELECT 1 FROM sorting_items WHERE id = ${itemId})`;
    return json({ ok: true, matched: Boolean(itemId), message: 'Lookup activity recorded.' }, 202);
  }

  if (request.method === 'POST' && path === '/api/feedback') {
    const body = await readJson(request);
    if (body.website) return json({ ok: true, receipt: 'accepted' });
    const type = body.type === 'suggest' ? 'suggest' : body.type === 'flag' ? 'flag' : null;
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    const itemName = typeof body.itemName === 'string' ? body.itemName.trim().slice(0, 120) : null;
    const itemId = typeof body.itemId === 'string' ? body.itemId.slice(0, 60) : null;
    const visitorHash = feedbackVisitorHash(body.visitorId);
    if (!type) return json({ error: 'Choose a suggestion or a rule report.' }, 400);
    if (message.length < 3 || message.length > 1000) return json({ error: 'Feedback must be between 3 and 1,000 characters.' }, 400);
    if (!visitorHash) return json({ error: 'Refresh the page and try again.' }, 400);
    if (itemId) {
      const [knownItem] = await sql`SELECT id FROM sorting_items WHERE id = ${itemId} LIMIT 1`;
      if (!knownItem) return json({ error: 'That guide item is no longer available. Refresh and try again.' }, 400);
    }
    const [{ count: recent }] = await sql`SELECT COUNT(*)::int AS count FROM feedback_submissions
      WHERE visitor_hash = ${visitorHash} AND created_at >= NOW() - INTERVAL '1 hour'`;
    if (recent >= 5) return json({ error: 'You have reached the feedback limit for this hour. Please try again later.' }, 429);
    const [saved] = await sql`INSERT INTO feedback_submissions (type,item_id,item_name,message,visitor_hash)
      VALUES (${type},${itemId},${itemName},${message},${visitorHash}) RETURNING id,created_at`;
    return json({ ok: true, receipt: `CL-${saved.id}`, receivedAt: saved.created_at, message: 'Your feedback was saved for campus review.' }, 201);
  }

  return json({ error: 'Not found.' }, 404);
}

export default { fetch: async request => {
  try { return await handle(request); }
  catch (error) {
    console.error('Campus Loop API error:', error.message);
    const missing = error.message === 'DATABASE_NOT_CONFIGURED';
    return json({ error: missing ? 'Database connection is required.' : 'The service is temporarily unavailable.', code: missing ? 'DATABASE_NOT_CONFIGURED' : 'SERVICE_UNAVAILABLE' }, missing ? 503 : 503);
  }
} };
