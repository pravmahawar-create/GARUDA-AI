const mongoose = require("mongoose");

const VALID_PROPOSAL_STATUSES = [
  "DRAFT",
  "PENDING_FOUNDER",
  "APPROVED_BY_FOUNDER",
  "REJECTED_BY_FOUNDER",
  "SENT_TO_CLIENT",
  "ACCEPTED",
  "DECLINED"
];

const CtpProposalSchema = new mongoose.Schema(
  {
    proposalId: {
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
    scope: {
      type: String,
      required: true
    },
    deliverables: {
      type: [String],
      required: true,
      default: []
    },
    milestones: [
      {
        name: { type: String, required: true },
        timeline: { type: String, required: true },
        amount: { type: Number, required: true },
        status: { type: String, default: "PENDING" }
      }
    ],
    pricing: {
      currency: { type: String, default: "INR" },
      setupFee: { type: Number, default: 0 },
      recurringFee: { type: Number, default: 0 },
      licenseFee: { type: Number, default: 0 },
      billingCycle: { type: String, enum: ["monthly", "quarterly", "annual", "one_time"], default: "monthly" }
    },
    exclusions: {
      type: [String],
      default: [
        "No guaranteed returns or investment performance warranties.",
        "No personalized investment advice or customer portfolio management.",
        "No live execution without certified regulatory empanelment and broker clearance.",
        "GARUDA retains 100% core intellectual property; client receives non-exclusive runtime license."
      ]
    },
    approvalStatus: {
      type: String,
      enum: VALID_PROPOSAL_STATUSES,
      default: "DRAFT",
      index: true
    },
    founderApproval: {
      approved: { type: Boolean, default: false },
      approvedBy: { type: String, default: null },
      timestamp: { type: Date, default: null },
      decisionHash: { type: String, default: null },
      founderNotes: { type: String, default: null }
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

CtpProposalSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.proposalId || String(ret._id);
    delete ret._id;
  }
});

const CtpProposal = mongoose.models.CtpProposal || mongoose.model("CtpProposal", CtpProposalSchema);

module.exports = { CtpProposal, VALID_PROPOSAL_STATUSES };
