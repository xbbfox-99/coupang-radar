import {
  AlertTriangle,
  Clock,
  ExternalLink,
  EyeOff,
  Flame,
  Heart,
  Plane,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { formatRelativeTime, formatTWD } from '../api.js';
import { Sparkline } from './Sparkline.jsx';

export function ProductCard({ product, onOpen, onToggleFavorite, onToggleHide }) {
  const isError = Boolean(product.is_price_error);
  const isLow = Boolean(product.is_historical_low);
  const isBigDrop = product.deal_tag === '大降價';
  const isFav = Boolean(product.is_favorite);
  const discountRound = Math.round(product.discount_pct || 0);
  const hasRealDrop = discountRound > 0 && product.original_price > product.current_price;

  return (
    <article
      className="product-card"
      id={`product-card-${product.id}`}
      onClick={() => onOpen(product)}
    >
      <div className="card-media">
        <img
          src={product.image_url}
          alt={product.title}
          className="card-image"
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={(e) => {
            if (!e.currentTarget.dataset.fallback) {
              e.currentTarget.dataset.fallback = '1';
              e.currentTarget.src = '/images/gan_charger.jpg';
            }
          }}
        />

        {hasRealDrop && (
          <div className={`card-discount-pill ${discountRound < 35 ? 'moderate' : ''}`}>
            {isError && <AlertTriangle size={13} />}
            <span>便宜 {discountRound}%</span>
          </div>
        )}

        <div className="card-quick-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className={`icon-action-btn ${isFav ? 'favorited' : ''}`}
            title={isFav ? '取消收藏' : '加入收藏'}
            aria-label={isFav ? '取消收藏' : '加入收藏'}
            onClick={() => onToggleFavorite(product)}
          >
            <Heart size={16} fill={isFav ? 'currentColor' : 'none'} />
          </button>
          <button
            type="button"
            className="icon-action-btn"
            title="隱藏已看過的商品"
            aria-label="隱藏已看過的商品"
            onClick={() => onToggleHide(product)}
          >
            <EyeOff size={16} />
          </button>
        </div>

        {isError && (
          <div className="card-error-ribbon">
            <AlertTriangle size={13} />
            <span>疑似標錯價 · {product.price_error_reason}</span>
          </div>
        )}
      </div>

      <div className="card-body">
        <div className="card-badges">
          {isError && (
            <span className="badge" style={{ background: 'var(--accent-red-soft)', color: 'var(--accent-red)' }}>
              <AlertTriangle size={11} /> 疑似標錯價
            </span>
          )}
          {isLow && !isError && (
            <span className="badge badge-low">
              <TrendingDown size={11} /> 歷史新低
            </span>
          )}
          {isBigDrop && (
            <span className="badge" style={{ background: 'var(--accent-amber-soft)', color: 'var(--accent-amber)' }}>
              <Flame size={11} /> 大降價
            </span>
          )}
          {product.delivery_type === '火箭跨境' ? (
            <span className="badge badge-global">
              <Plane size={11} /> 火箭跨境
            </span>
          ) : product.delivery_type === '火箭速配' ? (
            <span className="badge badge-rocket">
              <Zap size={11} /> 火箭速配
            </span>
          ) : null}
          <span className="badge badge-cat">{product.category}</span>
        </div>

        <h3 className="card-title">{product.title}</h3>

        <div className="card-price-block">
          <div>
            <div className="price-current">{formatTWD(product.current_price)}</div>
            {hasRealDrop ? (
              <div className="price-original">近期價 {formatTWD(product.original_price)}</div>
            ) : (
              <div style={{ fontSize: 11.5, color: 'var(--text-muted)', marginTop: 3 }}>
                已記錄基準價 · 持續追蹤降幅
              </div>
            )}
          </div>
          <Sparkline points={product.sparkline} isPriceError={isError} />
        </div>

        <div className="card-savings">
          {hasRealDrop ? (
            <span className="savings-amount">現省 {formatTWD(product.savings_amount)}</span>
          ) : (
            <span style={{ color: 'var(--text-muted)' }}>真實即時售價</span>
          )}
          <span className="tabular" style={{ fontSize: 11.5 }}>
            均價 {formatTWD(product.avg_price_30d)}
          </span>
        </div>

        <div className="card-footer">
          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={12} />
            {formatRelativeTime(product.last_scanned_at)}確認
          </span>

          <a
            href={product.product_url}
            target="_blank"
            rel="noopener noreferrer"
            className="card-ext-link"
            onClick={(e) => e.stopPropagation()}
          >
            去酷澎搶 <ExternalLink size={11} />
          </a>
        </div>
      </div>
    </article>
  );
}
