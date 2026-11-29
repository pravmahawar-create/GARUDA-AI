const mongoose = require("mongoose");

const VALID_PRODUCT_TYPES = ["bot_studio", "signal_intelligence", "auto_execute"];
const VALID_MARKETS = ["india", "international", "multi_market"];
const VALID_DEPLOYMENT_MODES = ["saas", "client_hosted"];
const VALID_WORKFLOW_STATUSES = [
  "NEW_LEAD",
  "REQUIREMENTS_PENDING",
  "REQUIREMENTS_RECEIVED",
  "COMPLIANCE_REVIEW",
  "FEASIBILITY_REVIEW",
  "QUALIFIED",
  "PROPOSAL_DRAFT",
  "FOUNDER_APPROVAL",
  "APPROVED_FOR_CONTRACT",
  "REJECTED",
  "ON_HOLD"
];

const CtpProductRequestSchema = new mongoose.Schema(
  {
    requestId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    customerId: {
      type: String,
      required: true,
      index: true
    },
    tenantId: {
      type: String,
      required: true,
      index: true
    },
    productType: {
      type: String,
      enum: VALID_PRODUCT_TYPES,
      required: true,
      index: true
    },
    market: {
      type: String,
      enum: VALID_MARKETS,
      required: true,
      index: true
    },
    assetClasses: {
      type: [String],
      required: true,
      default: ["equities"]
    },
    exchange: {
      type: String,
      required: true,
      trim: true
    },
    broker: {
      type: String,
      required: true,
      trim: true
    },
    deploymentMode: {
      type: String,
      enum: VALID_DEPLOYMENT_MODES,
      required: true,
      index: true
    },
    jurisdiction: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    jurisdictionStatus: {
      type: String,
      enum: ["VERIFIED", "PARTIAL", "PLANNED", "UNKNOWN", "BLOCKED"],
      default: "UNKNOWN"
    },
    requirements: {
      strategyDescription: { type: String, default: "" },
      rulesAndIndicators: { type: [String], default: [] },
      timeframes: { type: [String], default: [] },
      riskControls: {
        maxDrawdownPct: { type: Number, default: 5 },
        dailyStopLossPct: { type: Number, default: 2 },
        emergencyKillSwitch: { type: Boolean, default: true },
        positionSizingRule: { type: String, default: "fixed_risk_per_trade" }
      },
      backtestingRequired: { type: Boolean, default: true },
      paperTradingRequired: { type: Boolean, default: true },
      deliveryPreferences: { type: String, default: "standard_dashboard" },
      customNotes: { type: String, default: "" }
    },
    complianceStatus: {
      type: String,
      enum: VALID_WORKFLOW_STATUSES,
      default: "NEW_LEAD",
      index: true
    },
    feasibilityStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "FEASIBLE", "REJECTED", "TECHNICAL_REVIEW"],
      default: "PENDING"
    },
    commercialStatus: {
      type: String,
      enum: ["NEW", "IN_REVIEW", "QUALIFIED", "PROPOSAL_SENT", "NEGOTIATION", "CONTRACTED", "CLOSED_LOST"],
      default: "NEW"
    },
    liveExecutionDisabled: {
      type: Boolean,
      default: true,
      immutable: true // Permanent safeguard: Live execution strictly disabled in CTP-01
    },
    marketingGuaranteeDisclaimerAccepted: {
      type: Boolean,
      default: true
    },
    proposalId: {
      type: String,
      default: null
    },
    createdAt: {
      type: Date,
      default: Date.now
    },
    updatedAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

CtpProductRequestSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.requestId || String(ret._id);
    delete ret._id;
  }
});

const CtpProductRequest = mongoose.models.CtpProductRequest || mongoose.model("CtpProductRequest", CtpProductRequestSchema);

module.exports = {
  CtpProductRequest,
  VALID_PRODUCT_TYPES,
  VALID_MARKETS,
  VALID_DEPLOYMENT_MODES,
  VALID_WORKFLOW_STATUSES
};
