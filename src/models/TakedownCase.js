"use strict";
const mongoose = require("mongoose");
const M = mongoose.Schema.Types.Mixed;
const schema = new mongoose.Schema({
  caseId: { type: String, required: true, unique: true, index: true },
  tenantId: { type: String, required: true, index: true },
  incidentId: String, attributionProfileId: String,
  target: M, recipients: [M], evidencePack: M, certInDraft: M,
  status: { type: String, enum: ["DRAFTED", "READY_FOR_APPROVAL", "APPROVED", "DISPATCHED", "TAKEN_DOWN", "CLOSED"], default: "READY_FOR_APPROVAL" },
  draftedBy: String, approvedBy: M, dispatchResults: [M], dispatchedAt: String, senderMode: String, createdAt: String
}, { minimize: false, collection: "gci_takedown_cases" });
module.exports = mongoose.models.TakedownCase || mongoose.model("TakedownCase", schema);
