import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Info,
  Save,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { api } from '../api.js';

export function SettingsView({ scanLogs = [], onSaved, notify }) {
  const [form, setForm] = useState(null);
  const [saving, setSaving] = useState(false);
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
      await api.updateSettings(form);
      await onSaved();
      notify('設定已儲存，排程引擎已即時套用！', 'success');
    } catch (err) {
      notify(err.message, 'error');
    } finally {
      setSaving(false);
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
          <strong>安全與合規提醒：完全不需要提供你的酷澎帳號密碼。</strong>
          <br />
          公開商品價格不需要登入個人買家帳號。若部署在自宅電腦或 NAS 網路環境，可切換為「混合雙軌」或「公開網頁掃描」模式定時檢視追蹤連結；若遇到酷澎流量保護機制，系統會自動停止抓取並保留歷史資料，不會嘗試繞過驗證。
        </div>
      </div>

      <form onSubmit={handleSave}>
        <div className="section-card">
          <h2 className="section-heading">每 30 分鐘掃描排程與標錯價判定</h2>
          <p className="section-desc">
            自訂後端自動巡檢頻率、資料擷取來源與「疑似標錯價」警報靈敏度。
          </p>

          <div className="form-grid">
            <div className="form-field">
              <label className="field-label" htmlFor="set-mode">
                資料掃描模式
              </label>
              <select
                id="set-mode"
                className="text-input"
                value={form.scan_mode}
                onChange={(e) => updateField('scan_mode', e.target.value)}
              >
                <option value="hybrid">混合雙軌模式（公開追蹤連結＋即時動態模擬）</option>
                <option value="public_web">僅公開網頁掃描（部署於自家電腦／NAS 推薦）</option>
                <option value="demo">純模擬預覽模式（測試介面與走勢圖用）</option>
              </select>
            </div>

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
              <label className="field-label" htmlFor="set-threshold">
                疑似標錯價判定門檻：較均價驟降 ≥ {form.price_error_drop_threshold}%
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
          </div>
        </div>

        <div className="section-card">
          <h2 className="section-heading">Discord / Telegram 即時降價推播</h2>
          <p className="section-desc">
            掃描到疑似標錯價或超過折扣門檻的商品時，第一時間透過 Webhook 傳送商品卡片與搶購連結到你的手機。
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
                  value={form.discord_webhook_url}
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
                value={form.telegram_bot_token}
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
                  placeholder="例如：987654321 或 -100123456789"
                  value={form.telegram_chat_id}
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

      <div className="section-card">
        <h2 className="section-heading">排程掃描歷史紀錄</h2>
        <p className="section-desc">
          顯示最近每次自動或手動掃描的執行狀態、偵測到的降價與異常標錯價數量。
        </p>

        <div className="data-table-wrap">
          <table className="data-table">
            <thead>
              <tr>
                <th>執行時間</th>
                <th>觸發</th>
                <th>模式</th>
                <th>更新件數</th>
                <th>標錯價</th>
                <th>推播數</th>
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
                    ? '完成'
                    : log.status === 'partial'
                      ? '部分完成'
                      : log.status === 'blocked'
                        ? '遇流量保護'
                        : '例外';
                return (
                  <tr key={log.id}>
                    <td className="tabular" style={{ whiteSpace: 'nowrap', fontSize: 12.5 }}>
                      {new Date(log.finished_at).toLocaleString('zh-TW', {
                        month: '2-digit',
                        day: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                        second: '2-digit',
                      })}
                    </td>
                    <td>{log.trigger_type === 'scheduled' ? '排程' : log.trigger_type === 'manual' ? '手動' : '啟動'}</td>
                    <td>
                      <span className="badge badge-cat">{log.mode}</span>
                    </td>
                    <td className="tabular">{log.items_scanned}</td>
                    <td className="tabular" style={{ color: 'var(--accent-red)', fontWeight: 700 }}>
                      {log.price_errors_found}
                    </td>
                    <td className="tabular">{log.notifications_sent}</td>
                    <td>
                      <span className={`status-pill ${pill}`}>
                        {log.status === 'success' ? <CheckCircle2 size={12} /> : <Info size={12} />}
                        {statusLabel}
                      </span>
                    </td>
                    <td style={{ fontSize: 12.5, color: 'var(--text-secondary)', maxWidth: 340 }}>
                      {log.message}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
