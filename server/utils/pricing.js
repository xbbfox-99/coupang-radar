/**
 * Real-price anomaly detection engine (never relies on fake strikethrough original prices).
 *
 * Three real deal labels:
 * 1. 疑似標錯價: Price suddenly drops >= threshold% (default 50%) vs the previous recent scan (within ~2 hours)
 * 2. 歷史新低: Lower than all previously recorded prices over the past 30 days (with >= 2 prior snapshots)
 * 3. 大降價: Lower than the 7-day typical (median) price by >= 40% (configurable)
 */

function median(values) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? Math.round((sorted[mid - 1] + sorted[mid]) / 2)
    : sorted[mid];
}

export function evaluatePricing({
  currentPrice,
  originalPrice,
  prevPrice,
  historyRows = [],
  priceErrorDropThreshold = 50,
  bigDropThreshold = 40,
}) {
  const safeCurrent = Math.max(1, Math.round(Number(currentPrice) || 1));
  const safePrev = Math.max(1, Math.round(Number(prevPrice) || safeCurrent));

  const nowMs = Date.now();
  const sevenDaysAgo = nowMs - 7 * 86400 * 1000;
  const thirtyDaysAgo = nowMs - 30 * 86400 * 1000;

  const validHistory = historyRows
    .filter((h) => Number(h.price) > 0)
    .map((h) => ({
      price: Math.round(Number(h.price)),
      ts: h.recorded_at ? new Date(h.recorded_at).getTime() : 0,
    }));

  const priorPrices30d = validHistory
    .filter((h) => !h.ts || h.ts >= thirtyDaysAgo)
    .map((h) => h.price);
  const priorPrices7d = validHistory
    .filter((h) => !h.ts || h.ts >= sevenDaysAgo)
    .map((h) => h.price);

  const hasHistory = priorPrices30d.length >= 1;
  const hasMultiHistory = priorPrices30d.length >= 2;

  // Typical recent price (7-day median preferred, falling back to 30-day avg or current)
  const median7d =
    priorPrices7d.length > 0
      ? median(priorPrices7d)
      : priorPrices30d.length > 0
        ? median(priorPrices30d)
        : safeCurrent;

  const avgPrice30d =
    priorPrices30d.length > 0
      ? Math.round(priorPrices30d.reduce((s, p) => s + p, 0) / priorPrices30d.length)
      : safeCurrent;

  // Reference "recent price" shown as strikethrough = real recorded typical/previous price (or explicit higher original_price if provided by feed)
  const referencePrice = Math.max(
    safeCurrent,
    median7d,
    Math.round(Number(originalPrice) || safeCurrent)
  );

  const priorMin30d = priorPrices30d.length > 0 ? Math.min(...priorPrices30d) : safeCurrent;
  const minPriceAll = Math.min(priorMin30d, safeCurrent);
  const maxPriceAll = Math.max(
    ...(priorPrices30d.length > 0 ? priorPrices30d : [safeCurrent]),
    referencePrice,
    safeCurrent
  );

  const dropFromPrevPct =
    hasHistory && safePrev > 0
      ? Number((((safePrev - safeCurrent) / safePrev) * 100).toFixed(1))
      : 0;

  const dropFromMedian7dPct =
    median7d > 0
      ? Number((((median7d - safeCurrent) / median7d) * 100).toFixed(1))
      : 0;

  const dropFromAvgPct =
    avgPrice30d > 0
      ? Number((((avgPrice30d - safeCurrent) / avgPrice30d) * 100).toFixed(1))
      : 0;

  const discountPct =
    referencePrice > safeCurrent
      ? Number((((referencePrice - safeCurrent) / referencePrice) * 100).toFixed(1))
      : 0;

  const savingsAmount = Math.max(0, referencePrice - safeCurrent);

  const errThreshold = Number(priceErrorDropThreshold) || 50;
  const bigThreshold = Number(bigDropThreshold) || 40;

  let isPriceError = 0;
  let priceErrorReason = '';
  let isHistoricalLow = 0;
  let dealTag = '一般監控';

  // 1. 疑似標錯價：單次掃描（半小時～1小時）突然砍半，或較常見價驟降超過門檻
  if (hasHistory && dropFromPrevPct >= errThreshold) {
    isPriceError = 1;
    dealTag = '疑似標錯價';
    priceErrorReason = `短時間內價格突然驟降 ${Math.round(dropFromPrevPct)}%`;
  } else if (hasMultiHistory && dropFromMedian7dPct >= errThreshold) {
    isPriceError = 1;
    dealTag = '疑似標錯價';
    priceErrorReason = `較近 7 日常見價暴跌 ${Math.round(dropFromMedian7dPct)}%`;
  }

  // 2. 歷史新低：累積至少 2 筆紀錄後，低於過去 30 天最低價（且便宜至少 5% 避免 $1 雜訊）
  if (hasMultiHistory && safeCurrent < priorMin30d && ((priorMin30d - safeCurrent) / priorMin30d) * 100 >= 5) {
    isHistoricalLow = 1;
    if (!isPriceError) {
      dealTag = '歷史新低';
      priceErrorReason = `跌破近 30 日最低價（原最低 NT$ ${priorMin30d.toLocaleString('zh-TW')}）`;
    }
  }

  // 3. 大降價：比近 7 日常見價便宜 4 成以上（或外部匯入顯著低於原價）
  if (dealTag === '一般監控' && dropFromMedian7dPct >= bigThreshold) {
    dealTag = '大降價';
    priceErrorReason = `比近 7 日常見價便宜 ${Math.round(dropFromMedian7dPct)}%`;
  } else if (dealTag === '一般監控' && discountPct >= bigThreshold) {
    dealTag = '大降價';
    priceErrorReason = `較參考價便宜 ${Math.round(discountPct)}%`;
  }

  return {
    currentPrice: safeCurrent,
    originalPrice: referencePrice,
    prevPrice: safePrev,
    avgPrice30d,
    medianPrice7d: median7d,
    minPriceAll,
    maxPriceAll,
    discountPct: Math.max(0, discountPct),
    dropFromAvgPct: Math.max(0, dropFromAvgPct),
    dropFromPrevPct,
    savingsAmount,
    isHistoricalLow,
    isPriceError,
    priceErrorReason,
    dealTag,
  };
}
