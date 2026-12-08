"use strict";
const mongoose = require("mongoose");
const M = mongoose.Schema.Types.Mixed;
const schema = new mongoose.Schema({
  profileId: { type: String, required: true, unique: true, index: true },
  tenantId: { type: String, required: true, index: true },
  clusterName: String, iocs: [M], infraOverlaps: [M], mitreAttack: [M],
  confidence: M,   // { score, band, citedSignals:[{signal, weight, evidenceSha256}] }
  createdAt: String
}, { minimize: false, collection: "gci_attribution_profiles" });
module.exports = mongoose.models.AttributionProfile || mongoose.model("AttributionProfile", schema);
