import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  ExternalLink,
  EyeOff,
  Heart,
  Plane,
  TrendingDown,
  X,
  Zap,
} from 'lucide-react';
import { api, formatRelativeTime, formatTWD } from '../api.js';
import { PriceHistoryChart } from './PriceHistoryChart.jsx';

export function ProductDetailModal({
  product,
  onClose,
  onToggleFavorite,
  onToggleHide,
  onAddToWatchlist,
}) {
  const [detail, setDetail] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!product) return;
    let active = true;
    setLoading(true);
    api
      .getProductDetail(product.id)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch(() => {
        if (active) setDetail({ product, history: [] });
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      active = false;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [product, onClose]);

  if (!product) return null;

  const p = detail?.product || product;
  const history = detail?.history || [];
  const isError = Boolean(p.is_price_error);
  const isFav = Boolean(p.is_favorite);

  return (
    <div className="modal-backdrop" onClick={onClose} role="dialog" aria-modal="true">
      <div className="modal-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span className="badge badge-cat">{p.category}</span>
            <span style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
              最後掃描：{formatRelativeTime(p.last_scanned_at)}
            </span>
          </div>
          <button
            type="button"
            className="modal-close-btn"
            onClick={onClose}
            aria-label="關閉視窗"
          >
            <X size={18} />
          </button>
        </div>

        <div className="modal-body">
          <div className="detail-top">
            <img
              src={p.image_url}
              alt={p.title}
              className="detail-photo"
              referrerPolicy="no-referrer"
              onError={(e) => {
                if (!e.currentTarget.dataset.fallback) {
                  e.currentTarget.dataset.fallback = '1';
                  e.currentTarget.src = '/images/gan_charger.jpg';
                }
              }}
            />

            <div className="detail-info">
              <div className="card-badges">
                {p.delivery_type === '火箭跨境' ? (
                  <span className="badge badge-global">
                    <Plane size={12} /> 火箭跨境
                  </span>
                ) : (
                  <span className="badge badge-rocket">
                    <Zap size={12} /> 火箭速配
                  </span>
                )}
                {Boolean(p.is_historical_low) && (
                  <span className="badge badge-low">
                    <TrendingDown size={12} /> 歷史新低價
                  </span>
                )}
                <span className="badge badge-cat">{p.stock_status || '有現貨'}</span>
              </div>

              <h2 className="detail-title">{p.title}</h2>

              {isError && (
                <div className="detail-alert-box">
                  <AlertTriangle size={17} />
                  <span>疑似標錯價警報：{p.price_error_reason}</span>
                </div>
              )}

              <div className="metrics-grid">
                <div className="metric-box">
                  <div className="metric-label">目前特價</div>
                  <div className="metric-value red">{formatTWD(p.current_price)}</div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">降價幅度</div>
                  <div className="metric-value red">-{Math.round(p.discount_pct)}%</div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">30 日均價</div>
                  <div className="metric-value">{formatTWD(p.avg_price_30d)}</div>
                </div>
                <div className="metric-box">
                  <div className="metric-label">歷史最低</div>
                  <div className="metric-value green">{formatTWD(p.min_price_all)}</div>
                </div>
              </div>

              <div className="detail-actions">
                <a
                  href={p.product_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-danger"
                >
                  前往酷澎查看商品 <ExternalLink size={15} />
                </a>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onToggleFavorite(p)}
                >
                  <Heart size={15} fill={isFav ? '#dc2626' : 'none'} color={isFav ? '#dc2626' : 'currentColor'} />
                  {isFav ? '已收藏' : '加入收藏'}
                </button>

                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => onAddToWatchlist(p)}
                >
                  <BookmarkPlus size={15} />
                  加入追蹤清單
                </button>

                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => {
                    onToggleHide(p);
                    onClose();
                  }}
                >
                  <EyeOff size={15} />
                  隱藏此商品
                </button>
              </div>
            </div>
          </div>

          {loading ? (
            <div className="chart-section" style={{ textAlign: 'center', padding: 36 }}>
              載入歷史價格走勢中…
            </div>
          ) : (
            <PriceHistoryChart
              history={history}
              avgPrice={p.avg_price_30d}
              isPriceError={isError}
            />
          )}
        </div>
      </div>
    </div>
  );
}
