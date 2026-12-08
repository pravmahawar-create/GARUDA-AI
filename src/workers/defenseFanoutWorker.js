"use strict";
/** Optional worker mode: create the defense service with autoExecute:false and let this poll APPROVED orders. */
function startDefenseFanoutWorker({ store, service, intervalMs = 5000, log = console }) {
  async function tick() {
    const approved = await store.find("orders", {}).catch(() => []);
    for (const o of approved.filter((x) => x.approval && x.approval.status === "APPROVED")) {
      try { await service.executeOrder(o.orderId, o.tenantId); } catch (e) { log.error("[SHIELD] fanout failed", o.orderId, e.message); }
    }
  }
  const timer = setInterval(tick, intervalMs); if (timer.unref) timer.unref();
  return { tick, stop: () => clearInterval(timer) };
}
module.exports = { startDefenseFanoutWorker };
