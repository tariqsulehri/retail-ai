/**
 * @fileoverview Redis Cache Helper
 *
 * Centralises all caching logic for the analytics API.
 * Every cache key includes the locale so Arabic users get
 * Arabic-labelled data from cache — not English.
 *
 * Cache invalidation strategy:
 *   - TTL-based: summary/branch data expires after 1 hour
 *   - Event-based: on every successful PDF/CSV ingestion,
 *     ALL analytics cache keys are flushed via clearAll()
 *     so fresh data is immediately visible in the dashboard.
 *
 * Key naming convention:
 *   analytics:<endpoint>:<params>:<locale>
 *   e.g.  analytics:summary:weekly:ar
 *         analytics:branch:221:daily:en
 *         analytics:items:monthly:ur
 */

const Redis = require('ioredis')

// ---------------------------------------------------------------------------
// Singleton Redis client — reused across all requests
// ---------------------------------------------------------------------------
let redisClient = null

/**
 * Returns the shared Redis client instance.
 * Creates it on first call; subsequent calls reuse the same connection.
 *
 * @returns {Redis} ioredis client
 */
function getRedis() {
  if (!redisClient) {
    redisClient = new Redis(process.env.REDIS_URL || 'redis://localhost:6379', {
      // Automatically reconnect with exponential back-off
      retryStrategy: (times) => Math.min(times * 100, 3000),
      // Suppress connection errors from crashing the process
      lazyConnect: false,
      enableOfflineQueue: true,
    })

    redisClient.on('connect',  () => console.log('✅ Redis connected'))
    redisClient.on('error',    (err) => console.warn('⚠️  Redis error:', err.message))
    redisClient.on('reconnecting', () => console.log('🔄 Redis reconnecting...'))
  }
  return redisClient
}

// ---------------------------------------------------------------------------
// TTL constants (in seconds)
// ---------------------------------------------------------------------------
const TTL = {
  SUMMARY:   60 * 60,       // 1 hour  — company-wide KPIs
  BRANCH:    60 * 60,       // 1 hour  — per-branch breakdown
  ITEMS:     60 * 60 * 2,   // 2 hours — item performance rarely changes
  HIERARCHY: 60 * 60 * 6,   // 6 hours — city/area/branch tree is static-ish
  COMPARE:   60 * 30,       // 30 min  — ad-hoc comparisons
}

// ---------------------------------------------------------------------------
// Key builders — deterministic, collision-free
// ---------------------------------------------------------------------------
const Keys = {
  summary:   (period, locale)       => `analytics:summary:${period}:${locale}`,
  branches:  (period, locale)       => `analytics:branches:${period}:${locale}`,
  branch:    (bid, period, locale)  => `analytics:branch:${bid}:${period}:${locale}`,
  items:     (period, locale)       => `analytics:items:${period}:${locale}`,
  hierarchy: (locale)               => `analytics:hierarchy:${locale}`,
  compare:   (bids, period, locale) => `analytics:compare:${bids}:${period}:${locale}`,
}

// ---------------------------------------------------------------------------
// Core cache operations
// ---------------------------------------------------------------------------

/**
 * Retrieves a cached value by key.
 * Returns null if the key does not exist or Redis is unavailable.
 *
 * @param {string} key - Redis key
 * @returns {Promise<object|null>} Parsed JSON value, or null on miss/error
 */
async function get(key) {
  try {
    const raw = await getRedis().get(key)
    if (!raw) return null
    return JSON.parse(raw)
  } catch (err) {
    // Cache miss is non-fatal — fall through to DB query
    console.warn(`Cache GET failed [${key}]:`, err.message)
    return null
  }
}

/**
 * Stores a value in Redis with the specified TTL.
 * Fails silently — a cache write failure must never break an API response.
 *
 * @param {string} key   - Redis key
 * @param {object} value - Data to cache (will be JSON-serialised)
 * @param {number} ttl   - Time-to-live in seconds
 */
async function set(key, value, ttl) {
  try {
    await getRedis().set(key, JSON.stringify(value), 'EX', ttl)
  } catch (err) {
    console.warn(`Cache SET failed [${key}]:`, err.message)
  }
}

/**
 * Deletes all analytics cache keys.
 * Called automatically after every successful data ingestion so the
 * dashboard reflects the new data on the very next request.
 *
 * Uses SCAN (not KEYS) to safely iterate large key-spaces in production.
 *
 * @returns {Promise<number>} Count of deleted keys
 */
async function clearAll() {
  try {
    const redis   = getRedis()
    let cursor    = '0'
    let deleted   = 0
    const pattern = 'analytics:*'

    // SCAN in batches of 100 — safe for large Redis instances
    do {
      const [nextCursor, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', 100)
      cursor = nextCursor
      if (keys.length > 0) {
        await redis.del(...keys)
        deleted += keys.length
      }
    } while (cursor !== '0')

    console.log(`🗑️  Cache cleared: ${deleted} analytics keys removed`)
    return deleted
  } catch (err) {
    console.warn('Cache clearAll failed:', err.message)
    return 0
  }
}

/**
 * Wraps an async function with cache-aside logic:
 *   1. Check cache — return immediately on HIT
 *   2. On MISS — execute fn(), cache result, return result
 *
 * Usage:
 *   const data = await withCache(Keys.summary('weekly','en'), TTL.SUMMARY, () => db.query(...))
 *
 * @param {string}   key  - Redis cache key
 * @param {number}   ttl  - TTL in seconds
 * @param {Function} fn   - Async function that returns fresh data
 * @returns {Promise<object>} Cached or freshly fetched data
 */
async function withCache(key, ttl, fn) {
  // 1. Try cache first
  const cached = await get(key)
  if (cached !== null) {
    // Arrays must not be spread into objects — preserve the type
    return cached
  }

  // 2. Cache miss — fetch from DB
  const fresh = await fn()

  // 3. Store in cache for next request (fire-and-forget)
  await set(key, fresh, ttl)

  return fresh
}

module.exports = { get, set, clearAll, withCache, Keys, TTL }
