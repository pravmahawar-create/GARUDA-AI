"use strict";
const mongoose = require("mongoose");
const M = mongoose.Schema.Types.Mixed;
const schema = new mongoose.Schema({
  assetId: { type: String, required: true, unique: true, index: true },
  tenantId: { type: String, required: true, index: true },
  assetType: { type: String, enum: ["ANDROID_DEVICE", "SERVER", "GATEWAY", "HONEYPOT_NODE"], required: true },
  sector: { type: String, enum: ["DEFENSE", "TELECOM", "POWER", "FINTECH", "GOV", "ENTERPRISE"], required: true },
  owner: M,
  consent: M,   // { consentStatus: ACTIVE|REVOKED|EXPIRED, signedAgreementHash, enrolledBy, enrolledAt, expiresAt }
  posture: M    // { isolationState, lockdownProfile, lastHeartbeatAt, lastSnapshotSha256 }
}, { minimize: false, collection: "gci_asset_enrollments" });
module.exports = mongoose.models.AssetEnrollment || mongoose.model("AssetEnrollment", schema);
