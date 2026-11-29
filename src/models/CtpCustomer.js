const mongoose = require("mongoose");

const CtpCustomerSchema = new mongoose.Schema(
  {
    customerId: {
      type: String,
      required: true,
      unique: true,
      index: true
    },
    name: {
      type: String,
      required: true,
      trim: true
    },
    email: {
      type: String,
      required: true,
      trim: true,
      lowercase: true,
      index: true
    },
    country: {
      type: String,
      required: true,
      trim: true,
      index: true
    },
    organization: {
      type: String,
      default: "Individual / Self-Employed",
      trim: true
    },
    customerType: {
      type: String,
      enum: ["individual", "prop_firm", "fund", "hedge_fund", "family_office", "enterprise", "broker_fintech"],
      default: "individual"
    },
    phone: {
      type: String,
      default: null,
      trim: true
    },
    tenantId: {
      type: String,
      required: true,
      index: true
    },
    privacyConsent: {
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

CtpCustomerSchema.set("toJSON", {
  versionKey: false,
  transform: (_doc, ret) => {
    ret.id = ret.customerId || String(ret._id);
    delete ret._id;
  }
});

const CtpCustomer = mongoose.models.CtpCustomer || mongoose.model("CtpCustomer", CtpCustomerSchema);

module.exports = { CtpCustomer };
