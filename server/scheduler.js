import cron from 'node-cron';
import { db, getSettings } from './db.js';
import { evaluatePricing } from './utils/pricing.js';
import { dispatchProductAlerts } from './utils/notifier.js';
import {
  runPartnersApiScan,
  DEFAULT_SCAN_KEYWORDS,
} from './collectors/coupangPartnersCollector.js';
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

/**
 * Upserts a real product snapshot and appends a price_history record.
 */
export function upsertProductSnapshot(
  item,
  { priceErrorThreshold = 50, bigDropThreshold = 40 } = {},
  nowIso = new Date().toISOString()
) {
  const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(item.id);
  const historyRows = db
    .prepare(
      'SELECT price, recorded_at FROM price_history WHERE product_id = ? ORDER BY recorded_at DESC LIMIT 120'
    )
    .all(item.id);

  const prevPrice = existing ? existing.current_price : item.current_price;
  const metrics = evaluatePricing({
    currentPrice: item.current_price,
    originalPrice: item.original_price || item.current_price,
    prevPrice,
    historyRows,
    priceErrorDropThreshold: priceErrorThreshold,
    bigDropThreshold,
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
        median_price_7d = ?,
        min_price_all = ?,
        max_price_all = ?,
        discount_pct = ?,
        drop_from_avg_pct = ?,
        drop_from_prev_pct = ?,
        savings_amount = ?,
        is_price_error = ?,
        price_error_reason = ?,
        is_historical_low = ?,
        deal_tag = ?,
        stock_status = ?,
        source = ?,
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
      metrics.medianPrice7d,
      metrics.minPriceAll,
      metrics.maxPriceAll,
      metrics.discountPct,
      metrics.dropFromAvgPct,
      metrics.dropFromPrevPct,
      metrics.savingsAmount,
      metrics.isPriceError,
      metrics.priceErrorReason,
      metrics.isHistoricalLow,
      metrics.dealTag,
      item.stock_status || existing.stock_status,
      item.source || existing.source,
      nowIso,
      item.id
    );
  } else {
    db.prepare(`
      INSERT INTO products (
        id, title, brand, category, delivery_type, image_url, product_url,
        original_price, current_price, prev_price, avg_price_30d, median_price_7d,
        min_price_all, max_price_all, discount_pct, drop_from_avg_pct, drop_from_prev_pct,
        savings_amount, is_price_error, price_error_reason, is_historical_low, deal_tag,
        rating, review_count, stock_status, source, is_favorite, is_hidden,
        first_seen_at, last_scanned_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      item.id,
      item.title,
      item.brand || '',
      item.category || '金盒特價',
      item.delivery_type || '火箭速配',
      item.image_url || '/images/gan_charger.jpg',
      item.product_url || 'https://www.tw.coupang.com/',
      metrics.originalPrice,
      metrics.currentPrice,
      metrics.prevPrice,
      metrics.avgPrice30d,
      metrics.medianPrice7d,
      metrics.minPriceAll,
      metrics.maxPriceAll,
      metrics.discountPct,
      metrics.dropFromAvgPct,
      metrics.dropFromPrevPct,
      metrics.savingsAmount,
      metrics.isPriceError,
      metrics.priceErrorReason,
      metrics.isHistoricalLow,
      metrics.dealTag,
      item.rating || 0,
      item.review_count || 0,
      item.stock_status || '有現貨',
      item.source || 'partners_api',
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

export function syncWatchlistStatuses(nowIso = new Date().toISOString()) {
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
        .prepare('SELECT * FROM products WHERE title LIKE ? ORDER BY current_price ASC LIMIT 1')
        .get(`%${wl.keyword}%`);
    }

    if (matched) {
      const hitTarget = wl.target_price && matched.current_price <= wl.target_price;
      const status = hitTarget
        ? '已達目標價'
        : matched.is_price_error
          ? '疑似標錯價'
          : matched.deal_tag !== '一般監控'
            ? matched.deal_tag
            : '監控中';
      updateWl.run(matched.current_price, matched.id, status, nowIso, wl.id);
    } else {
      updateWl.run(wl.current_price, wl.product_id, wl.status || '監控中', nowIso, wl.id);
    }
  }
}

/**
 * Executes a real scan cycle (official Coupang Partners API or public watchlist check).
 * Never generates fake/simulated prices.
 */
export async function runScan(triggerType = 'scheduled') {
  if (isScanning) {
    return { skipped: true, message: '目前已有掃描任務正在進行中' };
  }

  isScanning = true;
  const startedAt = new Date().toISOString();
  const settings = getSettings();
  const mode = settings.scan_mode || 'partners_api';
  const priceErrorThreshold = Number(settings.price_error_drop_threshold) || 50;
  const bigDropThreshold = Number(settings.big_drop_threshold) || 40;

  let itemsScanned = 0;
  let dropsFound = 0;
  let priceErrorsFound = 0;
  let notificationsSent = 0;
  let status = 'success';
  const notes = [];
  const updatedProducts = [];

  try {
    const hasKeys = Boolean(settings.partners_access_key && settings.partners_secret_key);

    if (mode === 'partners_api' || hasKeys) {
      if (!hasKeys) {
        status = 'awaiting_keys';
        notes.push(
          '尚未設定 Coupang Partners 官方分潤 API 金鑰（Access Key / Secret Key），請前往「API 與推播設定」完成串接。'
        );
      } else {
        const watchlistRows = db.prepare('SELECT keyword FROM watchlist').all();
        const settingKeywords = (settings.partners_keywords || DEFAULT_SCAN_KEYWORDS.join(','))
          .split(/[,，\n]/)
          .map((k) => k.trim())
          .filter(Boolean);
        const mergedKeywords = [
          ...watchlistRows.map((w) => w.keyword).filter(Boolean),
          ...settingKeywords,
        ];

        const apiRes = await runPartnersApiScan({
          accessKey: settings.partners_access_key,
          secretKey: settings.partners_secret_key,
          subId: settings.partners_sub_id || 'coupangradar',
          apiBase: settings.partners_api_base || 'https://api-gateway.coupang.com',
          market: settings.partners_market || 'TW',
          keywords: mergedKeywords,
        });

        for (const item of apiRes.items) {
          const saved = upsertProductSnapshot(
            item,
            { priceErrorThreshold, bigDropThreshold },
            startedAt
          );
          updatedProducts.push(saved);
          itemsScanned += 1;
          if (saved.deal_tag !== '一般監控') dropsFound += 1;
          if (saved.is_price_error) priceErrorsFound += 1;
        }

        if (apiRes.blocked) {
          status = itemsScanned > 0 ? 'partial' : 'blocked';
        }
        notes.push(apiRes.message);
      }
    } else if (mode === 'public_web') {
      const watchlist = db.prepare('SELECT * FROM watchlist').all();
      const webRes = await runPublicWebScan(watchlist);
      for (const item of webRes.items) {
        const saved = upsertProductSnapshot(
          item,
          { priceErrorThreshold, bigDropThreshold },
          startedAt
        );
        updatedProducts.push(saved);
        itemsScanned += 1;
        if (saved.deal_tag !== '一般監控') dropsFound += 1;
        if (saved.is_price_error) priceErrorsFound += 1;
      }
      if (webRes.blocked) status = 'blocked';
      notes.push(webRes.message);
    }

    syncWatchlistStatuses(startedAt);

    // Dispatch Discord / Telegram alerts for genuine drops only
    const alertRes = await dispatchProductAlerts(updatedProducts, settings);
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
      notes.join('｜') || '完成掃描',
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

  // If API keys are already present via env vars and DB is empty, run initial real scan immediately
  const prodCount = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  if (prodCount === 0 && settings.partners_access_key && settings.partners_secret_key) {
    runScan('startup').catch((err) => {
      console.error('[Scheduler] Startup scan failed:', err);
    });
  }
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
    mode: settings.scan_mode || 'partners_api',
    partnersConfigured: Boolean(settings.partners_access_key && settings.partners_secret_key),
    intervalMinutes: activeIntervalMinutes,
    lastRunAt,
    nextRunAt,
  };
}
