import {
  AlertTriangle,
  ExternalLink,
  EyeOff,
  Heart,
  Plane,
  Star,
  TrendingDown,
  Zap,
} from 'lucide-react';
import { formatTWD } from '../api.js';
import { Sparkline } from './Sparkline.jsx';

export function ProductCard({ product, onOpen, onToggleFavorite, onToggleHide }) {
  const isError = Boolean(product.is_price_error);
  const isLow = Boolean(product.is_historical_low);
  const isFav = Boolean(product.is_favorite);
  const discountRound = Math.round(product.discount_pct || 0);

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

        <div className={`card-discount-pill ${discountRound < 40 ? 'moderate' : ''}`}>
          {isError && <AlertTriangle size={13} />}
          <span>-{discountRound}%</span>
        </div>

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
          {product.delivery_type === '火箭跨境' ? (
            <span className="badge badge-global">
              <Plane size={11} /> 火箭跨境
            </span>
          ) : (
            <span className="badge badge-rocket">
              <Zap size={11} /> 火箭速配
            </span>
          )}
          {isLow && (
            <span className="badge badge-low">
              <TrendingDown size={11} /> 歷史新低
            </span>
          )}
          <span className="badge badge-cat">{product.category}</span>
        </div>

        <h3 className="card-title">{product.title}</h3>

        <div className="card-price-block">
          <div>
            <div className="price-current">{formatTWD(product.current_price)}</div>
            <div className="price-original">原價 {formatTWD(product.original_price)}</div>
          </div>
          <Sparkline points={product.sparkline} isPriceError={isError} />
        </div>

        <div className="card-savings">
          <span className="savings-amount">現省 {formatTWD(product.savings_amount)}</span>
          <span className="tabular" style={{ fontSize: 11.5 }}>
            均價 {formatTWD(product.avg_price_30d)}
          </span>
        </div>

        <div className="card-footer">
          <span className="rating-wrap">
            <Star size={12} className="star-icon" />
            {Number(product.rating || 4.8).toFixed(1)}
            <span style={{ color: 'var(--text-muted)', fontWeight: 400 }}>
              ({Number(product.review_count || 0).toLocaleString('zh-TW')})
            </span>
          </span>

          <a
            href={product.product_url}
            target="_blank"
            rel="noopener noreferrer"
            className="card-ext-link"
            onClick={(e) => e.stopPropagation()}
          >
            逛酷澎 <ExternalLink size={11} />
          </a>
        </div>
      </div>
    </article>
  );
}
