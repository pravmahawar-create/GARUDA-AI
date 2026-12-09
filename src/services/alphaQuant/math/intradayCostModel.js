/**
 * 🦅 GARUDA QUANT — INTRADAY MIS COST MODEL (SEPARATE FROM DELIVERY)
 * Formula (India NSE Equity Intraday MIS):
 * - Brokerage : min(20, 0.03% of buyVal) + min(20, 0.03% of sellVal)
 * - STT       : 0.025% on SELL side only
 * - Exchange  : 0.00325% on total turnover (buyVal + sellVal)
 * - SEBI      : 0.0001% on total turnover
 * - Stamp     : 0.003% on BUY side only
 * - GST       : 18% on (Brokerage + Exchange + SEBI)
 * - Slippage  : 0.05% per side (0.05% * buyVal + 0.05% * sellVal)
 */

function computeIntradayMisCost({ entryPrice, exitPrice, quantity, side = 'BUY' }) {
  const qty = Math.max(0, Number(quantity || 0));
  const entry = Math.max(0, Number(entryPrice || 0));
  const exit = Math.max(0, Number(exitPrice || 0));
  if (qty <= 0 || entry <= 0 || exit <= 0) {
    return { totalCost: 0, brokerage: 0, stt: 0, exchangeTxn: 0, sebi: 0, stamp: 0, gst: 0, slippage: 0 };
  }

  const buyVal = side === 'SELL' ? exit * qty : entry * qty;
  const sellVal = side === 'SELL' ? entry * qty : exit * qty;
  const turnover = buyVal + sellVal;

  const brokerage = Math.min(20, buyVal * 0.0003) + Math.min(20, sellVal * 0.0003);
  const stt = sellVal * 0.00025;
  const exchangeTxn = turnover * 0.0000325;
  const sebi = turnover * 0.000001;
  const stamp = buyVal * 0.00003;
  const gst = (brokerage + exchangeTxn + sebi) * 0.18;
  const slippage = turnover * 0.0005;

  const totalCost = Number((brokerage + stt + exchangeTxn + sebi + stamp + gst + slippage).toFixed(2));
  return {
    totalCost,
    brokerage: Number(brokerage.toFixed(2)),
    stt: Number(stt.toFixed(2)),
    exchangeTxn: Number(exchangeTxn.toFixed(2)),
    sebi: Number(sebi.toFixed(2)),
    stamp: Number(stamp.toFixed(2)),
    gst: Number(gst.toFixed(2)),
    slippage: Number(slippage.toFixed(2))
  };
}

module.exports = { computeIntradayMisCost };
