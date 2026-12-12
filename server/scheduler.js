import cron from 'node-cron';
import { db, getSettings } from './db.js';
import { evaluatePricing } from './utils/pricing.js';
import { dispatchProductAlerts } from './utils/notifier.js';
import {
  DEMO_CATALOG,
  buildInitialHistory,
  simulateScanUpdates,
} from './collectors/demoCatalog.js';
import { runPublicWebScan } from './collectors/coupangPublicCollector.js';

let cronTask = null;
let isScanning = false;
let lastRunAt = null;
let nextRunAt = null;
let activeIntervalMinutes = 30;

function computeNextRunAt(intervalMinutes) {
  const mins = Math.max(5, Math.min(1440, Number(intervalMinutes) || 30));
  const now = new Date();
  if (mins < 60 && 60 % mins === 0) {
    const nextMin = Math.ceil((now.getMinutes() + 0.01) / mins) * mins;
    const next = new Date(now);
    next.setSeconds(0, 0);
    if (nextMin >= 60) {
      next.setHours(next.getHours() + 1);
      next.setMinutes(0);
    } else {
      next.setMinutes(nextMin);
    }
    return next.toISOString();
  }
  return new Date(now.getTime() + mins * 60 * 1000).toISOString();
}

export function seedInitialCatalogIfEmpty() {
  const countRow = db.prepare('SELECT COUNT(*) AS count FROM products').get();
  if (countRow.count > 0) return;

  const settings = getSettings();
  const threshold = Number(settings.price_error_drop_threshold) || 50;
  const nowMs = Date.now();
  const nowIso = new Date(nowMs).toISOString();

  const insertProd = db.prepare(`
    INSERT INTO products (
      id, title, brand, category, delivery_type, image_url, product_url,
      original_price, current_price, prev_price, avg_price_30d, min_price_all, max_price_all,
      discount_pct, drop_from_avg_pct, drop_from_prev_pct, savings_amount,
      is_price_error, price_error_reason, is_historical_low,
      rating, review_count, stock_status, source, is_favorite, is_hidden,
      first_seen_at, last_scanned_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertHist = db.prepare(`
    INSERT INTO price_history (product_id, price, original_price, recorded_at)
    VALUES (?, ?, ?, ?)
  `);

  for (const item of DEMO_CATALOG) {
    const history = buildInitialHistory(item, nowMs);
    const priorPrices = history.slice(0, -1).map((h) => h.price);
    const prevPrice = priorPrices[priorPrices.length - 1] || item.baseline_price;

    const metrics = evaluatePricing({
      currentPrice: item.current_price,
      originalPrice: item.original_price,
      prevPrice,
      historyPrices: priorPrices,
      priceErrorDropThreshold: threshold,
    });

    insertProd.run(
      item.id,
      item.title,
      item.brand,
      item.category,
      item.delivery_type,
      item.image_url,
      item.product_url,
      metrics.originalPrice,
      metrics.currentPrice,
      metrics.prevPrice,
      metrics.avgPrice30d,
      metrics.minPriceAll,
      metrics.maxPriceAll,
      metrics.discountPct,
      metrics.dropFromAvgPct,
      metrics.dropFromPrevPct,
      metrics.savingsAmount,
      metrics.isPriceError,
      metrics.priceErrorReason,
      metrics.isHistoricalLow,
      item.rating,
      item.review_count,
      item.stock_status,
      'demo',
      0,
      0,
      history[0].recorded_at,
      nowIso
    );

    for (const point of history) {
      insertHist.run(item.id, point.price, point.original_price, point.recorded_at);
    }
  }

  // Seed 2 starter watchlist items so the user can see how Watchlist works immediately
  const wlCount = db.prepare('SELECT COUNT(*) AS count FROM watchlist').get();
  if (wlCount.count === 0) {
    const insertWl = db.prepare(`
      INSERT INTO watchlist (title, url, keyword, category, target_price, current_price, product_id, status, last_checked_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    insertWl.run(
      'TESCOM 白金奈米膠原蛋白負離子吹風機 日本製',
      'https://www.tw.coupang.com/products/TESCOM-%E7%99%BD%E9%87%91%E5%A5%88%E7%B1%B3%E8%86%A0%E5%8E%9F%E8%9B%8B%E7%99%BD%E5%90%B9%E9%A2%A8%E6%A9%9F-%E9%99%84%E7%83%98%E7%BD%A9-%E6%97%A5%E6%9C%AC%E8%A3%BD-695120131014723',
      'TESCOM 吹風機',
      '居家家電',
      1500,
      899,
      'cp-tw-880102',
      '已達目標價',
      nowIso,
      nowIso
    );
    insertWl.run(
      'POLYWELL 寶利威爾 65W 三孔 PD 氮化鎵快充頭',
      'https://www.tw.coupang.com/products/Polywell-65W-%E4%B8%89%E5%AD%94-PD-%E5%BF%AB%E5%85%85%E9%A0%AD-722270200676383?itemId=722270200545313',
      'POLYWELL 65W',
      '3C電玩',
      399,
      459,
      'cp-tw-880106',
      '監控中',
      nowIso,
      nowIso
    );
  }

  // Seed initial startup scan log
  db.prepare(`
    INSERT INTO scan_logs (
      mode, trigger_type, items_scanned, drops_found, price_errors_found,
      notifications_sent, status, message, started_at, finished_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    settings.scan_mode || 'hybrid',
    'startup',
    DEMO_CATALOG.length,
    DEMO_CATALOG.length,
    db.prepare('SELECT COUNT(*) AS c FROM products WHERE is_price_error = 1').get().c,
    0,
    'success',
    `初始化完成：已載入 ${DEMO_CATALOG.length} 件台灣酷澎精選商品與 14 日歷史價格曲線`,
    nowIso,
    nowIso
  );

  lastRunAt = nowIso;
}

/**
 * Upserts a product and appends a new price_history record.
 */
export function upsertProductSnapshot(item, threshold = 50, nowIso = new Date().toISOString()) {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(item.id);
  const historyRows = db
    .prepare(
      'SELECT price FROM price_history WHERE product_id = ? ORDER BY recorded_at DESC LIMIT 60'
    )
    .all(item.id);
  const priorPrices = historyRows.map((r) => r.price);

  const prevPrice = existing ? existing.current_price : item.original_price || item.current_price;
  const metrics = evaluatePricing({
    currentPrice: item.current_price,
    originalPrice: item.original_price || (existing ? existing.original_price : item.current_price),
    prevPrice,
    historyPrices: priorPrices,
    priceErrorDropThreshold: threshold,
  });

  if (existing) {
    db.prepare(`
      UPDATE products SET
        title = ?,
        brand = ?,
        category = ?,
        delivery_type = ?,
        image_url = ?,
        product_url = ?,
        original_price = ?,
        current_price = ?,
        prev_price = ?,
        avg_price_30d = ?,
        min_price_all = ?,
        max_price_all = ?,
        discount_pct = ?,
        drop_from_avg_pct = ?,
        drop_from_prev_pct = ?,
        savings_amount = ?,
        is_price_error = ?,
        price_error_reason = ?,
        is_historical_low = ?,
        stock_status = ?,
        last_scanned_at = ?
      WHERE id = ?
    `).run(
      item.title || existing.title,
      item.brand ?? existing.brand,
      item.category || existing.category,
      item.delivery_type || existing.delivery_type,
      item.image_url || existing.image_url,
      item.product_url || existing.product_url,
      metrics.originalPrice,
      metrics.currentPrice,
      metrics.prevPrice,
      metrics.avgPrice30d,
      metrics.minPriceAll,
      metrics.maxPriceAll,
      metrics.discountPct,
      metrics.dropFromAvgPct,
      metrics.dropFromPrevPct,
      metrics.savingsAmount,
      metrics.isPriceError,
      metrics.priceErrorReason,
      metrics.isHistoricalLow,
      item.stock_status || existing.stock_status,
      nowIso,
      item.id
    );
  } else {
    db.prepare(`
      INSERT INTO products (
        id, title, brand, category, delivery_type, image_url, product_url,
        original_price, current_price, prev_price, avg_price_30d, min_price_all, max_price_all,
        discount_pct, drop_from_avg_pct, drop_from_prev_pct, savings_amount,
        is_price_error, price_error_reason, is_historical_low,
        rating, review_count, stock_status, source, is_favorite, is_hidden,
        first_seen_at, last_scanned_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      item.id,
      item.title,
      item.brand || '',
      item.category || '3C電玩',
      item.delivery_type || '火箭速配',
      item.image_url || '/images/gan_charger.jpg',
      item.product_url || 'https://www.tw.coupang.com/',
      metrics.originalPrice,
      metrics.currentPrice,
      metrics.prevPrice,
      metrics.avgPrice30d,
      metrics.minPriceAll,
      metrics.maxPriceAll,
      metrics.discountPct,
      metrics.dropFromAvgPct,
      metrics.dropFromPrevPct,
      metrics.savingsAmount,
      metrics.isPriceError,
      metrics.priceErrorReason,
      metrics.isHistoricalLow,
      item.rating || 4.8,
      item.review_count || 120,
      item.stock_status || '有現貨',
      item.source || 'feed',
      0,
      0,
      nowIso,
      nowIso
    );
  }

  db.prepare(
    'INSERT INTO price_history (product_id, price, original_price, recorded_at) VALUES (?, ?, ?, ?)'
  ).run(item.id, metrics.currentPrice, metrics.originalPrice, nowIso);

  return db.prepare('SELECT * FROM products WHERE id = ?').get(item.id);
}

/**
 * Syncs watchlist statuses against latest product prices.
 */
function syncWatchlistStatuses(nowIso) {
  const items = db.prepare('SELECT * FROM watchlist').all();
  const updateWl = db.prepare(
    'UPDATE watchlist SET current_price = ?, product_id = ?, status = ?, last_checked_at = ? WHERE id = ?'
  );

  for (const wl of items) {
    let matched = null;
    if (wl.product_id) {
      matched = db.prepare('SELECT * FROM products WHERE id = ?').get(wl.product_id);
    }
    if (!matched && wl.keyword) {
      matched = db
        .prepare('SELECT * FROM products WHERE title LIKE ? ORDER BY discount_pct DESC LIMIT 1')
        .get(`%${wl.keyword}%`);
    }

    if (matched) {
      const hitTarget = wl.target_price && matched.current_price <= wl.target_price;
      const status = hitTarget
        ? '已達目標價'
        : matched.is_price_error
          ? '疑似標錯價'
          : '監控中';
      updateWl.run(matched.current_price, matched.id, status, nowIso, wl.id);
    } else {
      updateWl.run(wl.current_price, wl.product_id, wl.status || '監控中', nowIso, wl.id);
    }
  }
}

/**
 * Executes a full scan cycle (scheduled every 30 min or triggered manually).
 */
export async function runScan(triggerType = 'scheduled') {
  if (isScanning) {
    return { skipped: true, message: '目前已有掃描任務正在進行中' };
  }

  isScanning = true;
  const startedAt = new Date().toISOString();
  const settings = getSettings();
  const mode = settings.scan_mode || 'hybrid';
  const threshold = Number(settings.price_error_drop_threshold) || 50;

  let itemsScanned = 0;
  let dropsFound = 0;
  let priceErrorsFound = 0;
  let notificationsSent = 0;
  let status = 'success';
  const notes = [];
  const updatedProducts = [];

  try {
    // 1. Public web scan track (runs in 'public_web' or 'hybrid' mode)
    if (mode === 'public_web' || mode === 'hybrid') {
      const watchlist = db.prepare('SELECT * FROM watchlist').all();
      const webRes = await runPublicWebScan(watchlist);
      for (const item of webRes.items) {
        const saved = upsertProductSnapshot(item, threshold, startedAt);
        updatedProducts.push(saved);
        itemsScanned += 1;
        if (saved.discount_pct >= 30) dropsFound += 1;
        if (saved.is_price_error) priceErrorsFound += 1;
      }
      if (webRes.blocked) {
        status = mode === 'public_web' ? 'blocked' : 'partial';
        notes.push(webRes.message);
      } else if (webRes.message) {
        notes.push(webRes.message);
      }
    }

    // 2. Live simulation track (runs in 'demo' or 'hybrid' mode so preview & demo prices refresh realistically)
    if (mode === 'demo' || mode === 'hybrid') {
      const demoProducts = db.prepare("SELECT * FROM products WHERE source = 'demo'").all();
      const simUpdates = simulateScanUpdates(demoProducts);
      for (const upd of simUpdates) {
        const saved = upsertProductSnapshot(upd, threshold, startedAt);
        updatedProducts.push(saved);
        itemsScanned += 1;
        if (saved.drop_from_prev_pct > 0 || saved.discount_pct >= 35) dropsFound += 1;
        if (saved.is_price_error) priceErrorsFound += 1;
      }
      notes.push(`已更新 ${simUpdates.length} 件商品即時價格快照`);
    }

    syncWatchlistStatuses(startedAt);

    // 3. Dispatch Discord / Telegram alerts for qualifying drops
    const alertCandidates = updatedProducts.length > 0 ? updatedProducts : [];
    const alertRes = await dispatchProductAlerts(alertCandidates, settings);
    notificationsSent = alertRes.sentCount;

    if (alertRes.notifiedIds.length > 0) {
      const markNotified = db.prepare(
        'UPDATE products SET last_notified_at = ? WHERE id = ?'
      );
      for (const pid of alertRes.notifiedIds) {
        markNotified.run(startedAt, pid);
      }
    }
  } catch (err) {
    status = 'error';
    notes.push(`掃描例外：${err.message}`);
  } finally {
    const finishedAt = new Date().toISOString();
    lastRunAt = finishedAt;
    nextRunAt = computeNextRunAt(activeIntervalMinutes);
    isScanning = false;

    db.prepare(`
      INSERT INTO scan_logs (
        mode, trigger_type, items_scanned, drops_found, price_errors_found,
        notifications_sent, status, message, started_at, finished_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      mode,
      triggerType,
      itemsScanned,
      dropsFound,
      priceErrorsFound,
      notificationsSent,
      status,
      notes.join('｜') || '完成定期掃描',
      startedAt,
      finishedAt
    );
  }

  const latestLog = db.prepare('SELECT * FROM scan_logs ORDER BY id DESC LIMIT 1').get();
  return { skipped: false, log: latestLog };
}

export function startScheduler() {
  const settings = getSettings();
  const mins = Math.max(5, Math.min(1440, Number(settings.scan_interval_minutes) || 30));
  rescheduleScanner(mins);
}

export function rescheduleScanner(intervalMinutes) {
  const mins = Math.max(5, Math.min(1440, Number(intervalMinutes) || 30));
  activeIntervalMinutes = mins;

  if (cronTask) {
    cronTask.stop();
    cronTask = null;
  }

  let expr = `*/${mins} * * * *`;
  if (mins >= 60) {
    const hours = Math.max(1, Math.round(mins / 60));
    expr = `0 */${hours} * * *`;
  }

  cronTask = cron.schedule(expr, () => {
    runScan('scheduled').catch((err) => {
      console.error('[Scheduler] Scheduled scan failed:', err);
    });
  });

  nextRunAt = computeNextRunAt(mins);
  console.log(`[Scheduler] Active: every ${mins} min (cron "${expr}"), next at ${nextRunAt}`);
}

export function getSchedulerStatus() {
  const settings = getSettings();
  return {
    isScanning,
    mode: settings.scan_mode || 'hybrid',
    intervalMinutes: activeIntervalMinutes,
    lastRunAt,
    nextRunAt,
  };
}
