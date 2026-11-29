/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-02)
 * Asynchronous Event Bus & Inter-Agent Communication Layer
 */

class TradingEventBus {
  constructor() {
    this.listeners = new Map(); // event -> Set of callbacks
    this.history = [];
  }

  on(event, callback) {
    if (!this.listeners.has(event)) {
      this.listeners.set(event, new Set());
    }
    this.listeners.get(event).add(callback);
    return () => this.off(event, callback);
  }

  off(event, callback) {
    if (this.listeners.has(event)) {
      this.listeners.get(event).delete(callback);
    }
  }

  emit(event, data = {}) {
    const record = {
      event,
      timestamp: new Date().toISOString(),
      data
    };
    this.history.push(record);
    if (this.history.length > 500) this.history.shift();

    if (this.listeners.has(event)) {
      for (const cb of this.listeners.get(event)) {
        try {
          cb(data);
        } catch (err) {
          console.warn(`[EventBus] Error in listener for ${event}:`, err.message);
        }
      }
    }
  }

  getRecentEvents(limit = 50) {
    return this.history.slice(-limit);
  }
}

const defaultEventBus = new TradingEventBus();

module.exports = {
  TradingEventBus,
  defaultEventBus
};
