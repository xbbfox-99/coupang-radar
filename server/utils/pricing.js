/**
 * Computes discount metrics, historical comparison, and pricing error detection.
 */
export function evaluatePricing({
  currentPrice,
  originalPrice,
  prevPrice,
  historyPrices = [],
  priceErrorDropThreshold = 50,
}) {
  const safeCurrent = Math.max(1, Math.round(Number(currentPrice) || 1));
  const safeOriginal = Math.max(
    safeCurrent,
    Math.round(Number(originalPrice) || safeCurrent)
  );
  const safePrev = Math.max(1, Math.round(Number(prevPrice) || safeCurrent));

  const allSeries = [...historyPrices.filter((p) => p > 0), safeCurrent];
  // Compute 30-day average excluding the current sudden outlier if we have enough points
  const baselineSeries =
    historyPrices.length >= 3 ? historyPrices.filter((p) => p > 0) : allSeries;
  const avgPrice30d = Math.round(
    baselineSeries.reduce((sum, p) => sum + p, 0) / baselineSeries.length
  );

  const minPriceAll = Math.min(...allSeries);
  const maxPriceAll = Math.max(...allSeries, safeOriginal);

  const discountPct = Number(
    (((safeOriginal - safeCurrent) / safeOriginal) * 100).toFixed(1)
  );
  const dropFromAvgPct =
    avgPrice30d > 0
      ? Number((((avgPrice30d - safeCurrent) / avgPrice30d) * 100).toFixed(1))
      : 0;
  const dropFromPrevPct =
    safePrev > 0
      ? Number((((safePrev - safeCurrent) / safePrev) * 100).toFixed(1))
      : 0;
  const savingsAmount = Math.max(0, safeOriginal - safeCurrent);

  const isHistoricalLow = safeCurrent <= minPriceAll;

  let isPriceError = false;
  let priceErrorReason = '';

  const threshold = Number(priceErrorDropThreshold) || 50;

  if (dropFromPrevPct >= threshold) {
    isPriceError = true;
    priceErrorReason = `半小時內驟降 ${Math.round(dropFromPrevPct)}%`;
  } else if (dropFromAvgPct >= threshold) {
    isPriceError = true;
    priceErrorReason = `較30日均價暴跌 ${Math.round(dropFromAvgPct)}%`;
  } else if (discountPct >= 68 && dropFromAvgPct >= Math.max(38, threshold - 12)) {
    isPriceError = true;
    priceErrorReason = `異常超低價（${Math.round(discountPct)}% OFF 且遠低均價）`;
  }

  return {
    currentPrice: safeCurrent,
    originalPrice: safeOriginal,
    prevPrice: safePrev,
    avgPrice30d,
    minPriceAll,
    maxPriceAll,
    discountPct,
    dropFromAvgPct,
    dropFromPrevPct,
    savingsAmount,
    isHistoricalLow: isHistoricalLow ? 1 : 0,
    isPriceError: isPriceError ? 1 : 0,
    priceErrorReason,
  };
}
