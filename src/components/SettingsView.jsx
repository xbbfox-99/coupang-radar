import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  ExternalLink,
  Info,
  KeyRound,
  PlugZap,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';

export function SettingsView({ scanLogs = [], onSaved, onRunScan, notify }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
  const [testingPartners, setTestingPartners] = useState(false);
  const [testingChannel, setTestingChannel] = useState('');

  useEffect(() => {
    api
      .getSettings()
      .then((res) => setForm(res.settings))
      .catch((err) => notify(err.message, 'error'));
  }, [notify]);

  if (!form) {
    return <div className="section-card">載入設定中…</div>;
  }

  function updateField(key, value) {
    setForm((prev) => ({ ...prev, [key]: String(value) }));
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api.updateSettings(form);
      setForm(res.settings);
      await onSaved();
      notify('設定已儲存！現在可以點「測試官方 API 連線」或「立即掃描」抓取真實商品。', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
    }
  }

  async function handleTestPartners() {
    setTestingPartners(true);
    try {
      const res = await api.testPartnersApi({
        partners_access_key: form.partners_access_key,
        partners_secret_key: form.partners_secret_key,
        partners_sub_id: form.partners_sub_id,
        partners_market: form.partners_market,
        partners_api_base: form.partners_api_base,
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setTestingPartners(false);
    }
  }

  async function handleTest(channel) {
    setTestingChannel(channel);
    try {
      const res = await api.testNotification({
        channel,
        discord_webhook_url: form.discord_webhook_url,
        telegram_bot_token: form.telegram_bot_token,
        telegram_chat_id: form.telegram_chat_id,
      });
      notify(res.message, 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setTestingChannel('');
    }
  }

  return (
    <div>
      <div className="info-banner">
        <ShieldCheck size={20} style={{ flexShrink: 0, marginTop: 2 }} />
        <div>
          <strong>100% 真實官方資料・絕不索取個人登入密碼</strong>
          <br />
          本雷達已全面移除模擬假資料，只顯示透過 <strong>台灣酷澎官方分潤 API（Coupang Partners API）</strong> 抓回來的真實商品、官方實圖與即時售價。
          若部署在 Render 免費方案，建議將 <code>COUPANG_ACCESS_KEY</code> 與 <code>COUPANG_SECRET_KEY</code> 同時填入 Render 的 <strong>Environment</strong> 環境變數，避免免費主機重啟後需要重填。
        </div>
      </div>

      <form onSubmit={handleSave}>
        {/* Coupang Partners Official API Card */}
        <div className="section-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', gap: 12, flexWrap: 'wrap', marginBottom: 14 }}>
            <div>
              <h2 className="section-heading" style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <KeyRound size={19} />
                酷澎官方分潤 API 金鑰（Coupang Partners API）
              </h2>
              <p className="section-desc" style={{ marginBottom: 0 }}>
                免費加入{' '}
                <a
                  href="https://partners.tw.coupang.com"
                  target="_blank"
                  rel="noopener noreferrer"
                  style={{ color: 'var(--accent-blue)', textDecoration: 'underline', fontWeight: 600 }}
                >
                  partners.tw.coupang.com <ExternalLink size={12} style={{ verticalAlign: 'middle' }} />
                </a>{' '}
                → 點選上方「工具 → Partners API」即可直接複製兩把金鑰（免公司行號、免等待審核）。
              </p>
            </div>
            <span className={`status-pill ${form.partners_configured ? 'success' : 'warn'}`}>
              {form.partners_configured
                ? form.has_env_partners_keys
                  ? '✅ 已由環境變數載入金鑰'
                  : '✅ 已設定 API 金鑰'
                : '⚠️ 尚未設定 API 金鑰'}
            </span>
          </div>

          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="set-cp-access">
                Access Key（存取金鑰）
              </label>
              <input
                id="set-cp-access"
                type="text"
                className="text-input tabular"
                placeholder="貼上 Partners 後台的 Access Key"
                value={form.partners_access_key || ''}
                onChange={(e) => updateField('partners_access_key', e.target.value)}
                disabled={form.has_env_partners_keys}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-cp-secret">
                Secret Key（秘密金鑰）
              </label>
              <input
                id="set-cp-secret"
                type="password"
                className="text-input tabular"
                placeholder="貼上 Partners 後台的 Secret Key"
                value={form.partners_secret_key || ''}
                onChange={(e) => updateField('partners_secret_key', e.target.value)}
                disabled={form.has_env_partners_keys}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-cp-subid">
                Sub ID（選填，追蹤識別碼）
              </label>
              <input
                id="set-cp-subid"
                type="text"
                className="text-input"
                placeholder="例如：coupangradar"
                value={form.partners_sub_id || ''}
                onChange={(e) => updateField('partners_sub_id', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-cp-market">
                市場區域（台灣固定選 TW）
              </label>
              <select
                id="set-cp-market"
                className="text-input"
                value={form.partners_market || 'TW'}
                onChange={(e) => updateField('partners_market', e.target.value)}
              >
                <option value="TW">TW（台灣酷澎）</option>
                <option value="KR">KR（韓國酷澎）</option>
              </select>
            </div>

            <div className="form-field full">
              <label className="field-label" htmlFor="set-cp-keywords">
                每次額外掃描的熱門關鍵字（用逗號分隔，系統會自動合併 15 大分類熱銷與金盒特價）
              </label>
              <input
                id="set-cp-keywords"
                type="text"
                className="text-input"
                placeholder="衛生紙,尿布,咖啡豆,吹風機,葉黃素,洗衣球,益生菌,貓砂"
                value={form.partners_keywords || ''}
                onChange={(e) => updateField('partners_keywords', e.target.value)}
              />
            </div>
          </div>

          <div style={{ marginTop: 16, display: 'flex', gap: 10, flexWrap: 'wrap' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} />
              {saving ? '儲存中…' : '儲存金鑰與設定'}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={testingPartners}
              onClick={handleTestPartners}
            >
              <PlugZap size={15} />
              {testingPartners ? '測試連線中…' : '測試官方 API 連線'}
            </button>
            {form.partners_configured && onRunScan && (
              <button
                type="button"
                className="btn btn-danger"
                onClick={onRunScan}
              >
                立即開始真實全站掃描
              </button>
            )}
          </div>
        </div>

        {/* Schedule & Threshold Card */}
        <div className="section-card">
          <h2 className="section-heading">每 30 分鐘掃描排程與真實降價判定</h2>
          <p className="section-desc">
            所有折扣皆以系統實際記錄的歷史價格計算（不採用酷澎劃線原價），累積 2 次以上掃描後會自動標出標錯價、歷史新低與大降價。
          </p>

          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="set-interval">
                自動掃描間隔（分鐘）
              </label>
              <select
                id="set-interval"
                className="text-input"
                value={form.scan_interval_minutes}
                onChange={(e) => updateField('scan_interval_minutes', e.target.value)}
              >
                <option value="15">每 15 分鐘</option>
                <option value="30">每 30 分鐘（推薦）</option>
                <option value="60">每 60 分鐘</option>
              </select>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-cooldown">
                同一商品重複推播冷卻時間（小時）
              </label>
              <input
                id="set-cooldown"
                type="number"
                min="1"
                max="72"
                className="text-input tabular"
                value={form.notify_cooldown_hours}
                onChange={(e) => updateField('notify_cooldown_hours', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-threshold">
                「疑似標錯價」判定：短時間內價格驟降 ≥ {form.price_error_drop_threshold}%
              </label>
              <input
                id="set-threshold"
                type="range"
                min="30"
                max="80"
                step="5"
                value={form.price_error_drop_threshold}
                onChange={(e) => updateField('price_error_drop_threshold', e.target.value)}
                style={{ accentColor: 'var(--accent-red)', marginTop: 8 }}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-bigdrop">
                「大降價」判定：低於近 7 日常見價 ≥ {form.big_drop_threshold || 40}%
              </label>
              <input
                id="set-bigdrop"
                type="range"
                min="20"
                max="70"
                step="5"
                value={form.big_drop_threshold || 40}
                onChange={(e) => updateField('big_drop_threshold', e.target.value)}
                style={{ accentColor: 'var(--accent-amber)', marginTop: 8 }}
              />
            </div>
          </div>
        </div>

        {/* Discord / Telegram Webhooks */}
        <div className="section-card">
          <h2 className="section-heading">Discord / Telegram 即時降價推播</h2>
          <p className="section-desc">
            掃描到疑似標錯價或超過折扣門檻的真實商品時，第一時間傳送通知到你的手機。
          </p>

          <div className="form-grid">
            <div className="form-field full">
              <div className="switch-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>啟用 Discord Webhook 推播</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    在 Discord 頻道「編輯頻道 → 整合 → Webhook」複製連結貼上即可
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={form.enable_discord === 'true'}
                  onChange={(e) => updateField('enable_discord', e.target.checked)}
                />
              </div>
            </div>

            <div className="form-field full">
              <label className="field-label" htmlFor="set-discord-url">
                Discord Webhook URL
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  id="set-discord-url"
                  type="url"
                  className="text-input"
                  placeholder="https://discord.com/api/webhooks/..."
                  value={form.discord_webhook_url || ''}
                  onChange={(e) => updateField('discord_webhook_url', e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={testingChannel === 'discord'}
                  onClick={() => handleTest('discord')}
                >
                  <Send size={14} />
                  {testingChannel === 'discord' ? '發送中…' : '測試推播'}
                </button>
              </div>
            </div>

            <div className="form-field full" style={{ marginTop: 8 }}>
              <div className="switch-row">
                <div>
                  <div style={{ fontWeight: 700, fontSize: 14 }}>啟用 Telegram Bot 推播</div>
                  <div style={{ fontSize: 12.5, color: 'var(--text-muted)' }}>
                    透過 @BotFather 建立機器人取得 Token，並填入你的個人或群組 Chat ID
                  </div>
                </div>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={form.enable_telegram === 'true'}
                  onChange={(e) => updateField('enable_telegram', e.target.checked)}
                />
              </div>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-tg-token">
                Telegram Bot Token
              </label>
              <input
                id="set-tg-token"
                type="password"
                className="text-input"
                placeholder="123456789:ABCdefGHIjklMNO..."
                value={form.telegram_bot_token || ''}
                onChange={(e) => updateField('telegram_bot_token', e.target.value)}
              />
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-tg-chat">
                Telegram Chat ID
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <input
                  id="set-tg-chat"
                  type="text"
                  className="text-input tabular"
                  placeholder="例如：987654321"
                  value={form.telegram_chat_id || ''}
                  onChange={(e) => updateField('telegram_chat_id', e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={testingChannel === 'telegram'}
                  onClick={() => handleTest('telegram')}
                >
                  <Send size={14} />
                  {testingChannel === 'telegram' ? '發送中…' : '測試'}
                </button>
              </div>
            </div>

            <div className="form-field">
              <label className="field-label" htmlFor="set-notify-disc">
                推播最低降價門檻：≥ {form.notify_min_discount}% OFF
              </label>
              <input
                id="set-notify-disc"
                type="range"
                min="20"
                max="80"
                step="5"
                value={form.notify_min_discount}
                onChange={(e) => updateField('notify_min_discount', e.target.value)}
                style={{ accentColor: 'var(--accent-red)', marginTop: 8 }}
              />
            </div>

            <div className="form-field" style={{ justifyContent: 'center' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 9, cursor: 'pointer', fontSize: 13.5, fontWeight: 600 }}>
                <input
                  type="checkbox"
                  className="switch-input"
                  checked={form.notify_price_error_only === 'true'}
                  onChange={(e) => updateField('notify_price_error_only', e.target.checked)}
                />
                只推播「疑似標錯價」商品（避免一般促銷打擾）
              </label>
            </div>
          </div>

          <div style={{ marginTop: 20, display: 'flex', justifyContent: 'flex-end' }}>
            <button type="submit" className="btn btn-primary" disabled={saving}>
              <Save size={15} />
              {saving ? '儲存中…' : '儲存所有設定'}
            </button>
          </div>
        </div>
      </form>

      {/* Scan Logs */}
      <div className="section-card">
        <h2 className="section-heading">排程掃描歷史紀錄</h2>
        <p className="section-desc">
          顯示最近每次自動或手動掃描的執行結果、抓取件數與任何錯誤細節。
        </p>

        {scanLogs.length === 0 ? (
          <p style={{ color: 'var(--text-muted)', fontSize: 13.5 }}>尚無掃描紀錄。</p>
        ) : (
          <div className="data-table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>執行時間</th>
                  <th>觸發</th>
                  <th>模式</th>
                  <th>掃描件數</th>
                  <th>標錯價</th>
                  <th>狀態</th>
                  <th>備註</th>
                </tr>
              </thead>
              <tbody>
                {scanLogs.map((log) => {
                  const pill =
                    log.status === 'success'
                      ? 'success'
                      : log.status === 'blocked' || log.status === 'error'
                        ? 'alert'
                        : 'warn';
                  const statusLabel =
                    log.status === 'success'
                      ? '成功'
                      : log.status === 'awaiting_keys'
                        ? '待設定金鑰'
                        : log.status === 'partial'
                          ? '部分完成'
                          : log.status === 'blocked'
                            ? 'IP 受限'
                            : '例外';
                  return (
                    <tr key={log.id}>
                      <td className="tabular" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                        {new Date(log.finished_at).toLocaleString('zh-TW', {
                          month: '2-digit',
                          day: '2-digit',
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </td>
                      <td>
                        {log.trigger_type === 'scheduled'
                          ? '排程'
                          : log.trigger_type === 'manual'
                            ? '手動'
                            : log.trigger_type === 'import'
                              ? '本機同步'
                              : '啟動'}
                      </td>
                      <td>
                        <span className="badge badge-cat">{log.mode}</span>
                      </td>
                      <td className="tabular">{log.items_scanned}</td>
                      <td className="tabular" style={{ color: 'var(--accent-red)', fontWeight: 700 }}>
                        {log.price_errors_found}
                      </td>
                      <td>
                        <span className={`status-pill ${pill}`}>
                          {log.status === 'success' ? <CheckCircle2 size={12} /> : <Info size={12} />}
                          {statusLabel}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 380 }}>
                        {log.message}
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
