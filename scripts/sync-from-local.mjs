#!/usr/bin/env node
/**
 * Taiwan Local IP Sync Script for Coupang Radar
 *
 * Why this script exists:
 * If your cloud host (e.g., Render US datacenter) receives HTTP 403 from Coupang Partners API,
 * run this script from your Taiwan computer / NAS (or cron every 30 min) to fetch 100% real
 * products from Coupang Partners API using your local Taiwan IP and push them directly to your
 * cloud Render radar website.
 *
 * Usage:
 *   COUPANG_ACCESS_KEY="xxx" \
 *   COUPANG_SECRET_KEY="yyy" \
 *   RADAR_URL="https://coupang-radar.onrender.com" \
 *   node scripts/sync-from-local.mjs
 */

import {
  runPartnersApiScan,
  DEFAULT_SCAN_KEYWORDS,
} from '../server/collectors/coupangPartnersCollector.js';

const accessKey = process.env.COUPANG_ACCESS_KEY;
const secretKey = process.env.COUPANG_SECRET_KEY;
const radarUrl = (process.env.RADAR_URL || 'https://coupang-radar.onrender.com').replace(
  /\/+$/,
  ''
);
const cronSecret = process.env.CRON_SECRET || '';
const subId = process.env.COUPANG_SUB_ID || 'coupangradar';
const market = process.env.COUPANG_MARKET || 'TW';
const keywords = (process.env.COUPANG_KEYWORDS || DEFAULT_SCAN_KEYWORDS.join(','))
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

if (!accessKey || !secretKey) {
  console.error('❌ 請先設定 COUPANG_ACCESS_KEY 與 COUPANG_SECRET_KEY 環境變數');
  process.exit(1);
}

console.log(`🔎 開始從本機網路呼叫酷澎官方分潤 API (Market=${market})…`);
const scanRes = await runPartnersApiScan({
  accessKey,
  secretKey,
  subId,
  market,
  keywords,
});

if (scanRes.blocked && scanRes.items.length === 0) {
  console.error(`❌ 酷澎 API 拒絕連線：${scanRes.message}`);
  process.exit(1);
}

console.log(`✅ 取得 ${scanRes.items.length} 件真實酷澎商品，正在同步至 ${radarUrl}/api/import…`);

// Upload in batches of 80 items
const batchSize = 80;
let totalImported = 0;
for (let i = 0; i < scanRes.items.length; i += batchSize) {
  const batch = scanRes.items.slice(i, i + batchSize);
  const res = await fetch(`${radarUrl}/api/import`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(cronSecret ? { 'x-cron-secret': cronSecret } : {}),
    },
    body: JSON.stringify({ items: batch, source: 'partners_api' }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    console.error(`❌ 同步失敗 (HTTP ${res.status}):`, data.error || data);
    process.exit(1);
  }
  totalImported += data.importedCount || 0;
}

console.log(`🎉 同步完成！共更新 ${totalImported} 件真實商品到你的雲端雷達站。`);
