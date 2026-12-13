import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SCAN_KEYWORDS } from './collectors/coupangPartnersCollector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../data/radar.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

function ensureColumn(table, column, definition) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!cols.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition};`);
  }
}

export function initDb() {
  db.exec(`
    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      brand TEXT DEFAULT '',
      category TEXT NOT NULL,
      delivery_type TEXT DEFAULT '火箭速配',
      image_url TEXT NOT NULL,
      product_url TEXT NOT NULL,
      original_price INTEGER NOT NULL,
      current_price INTEGER NOT NULL,
      prev_price INTEGER NOT NULL,
      avg_price_30d INTEGER NOT NULL,
      median_price_7d INTEGER NOT NULL DEFAULT 0,
      min_price_all INTEGER NOT NULL,
      max_price_all INTEGER NOT NULL,
      discount_pct REAL NOT NULL DEFAULT 0,
      drop_from_avg_pct REAL NOT NULL DEFAULT 0,
      drop_from_prev_pct REAL NOT NULL DEFAULT 0,
      savings_amount INTEGER NOT NULL DEFAULT 0,
      is_price_error INTEGER NOT NULL DEFAULT 0,
      price_error_reason TEXT DEFAULT '',
      is_historical_low INTEGER NOT NULL DEFAULT 0,
      deal_tag TEXT NOT NULL DEFAULT '一般監控',
      rating REAL DEFAULT 0,
      review_count INTEGER DEFAULT 0,
      stock_status TEXT DEFAULT '有現貨',
      source TEXT DEFAULT 'partners_api',
      is_favorite INTEGER NOT NULL DEFAULT 0,
      is_hidden INTEGER NOT NULL DEFAULT 0,
      last_notified_at TEXT,
      first_seen_at TEXT NOT NULL,
      last_scanned_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS price_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      product_id TEXT NOT NULL,
      price INTEGER NOT NULL,
      original_price INTEGER NOT NULL,
      recorded_at TEXT NOT NULL,
      FOREIGN KEY (product_id) REFERENCES products(id) ON DELETE CASCADE
    );

    CREATE INDEX IF NOT EXISTS idx_price_history_product_time
      ON price_history (product_id, recorded_at);

    CREATE TABLE IF NOT EXISTS watchlist (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      url TEXT DEFAULT '',
      keyword TEXT DEFAULT '',
      category TEXT DEFAULT '3C電玩',
      target_price INTEGER,
      current_price INTEGER,
      product_id TEXT,
      status TEXT DEFAULT '監控中',
      last_checked_at TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS scan_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      mode TEXT NOT NULL,
      trigger_type TEXT NOT NULL,
      items_scanned INTEGER NOT NULL DEFAULT 0,
      drops_found INTEGER NOT NULL DEFAULT 0,
      price_errors_found INTEGER NOT NULL DEFAULT 0,
      notifications_sent INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL,
      message TEXT DEFAULT '',
      started_at TEXT NOT NULL,
      finished_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);

  // Safe migrations for existing databases
  ensureColumn('products', 'median_price_7d', 'INTEGER NOT NULL DEFAULT 0');
  ensureColumn('products', 'deal_tag', "TEXT NOT NULL DEFAULT '一般監控'");

  // Remove any legacy simulated demo rows so only 100% real data is displayed
  db.prepare("DELETE FROM products WHERE source = 'demo'").run();

  const defaultSettings = {
    scan_mode: process.env.SCAN_MODE || 'partners_api',
    scan_interval_minutes: process.env.SCAN_INTERVAL_MINUTES || '30',
    price_error_drop_threshold: '50',
    big_drop_threshold: '40',
    notify_min_discount: '40',
    notify_price_error_only: 'false',
    notify_cooldown_hours: '6',
    partners_access_key: '',
    partners_secret_key: '',
    partners_sub_id: process.env.COUPANG_SUB_ID || 'coupangradar',
    partners_market: process.env.COUPANG_MARKET || 'TW',
    partners_api_base: process.env.COUPANG_API_BASE_URL || 'https://api-gateway.coupang.com',
    partners_keywords: process.env.COUPANG_KEYWORDS || DEFAULT_SCAN_KEYWORDS.join(','),
    discord_webhook_url: process.env.DISCORD_WEBHOOK_URL || '',
    telegram_bot_token: process.env.TELEGRAM_BOT_TOKEN || '',
    telegram_chat_id: process.env.TELEGRAM_CHAT_ID || '',
    enable_discord: process.env.DISCORD_WEBHOOK_URL ? 'true' : 'false',
    enable_telegram:
      process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID
        ? 'true'
        : 'false',
  };

  const insertSetting = db.prepare(
    'INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)'
  );
  for (const [key, value] of Object.entries(defaultSettings)) {
    insertSetting.run(key, String(value));
  }

  // Upgrade legacy 'hybrid' / 'demo' scan_mode automatically to 'partners_api'
  db.prepare(
    "UPDATE settings SET value = 'partners_api' WHERE key = 'scan_mode' AND value IN ('demo', 'hybrid')"
  ).run();
}

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  // Environment variables always override stored credentials for Render/Docker security
  if (process.env.COUPANG_ACCESS_KEY) {
    map.partners_access_key = process.env.COUPANG_ACCESS_KEY;
  }
  if (process.env.COUPANG_SECRET_KEY) {
    map.partners_secret_key = process.env.COUPANG_SECRET_KEY;
  }
  if (process.env.COUPANG_SUB_ID) {
    map.partners_sub_id = process.env.COUPANG_SUB_ID;
  }
  return map;
}

export function getPublicSettings() {
  const raw = getSettings();
  return {
    ...raw,
    has_env_partners_keys: Boolean(
      process.env.COUPANG_ACCESS_KEY && process.env.COUPANG_SECRET_KEY
    ),
    partners_configured: Boolean(raw.partners_access_key && raw.partners_secret_key),
    // Mask secret key before sending to browser
    partners_secret_key: raw.partners_secret_key ? '••••••••••••' : '',
    partners_access_key: raw.partners_access_key
      ? `${raw.partners_access_key.slice(0, 6)}••••`
      : '',
  };
}

export function updateSettings(updates) {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const allowedKeys = new Set([
    'scan_mode',
    'scan_interval_minutes',
    'price_error_drop_threshold',
    'big_drop_threshold',
    'notify_min_discount',
    'notify_price_error_only',
    'notify_cooldown_hours',
    'partners_access_key',
    'partners_secret_key',
    'partners_sub_id',
    'partners_market',
    'partners_api_base',
    'partners_keywords',
    'discord_webhook_url',
    'telegram_bot_token',
    'telegram_chat_id',
    'enable_discord',
    'enable_telegram',
  ]);

  for (const [key, value] of Object.entries(updates)) {
    if (!allowedKeys.has(key) || value === undefined || value === null) continue;
    // Do not overwrite real stored keys with masked placeholder strings from UI
    if (
      (key === 'partners_secret_key' || key === 'partners_access_key') &&
      String(value).includes('••••')
    ) {
      continue;
    }
    upsert.run(key, String(value));
  }
  return getPublicSettings();
}
