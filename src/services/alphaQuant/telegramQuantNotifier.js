/**
 * 🦅 GARUDA Alpha-Quant: Telegram Executive Notifier
 * Dispatches high-conviction Roman Hindi alerts directly to Founder Praveen.
 */

try { require('dotenv').config(); } catch (e) {}
const https = require('https');

class TelegramQuantNotifier {
  constructor() {
    this.botToken = process.env.TELEGRAM_BOT_TOKEN;
    this.chatId = process.env.TELEGRAM_FOUNDER_CHAT_ID;
    this._recentAlerts = new Map(); // Deduplicates intraday decision changes (60m cooldown)
  }

  async sendMessage(text, useMarkdown = true) {
    if (!this.botToken || !this.chatId) {
      console.log('[TelegramQuantNotifier] Tokens not configured, simulated log:\n', text);
      return { success: false, reason: 'Tokens not set' };
    }

    return new Promise((resolve) => {
      const payload = {
        chat_id: this.chatId,
        text,
        disable_web_page_preview: true
      };
      if (useMarkdown) {
        payload.parse_mode = 'Markdown';
      }
      const postData = JSON.stringify(payload);

      const req = https.request({
        hostname: 'api.telegram.org',
        path: `/bot${this.botToken}/sendMessage`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(postData)
        }
      }, (res) => {
        let data = '';
        res.on('data', chunk => data += chunk);
        res.on('end', () => {
          try {
            const parsed = JSON.parse(data);
            if (!parsed.ok && useMarkdown && parsed.description && /can't parse|entity|markdown/i.test(parsed.description)) {
              console.warn('[TelegramQuantNotifier] Markdown entity error, auto-retrying with robust plain text:', parsed.description);
              return this.sendMessage(text, false).then(resolve);
            }
            resolve({ success: parsed.ok, result: parsed });
          } catch (e) {
            resolve({ success: false, error: e.message });
          }
        });
      });

      req.on('error', (err) => {
        console.warn('[TelegramQuantNotifier] Error dispatching Telegram message:', err.message);
        resolve({ success: false, error: err.message });
      });

      req.write(postData);
      req.end();
    });
  }

  /**
   * Alert for a high-probability trade signal (Simple Hindi + Full Risk/Invalidation Clarity)
   */
  async notifySignalTriggered(signal, symbol, symbolName, quantity) {
    const icon = signal.direction === 'BULLISH' ? '🟢' : '🔴';
    const actionText = signal.action === 'BUY' ? 'BUY (Kharid)' : 'SELL (Intraday Bikri)';
    const riskPerShare = Number(signal.riskPerShare || Math.abs(signal.price - signal.stopLoss) || 0).toFixed(2);
    const totalRisk = Math.round(Number(riskPerShare) * (quantity || 1));
    const holdingPeriod = signal.maxHoldingDays ? `${signal.maxHoldingDays} din (CNC Delivery)` : 'Intraday (aaj 3:15 PM se pehle exit)';
    const whyText = Array.isArray(signal.factors) && signal.factors.length > 0
      ? signal.factors.slice(0, 2).join(' + ')
      : (signal.rationale || 'Trend, Volume aur VWAP confirmation');
    const invalidation = signal.direction === 'BULLISH'
      ? `Agar price ₹${signal.stopLoss} ke neeche close kare ya volume kamzor ho to trade invalid.`
      : `Agar price ₹${signal.stopLoss} ke upar close kare ya buying volume aaye to trade invalid.`;

    const msg =
`🦅 GARUDA QUANT — INTRADAY UPDATE
${icon} ${actionText}: ${symbolName} (${symbol})

• Entry Trigger & Price: ₹${signal.price} (Confirmation par)
• Stop-Loss: ₹${signal.stopLoss}
• Target 1: ₹${signal.target1} | Target 2: ₹${signal.target2}
• Quantity: ${quantity} shares | Approx Risk: ₹${totalRisk}
• Holding Period: ${holdingPeriod}
• Kyun Liya: ${whyText}
• Kab Invalid Hoga: ${invalidation}

🛡️ AQ-004 Paper Advisory Only: Koi live broker order nahi laga hai.`;

    return this.sendMessage(msg, false);
  }

  /**
   * Send intraday update ONLY when a meaningful decision changes (60m dedup per symbol+direction)
   */
  async notifyIntradayDecisionChange(signal, symbol, symbolName, quantity, cooldownMs = 60 * 60 * 1000) {
    const key = `${symbol}:${signal.action || signal.direction}`;
    const now = Date.now();
    const lastSent = this._recentAlerts.get(key) || 0;
    if (now - lastSent < cooldownMs) {
      return { success: true, skipped: true, reason: 'DEDUP_NO_MEANINGFUL_CHANGE' };
    }
    this._recentAlerts.set(key, now);
    return this.notifySignalTriggered(signal, symbol, symbolName, quantity);
  }

  /**
   * Alert for closed trade (Target or SL hit)
   */
  async notifyTradeClosed(closedTrade) {
    const isWin = closedTrade.isWin;
    const icon = isWin ? '🎯' : '🛑';
    const resultTitle = isWin ? 'PROFIT BOOKED' : 'STOP-LOSS TRIGGERED (Capital Protected)';

    const msg =
`🦅 *GARUDA Alpha-Quant: Trade Update*
${icon} *${resultTitle}* — ${closedTrade.symbolName}

📊 *Exit Reason*: \`${closedTrade.exitReason}\`
💵 *Entry Price*: ₹${closedTrade.entryPrice}
🏁 *Exit Price*: ₹${closedTrade.exitPrice}
📈 *Net P&L*: *${closedTrade.netPnl >= 0 ? '+' : ''}₹${closedTrade.netPnl}* (Qty: ${closedTrade.quantity})

💼 _Ledger Automatically Updated in GARUDA Sovereign Database._`;

    return this.sendMessage(msg);
  }

  /**
   * Daily Executive Closing Briefing (at 3:30 PM IST)
   */
  async notifyDailySummary(stats) {
    const msg =
`🦅 *GARUDA Alpha-Quant: Daily Paper Trading Dossier*

📅 *Session Status*: Market Closed
💼 *Current Virtual Wallet*: ₹${stats.currentWalletBalance.toLocaleString('en-IN')}
📊 *Total Trades*: ${stats.totalTrades} (Won: ${stats.winCount} | Lost: ${stats.lossCount})
🏆 *Win Rate*: *${stats.winRatePercent}%*
💰 *Total Realized P&L*: *${stats.netPnl >= 0 ? '+' : ''}₹${stats.netPnl.toLocaleString('en-IN')}*
📈 *ROI on Capital*: ${stats.roiPercent}%
⚡ *Profit Factor*: ${stats.profitFactor}

🛡️ *Zero Real Money Risked*. All trades validated against live NSE tick data.`;

    return this.sendMessage(msg);
  }
}

module.exports = {
  TelegramQuantNotifier
};
