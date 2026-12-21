const mongoose = require("mongoose");

const BillingAuditLogSchema = new mongoose.Schema(
  {
    action: { type: String, required: true },
    actor: { type: String, required: true },
    targetTenantId: { type: String },
    sourceFilter: { type: mongoose.Schema.Types.Mixed },
    dryRun: { type: Boolean, default: true },
    counts: { type: mongoose.Schema.Types.Mixed },
    timestamp: { type: Date, default: Date.now }
  },
  { timestamps: true }
);

module.exports = mongoose.models.BillingAuditLog || mongoose.model("BillingAuditLog", BillingAuditLogSchema);
