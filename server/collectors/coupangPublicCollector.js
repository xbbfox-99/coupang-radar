import * as cheerio from 'cheerio';

/**
 * Respectful, compliant public webpage reader for tw.coupang.com.
 *
 * Important:
 * - Does NOT require or accept personal Coupang login credentials.
 * - Does NOT attempt to bypass Akamai, WAF, or CAPTCHA challenges.
 * - If Coupang responds with 403 / 429 or an access-denied challenge (common on datacenter IPs),
 *   it stops immediately and reports the status clearly so the scheduler can preserve existing data.
 */

const DEFAULT_PUBLIC_URLS = [
  {
    category: '今日特殺',
    url: 'https://www.tw.coupang.com/',
  },
];

function parseNumericPrice(raw) {
  if (typeof raw === 'number') return Math.round(raw);
  if (!raw) return 0;
  const cleaned = String(raw).replace(/[^\d.]/g, '');
  const val = parseFloat(cleaned);
  return Number.isFinite(val) ? Math.round(val) : 0;
}

function isBotProtectionResponse(status, html) {
  if (status === 403 || status === 429 || status === 503) return true;
  if (!html) return true;
  const lower = html.toLowerCase();
  return (
    lower.includes('access denied') ||
    lower.includes('reference #') ||
    lower.includes('captcha') ||
    lower.includes('verify you are human') ||
    lower.includes('akamai')
  );
}

/**
 * Fetches a single public Coupang Taiwan product URL (e.g., from the user's watchlist).
 */
export async function fetchPublicProductUrl(url, fallbackCategory = '3C電玩') {
  try {
    const parsedUrl = new URL(url);
    if (!parsedUrl.hostname.endsWith('coupang.com')) {
      return {
        ok: false,
        blocked: false,
        reason: '僅支援 coupang.com 網域公開商品頁面',
      };
    }

    const res = await fetch(url, {
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
        'Accept-Language': 'zh-TW,zh;q=0.9,en;q=0.8',
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(10000),
    });

    const html = await res.text();
    if (isBotProtectionResponse(res.status, html)) {
      return {
        ok: false,
        blocked: true,
        status: res.status,
        reason: `偵測到酷澎流量保護機制 (HTTP ${res.status})，已遵守規範停止該次自動抓取`,
      };
    }

    const $ = cheerio.load(html);
    let title =
      $('meta[property="og:title"]').attr('content') ||
      $('h1').first().text().trim() ||
      $('title').text().trim();
    let imageUrl = $('meta[property="og:image"]').attr('content') || '';
    let currentPrice = 0;
    let originalPrice = 0;
    let brand = '';

    // 1. Parse standard JSON-LD Product structured data if present
    $('script[type="application/ld+json"]').each((_, el) => {
      try {
        const json = JSON.parse($(el).text());
        const items = Array.isArray(json) ? json : [json];
        for (const node of items) {
          if (node && node['@type'] === 'Product') {
            if (node.name && !title) title = node.name;
            if (node.image && !imageUrl) {
              imageUrl = Array.isArray(node.image) ? node.image[0] : node.image;
            }
            if (node.brand) {
              brand = typeof node.brand === 'string' ? node.brand : node.brand.name || '';
            }
            const offer = Array.isArray(node.offers) ? node.offers[0] : node.offers;
            if (offer) {
              const p = parseNumericPrice(offer.price || offer.lowPrice);
              if (p > 0) currentPrice = p;
              const hi = parseNumericPrice(offer.highPrice);
              if (hi > currentPrice) originalPrice = hi;
            }
          }
        }
      } catch {
        // Ignore malformed JSON-LD block
      }
    });

    // 2. Fallback to OpenGraph / meta price tags
    if (!currentPrice) {
      currentPrice = parseNumericPrice(
        $('meta[property="product:price:amount"]').attr('content') ||
          $('[class*="total-price"], [class*="sale-price"], .price-value').first().text()
      );
    }
    if (!originalPrice) {
      originalPrice =
        parseNumericPrice(
          $('[class*="origin-price"], [class*="base-price"], del').first().text()
        ) || currentPrice;
    }

    if (!title || !currentPrice) {
      return {
        ok: false,
        blocked: false,
        reason: '頁面未包含可公開解析的結構化價格資訊（可能需要從本機住宅 IP 瀏覽）',
      };
    }

    const idMatch = url.match(/products\/(\d+)/);
    const id = idMatch ? `cp-pub-${idMatch[1]}` : `cp-pub-${Buffer.from(url).toString('hex').slice(0, 10)}`;

    return {
      ok: true,
      blocked: false,
      product: {
        id,
        title: title.replace(/\s*\|\s*Coupang.*$/i, '').trim(),
        brand,
        category: fallbackCategory,
        delivery_type: html.includes('火箭跨境') ? '火箭跨境' : '火箭速配',
        image_url: imageUrl || '/images/gan_charger.jpg',
        product_url: url,
        original_price: Math.max(originalPrice, currentPrice),
        current_price: currentPrice,
        source: 'public_web',
      },
    };
  } catch (err) {
    return {
      ok: false,
      blocked: false,
      reason: `公開頁面連線失敗：${err.message}`,
    };
  }
}

/**
 * Attempts a respectful public scan across watchlist URLs and optional public catalog pages.
 */
export async function runPublicWebScan(watchlistUrls = []) {
  const collected = [];
  let blockedCount = 0;
  let lastMessage = '';

  const targets = watchlistUrls.filter((w) => w.url && w.url.includes('coupang.com'));

  if (targets.length === 0) {
    // Probe homepage gently once to check whether current network IP can read public structured listings
    const probe = await fetchPublicProductUrl(DEFAULT_PUBLIC_URLS[0].url, '火箭跨境');
    if (probe.blocked) {
      return {
        items: [],
        blocked: true,
        message: probe.reason,
      };
    }
    return {
      items: [],
      blocked: false,
      message:
        '公開掃描模組就緒：請於「追蹤清單」加入酷澎商品連結，或透過外部 Feed API 匯入大量分類商品。',
    };
  }

  for (const target of targets) {
    const result = await fetchPublicProductUrl(target.url, target.category || '3C電玩');
    if (result.ok && result.product) {
      collected.push({ ...result.product, watchlistId: target.id });
    } else if (result.blocked) {
      blockedCount += 1;
      lastMessage = result.reason;
      // Stop further requests immediately when site traffic protection triggers
      break;
    } else {
      lastMessage = result.reason;
    }
    // Polite delay between requests (1.2s)
    await new Promise((r) => setTimeout(r, 1200));
  }

  return {
    items: collected,
    blocked: blockedCount > 0,
    message:
      collected.length > 0
        ? `成功解析 ${collected.length} 件公開商品${blockedCount ? `（部分遇流量保護已暫停）` : ''}`
        : lastMessage || '未取得新的公開商品更新',
  };
}
