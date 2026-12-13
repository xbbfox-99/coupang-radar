import crypto from 'node:crypto';

/**
 * Official Coupang Partners OpenAPI client (HMAC-SHA256 CEA authentication).
 * Fetches 100% real Taiwan Coupang products, prices, official CDN images, and product links.
 *
 * Supported endpoints:
 * - GoldBox daily deals: /v2/providers/affiliate_open_api/apis/openapi/v1/products/goldbox
 * - Best Categories (15 categories): /v2/providers/affiliate_open_api/apis/openapi/v1/products/bestcategories/{categoryId}
 * - Keyword Search: /v2/providers/affiliate_open_api/apis/openapi/v1/products/search
 */

const DEFAULT_API_BASE = 'https://api-gateway.coupang.com';

export const COUPANG_CATEGORIES = [
  { id: '1014', name: '日用生活' },
  { id: '1012', name: '食品飲料' },
  { id: '1016', name: '家電數碼' },
  { id: '1013', name: '廚房餐廚' },
  { id: '1010', name: '美妝保養' },
  { id: '1011', name: '母嬰用品' },
  { id: '1024', name: '保健營養' },
  { id: '1015', name: '居家家具' },
  { id: '1029', name: '寵物用品' },
  { id: '1017', name: '運動休閒' },
  { id: '1018', name: '車用配件' },
  { id: '1020', name: '玩具愛好' },
  { id: '1021', name: '文具辦公' },
  { id: '1001', name: '女裝時尚' },
  { id: '1002', name: '男裝時尚' },
];

export const DEFAULT_SCAN_KEYWORDS = [
  '衛生紙',
  '尿布',
  '咖啡豆',
  '吹風機',
  '葉黃素',
  '洗衣球',
  '益生菌',
  '沐浴乳',
  '貓砂',
  '快充',
  '除濕機',
  '保溫瓶',
];

function formatCoupangUtcDate(date = new Date()) {
  const yy = String(date.getUTCFullYear()).slice(-2);
  const mm = String(date.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(date.getUTCDate()).padStart(2, '0');
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mi = String(date.getUTCMinutes()).padStart(2, '0');
  const ss = String(date.getUTCSeconds()).padStart(2, '0');
  return `${yy}${mm}${dd}T${hh}${mi}${ss}Z`;
}

export function generateCoupangHmac({ method, path, query = '', accessKey, secretKey }) {
  const datetime = formatCoupangUtcDate();
  const message = `${datetime}${method.toUpperCase()}${path}${query}`;
  const signature = crypto
    .createHmac('sha256', secretKey)
    .update(message, 'utf8')
    .digest('hex');

  return `CEA algorithm=HmacSHA256, access-key=${accessKey}, signed-date=${datetime}, signature=${signature}`;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function callPartnersApi({
  method = 'GET',
  path,
  query = '',
  accessKey,
  secretKey,
  apiBase = DEFAULT_API_BASE,
  market = 'TW',
}) {
  if (!accessKey || !secretKey) {
    throw new Error('尚未設定 Coupang Partners Access Key 與 Secret Key');
  }

  const authorization = generateCoupangHmac({
    method,
    path,
    query,
    accessKey: accessKey.trim(),
    secretKey: secretKey.trim(),
  });

  const cleanBase = (apiBase || DEFAULT_API_BASE).replace(/\/+$/, '');
  const fullUrl = query ? `${cleanBase}${path}?${query}` : `${cleanBase}${path}`;

  const headers = {
    Authorization: authorization,
    'Content-Type': 'application/json;charset=UTF-8',
    Accept: 'application/json',
  };
  if (market) {
    headers['X-MARKET'] = market;
  }

  const res = await fetch(fullUrl, {
    method,
    headers,
    signal: AbortSignal.timeout(15000),
  });

  const text = await res.text();

  // Detect datacenter IP block / HTML error page
  if (res.status === 403 || text.trim().startsWith('<')) {
    const err = new Error(
      `酷澎 API 拒絕存取 (HTTP ${res.status})。若部署在海外雲端機房（如 Render 美國節點），酷澎可能會擋資料中心 IP，可改用專案內附的台灣本機同步腳本 scripts/sync-from-local.mjs 同步真資料。`
    );
    err.code = 'IP_OR_ACCESS_BLOCKED';
    err.httpStatus = res.status;
    throw err;
  }

  let json;
  try {
    json = JSON.parse(text);
  } catch {
    throw new Error(`酷澎 API 回傳非 JSON 格式 (HTTP ${res.status}): ${text.slice(0, 120)}`);
  }

  if (!res.ok || (json.rCode !== undefined && String(json.rCode) !== '0')) {
    const msg = json.rMessage || json.message || `HTTP ${res.status}`;
    const err = new Error(`酷澎 API 錯誤 (${json.rCode ?? res.status}): ${msg}`);
    err.httpStatus = res.status;
    throw err;
  }

  return json;
}

function normalizePartnerProduct(raw, fallbackCategory = '金盒特價') {
  const productId = raw.productId ?? raw.id;
  const price = Math.round(Number(raw.productPrice || 0));
  if (!productId || !raw.productName || price <= 0) return null;

  // Build unique key per product (+ item/vendorItem if present in URL)
  const url = String(raw.productUrl || '').trim();
  const itemMatch = url.match(/itemId=(\d+)/);
  const id = itemMatch ? `cp-${productId}-${itemMatch[1]}` : `cp-${productId}`;

  return {
    id,
    title: String(raw.productName).trim(),
    brand: '',
    category: raw.categoryName ? String(raw.categoryName).trim() : fallbackCategory,
    delivery_type: raw.isRocket ? '火箭速配' : '一般配送',
    image_url: raw.productImage || '/images/gan_charger.jpg',
    product_url: url || `https://www.tw.coupang.com/vp/products/${productId}`,
    original_price: price,
    current_price: price,
    rating: 4.8,
    review_count: 0,
    stock_status: '有現貨',
    source: 'partners_api',
  };
}

/**
 * Tests Coupang Partners API credentials with a single lightweight GoldBox call.
 */
export async function testPartnersConnection(config) {
  const queryParts = ['imageSize=512x512'];
  if (config.subId) queryParts.push(`subId=${encodeURIComponent(config.subId)}`);
  const query = queryParts.join('&');

  const json = await callPartnersApi({
    path: '/v2/providers/affiliate_open_api/apis/openapi/v1/products/goldbox',
    query,
    accessKey: config.accessKey,
    secretKey: config.secretKey,
    apiBase: config.apiBase,
    market: config.market || 'TW',
  });

  const list = Array.isArray(json.data) ? json.data : [];
  return {
    ok: true,
    count: list.length,
    sampleTitle: list[0]?.productName || '',
    samplePrice: list[0]?.productPrice || 0,
  };
}

/**
 * Full real-time scan across GoldBox + 15 Best Categories + custom keywords.
 * Respects Coupang's rate limit (~50 req/min) with polite pacing.
 */
export async function runPartnersApiScan(config) {
  const {
    accessKey,
    secretKey,
    subId = '',
    apiBase = DEFAULT_API_BASE,
    market = 'TW',
    keywords = DEFAULT_SCAN_KEYWORDS,
    categories = COUPANG_CATEGORIES,
  } = config;

  const deduped = new Map();
  const stats = { goldbox: 0, categories: 0, keywords: 0, errors: [] };

  const subParam = subId ? `&subId=${encodeURIComponent(subId)}` : '';

  // 1. GoldBox daily deals
  try {
    const gb = await callPartnersApi({
      path: '/v2/providers/affiliate_open_api/apis/openapi/v1/products/goldbox',
      query: `imageSize=512x512${subParam}`,
      accessKey,
      secretKey,
      apiBase,
      market,
    });
    const list = Array.isArray(gb.data) ? gb.data : [];
    for (const raw of list) {
      const norm = normalizePartnerProduct(raw, '金盒特價');
      if (norm) {
        deduped.set(norm.id, norm);
        stats.goldbox += 1;
      }
    }
  } catch (err) {
    if (err.code === 'IP_OR_ACCESS_BLOCKED') {
      return { items: [], blocked: true, message: err.message, stats };
    }
    stats.errors.push(`金盒特價：${err.message}`);
  }

  // 2. 15 Best Categories
  for (const cat of categories) {
    await sleep(350);
    try {
      const res = await callPartnersApi({
        path: `/v2/providers/affiliate_open_api/apis/openapi/v1/products/bestcategories/${cat.id}`,
        query: `limit=40&imageSize=512x512${subParam}`,
        accessKey,
        secretKey,
        apiBase,
        market,
      });
      const list = Array.isArray(res.data) ? res.data : [];
      for (const raw of list) {
        const norm = normalizePartnerProduct(raw, cat.name);
        if (norm) {
          // Prefer clean Traditional Chinese category label when API returns blank
          if (!norm.category) norm.category = cat.name;
          deduped.set(norm.id, norm);
          stats.categories += 1;
        }
      }
    } catch (err) {
      if (err.code === 'IP_OR_ACCESS_BLOCKED') {
        return {
          items: Array.from(deduped.values()),
          blocked: true,
          message: err.message,
          stats,
        };
      }
      stats.errors.push(`${cat.name}：${err.message}`);
      if (err.httpStatus === 429) {
        await sleep(3000);
      }
    }
  }

  // 3. Keyword searches (user watchlist keywords + hot defaults, capped to stay well under rate limit)
  const cleanKeywords = [...new Set(keywords.map((k) => String(k).trim()).filter(Boolean))].slice(
    0,
    18
  );
  for (const kw of cleanKeywords) {
    await sleep(450);
    try {
      const res = await callPartnersApi({
        path: '/v2/providers/affiliate_open_api/apis/openapi/v1/products/search',
        query: `keyword=${encodeURIComponent(kw)}&limit=15&imageSize=512x512${subParam}`,
        accessKey,
        secretKey,
        apiBase,
        market,
      });
      const list = Array.isArray(res.data?.productData)
        ? res.data.productData
        : Array.isArray(res.data)
          ? res.data
          : [];
      for (const raw of list) {
        const norm = normalizePartnerProduct(raw, '熱搜精選');
        if (norm && !deduped.has(norm.id)) {
          deduped.set(norm.id, norm);
          stats.keywords += 1;
        }
      }
    } catch (err) {
      if (err.code === 'IP_OR_ACCESS_BLOCKED') {
        return {
          items: Array.from(deduped.values()),
          blocked: true,
          message: err.message,
          stats,
        };
      }
      stats.errors.push(`關鍵字「${kw}」：${err.message}`);
      if (err.httpStatus === 429) break;
    }
  }

  const items = Array.from(deduped.values());
  const summary = `官方分潤 API 成功掃描 ${items.length} 件真實商品（金盒 ${stats.goldbox}、分類熱銷 ${stats.categories}、關鍵字 ${stats.keywords}）`;
  return {
    items,
    blocked: false,
    message:
      stats.errors.length > 0
        ? `${summary}；部分警告：${stats.errors.slice(0, 2).join('；')}`
        : summary,
    stats,
  };
}
