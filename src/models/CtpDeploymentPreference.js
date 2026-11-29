const mongoose = require("mongoose");

const CtpDeploymentPreferenceSchema = new mongoose.Schema(
  {
    preferenceId: {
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
    hostingMode: {
      type: String,
      enum: ["saas", "client_hosted"],
      required: true
    },
    preferredEnvironment: {
      type: String,
      enum: ["garuda_cloud", "aws", "gcp", "azure", "on_premise", "bare_metal", "other"],
      default: "garuda_cloud"
    },
    expectedUsers: {
      type: Number,
      default: 1
    },
    integrationRequirements: {
      type: [String],
      default: []
    },
    supportRequirements: {
      type: String,
      enum: ["standard", "priority", "enterprise_dedicated"],
      default: "standard"
    },
    ipProtectionAcknowledged: {
      type: Boolean,
      default: true
    },
    createdAt: {
      type: Date,
      default: Date.now
    }
  },
  {
    timestamps: true
  }
);

CtpDeploymentPreferenceSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.preferenceId || String(ret._id);
    delete ret._id;
  }
});

const CtpDeploymentPreference = mongoose.models.CtpDeploymentPreference || mongoose.model("CtpDeploymentPreference", CtpDeploymentPreferenceSchema);

module.exports = { CtpDeploymentPreference };
