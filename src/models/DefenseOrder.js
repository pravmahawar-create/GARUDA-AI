"use strict";
const mongoose = require("mongoose");
const M = mongoose.Schema.Types.Mixed;
const schema = new mongoose.Schema({
  orderId: { type: String, required: true, unique: true, index: true },
  tenantId: { type: String, required: true, index: true },
  idempotencyKey: { type: String, required: true },
  reason: String,
  scope: M, actions: M,
  approval: M,            // { requiresTwoPerson, initiatedBy, approvedBy, status }
  executionSummary: M, standDown: M,
  auditChain: { type: [M], default: [] },   // hash-chained, append-only by service
  createdAt: String
}, { minimize: false, collection: "gci_defense_orders" });
schema.index({ tenantId: 1, idempotencyKey: 1 }, { unique: true });
module.exports = mongoose.models.DefenseOrder || mongoose.model("DefenseOrder", schema);
