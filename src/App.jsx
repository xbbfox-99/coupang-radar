import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  Clock,
  ExternalLink,
  Eye,
  Heart,
  Plane,
  Radar,
  RefreshCw,
  RotateCcw,
  Search,
  Settings,
  SlidersHorizontal,
  TrendingDown,
  X,
  Zap,
} from 'lucide-react';
import { api, formatRelativeTime, formatTWD } from './api.js';
import { ProductCard } from './components/ProductCard.jsx';
import { ProductDetailModal } from './components/ProductDetailModal.jsx';
import { WatchlistView } from './components/WatchlistView.jsx';
import { SettingsView } from './components/SettingsView.jsx';

function formatCountdown(nextRunAt) {
  if (!nextRunAt) return '30:00';
  const diffSec = Math.max(0, Math.floor((new Date(nextRunAt).getTime() - Date.now()) / 1000));
  const mins = Math.floor(diffSec / 60);
  const secs = diffSec % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export default function App() {
  const [activeTab, setActiveTab] = useState('radar'); // radar | favorites | watchlist | settings

  // Data state
  const [statusData, setStatusData] = useState(null);
  const [categoriesData, setCategoriesData] = useState({ total: 0, categories: [] });
  const [products, setProducts] = useState([]);
  const [allErrorItems, setAllErrorItems] = useState([]);
  const [watchlist, setWatchlist] = useState([]);
  const [scanLogs, setScanLogs] = useState([]);
  const [loading, setLoading] = useState(true);
  const [scanning, setScanning] = useState(false);

  // Filter & browsing controls
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('全部');
  const [sort, setSort] = useState('discount_desc');
  const [minDiscount, setMinDiscount] = useState(0);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [onlyPriceError, setOnlyPriceError] = useState(false);
  const [onlyHistoricalLow, setOnlyHistoricalLow] = useState(false);
  const [deliveryType, setDeliveryType] = useState('全部');
  const [spotlightCollapsed, setSpotlightCollapsed] = useState(false);

  // Modal & Toast
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [countdownText, setCountdownText] = useState('30:00');

  const notify = useCallback((message, type = 'default') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3600);
    return () => clearTimeout(t);
  }, [toast]);

  // Live countdown ticker
  useEffect(() => {
    const updateClock = () => {
      setCountdownText(formatCountdown(statusData?.scheduler?.nextRunAt));
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, [statusData?.scheduler?.nextRunAt]);

  const fetchCoreMeta = useCallback(async () => {
    const [st, cats, errs, wl, logs] = await Promise.all([
      api.getStatus(),
      api.getCategories(),
      api.getProducts({ onlyPriceError: true, sort: 'drop_avg_desc' }),
      api.getWatchlist(),
      api.getScanLogs(),
    ]);
    setStatusData(st);
    setCategoriesData(cats);
    setAllErrorItems(errs.products || []);
    setWatchlist(wl.items || []);
    setScanLogs(logs.logs || []);
  }, []);

  const fetchFilteredProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getProducts({
        category: activeTab === 'favorites' ? '全部' : selectedCategory,
        search,
        sort,
        minDiscount: activeTab === 'favorites' ? 0 : minDiscount,
        minPrice: activeTab === 'favorites' ? '' : minPrice,
        maxPrice: activeTab === 'favorites' ? '' : maxPrice,
        onlyPriceError: activeTab === 'favorites' ? false : onlyPriceError,
        onlyHistoricalLow: activeTab === 'favorites' ? false : onlyHistoricalLow,
        deliveryType: activeTab === 'favorites' ? '全部' : deliveryType,
        onlyFavorites: activeTab === 'favorites',
      });
      setProducts(res.products || []);
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [
    activeTab,
    selectedCategory,
    search,
    sort,
    minDiscount,
    minPrice,
    maxPrice,
    onlyPriceError,
    onlyHistoricalLow,
    deliveryType,
    notify,
  ]);

  useEffect(() => {
    fetchCoreMeta().catch((err) => notify(err.message, 'error'));
  }, [fetchCoreMeta, notify]);

  useEffect(() => {
    if (activeTab === 'radar' || activeTab === 'favorites') {
      const debounce = setTimeout(() => {
        fetchFilteredProducts();
      }, 120);
      return () => clearTimeout(debounce);
    }
  }, [activeTab, fetchFilteredProducts]);

  // Auto-refresh UI every 60s so scheduled background 30-min scans show up seamlessly
  useEffect(() => {
    const poll = setInterval(() => {
      fetchCoreMeta().catch(() => {});
      if (activeTab === 'radar' || activeTab === 'favorites') {
        fetchFilteredProducts().catch(() => {});
      }
    }, 60000);
    return () => clearInterval(poll);
  }, [activeTab, fetchCoreMeta, fetchFilteredProducts]);

  async function handleManualScan() {
    setScanning(true);
    try {
      const res = await api.triggerScan();
      await Promise.all([fetchCoreMeta(), fetchFilteredProducts()]);
      if (res.skipped) {
        notify(res.message);
      } else {
        const log = res.log;
        notify(
          `掃描完成！檢查 ${log?.items_scanned || 0} 件商品，目前偵測到 ${
            log?.price_errors_found || 0
          } 件疑似標錯價`,
          'success'
        );
      }
    } catch (err) {
      notify(`掃描失敗：${err.message}`, 'error');
    } finally {
      setScanning(false);
    }
  }

  async function handleToggleFavorite(product) {
    const nextFav = !product.is_favorite;
    try {
      await api.updateProductFlags(product.id, { isFavorite: nextFav });
      setProducts((prev) =>
        activeTab === 'favorites' && !nextFav
          ? prev.filter((p) => p.id !== product.id)
          : prev.map((p) => (p.id === product.id ? { ...p, is_favorite: nextFav ? 1 : 0 } : p))
      );
      if (selectedProduct?.id === product.id) {
        setSelectedProduct((prev) => ({ ...prev, is_favorite: nextFav ? 1 : 0 }));
      }
      await fetchCoreMeta();
      notify(nextFav ? '已加入我的收藏 ❤️' : '已取消收藏');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleToggleHide(product) {
    try {
      await api.updateProductFlags(product.id, { isHidden: true });
      setProducts((prev) => prev.filter((p) => p.id !== product.id));
      await fetchCoreMeta();
      notify('已隱藏此商品（可隨時點「恢復已隱藏」找回）');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleRestoreHidden() {
    try {
      const res = await api.resetHiddenProducts();
      await Promise.all([fetchCoreMeta(), fetchFilteredProducts()]);
      notify(`已恢復 ${res.restored} 件隱藏商品`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleAddToWatchlistFromDetail(product) {
    try {
      const target = Math.max(99, Math.round(product.current_price * 0.9));
      await api.addWatchlistItem({
        title: product.title,
        url: product.product_url,
        keyword: product.brand || product.title.slice(0, 14),
        category: product.category,
        targetPrice: target,
      });
      await fetchCoreMeta();
      notify(`已加入追蹤清單（目標通知價 ${formatTWD(target)}）`, 'success');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleOpenProductById(productId) {
    try {
      const res = await api.getProductDetail(productId);
      if (res.product) setSelectedProduct(res.product);
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  function resetAllFilters() {
    setSearch('');
    setSelectedCategory('全部');
    setSort('discount_desc');
    setMinDiscount(0);
    setMinPrice('');
    setMaxPrice('');
    setOnlyPriceError(false);
    setOnlyHistoricalLow(false);
    setDeliveryType('全部');
  }

  const hasActiveFilters = useMemo(
    () =>
      selectedCategory !== '全部' ||
      search.trim() !== '' ||
      minDiscount > 0 ||
      minPrice !== '' ||
      maxPrice !== '' ||
      onlyPriceError ||
      onlyHistoricalLow ||
      deliveryType !== '全部',
    [
      selectedCategory,
      search,
      minDiscount,
      minPrice,
      maxPrice,
      onlyPriceError,
      onlyHistoricalLow,
      deliveryType,
    ]
  );

  const stats = statusData?.stats || {};

  return (
    <div className="app-shell">
      <header className="top-header">
        <div className="container">
          <div className="header-inner">
            <div
              className="brand-group"
              onClick={() => {
                setActiveTab('radar');
                resetAllFilters();
              }}
            >
              <div className="brand-mark">
                <Radar size={21} />
              </div>
              <div className="brand-text">
                <h1 className="brand-title" style={{ margin: 0 }}>
                  酷澎降價雷達
                </h1>
                <span className="brand-sub">COUPANG TW · 每 30 分鐘掃描</span>
              </div>
            </div>

            <div className="header-search">
              <Search size={16} className="header-search-icon" />
              <input
                id="global-search-input"
                type="text"
                className="header-search-input"
                placeholder="搜尋商品、品牌、型號（例如：AirPods、咖啡豆、吹風機）…"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  if (activeTab !== 'radar' && activeTab !== 'favorites') {
                    setActiveTab('radar');
                  }
                }}
              />
              {search && (
                <button
                  type="button"
                  className="header-search-clear"
                  onClick={() => setSearch('')}
                  aria-label="清除搜尋"
                >
                  <X size={13} />
                </button>
              )}
            </div>

            <div className="header-right">
              <div
                className="scan-status-chip"
                title={`上次掃描：${formatRelativeTime(statusData?.scheduler?.lastRunAt)}`}
              >
                <Clock size={14} />
                <span>下次掃描</span>
                <span className="scan-countdown">{countdownText}</span>
              </div>

              <button
                id="manual-scan-btn"
                type="button"
                className="btn btn-primary"
                disabled={scanning}
                onClick={handleManualScan}
              >
                <RefreshCw size={15} className={scanning ? 'spin' : ''} />
                <span>{scanning ? '掃描中…' : '立即掃描'}</span>
              </button>
            </div>
          </div>
        </div>

        <nav className="nav-bar" aria-label="主導覽列">
          <div className="container">
            <div className="nav-tabs">
              <button
                id="tab-radar"
                type="button"
                className={`nav-tab ${activeTab === 'radar' ? 'active' : ''}`}
                onClick={() => setActiveTab('radar')}
              >
                <TrendingDown size={15} />
                <span>降價雷達</span>
                {stats.priceErrorCount > 0 && (
                  <span className="nav-tab-badge alert">{stats.priceErrorCount} 標錯價</span>
                )}
              </button>

              <button
                id="tab-favorites"
                type="button"
                className={`nav-tab ${activeTab === 'favorites' ? 'active' : ''}`}
                onClick={() => setActiveTab('favorites')}
              >
                <Heart size={15} />
                <span>我的收藏</span>
                <span className="nav-tab-badge">{stats.favoriteCount || 0}</span>
              </button>

              <button
                id="tab-watchlist"
                type="button"
                className={`nav-tab ${activeTab === 'watchlist' ? 'active' : ''}`}
                onClick={() => setActiveTab('watchlist')}
              >
                <Bookmark size={15} />
                <span>自訂追蹤清單</span>
                <span className="nav-tab-badge">{stats.watchlistCount || 0}</span>
              </button>

              <button
                id="tab-settings"
                type="button"
                className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
                onClick={() => setActiveTab('settings')}
              >
                <Settings size={15} />
                <span>推播與排程設定</span>
              </button>
            </div>
          </div>
        </nav>
      </header>

      <main className="main-content">
        <div className="container">
          {activeTab === 'radar' && (
            <>
              {/* 疑似標錯價專屬警報區 */}
              {allErrorItems.length > 0 && (
                <section className="error-spotlight" aria-label="疑似標錯價專屬警報區">
                  <div className="spotlight-header">
                    <div className="spotlight-title-wrap">
                      <div className="spotlight-icon">
                        <AlertTriangle size={18} />
                      </div>
                      <div>
                        <h2 className="spotlight-heading">
                          疑似標錯價警報區（{allErrorItems.length} 件異常暴跌）
                        </h2>
                        <p className="spotlight-sub">
                          系統偵測到售價較 30 日歷史均價驟降 ≥ 50%，建議點擊查看走勢後儘速確認庫存
                        </p>
                      </div>
                    </div>

                    <div style={{ display: 'flex', gap: 8 }}>
                      <button
                        type="button"
                        className={`btn btn-sm ${onlyPriceError ? 'btn-danger' : 'btn-secondary'}`}
                        onClick={() => setOnlyPriceError((v) => !v)}
                      >
                        {onlyPriceError ? '顯示全部商品' : '下方列表只看標錯價'}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={() => setSpotlightCollapsed((v) => !v)}
                      >
                        {spotlightCollapsed ? '展開警報' : '暫時收合'}
                      </button>
                    </div>
                  </div>

                  {!spotlightCollapsed && (
                    <div className="spotlight-grid">
                      {allErrorItems.slice(0, 4).map((item) => (
                        <div
                          key={item.id}
                          className="spotlight-card"
                          onClick={() => setSelectedProduct(item)}
                        >
                          <img
                            src={item.image_url}
                            alt={item.title}
                            className="spotlight-thumb"
                            referrerPolicy="no-referrer"
                            onError={(e) => {
                              if (!e.currentTarget.dataset.fallback) {
                                e.currentTarget.dataset.fallback = '1';
                                e.currentTarget.src = '/images/gan_charger.jpg';
                              }
                            }}
                          />
                          <div className="spotlight-body">
                            <span className="spotlight-reason">
                              -{Math.round(item.discount_pct)}% · {item.price_error_reason}
                            </span>
                            <div className="spotlight-name">{item.title}</div>
                            <div className="spotlight-price-row">
                              <span className="spotlight-price">
                                {formatTWD(item.current_price)}
                              </span>
                              <div className="spotlight-price-meta">
                                <span className="spotlight-avg">
                                  均價 {formatTWD(item.avg_price_30d)}
                                </span>
                                <a
                                  href={item.product_url}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  style={{
                                    fontSize: 12,
                                    fontWeight: 700,
                                    color: 'var(--accent-red)',
                                    display: 'inline-flex',
                                    alignItems: 'center',
                                    gap: 3,
                                    whiteSpace: 'nowrap',
                                  }}
                                  onClick={(e) => e.stopPropagation()}
                                >
                                  去搶購 <ExternalLink size={11} />
                                </a>
                              </div>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* Category Filter Ribbon */}
              <div className="category-ribbon" role="tablist" aria-label="商品類別篩選">
                <button
                  type="button"
                  className={`cat-chip ${selectedCategory === '全部' ? 'active' : ''}`}
                  onClick={() => setSelectedCategory('全部')}
                >
                  <span>全部類別</span>
                  <span className="cat-chip-count">{categoriesData.total || 0}</span>
                </button>

                {(categoriesData.categories || []).map((cat) => (
                  <button
                    key={cat.category}
                    type="button"
                    className={`cat-chip ${selectedCategory === cat.category ? 'active' : ''}`}
                    onClick={() => setSelectedCategory(cat.category)}
                  >
                    <span>{cat.category}</span>
                    <span className="cat-chip-count">{cat.count}</span>
                  </button>
                ))}
              </div>

              {/* Precision Filter & Sort Toolbar */}
              <section className="filter-panel" aria-label="排序與篩選條件">
                <div className="filter-row">
                  <div className="filter-toggles">
                    <button
                      type="button"
                      className={`toggle-pill ${onlyPriceError ? 'active-red' : ''}`}
                      onClick={() => setOnlyPriceError((v) => !v)}
                    >
                      <AlertTriangle size={14} />
                      只看疑似標錯價
                    </button>

                    <button
                      type="button"
                      className={`toggle-pill ${onlyHistoricalLow ? 'active-green' : ''}`}
                      onClick={() => setOnlyHistoricalLow((v) => !v)}
                    >
                      <TrendingDown size={14} />
                      歷史新低
                    </button>

                    <button
                      type="button"
                      className={`toggle-pill ${deliveryType === '火箭速配' ? 'active-blue' : ''}`}
                      onClick={() =>
                        setDeliveryType((v) => (v === '火箭速配' ? '全部' : '火箭速配'))
                      }
                    >
                      <Zap size={14} />
                      火箭速配
                    </button>

                    <button
                      type="button"
                      className={`toggle-pill ${deliveryType === '火箭跨境' ? 'active-blue' : ''}`}
                      onClick={() =>
                        setDeliveryType((v) => (v === '火箭跨境' ? '全部' : '火箭跨境'))
                      }
                    >
                      <Plane size={14} />
                      火箭跨境
                    </button>
                  </div>

                  <div className="sort-group">
                    <label className="sort-label" htmlFor="sort-select">
                      排序方式
                    </label>
                    <select
                      id="sort-select"
                      className="select-input"
                      value={sort}
                      onChange={(e) => setSort(e.target.value)}
                    >
                      <option value="discount_desc">降價幅度最高（預設）</option>
                      <option value="price_error_first">疑似標錯價優先</option>
                      <option value="drop_avg_desc">低於 30 日均價最多</option>
                      <option value="savings_desc">現省金額最高</option>
                      <option value="price_asc">價格由低到高</option>
                      <option value="newest">最新掃描發現</option>
                    </select>
                  </div>
                </div>

                <div className="filter-sliders-row">
                  <div className="slider-control">
                    <SlidersHorizontal size={14} />
                    <span>最低折扣門檻</span>
                    <input
                      id="discount-slider"
                      type="range"
                      min="0"
                      max="75"
                      step="5"
                      value={minDiscount}
                      onChange={(e) => setMinDiscount(Number(e.target.value))}
                    />
                    <span className="slider-value">
                      {minDiscount === 0 ? '不限' : `≥ ${minDiscount}%`}
                    </span>
                  </div>

                  <div className="price-range-control">
                    <span>價格區間 NT$</span>
                    <input
                      type="number"
                      min="0"
                      className="mini-num-input"
                      placeholder="最低"
                      value={minPrice}
                      onChange={(e) => setMinPrice(e.target.value)}
                    />
                    <span>～</span>
                    <input
                      type="number"
                      min="0"
                      className="mini-num-input"
                      placeholder="最高"
                      value={maxPrice}
                      onChange={(e) => setMaxPrice(e.target.value)}
                    />
                  </div>

                  <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
                    {stats.hiddenCount > 0 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-secondary"
                        onClick={handleRestoreHidden}
                      >
                        <Eye size={13} />
                        恢復已隱藏 ({stats.hiddenCount})
                      </button>
                    )}
                    {hasActiveFilters && (
                      <button
                        type="button"
                        className="btn btn-sm btn-ghost"
                        onClick={resetAllFilters}
                      >
                        <RotateCcw size={13} />
                        重設條件
                      </button>
                    )}
                  </div>
                </div>
              </section>

              <div className="results-meta">
                <div className="results-count">
                  共顯示 <strong>{products.length}</strong> 件優惠商品
                  {selectedCategory !== '全部' && ` · 類別「${selectedCategory}」`}
                </div>
                <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                  上次自動掃描：{formatRelativeTime(statusData?.scheduler?.lastRunAt)} · 點擊任一商品卡片查看歷史價格曲線
                </div>
              </div>

              {loading ? (
                <div className="empty-state">
                  <RefreshCw size={28} className="spin" />
                  <h3>正在載入最新降價商品…</h3>
                </div>
              ) : products.length === 0 ? (
                <div className="empty-state">
                  <Search size={30} />
                  <h3>目前條件下沒有符合的商品</h3>
                  <p>可以試著降低折扣門檻、調整價格區間，或重設篩選條件逛逛其他分類。</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginTop: 12 }}
                    onClick={resetAllFilters}
                  >
                    重設全部篩選
                  </button>
                </div>
              ) : (
                <section className="product-grid" aria-label="酷澎降價商品清單">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpen={setSelectedProduct}
                      onToggleFavorite={handleToggleFavorite}
                      onToggleHide={handleToggleHide}
                    />
                  ))}
                </section>
              )}
            </>
          )}

          {activeTab === 'favorites' && (
            <section>
              <div className="results-meta" style={{ marginBottom: 18 }}>
                <div>
                  <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>
                    我的收藏清單 ({products.length})
                  </h2>
                  <p style={{ margin: '4px 0 0', fontSize: 13.5, color: 'var(--text-secondary)' }}>
                    你按愛心收藏的優惠商品會集中在這裡，方便比價與隨時查看歷史低價。
                  </p>
                </div>
              </div>

              {products.length === 0 ? (
                <div className="empty-state">
                  <Heart size={30} />
                  <h3>還沒有收藏任何商品</h3>
                  <p>在「降價雷達」逛街時點擊商品右上角的愛心圖示，就能快速存進來！</p>
                  <button
                    type="button"
                    className="btn btn-primary"
                    style={{ marginTop: 12 }}
                    onClick={() => setActiveTab('radar')}
                  >
                    回降價雷達逛逛
                  </button>
                </div>
              ) : (
                <div className="product-grid">
                  {products.map((product) => (
                    <ProductCard
                      key={product.id}
                      product={product}
                      onOpen={setSelectedProduct}
                      onToggleFavorite={handleToggleFavorite}
                      onToggleHide={handleToggleHide}
                    />
                  ))}
                </div>
              )}
            </section>
          )}

          {activeTab === 'watchlist' && (
            <WatchlistView
              items={watchlist}
              onRefresh={async () => {
                await Promise.all([fetchCoreMeta(), fetchFilteredProducts()]);
              }}
              onOpenProductById={handleOpenProductById}
              notify={notify}
            />
          )}

          {activeTab === 'settings' && (
            <SettingsView
              scanLogs={scanLogs}
              onSaved={fetchCoreMeta}
              notify={notify}
            />
          )}
        </div>
      </main>

      <ProductDetailModal
        product={selectedProduct}
        onClose={() => setSelectedProduct(null)}
        onToggleFavorite={handleToggleFavorite}
        onToggleHide={handleToggleHide}
        onAddToWatchlist={handleAddToWatchlistFromDetail}
      />

      {toast && (
        <div className={`toast ${toast.type}`} role="status">
          <Bell size={16} />
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
