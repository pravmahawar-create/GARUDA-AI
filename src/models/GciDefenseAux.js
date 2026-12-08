"use strict";
// Canary tokens + Defense incidents. (Bridge to CyberShieldIncident is a later, explicit step.)
const mongoose = require("mongoose");
const M = mongoose.Schema.Types.Mixed;
const Canary = mongoose.models.DeceptionCanary || mongoose.model("DeceptionCanary", new mongoose.Schema({
  token: { type: String, required: true, unique: true, index: true }, tenantId: { type: String, required: true, index: true },
  kind: String, label: String, createdBy: String, createdAt: String, hits: Number, lastHitAt: String
}, { collection: "gci_deception_canaries" }));
const Incident = mongoose.models.GciDefenseIncident || mongoose.model("GciDefenseIncident", new mongoose.Schema({
  incidentId: { type: String, required: true, unique: true, index: true }, tenantId: { type: String, required: true, index: true },
  orderId: String, source: String, severity: String, summary: String, createdAt: String, evidenceSha256: String, evidence: M
}, { collection: "gci_defense_incidents" }));
module.exports = { Canary, Incident };
