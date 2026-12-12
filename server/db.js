import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const DB_PATH = process.env.DB_PATH || path.join(__dirname, '../data/radar.db');
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db = new DatabaseSync(DB_PATH);

db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');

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
      min_price_all INTEGER NOT NULL,
      max_price_all INTEGER NOT NULL,
      discount_pct REAL NOT NULL DEFAULT 0,
      drop_from_avg_pct REAL NOT NULL DEFAULT 0,
      drop_from_prev_pct REAL NOT NULL DEFAULT 0,
      savings_amount INTEGER NOT NULL DEFAULT 0,
      is_price_error INTEGER NOT NULL DEFAULT 0,
      price_error_reason TEXT DEFAULT '',
      is_historical_low INTEGER NOT NULL DEFAULT 0,
      rating REAL DEFAULT 4.8,
      review_count INTEGER DEFAULT 0,
      stock_status TEXT DEFAULT '有現貨',
      source TEXT DEFAULT 'demo',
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

  const defaultSettings = {
    scan_mode: process.env.SCAN_MODE || 'hybrid',
    scan_interval_minutes: process.env.SCAN_INTERVAL_MINUTES || '30',
    price_error_drop_threshold: '50',
    notify_min_discount: '50',
    notify_price_error_only: 'false',
    notify_cooldown_hours: '6',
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
}

export function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const map = {};
  for (const row of rows) {
    map[row.key] = row.value;
  }
  return map;
}

export function updateSettings(updates) {
  const upsert = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value'
  );
  const allowedKeys = new Set([
    'scan_mode',
    'scan_interval_minutes',
    'price_error_drop_threshold',
    'notify_min_discount',
    'notify_price_error_only',
    'notify_cooldown_hours',
    'discord_webhook_url',
    'telegram_bot_token',
    'telegram_chat_id',
    'enable_discord',
    'enable_telegram',
  ]);

  for (const [key, value] of Object.entries(updates)) {
    if (allowedKeys.has(key) && value !== undefined && value !== null) {
      upsert.run(key, String(value));
    }
  }
  return getSettings();
}
