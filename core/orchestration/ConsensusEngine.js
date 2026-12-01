/**
 * 🦅 GARUDA OS — CONSENSUS ENGINE
 * Mathematical & Evidence-Backed Inter-Agent Dispute Resolution & Policy Gate
 * Spec: GARUDA Autonomous Intelligence Transformation Section 1
 */

const FOUNDER_PROTECTED_ACTIONS = [
  "PRODUCTION_DEPLOYMENT",
  "PRODUCTION_DEPLOY",
  "DEPLOY",
  "FINANCIAL_TRANSACTION",
  "TREASURY_TRANSFER",
  "PAYMENT",
  "COMMERCIAL_COMMITMENT",
  "COMMERCIAL_PRICING_COMMITMENT",
  "COMMERCIAL_PROPOSAL_DISPATCH",
  "CONTRACT_ACCEPTANCE",
  "CUSTOMER_COMMUNICATION_DISPATCH",
  "EXTERNAL_LIVE_OUTREACH",
  "GIT_PUSH_REMOTE",
  "GIT_PUSH",
  "GIT_COMMIT",
  "DESTRUCTIVE_DATABASE_OPERATION",
  "SECURITY_POLICY_MUTATION",
  "CREDENTIAL_ESCALATION"
];

class ConsensusEngine {
  constructor(options = {}) {
    this.pawanAstraId = options.pawanAstraId || "pawan_astra_core";
  }

  isFounderProtectedAction(actionType) {
    return FOUNDER_PROTECTED_ACTIONS.includes(String(actionType || "").toUpperCase());
  }

  evaluateDispute({ taskId, actionType, positions = [], policyRules = [] }) {
    // 1. Check for Supreme Founder Protected Actions
    if (this.isFounderProtectedAction(actionType)) {
      return {
        resolved: false,
        status: "HUMAN_APPROVAL_REQUIRED",
        decision: null,
        reason: `MANDATORY_FOUNDER_APPROVAL: Action '${actionType}' cannot be decided by agent consensus alone.`,
        escalateToFounder: true,
        evidenceSummary: positions
      };
    }

    if (!positions || positions.length === 0) {
      return {
        resolved: false,
        status: "TASK_BLOCKED",
        reason: "NO_POSITIONS_SUBMITTED"
      };
    }

    // 2. Score positions by empirical evidence and confidence
    const scored = positions.map(pos => {
      let score = (pos.confidence || 0.5) * 40; // Max 40 points from confidence
      
      // Evidence check: file paths, lines, command output, SHA-256 hashes
      const evidences = pos.evidence_references || [];
      score += Math.min(evidences.length * 15, 45); // Max 45 points from concrete evidence

      // Policy compliance
      const violatesPolicy = policyRules.some(rule => rule.check && rule.check(pos));
      if (violatesPolicy) {
        score = -100; // Physical disqualification
      }

      return {
        agentId: pos.sender_agent_id,
        proposedAction: pos.proposed_action,
        score,
        claims: pos.claims,
        hasEvidence: evidences.length > 0
      };
    });

    scored.sort((a, b) => b.score - a.score);

    const winner = scored[0];
    const runnerUp = scored[1];

    // If disqualified or score is too low
    if (winner.score < 30) {
      return {
        resolved: false,
        status: "TASK_BLOCKED",
        reason: "INSUFFICIENT_EVIDENCE_FOR_CONSENSUS",
        details: scored
      };
    }

    // Check margin of victory
    if (runnerUp && (winner.score - runnerUp.score < 10)) {
      // Disagreement remains close -> Escalate to PAWAN ASTRA / Founder
      return {
        resolved: false,
        status: "CONFLICT_DETECTED",
        reason: "TIE_DETECTED_MARGIN_TOO_CLOSE",
        recommendedResolver: this.pawanAstraId,
        topContenders: [winner, runnerUp]
      };
    }

    return {
      resolved: true,
      status: "CONSENSUS_REACHED",
      winningAgent: winner.agentId,
      acceptedAction: winner.proposedAction,
      score: winner.score,
      reason: "Empirical evidence superior and policy verified"
    };
  }
}

module.exports = {
  ConsensusEngine,
  FOUNDER_PROTECTED_ACTIONS
};
