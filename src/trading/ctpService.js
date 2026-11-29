/**
 * 🦅 GARUDA OS — COMMERCIAL TRADING PLATFORM (CTP-01.1)
 * Master Client Intake & Commercial Foundation Service
 * Spec: CTP-01.1 Readiness & Forensic Verification
 */

const crypto = require("crypto");
const {
  PRODUCTS,
  MARKETS,
  ASSET_CLASSES,
  DEPLOYMENT_MODES,
  evaluateJurisdiction
} = require("./ctpTaxonomy");
const { evaluateComplianceGates, GATE_DEFINITIONS } = require("./ctpComplianceGates");
const { defaultCtpRepository } = require("./ctpRepository");
const { defaultAuditService } = require("./ctpAuditService");
const { defaultFounderSignature } = require("./ctpFounderSignature");
const { defaultLicenseService } = require("./ctpLicenseService");

class CtpService {
  constructor(options = {}) {
    this.repository = options.repository || defaultCtpRepository;
    this.auditService = options.auditService || defaultAuditService;
    this.founderSignature = options.founderSignature || defaultFounderSignature;
    this.licenseService = options.licenseService || defaultLicenseService;
    this.auditService.setRepository(this.repository);
  }

  // ── 1. PRODUCT CATALOGUE & DISCOVERY ──
  getCatalogue() {
    return {
      success: true,
      division: "GARUDA Trading Systems",
      missionId: "CTP-01.1",
      immutableDirectives: {
        targetMarkets: "India + Global",
        deploymentOptions: "SaaS + Client-hosted",
        coreIpProtection: "100% GARUDA Core IP retained; no ownership transfer",
        tenantIsolation: "Enforced strictly across all endpoints",
        marketingGuarantees: "Zero guaranteed-return marketing",
        liveExecutionStatus: "STRICTLY DISABLED in CTP-01.1 mission",
        founderApprovalMandate: "Required for commercial activation and regulated capabilities"
      },
      products: Object.values(PRODUCTS),
      markets: Object.values(MARKETS),
      assetClasses: ASSET_CLASSES,
      deploymentModes: Object.values(DEPLOYMENT_MODES),
      regulatoryGates: GATE_DEFINITIONS
    };
  }

  // ── 2. CREDENTIAL SCANNING SAFEGUARD ──
  scanForProhibitedCredentials(payload = {}) {
    const rawString = JSON.stringify(payload).toLowerCase();
    const FORBIDDEN_TOKENS = [
      "api_secret", "apisecret", "secret_key", "secretkey", "private_key",
      "privatekey", "client_secret", "clientsecret", "broker_password",
      "trading_pin", "api_key", "apikey"
    ];

    for (const token of FORBIDDEN_TOKENS) {
      if (rawString.includes(`"${token}"`) || rawString.includes(`${token}:`)) {
        throw new Error(
          `CREDENTIALS_FORBIDDEN_IN_CTP01: Security invariant violation. Broker API keys, secrets, or passwords must NEVER be submitted during commercial intake.`
        );
      }
    }
  }

  // ── 3. CLIENT INTAKE SUBMISSION ──
  async submitIntake(payload = {}, context = {}) {
    // A. Security & credential inspection
    this.scanForProhibitedCredentials(payload);

    // B. Validation of Customer Details
    const customerData = payload.customer || {};
    const name = String(customerData.name || "").trim();
    const email = String(customerData.email || "").trim().toLowerCase();
    const country = String(customerData.country || payload.jurisdiction || "").trim();
    const organization = String(customerData.organization || "Individual / Self-Employed").trim();
    const customerType = customerData.customerType || "individual";

    if (!name) throw new Error("VALIDATION_ERROR: Customer name is required.");
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new Error("VALIDATION_ERROR: A valid email address is required.");
    }
    if (!country) throw new Error("VALIDATION_ERROR: Customer country / jurisdiction is required.");

    // C. Validation of Product Selection
    const productType = payload.productType;
    if (!PRODUCTS[productType]) {
      throw new Error(`VALIDATION_ERROR: Invalid product vertical '${productType}'. Supported: bot_studio, signal_intelligence, auto_execute.`);
    }

    // D. Validation of Market & Asset Classes
    const market = payload.market || "india";
    if (!MARKETS[market]) {
      throw new Error(`VALIDATION_ERROR: Invalid market '${market}'. Supported: india, international.`);
    }

    const assetClasses = Array.isArray(payload.assetClasses) && payload.assetClasses.length > 0
      ? payload.assetClasses
      : ["equities"];

    const exchange = String(payload.exchange || (market === "india" ? "NSE" : "NASDAQ")).trim();
    const broker = String(payload.broker || (market === "india" ? "Zerodha" : "Interactive Brokers")).trim();

    // E. Validation of Deployment Mode
    const deploymentMode = payload.deploymentMode || "saas";
    if (!DEPLOYMENT_MODES[deploymentMode]) {
      throw new Error(`VALIDATION_ERROR: Invalid deployment mode '${deploymentMode}'. Supported: saas, client_hosted.`);
    }

    // F. Resolve Customer & Tenant
    let customer = await this.repository.getCustomerByEmail(email);
    let customerId;
    let tenantId;

    if (customer) {
      customerId = customer.customerId;
      tenantId = customer.tenantId;
    } else {
      customerId = `cust_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      tenantId = context.tenantId || `tenant_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
      customer = {
        customerId,
        name,
        email,
        country,
        organization,
        customerType,
        phone: customerData.phone || null,
        tenantId,
        privacyConsent: true,
        createdAt: new Date()
      };
      await this.repository.saveCustomer(customer);
    }

    // G. Regulatory Gate Evaluation
    const requestId = `ctp_req_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
    const evaluation = evaluateComplianceGates({
      productType,
      market,
      assetClasses,
      broker,
      exchange,
      deploymentMode,
      jurisdiction: country,
      customerCountry: country,
      requirements: payload.requirements || {}
    });

    // H. Create Deployment Preferences
    const preferenceId = `ctp_pref_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const deploymentPreferences = {
      preferenceId,
      requestId,
      tenantId,
      hostingMode: deploymentMode,
      preferredEnvironment: payload.deploymentPreferences?.preferredEnvironment || (deploymentMode === "saas" ? "garuda_cloud" : "on_premise"),
      expectedUsers: Number(payload.deploymentPreferences?.expectedUsers) || 1,
      integrationRequirements: payload.deploymentPreferences?.integrationRequirements || [],
      supportRequirements: payload.deploymentPreferences?.supportRequirements || "standard",
      ipProtectionAcknowledged: true,
      createdAt: new Date()
    };
    await this.repository.saveDeploymentPreference(deploymentPreferences);

    // I. Create Compliance Review Record
    const reviewId = `ctp_rev_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;
    const complianceReview = {
      reviewId,
      requestId,
      tenantId,
      jurisdiction: country,
      productClassification: PRODUCTS[productType].regulatoryClassification,
      requiredReview: evaluation.complianceStatus === "COMPLIANCE_REVIEW",
      gates: evaluation.gates,
      evidenceReferences: evaluation.flags.map((f) => `FLAG:${f}`),
      status: evaluation.complianceStatus === "COMPLIANCE_REVIEW" ? "IN_REVIEW" : "PENDING",
      reviewer: "system_regulatory_guard",
      notes: evaluation.requiredReviews.join("; "),
      reviewedAt: new Date()
    };
    await this.repository.saveComplianceReview(complianceReview);

    // J. Create Product Request Record
    const productRequest = {
      requestId,
      customerId,
      tenantId,
      productType,
      market,
      assetClasses,
      exchange,
      broker,
      deploymentMode,
      jurisdiction: country,
      jurisdictionStatus: evaluation.jurisdictionStatus,
      requirements: {
        strategyDescription: payload.requirements?.strategyDescription || "",
        rulesAndIndicators: payload.requirements?.rulesAndIndicators || [],
        timeframes: payload.requirements?.timeframes || ["15m", "1h", "1d"],
        riskControls: {
          maxDrawdownPct: Number(payload.requirements?.riskControls?.maxDrawdownPct) || 5,
          dailyStopLossPct: Number(payload.requirements?.riskControls?.dailyStopLossPct) || 2,
          emergencyKillSwitch: true,
          positionSizingRule: payload.requirements?.riskControls?.positionSizingRule || "fixed_risk_per_trade"
        },
        backtestingRequired: payload.requirements?.backtestingRequired !== false,
        paperTradingRequired: payload.requirements?.paperTradingRequired !== false,
        deliveryPreferences: payload.requirements?.deliveryPreferences || "standard_dashboard",
        customNotes: payload.requirements?.customNotes || ""
      },
      complianceStatus: evaluation.complianceStatus,
      feasibilityStatus: "PENDING",
      commercialStatus: "NEW",
      liveExecutionDisabled: true, // Permanent invariant
      marketingGuaranteeDisclaimerAccepted: true,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    await this.repository.saveProductRequest(productRequest);

    // K. Log Tamper-Evident Audit Trail
    await this.auditService.logEvent({
      actor: email,
      actorType: "customer",
      tenantId,
      entityType: "product_request",
      entityId: requestId,
      action: "REQUIREMENTS_SUBMITTED",
      metadata: {
        productType,
        market,
        deploymentMode,
        complianceStatus: evaluation.complianceStatus,
        jurisdictionStatus: evaluation.jurisdictionStatus,
        liveExecutionDisabled: true
      }
    });

    return {
      success: true,
      message: "Commercial trading intake requirements recorded successfully.",
      data: {
        requestId,
        customerId,
        tenantId,
        product: PRODUCTS[productType].title,
        workflowStatus: evaluation.complianceStatus,
        jurisdictionStatus: evaluation.jurisdictionStatus,
        deploymentMode: DEPLOYMENT_MODES[deploymentMode].name,
        liveExecutionDisabled: true,
        gates: evaluation.gates,
        receiptRecord: {
          timestamp: productRequest.createdAt,
          ipNotice: "GARUDA retains 100% core intellectual property.",
          noAdviceNotice: "No personalized investment advice or guaranteed return warranties are provided.",
          executionNotice: "Live execution is disabled. All strategies run in backtest/simulation mode until founder & regulatory approval."
        }
      }
    };
  }

  // ── 4. TENANT-ISOLATED REQUEST RETRIEVAL ──
  async getRequest(requestId, context = {}) {
    const request = await this.repository.getProductRequest(requestId);
    if (!request) {
      throw new Error(`NOT_FOUND: Request '${requestId}' not found.`);
    }

    // Multi-tenant isolation check
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    if (!isFounder && context.tenantId && request.tenantId !== context.tenantId) {
      throw new Error(
        `FORBIDDEN: Tenant isolation violation. You cannot inspect another tenant's commercial request.`
      );
    }

    const [customer, deploymentPreferences, complianceReview, proposal] = await Promise.all([
      this.repository.getCustomer(request.customerId),
      this.repository.getDeploymentPreferenceByRequestId(requestId),
      this.repository.getComplianceReviewByRequestId(requestId),
      this.repository.getProposalByRequestId(requestId)
    ]);

    return {
      success: true,
      data: {
        request,
        customer,
        deploymentPreferences,
        complianceReview,
        proposal
      }
    };
  }

  // ── 5. LIST REQUESTS WITH FILTERING ──
  async listRequests(filters = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    const tenantFilter = isFounder ? filters.tenantId : (context.tenantId || filters.tenantId);

    const requests = await this.repository.listProductRequests({
      tenantId: tenantFilter,
      productType: filters.productType,
      market: filters.market,
      status: filters.status
    });

    return {
      success: true,
      count: requests.length,
      data: requests
    };
  }

  // ── 6. UPDATE COMPLIANCE GATES ──
  async updateComplianceReview(requestId, updates = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    if (!isFounder) {
      throw new Error("UNAUTHORIZED: Only Founder / Compliance authority can update compliance reviews.");
    }

    const request = await this.repository.getProductRequest(requestId);
    if (!request) throw new Error(`NOT_FOUND: Request '${requestId}' not found.`);

    let review = await this.repository.getComplianceReviewByRequestId(requestId);
    if (!review) throw new Error(`NOT_FOUND: Compliance review for '${requestId}' not found.`);

    // Safeguard: Never permit un-blocking automated live execution in CTP-01.1
    if (updates.gates && updates.gates.automated_order_execution === "VERIFIED") {
      throw new Error("REGULATORY_INVARIANT_VIOLATION: Live order execution cannot be verified without exchange empanelment and founder release.");
    }

    const updatedReview = {
      ...review,
      gates: { ...review.gates, ...(updates.gates || {}) },
      status: updates.status || review.status,
      notes: updates.notes || review.notes,
      reviewer: context.actorId || "platform_founder",
      reviewedAt: new Date()
    };

    await this.repository.saveComplianceReview(updatedReview);

    if (updates.workflowStatus) {
      request.complianceStatus = updates.workflowStatus;
      await this.repository.saveProductRequest(request);
    }

    await this.auditService.logEvent({
      actor: context.actorId || "platform_founder",
      actorType: "founder",
      tenantId: request.tenantId,
      entityType: "compliance_review",
      entityId: review.reviewId,
      action: "COMPLIANCE_REVIEW_UPDATED",
      metadata: { requestId, status: updatedReview.status, gates: updatedReview.gates }
    });

    return { success: true, data: updatedReview };
  }

  // ── 7. MARK FEASIBILITY ──
  async markFeasibility(requestId, { feasibilityStatus, notes } = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    if (!isFounder) {
      throw new Error("UNAUTHORIZED: Only Founder can evaluate technical feasibility.");
    }

    const request = await this.repository.getProductRequest(requestId);
    if (!request) throw new Error(`NOT_FOUND: Request '${requestId}' not found.`);

    request.feasibilityStatus = feasibilityStatus || "FEASIBLE";
    request.complianceStatus = feasibilityStatus === "FEASIBLE" ? "FEASIBILITY_REVIEW" : "ON_HOLD";
    await this.repository.saveProductRequest(request);

    await this.auditService.logEvent({
      actor: context.actorId || "platform_founder",
      actorType: "founder",
      tenantId: request.tenantId,
      entityType: "product_request",
      entityId: requestId,
      action: "FEASIBILITY_MARKED",
      metadata: { feasibilityStatus, notes }
    });

    return { success: true, data: request };
  }

  // ── 8. PREPARE / DRAFT PROPOSAL ──
  async prepareProposalDraft(requestId, proposalPayload = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    if (!isFounder) {
      throw new Error("UNAUTHORIZED: Only Founder can draft commercial proposals.");
    }

    const request = await this.repository.getProductRequest(requestId);
    if (!request) throw new Error(`NOT_FOUND: Request '${requestId}' not found.`);

    let proposal = await this.repository.getProposalByRequestId(requestId);
    const proposalId = proposal ? proposal.proposalId : `ctp_prop_${Date.now()}_${crypto.randomBytes(3).toString("hex")}`;

    const defaultDeliverables = [
      `Tenant-isolated deployment (${request.deploymentMode.toUpperCase()})`,
      `${PRODUCTS[request.productType].title} configured for ${request.market.toUpperCase()} [${request.exchange}]`,
      "Systematic risk-management harness & automated fail-safe kill switches",
      "Historical backtesting & paper-trading simulation telemetry",
      "Sovereign API documentation & client integration guide"
    ];

    const defaultMilestones = [
      { name: "Phase 1: Architecture Blueprint & Sandbox Verification", timeline: "Week 1-2", amount: proposalPayload.pricing?.setupFee ? proposalPayload.pricing.setupFee * 0.4 : 50000, status: "PENDING" },
      { name: "Phase 2: Strategy Rule Engine & Paper Simulation", timeline: "Week 3-4", amount: proposalPayload.pricing?.setupFee ? proposalPayload.pricing.setupFee * 0.4 : 50000, status: "PENDING" },
      { name: "Phase 3: Acceptance Verification & Runtime Handover", timeline: "Week 5", amount: proposalPayload.pricing?.setupFee ? proposalPayload.pricing.setupFee * 0.2 : 25000, status: "PENDING" }
    ];

    const draftProposal = {
      proposalId,
      requestId,
      tenantId: request.tenantId,
      scope: proposalPayload.scope || `Commercial implementation of ${PRODUCTS[request.productType].title} for ${request.jurisdiction}.`,
      deliverables: proposalPayload.deliverables || defaultDeliverables,
      milestones: proposalPayload.milestones || defaultMilestones,
      pricing: {
        currency: proposalPayload.pricing?.currency || (request.market === "india" ? "INR" : "USD"),
        setupFee: Number(proposalPayload.pricing?.setupFee) || 125000,
        recurringFee: Number(proposalPayload.pricing?.recurringFee) || 25000,
        licenseFee: Number(proposalPayload.pricing?.licenseFee) || 0,
        billingCycle: proposalPayload.pricing?.billingCycle || "monthly"
      },
      exclusions: [
        "Zero investment advice: GARUDA does not provide stock recommendations or financial management.",
        "Zero guaranteed returns: All algorithmic systems carry inherent market risk.",
        "Live order execution disabled without certified regulatory empanelment and verified broker clearance.",
        "100% Core IP Retention: GARUDA OS retains all patents, source code, and underlying algorithmic frameworks."
      ],
      approvalStatus: "PROPOSAL_DRAFT",
      founderApproval: {
        approved: false,
        approvedBy: null,
        timestamp: null,
        digitalSignature: null,
        algorithm: null,
        publicKeyFingerprint: null,
        founderNotes: null
      },
      createdAt: proposal ? proposal.createdAt : new Date(),
      updatedAt: new Date()
    };

    await this.repository.saveProposal(draftProposal);

    request.proposalId = proposalId;
    request.complianceStatus = "PROPOSAL_DRAFT";
    await this.repository.saveProductRequest(request);

    await this.auditService.logEvent({
      actor: context.actorId || "platform_founder",
      actorType: "founder",
      tenantId: request.tenantId,
      entityType: "proposal",
      entityId: proposalId,
      action: "PROPOSAL_DRAFT_CREATED",
      metadata: { requestId, pricing: draftProposal.pricing }
    });

    return { success: true, data: draftProposal };
  }

  // ── 9. FOUNDER APPROVAL ON PROPOSAL WITH ASYMMETRIC DIGITAL SIGNATURE ──
  async approveProposal(proposalId, { founderNotes } = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    if (!isFounder) {
      throw new Error("UNAUTHORIZED: Founder approval is strictly mandatory for commercial proposal activation.");
    }

    const proposal = await this.repository.getProposal(proposalId);
    if (!proposal) throw new Error(`NOT_FOUND: Proposal '${proposalId}' not found.`);

    const request = await this.repository.getProductRequest(proposal.requestId);
    if (!request) throw new Error(`NOT_FOUND: Request for proposal '${proposalId}' not found.`);

    // 🛡️ GENUINE ASYMMETRIC Ed25519 DIGITAL SIGNATURE
    const signatureResult = this.founderSignature.signProposal({
      proposalId,
      requestId: request.requestId,
      tenantId: request.tenantId,
      scope: proposal.scope,
      pricing: proposal.pricing,
      founderNotes: founderNotes || "Approved for commercial contract by Founder Praveen Mahawar."
    });

    proposal.approvalStatus = "APPROVED_BY_FOUNDER";
    proposal.founderApproval = {
      approved: true,
      approvedBy: signatureResult.approvedBy,
      timestamp: new Date(signatureResult.timestamp),
      digitalSignature: signatureResult.digitalSignature,
      canonicalPayload: signatureResult.canonicalPayload,
      algorithm: signatureResult.algorithm,
      publicKeyFingerprint: signatureResult.publicKeyFingerprint,
      founderNotes: signatureResult.founderNotes
    };
    await this.repository.saveProposal(proposal);

    request.complianceStatus = "APPROVED_FOR_CONTRACT";
    request.commercialStatus = "QUALIFIED";
    await this.repository.saveProductRequest(request);

    // If client-hosted mode, issue a trial licensed token automatically
    let licensePackage = null;
    if (request.deploymentMode === "client_hosted") {
      const customer = await this.repository.getCustomer(request.customerId);
      const lic = this.licenseService.generateLicense({
        tenantId: request.tenantId,
        customerId: request.customerId,
        organization: customer?.organization || "Corporate Client",
        allowedProducts: [request.productType],
        validityDays: 90
      });
      licensePackage = lic.licensePackage;
    }

    await this.auditService.logEvent({
      actor: "founder_praveen",
      actorType: "founder",
      tenantId: request.tenantId,
      entityType: "proposal",
      entityId: proposalId,
      action: "FOUNDER_PROPOSAL_APPROVED_ED25519",
      metadata: {
        digitalSignature: signatureResult.digitalSignature,
        publicKeyFingerprint: signatureResult.publicKeyFingerprint,
        algorithm: "Ed25519",
        approvedForContract: true
      }
    });

    return {
      success: true,
      message: "Proposal approved with genuine Ed25519 digital signature by Founder Praveen Mahawar.",
      data: {
        proposal,
        clientLicense: licensePackage
      }
    };
  }

  // ── 10. VERIFY FOUNDER DIGITAL SIGNATURE ──
  async verifyProposalSignature(proposalId) {
    const proposal = await this.repository.getProposal(proposalId);
    if (!proposal) throw new Error(`NOT_FOUND: Proposal '${proposalId}' not found.`);

    if (!proposal.founderApproval || !proposal.founderApproval.digitalSignature) {
      return { verified: false, reason: "NO_DIGITAL_SIGNATURE_FOUND" };
    }

    const verification = this.founderSignature.verifyProposalSignature({
      canonicalPayload: proposal.founderApproval.canonicalPayload,
      digitalSignature: proposal.founderApproval.digitalSignature
    });

    return {
      verified: verification.valid,
      details: verification
    };
  }

  // ── 11. AUDIT EVENTS RETRIEVAL WITH CHAIN INTEGRITY ──
  async getAuditEvents(filters = {}, context = {}) {
    const isFounder = context.role === "platform_founder" || context.isFounderApproved === true;
    const tenantFilter = isFounder ? filters.tenantId : context.tenantId;

    const events = await this.repository.listAuditEvents({
      tenantId: tenantFilter,
      entityId: filters.entityId,
      limit: filters.limit || 100
    });

    const chainVerification = this.auditService.verifyAuditChain(events);

    return {
      success: true,
      count: events.length,
      chainIntegrity: chainVerification,
      data: events
    };
  }

  // ── 12. EXPORT STRUCTURED REQUIREMENTS WITH INTEGRITY SEAL ──
  async exportStructuredRequirements(requestId, context = {}) {
    const fullData = await this.getRequest(requestId, context);
    const auditLogs = await this.repository.listAuditEvents({ entityId: requestId });
    const chainVerification = this.auditService.verifyAuditChain(auditLogs);

    const exportRecord = {
      exportVersion: "CTP-01.1",
      exportedAt: new Date().toISOString(),
      platform: "GARUDA Commercial Trading Platform",
      data: fullData.data,
      auditHistory: auditLogs,
      auditChainIntegrity: chainVerification,
      verificationDigest: crypto
        .createHash("sha256")
        .update(JSON.stringify(fullData.data))
        .digest("hex")
    };

    await this.auditService.logEvent({
      actor: context.actorId || "user",
      actorType: context.role === "platform_founder" ? "founder" : "customer",
      tenantId: fullData.data.request.tenantId,
      entityType: "product_request",
      entityId: requestId,
      action: "REQUIREMENTS_EXPORTED",
      metadata: { digest: exportRecord.verificationDigest }
    });

    return { success: true, exportRecord };
  }
}

const defaultCtpService = new CtpService();

module.exports = {
  CtpService,
  defaultCtpService
};
