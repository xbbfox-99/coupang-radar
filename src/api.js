const API_BASE = '/api';

async function request(path, options = {}) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `請求失敗 (${res.status})`);
  }
  return data;
}

export const api = {
  getStatus: () => request('/status'),
  getCategories: () => request('/categories'),
  getProducts: (params = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== '' && v !== undefined && v !== null) {
        qs.set(k, String(v));
      }
    });
    return request(`/products?${qs.toString()}`);
  },
  getProductDetail: (id) => request(`/products/${encodeURIComponent(id)}`),
  updateProductFlags: (id, flags) =>
    request(`/products/${encodeURIComponent(id)}/flags`, {
      method: 'PATCH',
      body: JSON.stringify(flags),
    }),
  resetHiddenProducts: () => request('/products/reset-hidden', { method: 'POST' }),
  triggerScan: () => request('/scan', { method: 'POST' }),
  getScanLogs: () => request('/scan-logs'),
  getWatchlist: () => request('/watchlist'),
  addWatchlistItem: (payload) =>
    request('/watchlist', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteWatchlistItem: (id) =>
    request(`/watchlist/${id}`, {
      method: 'DELETE',
    }),
  importFeedItems: (items) =>
    request('/import', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
  getSettings: () => request('/settings'),
  updateSettings: (settings) =>
    request('/settings', {
      method: 'PUT',
      body: JSON.stringify(settings),
    }),
  testPartnersApi: (payload) =>
    request('/partners/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    }),
  testNotification: (payload) =>
    request('/notifications/test', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

export function formatTWD(value) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '—';
  return `NT$ ${Math.round(Number(value)).toLocaleString('zh-TW')}`;
}

export function formatRelativeTime(iso) {
  if (!iso) return '尚未掃描';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(iso).getTime()) / 1000));
  if (diffSec < 60) return '剛剛';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)} 分鐘前`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)} 小時前`;
  return new Date(iso).toLocaleDateString('zh-TW', { month: 'numeric', day: 'numeric' });
}
