/**
 * 🦅 GARUDA OS — REVENUE OPERATIONS: PROPOSALS & B2B INVOICES
 * Executive Visual Brief Generator & B2B IT Software Billing Engine
 * Spec: GARUDA Autonomous Intelligence Transformation Section 5
 */

class ProposalGenerator {
  generateExecutiveBrief({ prospectName, industry = "ENTERPRISE", bleedPoints = [], architectureSolution, commercialModel }) {
    // Generates responsive dark-luxury executive HTML/Markdown visual brief complying with Golden Rule 2
    return {
      prospect: prospectName,
      subject: `🦅 GARUDA OS Sovereign Architecture Brief: High-Availability Infrastructure for ${prospectName}`,
      html: `
<div style="background: #0B0E14; color: #F1F5F9; max-width: 600px; margin: 0 auto; padding: 2rem; font-family: -apple-system, sans-serif; border-radius: 12px; border: 1px solid rgba(255,255,255,0.1);">
  <div style="font-size: 1.4rem; font-weight: 800; color: #D6A84F; margin-bottom: 0.5rem;">🦅 GARUDA OS</div>
  <div style="font-size: 0.85rem; color: #94A3B8; margin-bottom: 1.5rem;">Sovereign Autonomous Infrastructure & Zero-Custody Orchestration</div>

  <div style="background: #111827; border: 1px solid #1F2937; border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem;">
    <div style="font-size: 0.75rem; color: #EF4444; font-weight: 700; text-transform: uppercase;">Identified Operational Bleed Points</div>
    <ul style="font-size: 0.85rem; color: #CBD5E1; padding-left: 1.2rem; margin-top: 0.5rem;">
      ${bleedPoints.map(b => `<li>${b}</li>`).join("")}
    </ul>
  </div>

  <div style="background: #111827; border: 1px solid #1F2937; border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem;">
    <div style="font-size: 0.75rem; color: #10B981; font-weight: 700; text-transform: uppercase;">GARUDA Architectural Solution</div>
    <div style="font-size: 0.85rem; color: #CBD5E1; margin-top: 0.5rem;">${architectureSolution}</div>
  </div>

  <div style="background: #1E293B; border-radius: 8px; padding: 1rem; margin-bottom: 1.5rem; text-align: center;">
    <div style="font-size: 0.78rem; color: #94A3B8;">Commercial Licensing Framework</div>
    <div style="font-size: 1.1rem; font-weight: 800; color: #F8FAFC; margin-top: 4px;">${commercialModel}</div>
  </div>

  <div style="text-align: center;">
    <a href="https://www.garudaos.in" style="background: #D6A84F; color: #0B0E14; padding: 0.75rem 1.8rem; border-radius: 6px; text-decoration: none; font-weight: 700; font-size: 0.9rem; display: inline-block;">
      Schedule Founder Alignment
    </a>
  </div>
</div>
`,
      generatedAt: new Date().toISOString()
    };
  }
}

class InvoiceManager {
  generateB2BInvoice({ invoiceNumber, clientName, clientGstin = null, amountINR, description = "IT Software Licensing & Database Orchestration SLA" }) {
    return {
      invoiceNumber: invoiceNumber || `INV-${Date.now()}`,
      date: new Date().toISOString().split("T")[0],
      sacCode: "998314",
      serviceDescription: description,
      vendor: {
        legalName: "GARUDA OS Sovereign Systems",
        founder: "Praveen Mahawar",
        email: "praveen@garudaos.in",
        status: "Pure IT Software Intermediary under Sec 79 IT Act"
      },
      client: {
        name: clientName,
        gstin: clientGstin
      },
      amountINR,
      taxRate: "18% GST (if domestic B2B)",
      status: "GENERATED"
    };
  }
}

class PaymentReconciliation {
  reconcileWebhook({ expectedAmount, webhookPayload, signatureVerified }) {
    if (!signatureVerified) {
      return { reconciled: false, status: "SIGNATURE_VERIFICATION_FAILED" };
    }

    const payloadAmount = Number(webhookPayload.amount || 0);
    const amountMatch = Math.abs(expectedAmount - payloadAmount) < 0.01;

    if (!amountMatch) {
      return {
        reconciled: false,
        status: "AMOUNT_MISMATCH_QUARANTINE",
        expected: expectedAmount,
        received: payloadAmount
      };
    }

    return {
      reconciled: true,
      status: "SETTLED",
      utr: webhookPayload.utr || webhookPayload.bankRef || "UTR_VERIFIED",
      timestamp: new Date().toISOString()
    };
  }
}

module.exports = {
  ProposalGenerator,
  InvoiceManager,
  PaymentReconciliation
};
