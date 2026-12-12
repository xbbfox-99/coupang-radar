import { useState } from 'react';
import {
  BellRing,
  ExternalLink,
  Plus,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, formatRelativeTime, formatTWD } from '../api.js';

const CATEGORIES = [
  '3C電玩',
  '居家家電',
  '日用母嬰',
  '食品飲料',
  '保健美妝',
  '廚房餐廚',
  '火箭跨境',
];

const SAMPLE_FEED = JSON.stringify(
  [
    {
      title: 'Nintendo 任天堂 Switch Pro 原廠無線控制器 黑色 台灣公司貨',
      brand: 'Nintendo',
      category: '3C電玩',
      delivery_type: '火箭速配',
      original_price: 2090,
      current_price: 890,
      image_url: '/images/gan_charger.jpg',
      product_url: 'https://www.tw.coupang.com/np/search?q=Switch+Pro+控制器',
    },
    {
      title: 'UCC 職人的珈琲 金質重焙咖啡豆 400g x 4包超值組',
      brand: 'UCC',
      category: '食品飲料',
      delivery_type: '火箭速配',
      original_price: 1480,
      current_price: 599,
      image_url: '/images/coffee_beans.jpg',
      product_url: 'https://www.tw.coupang.com/np/search?q=UCC+職人的珈琲+咖啡豆',
    },
  ],
  null,
  2
);

export function WatchlistView({ items = [], onRefresh, onOpenProductById, notify }) {
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [category, setCategory] = useState('3C電玩');
  const [targetPrice, setTargetPrice] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const [showImport, setShowImport] = useState(false);
  const [feedJson, setFeedJson] = useState(SAMPLE_FEED);
  const [importing, setImporting] = useState(false);

  async function handleAdd(e) {
    e.preventDefault();
    if (!title.trim() && !url.trim()) {
      notify('請輸入商品名稱／關鍵字，或貼上酷澎商品網址', 'error');
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.addWatchlistItem({
        title: title.trim(),
        url: url.trim(),
        keyword: title.trim(),
        category,
        targetPrice: targetPrice ? Number(targetPrice) : null,
      });
      setTitle('');
      setUrl('');
      setTargetPrice('');
      await onRefresh();
      notify(res.note || '已加入追蹤清單，將隨每 30 分鐘排程自動巡檢', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDelete(id) {
    try {
      await api.deleteWatchlistItem(id);
      await onRefresh();
      notify('已移除追蹤項目');
    } catch (err) {
      notify(err.message, 'error');
    }
  }

  async function handleImport() {
    setImporting(true);
    try {
      const parsed = JSON.parse(feedJson);
      const list = Array.isArray(parsed) ? parsed : parsed.items;
      if (!Array.isArray(list)) {
        throw new Error('JSON 格式需為商品陣列 [...]');
      }
      const res = await api.importFeedItems(list);
      await onRefresh();
      notify(`已成功匯入 ${res.importedCount} 件商品並完成標錯價分析！`, 'success');
    } catch (err) {
      notify(`匯入失敗：${err.message}`, 'error');
    } finally {
      setImporting(false);
    }
  }

  return (
    <div>
      <div className="section-card">
        <h2 className="section-heading">新增自訂酷澎追蹤商品</h2>
        <p className="section-desc">
          貼上台灣酷澎公開商品連結（tw.coupang.com）或輸入想盯的關鍵字與目標價，每 30 分鐘掃描時會自動比對降價與異常低價。
        </p>

        <form onSubmit={handleAdd} className="form-grid">
          <div className="form-field">
            <label className="field-label" htmlFor="wl-title">
              商品名稱或關鍵字
            </label>
            <input
              id="wl-title"
              type="text"
              className="text-input"
              placeholder="例如：AirPods 4、幫寶適一級幫、Dyson 吹風機"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="wl-category">
              商品類別
            </label>
            <select
              id="wl-category"
              className="text-input"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="wl-url">
              酷澎商品網址（選填）
            </label>
            <input
              id="wl-url"
              type="url"
              className="text-input"
              placeholder="https://www.tw.coupang.com/vp/products/..."
              value={url}
              onChange={(e) => setUrl(e.target.value)}
            />
          </div>

          <div className="form-field">
            <label className="field-label" htmlFor="wl-target">
              目標通知價 NT$（選填）
            </label>
            <input
              id="wl-target"
              type="number"
              min="1"
              className="text-input tabular"
              placeholder="例如：3500"
              value={targetPrice}
              onChange={(e) => setTargetPrice(e.target.value)}
            />
          </div>

          <div className="form-field full" style={{ flexDirection: 'row', gap: 10 }}>
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              <Plus size={16} />
              {submitting ? '加入並檢查中…' : '加入每 30 分鐘追蹤'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setShowImport((v) => !v)}
            >
              <Upload size={15} />
              {showImport ? '收合外部 Feed 匯入' : '匯入外部商品 Feed / JSON'}
            </button>
          </div>
        </form>
      </div>

      {showImport && (
        <div className="section-card">
          <h3 className="section-heading">外部商品 Feed / Coupang Partners 資料匯入</h3>
          <p className="section-desc">
            若你有申請 Coupang Partners 聯盟行銷或其他合法比價資料源，可直接透過此處或 <code>POST /api/import</code> 批次寫入商品，系統會自動計算歷史均價與疑似標錯價。
          </p>
          <textarea
            className="textarea-input"
            value={feedJson}
            onChange={(e) => setFeedJson(e.target.value)}
          />
          <div style={{ marginTop: 12, display: 'flex', gap: 10 }}>
            <button
              type="button"
              className="btn btn-danger"
              disabled={importing}
              onClick={handleImport}
            >
              <Upload size={15} />
              {importing ? '匯入分析中…' : '立即匯入雷達並分析降價'}
            </button>
          </div>
        </div>
      )}

      <div className="section-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h2 className="section-heading" style={{ marginBottom: 2 }}>
              目前追蹤清單 ({items.length})
            </h2>
            <p className="section-desc" style={{ marginBottom: 0 }}>
              當商品低於目標價或出現異常暴跌時，將標示為紅／綠燈並觸發推播。
            </p>
          </div>
        </div>

        {items.length === 0 ? (
          <div className="empty-state" style={{ padding: 36 }}>
            <BellRing size={28} />
            <h3>目前還沒有追蹤項目</h3>
            <p>從上方新增酷澎商品網址，或在商品詳情頁點擊「加入追蹤清單」。</p>
          </div>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>追蹤商品</th>
                  <th>類別</th>
                  <th>目前偵測價</th>
                  <th>目標通知價</th>
                  <th>狀態</th>
                  <th>上次檢查</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const statusClass =
                    item.status === '已達目標價'
                      ? 'success'
                      : item.status === '疑似標錯價'
                        ? 'alert'
                        : 'neutral';
                  return (
                    <tr key={item.id}>
                      <td style={{ maxWidth: 320 }}>
                        <div style={{ fontWeight: 600 }}>{item.title}</div>
                        {item.url && (
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            style={{
                              fontSize: 12,
                              color: 'var(--text-muted)',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: 4,
                              marginTop: 2,
                            }}
                          >
                            開啟酷澎連結 <ExternalLink size={11} />
                          </a>
                        )}
                      </td>
                      <td>
                        <span className="badge badge-cat">{item.category}</span>
                      </td>
                      <td className="tabular" style={{ fontWeight: 700, color: 'var(--accent-red)' }}>
                        {item.current_price ? formatTWD(item.current_price) : '待下次掃描'}
                      </td>
                      <td className="tabular">
                        {item.target_price ? formatTWD(item.target_price) : '不限'}
                      </td>
                      <td>
                        <span className={`status-pill ${statusClass}`}>{item.status}</span>
                      </td>
                      <td style={{ color: 'var(--text-muted)', fontSize: 12.5 }}>
                        {formatRelativeTime(item.last_checked_at)}
                      </td>
                      <td>
                        <div style={{ display: 'flex', gap: 6 }}>
                          {item.product_id && (
                            <button
                              type="button"
                              className="btn btn-secondary btn-sm"
                              onClick={() => onOpenProductById(item.product_id)}
                            >
                              看走勢
                            </button>
                          )}
                          <button
                            type="button"
                            className="btn btn-ghost btn-sm"
                            onClick={() => handleDelete(item.id)}
                            title="移除追蹤"
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
