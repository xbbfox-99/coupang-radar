/**
 * Sends Discord & Telegram webhook alerts for price errors and major drops.
 */

function formatTWD(amount) {
  return `NT$ ${Number(amount).toLocaleString('zh-TW')}`;
}

export async function sendDiscordAlert(webhookUrl, product, isTest = false) {
  if (!webhookUrl || !webhookUrl.startsWith('https://')) {
    throw new Error('請輸入有效的 Discord Webhook URL（須以 https:// 開頭）');
  }

  const tag = product.is_price_error
    ? '🚨 疑似標錯價警報'
    : `🔥 狂降 ${Math.round(product.discount_pct)}% 特殺通知`;

  const payload = {
    username: '酷澎降價雷達 Coupang Radar',
    embeds: [
      {
        title: isTest ? '✅ 酷澎降價雷達：Discord 推播測試成功' : `${tag}｜${product.title}`,
        url: product.product_url || 'https://www.tw.coupang.com/',
        color: product.is_price_error ? 0xe32636 : 0x0e9f6e,
        description: isTest
          ? '你的 Discord Webhook 已成功連接！每 30 分鐘掃描到疑似標錯價或超過設定門檻的大幅降價商品時，將會即時推播到這裡。'
          : `**${product.price_error_reason || `現省 ${formatTWD(product.savings_amount)}`}**\n類別：${product.category} · ${product.delivery_type}`,
        fields: isTest
          ? [
              { name: '掃描頻率', value: '每 30 分鐘自動巡檢', inline: true },
              { name: '狀態', value: '推播通道正常運作中', inline: true },
            ]
          : [
              { name: '目前特價', value: `**${formatTWD(product.current_price)}**`, inline: true },
              { name: '30日均價', value: formatTWD(product.avg_price_30d), inline: true },
              { name: '降價幅度', value: `-${Math.round(product.discount_pct)}%`, inline: true },
            ],
        footer: {
          text: '酷澎降價雷達 · 每 30 分鐘自動掃描',
        },
        timestamp: new Date().toISOString(),
      },
    ],
  };

  const response = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Discord 回應錯誤 (${response.status}): ${body.slice(0, 120)}`);
  }

  return { ok: true, channel: 'discord' };
}

export async function sendTelegramAlert(botToken, chatId, product, isTest = false) {
  if (!botToken || !chatId) {
    throw new Error('請填寫完整的 Telegram Bot Token 與 Chat ID');
  }

  const lines = isTest
    ? [
        '✅ *酷澎降價雷達：Telegram 推播測試成功*',
        '',
        '每 30 分鐘掃描到疑似標錯價或大幅降價商品時，系統將立即透過此機器人通知你。',
      ]
    : [
        product.is_price_error
          ? `🚨 *疑似標錯價警報*`
          : `🔥 *酷澎大量降價通知 (-${Math.round(product.discount_pct)}%)*`,
        '',
        `*${product.title}*`,
        `💰 目前特價：*${formatTWD(product.current_price)}*（原價 ${formatTWD(product.original_price)}）`,
        `📊 30日均價：${formatTWD(product.avg_price_30d)}`,
        product.price_error_reason ? `⚡ 異常判定：${product.price_error_reason}` : '',
        `🏷️ 分類：${product.category}｜${product.delivery_type}`,
        `🔗 ${product.product_url}`,
      ].filter(Boolean);

  const apiUrl = `https://api.telegram.org/bot${encodeURIComponent(botToken)}/sendMessage`;
  const response = await fetch(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chat_id: chatId,
      text: lines.join('\n'),
      parse_mode: 'Markdown',
      disable_web_page_preview: false,
    }),
    signal: AbortSignal.timeout(8000),
  });

  if (!response.ok) {
    const body = await response.text().catch(() => '');
    throw new Error(`Telegram 回應錯誤 (${response.status}): ${body.slice(0, 120)}`);
  }

  return { ok: true, channel: 'telegram' };
}

export async function dispatchProductAlerts(products, settings) {
  const enableDiscord = settings.enable_discord === 'true' && Boolean(settings.discord_webhook_url);
  const enableTelegram =
    settings.enable_telegram === 'true' &&
    Boolean(settings.telegram_bot_token) &&
    Boolean(settings.telegram_chat_id);

  if (!enableDiscord && !enableTelegram) {
    return { sentCount: 0, notifiedIds: [] };
  }

  const minDiscount = Number(settings.notify_min_discount) || 50;
  const priceErrorOnly = settings.notify_price_error_only === 'true';
  const cooldownMs = (Number(settings.notify_cooldown_hours) || 6) * 3600 * 1000;
  const now = Date.now();

  let sentCount = 0;
  const notifiedIds = [];

  for (const product of products) {
    const qualifies = priceErrorOnly
      ? Boolean(product.is_price_error)
      : Boolean(product.is_price_error) || product.discount_pct >= minDiscount;

    if (!qualifies) continue;

    if (product.last_notified_at) {
      const elapsed = now - new Date(product.last_notified_at).getTime();
      if (elapsed < cooldownMs) continue;
    }

    let sentForItem = false;
    if (enableDiscord) {
      try {
        await sendDiscordAlert(settings.discord_webhook_url, product, false);
        sentForItem = true;
      } catch (err) {
        console.warn('[Notifier] Discord error:', err.message);
      }
    }
    if (enableTelegram) {
      try {
        await sendTelegramAlert(
          settings.telegram_bot_token,
          settings.telegram_chat_id,
          product,
          false
        );
        sentForItem = true;
      } catch (err) {
        console.warn('[Notifier] Telegram error:', err.message);
      }
    }

    if (sentForItem) {
      sentCount += 1;
      notifiedIds.push(product.id);
    }
  }

  return { sentCount, notifiedIds };
}
