const mongoose = require("mongoose");

const VALID_GATE_STATUSES = ["VERIFIED", "PARTIAL", "PLANNED", "UNKNOWN", "BLOCKED"];

const CtpComplianceReviewSchema = new mongoose.Schema(
  {
    reviewId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    requestId: {
      type: String,
      required: true,
      index: true
    },
    tenantId: {
      type: String,
      required: true,
      index: true
    },
    jurisdiction: {
      type: String,
      required: true
    },
    productClassification: {
      type: String,
      required: true
    },
    requiredReview: {
      type: Boolean,
      default: true
    },
    gates: {
      software_development: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "VERIFIED"
      },
      research_and_analytics: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "VERIFIED"
      },
      paid_trading_signals: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "PLANNED"
      },
      personalized_investment_recommendations: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "BLOCKED"
      },
      algo_provider_operations: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "PARTIAL"
      },
      broker_integration: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "PARTIAL"
      },
      automated_order_execution: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "BLOCKED" // Live execution disabled in CTP-01
      },
      international_jurisdiction_requirements: {
        type: String,
        enum: VALID_GATE_STATUSES,
        default: "UNKNOWN"
      }
    },
    evidenceReferences: {
      type: [String],
      default: []
    },
    status: {
      type: String,
      enum: ["PENDING", "IN_REVIEW", "APPROVED", "REJECTED", "BLOCKED"],
      default: "PENDING",
      index: true
    },
    reviewer: {
      type: String,
      default: "system_compliance_engine"
    },
    notes: {
      type: String,
      default: ""
    },
    reviewedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

CtpComplianceReviewSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.reviewId || String(ret._id);
    delete ret._id;
  }
});

const CtpComplianceReview = mongoose.models.CtpComplianceReview || mongoose.model("CtpComplianceReview", CtpComplianceReviewSchema);

module.exports = { CtpComplianceReview, VALID_GATE_STATUSES };
