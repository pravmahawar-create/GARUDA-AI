const mongoose = require("mongoose");

const BillingQuotaSchema = new mongoose.Schema(
  {
    key: { type: String, required: true },
    day: { type: String, required: true },
    count: { type: Number, default: 0 },
    recoveryHash: { type: String },
    failedAttempts: { type: Number, default: 0 },
    lockedUntil: { type: Date, default: null }
  },
  { timestamps: true }
);

BillingQuotaSchema.index({ key: 1, day: 1 }, { unique: true });

module.exports = mongoose.models.BillingQuota || mongoose.model("BillingQuota", BillingQuotaSchema);
