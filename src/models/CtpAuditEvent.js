const mongoose = require("mongoose");

const CtpAuditEventSchema = new mongoose.Schema(
  {
    eventId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    actor: {
      type: String,
      required: true,
      index: true
    },
    actorType: {
      type: String,
      enum: ["customer", "founder", "compliance_officer", "system", "anonymous"],
      default: "customer"
    },
    tenantId: {
      type: String,
      required: true,
      index: true
    },
    entityType: {
      type: String,
      enum: ["customer", "product_request", "deployment_preference", "compliance_review", "proposal", "system_gate"],
      required: true,
      index: true
    },
    entityId: {
      type: String,
      required: true,
      index: true
    },
    action: {
      type: String,
      required: true,
      index: true
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true
    },
    metadata: {
      type: mongoose.Schema.Types.Mixed,
      default: () => ({})
    }
  },
  {
    timestamps: true
  }
);

CtpAuditEventSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.eventId || String(ret._id);
    delete ret._id;
  }
});

const CtpAuditEvent = mongoose.models.CtpAuditEvent || mongoose.model("CtpAuditEvent", CtpAuditEventSchema);

module.exports = { CtpAuditEvent };
