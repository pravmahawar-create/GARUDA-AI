/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Track A3: GARUDA Auto Execute Broker Adapter Architecture
 * Order lifecycle management, position sync, paper execution simulation, and hardware lock
 */

const crypto = require("crypto");
const { defaultExecutionSimulator } = require("../shared/executionSimulator");
const { defaultPortfolioManager } = require("../shared/portfolioManager");

class AutoExecuteService {
  constructor(options = {}) {
    this.simulator = options.simulator || defaultExecutionSimulator;
    this.portfolioManager = options.portfolioManager || defaultPortfolioManager;
    this.adapters = new Map([
      ["zerodha", { name: "Zerodha Kite Connect (Simulated)", status: "CONNECTED_SIMULATION", liveAllowed: false }],
      ["angelone", { name: "AngelOne SmartAPI (Simulated)", status: "CONNECTED_SIMULATION", liveAllowed: false }],
      ["interactive_brokers", { name: "Interactive Brokers Client Portal (Simulated)", status: "CONNECTED_SIMULATION", liveAllowed: false }],
      ["binance", { name: "Binance API (Simulated)", status: "CONNECTED_SIMULATION", liveAllowed: false }]
    ]);
    this.orderLifecycle = new Map(); // orderId -> lifecycle object
  }

  getAdapterStatus(adapterId) {
    const adapter = this.adapters.get(adapterId.toLowerCase());
    if (!adapter) throw new Error(`ADAPTER_NOT_FOUND: Broker adapter '${adapterId}' not supported.`);
    return {
      adapterId,
      ...adapter,
      liveExecutionLocked: true,
      lockReason: "CTP-02 Invariant: Live order routing is permanently disabled."
    };
  }

  disconnectAdapter(broker) {
    const adapter = this.adapters.get(broker.toLowerCase());
    if (!adapter) throw new Error(`INVALID_BROKER: Broker adapter '${broker}' is not recognized.`);
    adapter.status = "DISCONNECTED";
    return { success: true, broker, status: "DISCONNECTED" };
  }

  reconnectAdapter(broker) {
    const adapter = this.adapters.get(broker.toLowerCase());
    if (!adapter) throw new Error(`INVALID_BROKER: Broker adapter '${broker}' is not recognized.`);
    adapter.status = "CONNECTED_SIMULATION";
    return { success: true, broker, status: "CONNECTED_SIMULATION" };
  }

  getOrderLifecycle(orderId) {
    const record = this.orderLifecycle.get(orderId);
    if (!record) throw new Error(`ORDER_NOT_FOUND: Order ${orderId} not found.`);
    return record;
  }

  cancelOrder(orderId) {
    const record = this.orderLifecycle.get(orderId);
    if (!record) throw new Error(`ORDER_NOT_FOUND: Order ${orderId} not found.`);
    if (record.status === "FILLED") {
      throw new Error(`CANNOT_CANCEL: Order ${orderId} has already been filled.`);
    }
    record.status = "CANCELLED";
    record.transitions.push({ state: "CANCELLED", timestamp: new Date().toISOString() });
    return record;
  }

  listAdapters() {
    return Array.from(this.adapters.entries()).map(([id, info]) => ({
      adapterId: id,
      ...info,
      liveExecutionLocked: true
    }));
  }

  /**
   * Routes a paper order through the selected broker adapter.
   * Throws immediately if live order execution is requested!
   */
  async submitOrder({
    tenantId = "commercial_client",
    broker = "zerodha",
    symbol,
    side, // "BUY" | "SELL"
    orderType = "MARKET",
    quantity,
    price = 100,
    isLive = false
  }) {
    if (isLive === true) {
      throw new Error(
        "LIVE_EXECUTION_BLOCKED: Live monetary order routing is strictly disabled under CTP-02 Founder Directive."
      );
    }

    const adapter = this.adapters.get(broker.toLowerCase());
    if (!adapter) throw new Error(`INVALID_BROKER: Broker adapter '${broker}' is not recognized.`);
    if (adapter.status === "DISCONNECTED") {
      throw new Error(`BROKER_DISCONNECTED: Broker adapter '${broker}' is currently disconnected.`);
    }

    const orderId = `ord_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const transitions = [
      { state: "SUBMITTED", timestamp: new Date().toISOString() },
      { state: "ACKNOWLEDGED", timestamp: new Date().toISOString() }
    ];

    // Execute via paper simulation
    const executed = await this.simulator.executePaperOrder({
      tenantId,
      symbol,
      side,
      orderType,
      quantity,
      requestedPrice: price,
      isLive: false
    });

    transitions.push({ state: "FILLED", timestamp: new Date().toISOString(), executionPrice: executed.executionPrice });
    this.orderLifecycle.set(executed.orderId, {
      orderId: executed.orderId,
      broker,
      symbol,
      side,
      quantity,
      status: "FILLED",
      transitions,
      createdAt: transitions[0].timestamp
    });

    // Update portfolio position
    if (side === "BUY") {
      this.portfolioManager.openPosition({
        tenantId,
        symbol,
        side,
        quantity,
        entryPrice: executed.executionPrice,
        transactionCosts: executed.transactionCosts.totalCost,
        agentId: `auto_execute_${broker}`
      });
    } else {
      try {
        this.portfolioManager.closePosition({
          tenantId,
          symbol,
          exitPrice: executed.executionPrice,
          transactionCosts: executed.transactionCosts.totalCost,
          reason: "AUTO_EXECUTE_SELL_ORDER"
        });
      } catch (e) {
        // Position wasn't open or short sale in paper simulation
      }
    }

    return {
      success: true,
      broker: adapter.name,
      orderId: executed.orderId,
      status: executed.status,
      executionPrice: executed.executionPrice,
      slippageBps: executed.slippageBps,
      transactionCosts: executed.transactionCosts,
      liveExecutionDisabled: true,
      timestamp: executed.executedAt
    };
  }
}

const defaultAutoExecuteService = new AutoExecuteService();

module.exports = {
  AutoExecuteService,
  defaultAutoExecuteService
};
