import express from 'express';
import cors from 'cors';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { db, initDb, getSettings, updateSettings } from './db.js';
import {
  seedInitialCatalogIfEmpty,
  startScheduler,
  rescheduleScanner,
  runScan,
  getSchedulerStatus,
  upsertProductSnapshot,
} from './scheduler.js';
import { sendDiscordAlert, sendTelegramAlert } from './utils/notifier.js';
import { fetchPublicProductUrl } from './collectors/coupangPublicCollector.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

initDb();
seedInitialCatalogIfEmpty();
startScheduler();

const app = express();
const PORT = Number(process.env.PORT) || 3001;

app.use(cors());
app.use(express.json({ limit: '2mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: new Date().toISOString() });
});

// Radar summary status & scheduler countdown
app.get('/api/status', (_req, res) => {
  const stats = db
    .prepare(`
      SELECT
        COUNT(*) AS totalProducts,
        SUM(CASE WHEN is_price_error = 1 AND is_hidden = 0 THEN 1 ELSE 0 END) AS priceErrorCount,
        SUM(CASE WHEN is_historical_low = 1 AND is_hidden = 0 THEN 1 ELSE 0 END) AS historicalLowCount,
        SUM(CASE WHEN is_favorite = 1 THEN 1 ELSE 0 END) AS favoriteCount,
        SUM(CASE WHEN is_hidden = 1 THEN 1 ELSE 0 END) AS hiddenCount,
        MAX(CASE WHEN is_hidden = 0 THEN discount_pct ELSE 0 END) AS maxDiscountPct
      FROM products
    `)
    .get();

  const latestLog = db.prepare('SELECT * FROM scan_logs ORDER BY id DESC LIMIT 1').get();
  const watchlistCount = db.prepare('SELECT COUNT(*) AS c FROM watchlist').get().c;

  res.json({
    scheduler: getSchedulerStatus(),
    stats: {
      totalProducts: stats.totalProducts || 0,
      priceErrorCount: stats.priceErrorCount || 0,
      historicalLowCount: stats.historicalLowCount || 0,
      favoriteCount: stats.favoriteCount || 0,
      hiddenCount: stats.hiddenCount || 0,
      maxDiscountPct: Math.round(stats.maxDiscountPct || 0),
      watchlistCount,
    },
    latestLog,
  });
});

// Category list with counts
app.get('/api/categories', (_req, res) => {
  const rows = db
    .prepare(`
      SELECT
        category,
        COUNT(*) AS count,
        SUM(CASE WHEN is_price_error = 1 THEN 1 ELSE 0 END) AS priceErrorCount
      FROM products
      WHERE is_hidden = 0
      GROUP BY category
      ORDER BY priceErrorCount DESC, count DESC
    `)
    .all();

  const total = rows.reduce((sum, r) => sum + r.count, 0);
  res.json({ total, categories: rows });
});

// List products with rich filtering, sorting, and embedded mini sparkline points
app.get('/api/products', (req, res) => {
  const {
    category = '全部',
    search = '',
    sort = 'discount_desc',
    minDiscount = '0',
    minPrice = '',
    maxPrice = '',
    onlyPriceError = 'false',
    onlyHistoricalLow = 'false',
    onlyFavorites = 'false',
    deliveryType = '全部',
    includeHidden = 'false',
  } = req.query;

  const clauses = [];
  const params = [];

  if (includeHidden !== 'true') {
    clauses.push('is_hidden = 0');
  }
  if (category && category !== '全部') {
    clauses.push('category = ?');
    params.push(category);
  }
  if (deliveryType && deliveryType !== '全部') {
    clauses.push('delivery_type = ?');
    params.push(deliveryType);
  }
  if (search && String(search).trim()) {
    const q = `%${String(search).trim()}%`;
    clauses.push('(title LIKE ? OR brand LIKE ? OR category LIKE ?)');
    params.push(q, q, q);
  }
  const minDiscNum = Number(minDiscount) || 0;
  if (minDiscNum > 0) {
    clauses.push('discount_pct >= ?');
    params.push(minDiscNum);
  }
  if (minPrice !== '' && !Number.isNaN(Number(minPrice))) {
    clauses.push('current_price >= ?');
    params.push(Number(minPrice));
  }
  if (maxPrice !== '' && !Number.isNaN(Number(maxPrice))) {
    clauses.push('current_price <= ?');
    params.push(Number(maxPrice));
  }
  if (onlyPriceError === 'true') {
    clauses.push('is_price_error = 1');
  }
  if (onlyHistoricalLow === 'true') {
    clauses.push('is_historical_low = 1');
  }
  if (onlyFavorites === 'true') {
    clauses.push('is_favorite = 1');
  }

  const orderMap = {
    discount_desc: 'discount_pct DESC, drop_from_avg_pct DESC',
    drop_avg_desc: 'drop_from_avg_pct DESC, discount_pct DESC',
    price_error_first: 'is_price_error DESC, drop_from_avg_pct DESC, discount_pct DESC',
    savings_desc: 'savings_amount DESC, discount_pct DESC',
    price_asc: 'current_price ASC',
    price_desc: 'current_price DESC',
    newest: 'last_scanned_at DESC, discount_pct DESC',
  };
  const orderBy = orderMap[sort] || orderMap.discount_desc;

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  const products = db
    .prepare(`SELECT * FROM products ${whereSql} ORDER BY ${orderBy}`)
    .all(...params);

  // Attach last 12 price points for mini card sparklines
  const histStmt = db.prepare(`
    SELECT price, recorded_at FROM (
      SELECT price, recorded_at FROM price_history
      WHERE product_id = ?
      ORDER BY recorded_at DESC
      LIMIT 12
    ) ORDER BY recorded_at ASC
  `);

  const enriched = products.map((p) => ({
    ...p,
    sparkline: histStmt.all(p.id).map((h) => h.price),
  }));

  res.json({ count: enriched.length, products: enriched });
});

// Single product with complete price history
app.get('/api/products/:id', (req, res) => {
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!product) {
    return res.status(404).json({ error: '找不到此商品' });
  }
  const history = db
    .prepare(
      'SELECT price, original_price, recorded_at FROM price_history WHERE product_id = ? ORDER BY recorded_at ASC'
    )
    .all(product.id);

  res.json({ product, history });
});

// Toggle favorite / hidden flags
app.patch('/api/products/:id/flags', (req, res) => {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: '找不到此商品' });
  }
  const nextFav =
    req.body.isFavorite !== undefined ? (req.body.isFavorite ? 1 : 0) : existing.is_favorite;
  const nextHidden =
    req.body.isHidden !== undefined ? (req.body.isHidden ? 1 : 0) : existing.is_hidden;

  db.prepare('UPDATE products SET is_favorite = ?, is_hidden = ? WHERE id = ?').run(
    nextFav,
    nextHidden,
    existing.id
  );

  const updated = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id);
  res.json({ product: updated });
});

// Restore all hidden items
app.post('/api/products/reset-hidden', (_req, res) => {
  const info = db.prepare('UPDATE products SET is_hidden = 0 WHERE is_hidden = 1').run();
  res.json({ restored: info.changes });
});

// Trigger manual scan right now
app.post('/api/scan', async (_req, res) => {
  const result = await runScan('manual');
  res.json(result);
});

// External cron endpoint (e.g., GitHub Actions every 30 min to keep free cloud tiers awake)
app.post('/api/cron/scan', async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.headers['x-cron-secret'] !== secret) {
    return res.status(401).json({ error: 'Unauthorized cron trigger' });
  }
  const result = await runScan('scheduled');
  res.json(result);
});

// Recent scan logs
app.get('/api/scan-logs', (_req, res) => {
  const logs = db.prepare('SELECT * FROM scan_logs ORDER BY id DESC LIMIT 25').all();
  res.json({ logs });
});

// Watchlist CRUD
app.get('/api/watchlist', (_req, res) => {
  const items = db.prepare('SELECT * FROM watchlist ORDER BY id DESC').all();
  res.json({ items });
});

app.post('/api/watchlist', async (req, res) => {
  const { title, url = '', keyword = '', category = '3C電玩', targetPrice = null } = req.body;
  const cleanTitle = String(title || '').trim();
  const cleanUrl = String(url || '').trim();
  const cleanKeyword = String(keyword || cleanTitle).trim();

  if (!cleanTitle && !cleanUrl) {
    return res.status(400).json({ error: '請至少輸入商品名稱或酷澎商品網址' });
  }

  const nowIso = new Date().toISOString();
  let finalTitle = cleanTitle || '酷澎追蹤商品';
  let currentPrice = null;
  let productId = null;
  let status = '監控中';
  let probeNote = '';

  // If user pasted a direct Coupang URL, try a respectful single-page lookup immediately
  if (cleanUrl && cleanUrl.includes('coupang.com')) {
    const probe = await fetchPublicProductUrl(cleanUrl, category);
    if (probe.ok && probe.product) {
      const settings = getSettings();
      const saved = upsertProductSnapshot(
        probe.product,
        Number(settings.price_error_drop_threshold) || 50,
        nowIso
      );
      finalTitle = cleanTitle || saved.title;
      currentPrice = saved.current_price;
      productId = saved.id;
      status = targetPrice && currentPrice <= Number(targetPrice) ? '已達目標價' : '監控中';
      probeNote = '已即時抓到公開商品價格並加入雷達';
    } else {
      probeNote = probe.reason || '已加入追蹤排程，將於下次每 30 分鐘掃描時自動檢查';
    }
  }

  // Fallback match against existing local catalog by keyword
  if (!productId && cleanKeyword) {
    const matched = db
      .prepare('SELECT * FROM products WHERE title LIKE ? ORDER BY discount_pct DESC LIMIT 1')
      .get(`%${cleanKeyword}%`);
    if (matched) {
      productId = matched.id;
      currentPrice = matched.current_price;
      status = targetPrice && currentPrice <= Number(targetPrice) ? '已達目標價' : '監控中';
    }
  }

  const insert = db
    .prepare(`
      INSERT INTO watchlist (
        title, url, keyword, category, target_price, current_price,
        product_id, status, last_checked_at, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      finalTitle,
      cleanUrl,
      cleanKeyword,
      category,
      targetPrice ? Number(targetPrice) : null,
      currentPrice,
      productId,
      status,
      nowIso,
      nowIso
    );

  const created = db
    .prepare('SELECT * FROM watchlist WHERE id = ?')
    .get(insert.lastInsertRowid);

  res.status(201).json({ item: created, note: probeNote });
});

app.delete('/api/watchlist/:id', (req, res) => {
  db.prepare('DELETE FROM watchlist WHERE id = ?').run(Number(req.params.id));
  res.json({ deleted: true });
});

// External Feed / Coupang Partners JSON import
app.post('/api/import', (req, res) => {
  const { items } = req.body;
  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({ error: '請提供非空的 items 商品陣列' });
  }

  const settings = getSettings();
  const threshold = Number(settings.price_error_drop_threshold) || 50;
  const nowIso = new Date().toISOString();
  const imported = [];

  for (const raw of items.slice(0, 100)) {
    if (!raw.title || !raw.current_price) continue;
    const id =
      raw.id ||
      `cp-feed-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
    const saved = upsertProductSnapshot(
      {
        id,
        title: String(raw.title).trim(),
        brand: raw.brand || '',
        category: raw.category || '3C電玩',
        delivery_type: raw.delivery_type || '火箭速配',
        image_url: raw.image_url || '/images/gan_charger.jpg',
        product_url: raw.product_url || 'https://www.tw.coupang.com/',
        original_price: Number(raw.original_price) || Number(raw.current_price),
        current_price: Number(raw.current_price),
        source: 'feed',
      },
      threshold,
      nowIso
    );
    imported.push(saved);
  }

  res.json({ importedCount: imported.length, products: imported });
});

// Settings GET / PUT
app.get('/api/settings', (_req, res) => {
  res.json({ settings: getSettings() });
});

app.put('/api/settings', (req, res) => {
  const prev = getSettings();
  const next = updateSettings(req.body || {});
  if (next.scan_interval_minutes !== prev.scan_interval_minutes) {
    rescheduleScanner(Number(next.scan_interval_minutes) || 30);
  }
  res.json({ settings: next, scheduler: getSchedulerStatus() });
});

// Send test Discord / Telegram alert
app.post('/api/notifications/test', async (req, res) => {
  const { channel, discord_webhook_url, telegram_bot_token, telegram_chat_id } = req.body || {};
  const settings = getSettings();

  const sampleProduct = {
    title: '測試商品：Apple AirPods 4 主動式降噪款',
    category: '3C電玩',
    delivery_type: '火箭速配',
    current_price: 1890,
    original_price: 5990,
    avg_price_30d: 5190,
    discount_pct: 68.4,
    savings_amount: 4100,
    is_price_error: 1,
    price_error_reason: '較30日均價暴跌 64%',
    product_url: 'https://www.tw.coupang.com/',
  };

  try {
    if (channel === 'discord') {
      const url = discord_webhook_url || settings.discord_webhook_url;
      await sendDiscordAlert(url, sampleProduct, true);
      return res.json({ ok: true, message: '已成功發送 Discord 測試推播！請檢查你的頻道。' });
    }
    if (channel === 'telegram') {
      const token = telegram_bot_token || settings.telegram_bot_token;
      const chatId = telegram_chat_id || settings.telegram_chat_id;
      await sendTelegramAlert(token, chatId, sampleProduct, true);
      return res.json({ ok: true, message: '已成功發送 Telegram 測試推播！請檢查你的對話視窗。' });
    }
    return res.status(400).json({ ok: false, error: '不支援的通知管道' });
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
});

// Serve static production frontend build when dist/ exists
const distDir = path.join(__dirname, '../dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[Coupang Radar] Backend API running on http://0.0.0.0:${PORT}`);
});
