import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  Bookmark,
  Clock,
  ExternalLink,
  Eye,
  Flame,
  Heart,
  KeyRound,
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
  const [activeTab, setActiveTab] = useState('radar');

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
  const [dealTag, setDealTag] = useState('全部'); // 全部 | 異常優惠 | 疑似標錯價 | 歷史新低 | 大降價
  const [sort, setSort] = useState('discount_desc');
  const [minDiscount, setMinDiscount] = useState(0);
  const [minPrice, setMinPrice] = useState('');
  const [maxPrice, setMaxPrice] = useState('');
  const [deliveryType, setDeliveryType] = useState('全部');
  const [spotlightCollapsed, setSpotlightCollapsed] = useState(false);

  const [selectedProduct, setSelectedProduct] = useState(null);
  const [toast, setToast] = useState(null);
  const [countdownText, setCountdownText] = useState('30:00');

  const notify = useCallback((message, type = 'default') => {
    setToast({ message, type, id: Date.now() });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4200);
    return () => clearTimeout(t);
  }, [toast]);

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
        dealTag: activeTab === 'favorites' ? '全部' : dealTag,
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
    dealTag,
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
        if (log?.status === 'awaiting_keys') {
          notify('尚未設定酷澎官方分潤 API 金鑰，請先到「API 與推播設定」填入！', 'error');
          setActiveTab('settings');
        } else if (log?.status === 'blocked' || log?.status === 'error') {
          notify(log.message || '掃描失敗，請檢查掃描紀錄', 'error');
        } else {
          notify(
            `真實掃描完成！更新 ${log?.items_scanned || 0} 件酷澎商品，異常優惠 ${
              log?.drops_found || 0
            } 件`,
            'success'
          );
          setActiveTab('radar');
        }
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
      notify(nextFav ? '已加入我的收藏' : '已取消收藏');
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
      const target = Math.max(10, Math.round(product.current_price * 0.85));
      await api.addWatchlistItem({
        title: product.title,
        url: product.product_url,
        keyword: product.title.slice(0, 12),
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
    setDealTag('全部');
    setSort('discount_desc');
    setMinDiscount(0);
    setMinPrice('');
    setMaxPrice('');
    setDeliveryType('全部');
  }

  const hasActiveFilters = useMemo(
    () =>
      selectedCategory !== '全部' ||
      dealTag !== '全部' ||
      search.trim() !== '' ||
      minDiscount > 0 ||
      minPrice !== '' ||
      maxPrice !== '' ||
      deliveryType !== '全部',
    [selectedCategory, dealTag, search, minDiscount, minPrice, maxPrice, deliveryType]
  );

  const stats = statusData?.stats || {};
  const partnersConfigured = Boolean(statusData?.scheduler?.partnersConfigured);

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
                <span className="brand-sub">COUPANG PARTNERS API · 真實即時價</span>
              </div>
            </div>

            <div className="header-search">
              <Search size={16} className="header-search-icon" />
              <input
                id="global-search-input"
                type="text"
                className="header-search-input"
                placeholder="搜尋真實酷澎商品名稱、品牌、關鍵字…"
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
                <span>自訂追蹤關鍵字</span>
                <span className="nav-tab-badge">{stats.watchlistCount || 0}</span>
              </button>

              <button
                id="tab-settings"
                type="button"
                className={`nav-tab ${activeTab === 'settings' ? 'active' : ''}`}
                onClick={() => setActiveTab('settings')}
              >
                <Settings size={15} />
                <span>API 與推播設定</span>
                {!partnersConfigured && (
                  <span className="nav-tab-badge alert">待設定</span>
                )}
              </button>
            </div>
          </div>
        </nav>
      </header>

      <main className="main-content">
        <div className="container">
          {activeTab === 'radar' && (
            <>
              {/* Onboarding banner when no real products scanned yet */}
              {stats.totalProducts === 0 ? (
                <section className="section-card" style={{ padding: '32px 28px' }}>
                  <div style={{ display: 'flex', alignItems: 'flex-start', gap: 16, flexWrap: 'wrap' }}>
                    <div className="spotlight-icon" style={{ width: 46, height: 46, borderRadius: 14 }}>
                      <KeyRound size={24} />
                    </div>
                    <div style={{ flex: 1, minWidth: 260 }}>
                      <h2 style={{ margin: '0 0 8px', fontSize: 21, fontWeight: 800 }}>
                        {partnersConfigured
                          ? '官方 API 金鑰已就緒！按下「立即掃描」開始抓取真實酷澎商品'
                          : '零假資料模式：接上酷澎官方分潤 API（免費 3 分鐘），開始掃描 100% 真實價格'}
                      </h2>
                      <p style={{ margin: '0 0 18px', color: 'var(--text-secondary)', fontSize: 14.5, lineHeight: 1.65 }}>
                        本站已移除所有模擬示範資料。比照「蕭貪日記」做法，串接台灣酷澎官方 <strong>Coupang Partners API</strong> 後，每 30 分鐘會自動掃描<strong>金盒特價、15 大分類熱銷與你的自訂關鍵字</strong>，並以實際記錄的歷史價格抓出真正的標錯價、歷史新低與大降價！
                      </p>

                      <div className="metrics-grid" style={{ marginBottom: 20 }}>
                        <div className="metric-box">
                          <div className="metric-label">Step 1（免費免公司）</div>
                          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                            用酷澎帳號加入分潤計畫
                          </div>
                        </div>
                        <div className="metric-box">
                          <div className="metric-label">Step 2（免等審核）</div>
                          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                            後台「工具 → Partners API」複製金鑰
                          </div>
                        </div>
                        <div className="metric-box">
                          <div className="metric-label">Step 3（立即開掃）</div>
                          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                            貼進「API 與推播設定」或 Render 環境變數
                          </div>
                        </div>
                        <div className="metric-box">
                          <div className="metric-label">3 種真實標籤</div>
                          <div style={{ fontSize: 13.5, fontWeight: 700, marginTop: 4 }}>
                            疑似標錯價 · 歷史新低 · 大降價
                          </div>
                        </div>
                      </div>

                      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
                        {partnersConfigured ? (
                          <button
                            type="button"
                            className="btn btn-danger"
                            disabled={scanning}
                            onClick={handleManualScan}
                          >
                            <RefreshCw size={15} className={scanning ? 'spin' : ''} />
                            {scanning ? '正在呼叫酷澎官方 API…' : '立即執行首次真實掃描'}
                          </button>
                        ) : (
                          <>
                            <a
                              href="https://partners.tw.coupang.com"
                              target="_blank"
                              rel="noopener noreferrer"
                              className="btn btn-danger"
                            >
                              前往酷澎分潤後台拿金鑰 <ExternalLink size={14} />
                            </a>
                            <button
                              type="button"
                              className="btn btn-primary"
                              onClick={() => setActiveTab('settings')}
                            >
                              <KeyRound size={15} />
                              我拿到金鑰了，去設定頁填入
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                </section>
              ) : (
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
                              短時間內價格驟降 ≥ 50%，價格與庫存隨時變動，看到喜歡的建議立即確認
                            </p>
                          </div>
                        </div>

                        <div style={{ display: 'flex', gap: 8 }}>
                          <button
                            type="button"
                            className={`btn btn-sm ${dealTag === '疑似標錯價' ? 'btn-danger' : 'btn-secondary'}`}
                            onClick={() =>
                              setDealTag((v) => (v === '疑似標錯價' ? '全部' : '疑似標錯價'))
                            }
                          >
                            {dealTag === '疑似標錯價' ? '顯示全部' : '下方只看標錯價'}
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
                                  便宜 {Math.round(item.discount_pct)}% · {item.price_error_reason}
                                </span>
                                <div className="spotlight-name">{item.title}</div>
                                <div className="spotlight-price-row">
                                  <span className="spotlight-price">
                                    {formatTWD(item.current_price)}
                                  </span>
                                  <div className="spotlight-price-meta">
                                    <span className="spotlight-avg">
                                      近期價 {formatTWD(item.original_price)}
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
                                      去酷澎搶 <ExternalLink size={11} />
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

                  {/* Filter & Sort Toolbar */}
                  <section className="filter-panel" aria-label="排序與篩選條件">
                    <div className="filter-row">
                      <div className="filter-toggles">
                        <button
                          type="button"
                          className={`toggle-pill ${dealTag === '異常優惠' ? 'active-red' : ''}`}
                          onClick={() =>
                            setDealTag((v) => (v === '異常優惠' ? '全部' : '異常優惠'))
                          }
                        >
                          <Flame size={14} />
                          全部降價異常 ({stats.activeDealsCount || 0})
                        </button>

                        <button
                          type="button"
                          className={`toggle-pill ${dealTag === '疑似標錯價' ? 'active-red' : ''}`}
                          onClick={() =>
                            setDealTag((v) => (v === '疑似標錯價' ? '全部' : '疑似標錯價'))
                          }
                        >
                          <AlertTriangle size={14} />
                          疑似標錯價 ({stats.priceErrorCount || 0})
                        </button>

                        <button
                          type="button"
                          className={`toggle-pill ${dealTag === '歷史新低' ? 'active-green' : ''}`}
                          onClick={() =>
                            setDealTag((v) => (v === '歷史新低' ? '全部' : '歷史新低'))
                          }
                        >
                          <TrendingDown size={14} />
                          歷史新低 ({stats.historicalLowCount || 0})
                        </button>

                        <button
                          type="button"
                          className={`toggle-pill ${dealTag === '大降價' ? 'active-red' : ''}`}
                          onClick={() =>
                            setDealTag((v) => (v === '大降價' ? '全部' : '大降價'))
                          }
                        >
                          <Flame size={14} />
                          大降價 ({stats.bigDropCount || 0})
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
                          <option value="savings_desc">現省金額最高</option>
                          <option value="price_asc">價格由低到高</option>
                          <option value="newest">最新確認時間</option>
                        </select>
                      </div>
                    </div>

                    <div className="filter-sliders-row">
                      <div className="slider-control">
                        <SlidersHorizontal size={14} />
                        <span>最低降幅門檻</span>
                        <input
                          id="discount-slider"
                          type="range"
                          min="0"
                          max="70"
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
                      共顯示 <strong>{products.length}</strong> 件真實酷澎商品
                      {selectedCategory !== '全部' && ` · 類別「${selectedCategory}」`}
                    </div>
                    <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                      上次掃描：{formatRelativeTime(statusData?.scheduler?.lastRunAt)} · 歷史價累積越多，標錯價與歷史新低判定越準確
                    </div>
                  </div>

                  {loading ? (
                    <div className="empty-state">
                      <RefreshCw size={28} className="spin" />
                      <h3>正在載入最新真實商品…</h3>
                    </div>
                  ) : products.length === 0 ? (
                    <div className="empty-state">
                      <Search size={30} />
                      <h3>目前篩選條件下沒有符合的商品</h3>
                      <p>若是剛完成首次掃描，需等待後續幾次每 30 分鐘掃描累積歷史價差，才會出現「歷史新低」或「大降價」標籤。</p>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ marginTop: 12 }}
                        onClick={resetAllFilters}
                      >
                        顯示全部已收錄真實商品
                      </button>
                    </div>
                  ) : (
                    <section className="product-grid" aria-label="酷澎真實商品清單">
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
                    你按愛心收藏的商品會集中在這裡，方便比價與追蹤歷史低價。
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
              onRunScan={handleManualScan}
              notify={notify}
            />
          )}
        </div>
      </main>

      <footer
        style={{
          borderTop: '1px solid var(--border-subtle)',
          padding: '18px 0 28px',
          fontSize: 12,
          color: 'var(--text-muted)',
          textAlign: 'center',
        }}
      >
        <div className="container">
          本網站透過 Coupang Partners 官方 API 取得商品即時價格；商品連結可能含分潤，不影響你的購買價格。實際結帳價與庫存以酷澎官網為準。
        </div>
      </footer>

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
