const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const { CryptoAgent } = require("../src/trading/agents/cryptoAgent");
const { AgentOrchestrator } = require("../src/trading/agents/agentOrchestrator");

function makeBars(closes, startTs = 1700000000000) {
  return closes.map((close, i) => ({
    open: close * 0.998,
    high: close * 1.015,
    low: close * 0.985,
    close,
    volume: 100,
    timestamp: startTs + i * 86400000
  }));
}

describe("CryptoAgent TSMOM_60D_L strategy", () => {
  const agent = new CryptoAgent();

  it("returns BUY SPOT opportunity when 60-bar close momentum is positive", () => {
    const closes = Array.from({ length: 65 }, (_, i) => 50000 + i * 250);
    const res = agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: makeBars(closes) });
    assert.equal(res.strategyId, "TSMOM_60D_L");
    assert.ok(res.momentumPct > 0);
    assert.ok(res.opportunity);
    assert.equal(res.opportunity.side, "BUY");
    assert.equal(res.opportunity.instrumentType, "SPOT");
    assert.equal(res.opportunity.paperOnly, true);
    assert.equal(res.opportunity.timeframe, "1d");
    assert.ok(res.opportunity.stopLoss < res.opportunity.entryPrice);
    assert.ok(res.opportunity.takeProfit > res.opportunity.entryPrice);
    assert.equal(res.opportunity.riskRewardRatio, 10.0);
    assert.equal(res.opportunity.exitType, "MOMENTUM_REGIME_CASH_FILTER");
    assert.equal(res.opportunity.primaryExitRule, "DAILY_CLOSE_MOMENTUM_LTE_ZERO");
  });

  it("returns CASH exit (opportunity=null) when 60-bar momentum is zero or negative", () => {
    const flat = Array.from({ length: 65 }, () => 50000);
    const resFlat = agent.analyzeTsmom60D({ symbol: "BINANCE:ETHUSDT", bars1d: makeBars(flat) });
    assert.equal(resFlat.opportunity, null);
    assert.equal(resFlat.action, "CASH");
    assert.equal(resFlat.reason, "TSMOM_60_CASH_REGIME_EXIT");

    const down = Array.from({ length: 65 }, (_, i) => 60000 - i * 200);
    const resDown = agent.analyzeTsmom60D({ symbol: "BINANCE:SOLUSDT", bars1d: makeBars(down) });
    assert.equal(resDown.opportunity, null);
    assert.equal(resDown.action, "CASH");
    assert.equal(resDown.momentumPct < 0, true);
  });

  it("distinguishes <30 bars (UNAVAILABLE) from 30..60 bars (INSUFFICIENT_BARS_FOR_TSMOM_60)", () => {
    const short = makeBars(Array.from({ length: 20 }, () => 100));
    const r1 = agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: short });
    assert.equal(r1.status, "UNAVAILABLE");
    assert.equal(r1.reason, "INSUFFICIENT_BARS");

    const mid = makeBars(Array.from({ length: 60 }, (_, i) => 100 + i));
    const r2 = agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: mid });
    assert.equal(r2.opportunity, null);
    assert.notEqual(r2.status, "UNAVAILABLE");
    assert.equal(r2.reason, "INSUFFICIENT_BARS_FOR_TSMOM_60");
  });

  it("fails closed on NaN, negative close, or unsupported symbol", () => {
    const bad = makeBars(Array.from({ length: 65 }, () => 100));
    bad[10].close = NaN;
    assert.equal(agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: bad }).reason, "INVALID_BAR_DATA");
    assert.equal(agent.analyzeTsmom60D({ symbol: "BINANCE:DOGEUSDT", bars1d: makeBars([100]) }).reason, "UNSUPPORTED_CRYPTO_ASSET");
  });

  it("exact boundary: 61 bars with tiny positive momentum triggers BUY", () => {
    const closes = Array.from({ length: 61 }, () => 10000);
    closes[60] = 10001;
    const res = agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: makeBars(closes) });
    assert.ok(res.opportunity);
    assert.equal(res.opportunity.side, "BUY");
    assert.ok(res.momentumPct > 0);
  });

  it("uses dynamic lookbackBars in insufficient-bar reason string", () => {
    const mid = makeBars(Array.from({ length: 35 }, (_, i) => 100 + i));
    const res = agent.analyzeTsmom60D({ symbol: "BINANCE:BTCUSDT", bars1d: mid, lookbackBars: 40 });
    assert.equal(res.opportunity, null);
    assert.equal(res.strategyId, "TSMOM_40D_L");
    assert.equal(res.reason, "INSUFFICIENT_BARS_FOR_TSMOM_40");
  });
});

describe("CryptoAgent TSMOM_ENS_30_45_60D_L + BTC>SMA200 + VolScale", () => {
  const agent = new CryptoAgent();

  it("emits BUY SPOT with weight=1.0 when 30/45/60D positive and BTC>SMA200", () => {
    const upCloses = Array.from({ length: 210 }, (_, i) => 40000 + i * 150);
    const bars = makeBars(upCloses);
    const res = agent.analyzeTsmomEnsemble({ symbol: "BINANCE:ETHUSDT", bars1d: bars, btcBars1d: bars });
    assert.equal(res.strategyId, "TSMOM_ENS_30_45_60D_L");
    assert.equal(res.macroRiskOn, true);
    assert.equal(res.ensembleWeight, 1);
    assert.equal(res.ensemblePositiveCount, 3);
    assert.ok(res.opportunity);
    assert.equal(res.opportunity.side, "BUY");
    assert.equal(res.opportunity.instrumentType, "SPOT");
    assert.equal(res.opportunity.strategy, "TSMOM_ENS_30_45_60D_L");
    assert.equal(res.opportunity.paperOnly, true);
    assert.ok(res.volTargetScale > 0 && res.volTargetScale <= 1.0);
  });

  it("blocks ETH/SOL BUY when BTC macro gate is risk-off (BTC<=SMA200)", () => {
    const upCloses = Array.from({ length: 210 }, (_, i) => 100 + i * 1.5);
    const downBtc = Array.from({ length: 210 }, (_, i) => 90000 - i * 150);
    const res = agent.analyzeTsmomEnsemble({
      symbol: "BINANCE:ETHUSDT",
      bars1d: makeBars(upCloses),
      btcBars1d: makeBars(downBtc)
    });
    assert.equal(res.opportunity, null);
    assert.equal(res.action, "CASH");
    assert.equal(res.macroRiskOn, false);
    assert.equal(res.reason, "BTC_MACRO_RISK_OFF_BELOW_SMA200");
  });

  it("computes partial ensemble weight (1/3 or 2/3) accurately", () => {
    // Rising trend then mild pullback so 30d negative while 45d/60d remain positive
    const closes = Array.from({ length: 210 }, (_, i) => {
      if (i < 175) return 1000 + i * 10;
      return 2750 - (i - 175) * 6;
    });
    const btcUp = Array.from({ length: 210 }, (_, i) => 40000 + i * 100);
    const res = agent.analyzeTsmomEnsemble({
      symbol: "BINANCE:SOLUSDT",
      bars1d: makeBars(closes),
      btcBars1d: makeBars(btcUp)
    });
    assert.equal(res.macroRiskOn, true);
    assert.ok(res.ensemblePositiveCount >= 1 && res.ensemblePositiveCount <= 2);
    assert.ok(res.ensembleWeight > 0 && res.ensembleWeight < 1);
    assert.ok(res.opportunity);
  });

  it("fails closed when BTC macro bars are missing or shorter than 200", () => {
    const up = makeBars(Array.from({ length: 70 }, (_, i) => 100 + i));
    const res = agent.analyzeTsmomEnsemble({ symbol: "BINANCE:ETHUSDT", bars1d: up, btcBars1d: null });
    assert.equal(res.opportunity, null);
    assert.equal(res.reason, "MACRO_GATE_UNAVAILABLE_BTC_SMA200");
  });

  it("caps volTargetScale at 1.0x spot even in ultra-low volatility", () => {
    const tinyVol = Array.from({ length: 210 }, (_, i) => 50000 + i * 1);
    const bars = makeBars(tinyVol);
    const res = agent.analyzeTsmomEnsemble({ symbol: "BINANCE:BTCUSDT", bars1d: bars, btcBars1d: bars, targetAnnualVol: 0.50 });
    assert.equal(res.volTargetScale, 1);
  });

  it("AgentOrchestrator scans all 3 crypto symbols in 1 cycle with BTC>SMA200 gate", async () => {
    const upBtc = makeBars(Array.from({ length: 210 }, (_, i) => 40000 + i * 150));
    const upEth = makeBars(Array.from({ length: 210 }, (_, i) => 2000 + i * 12));
    const downSol = makeBars(Array.from({ length: 210 }, (_, i) => 200 - i * 0.4));

    const mockCrypto = new CryptoAgent();
    mockCrypto.loadMarketBars = async (sym) => {
      const bars = sym === "BINANCE:BTCUSDT" ? upBtc : sym === "BINANCE:ETHUSDT" ? upEth : downSol;
      return { symbol: sym, bars, dataSource: "TEST_BINANCE_1D" };
    };

    const noopAgent = { loadMarketBars: async () => null, analyzeMarket: () => null };
    const orch = new AgentOrchestrator({
      crypto: mockCrypto,
      alphaIndia: noopAgent,
      positionalSwing: noopAgent,
      forex: noopAgent
    });

    const beforeCycles = orch.agentRegistry.get("crypto_agent").cyclesRun;
    const cycle = await orch.runIntelligenceCycle({ enforceSessionHours: false });
    const afterCycles = orch.agentRegistry.get("crypto_agent").cyclesRun;

    assert.equal(afterCycles - beforeCycles, 1);
    const cryptoOpps = cycle.opportunities.filter((o) => o.agent === "crypto_agent");
    assert.equal(cryptoOpps.length, 2); // BTC + ETH BUY, SOL CASH
    assert.deepEqual(cryptoOpps.map((o) => o.symbol).sort(), ["BINANCE:BTCUSDT", "BINANCE:ETHUSDT"]);
    assert.ok(cryptoOpps.every((o) => o.strategyId === "TSMOM_ENS_30_45_60D_L"));
  });

  it("AgentOrchestrator fails closed (no ETH/SOL bypass) when BTCUSDT bars fail or are truncated < 200", async () => {
    const upEth = makeBars(Array.from({ length: 210 }, (_, i) => 2000 + i * 12));
    const upSol = makeBars(Array.from({ length: 210 }, (_, i) => 100 + i * 1.2));
    const shortBtc = makeBars(Array.from({ length: 120 }, (_, i) => 40000 + i * 100));

    for (const btcMode of ["null", "truncated"]) {
      const mockCrypto = new CryptoAgent();
      mockCrypto.loadMarketBars = async (sym) => {
        if (sym === "BINANCE:BTCUSDT") {
          return btcMode === "null" ? null : { symbol: sym, bars: shortBtc, dataSource: "TEST_TRUNCATED" };
        }
        const bars = sym === "BINANCE:ETHUSDT" ? upEth : upSol;
        return { symbol: sym, bars, dataSource: "TEST_BINANCE_1D" };
      };

      const noopAgent = { loadMarketBars: async () => null, analyzeMarket: () => null };
      const orch = new AgentOrchestrator({
        crypto: mockCrypto,
        alphaIndia: noopAgent,
        positionalSwing: noopAgent,
        forex: noopAgent
      });

      const cycle = await orch.runIntelligenceCycle({ enforceSessionHours: false });
      const cryptoOpps = cycle.opportunities.filter((o) => o.agent === "crypto_agent");
      assert.equal(cryptoOpps.length, 0, `Expected fail-closed 0 opps when BTC is ${btcMode}`);
    }
  });
});
