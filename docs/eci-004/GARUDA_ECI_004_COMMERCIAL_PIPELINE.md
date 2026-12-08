# GARUDA-ECI-004 — Commercial Execution Pipeline Architecture

**Connector:** `src/services/commercialExecutionPipeline.js`

## End-to-End 12-Step State Machine
1. `captureOpportunity()` -> Qualifies opportunity (`LeadQualificationEngine`), flags missing contact/source as `REJECTED_UNVERIFIABLE`.
2. `analyzeRequirements()` -> Consent-gated extraction (`processMeetingTranscript`) of `deliverables`, `decisions`, `actionItems`, `acceptanceCriteria`, and `missingInfo`.
3. `generateDraftProposal()` -> Creates `DRAFT` proposal (`ProposalGenerator`) with scope, exclusions, milestones, pricing, payment terms, assumptions.
4. `approveProposal()` -> Mandatory **Founder Gate** (`status: "APPROVED"`). Execution throws `FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION` without it.
5. `createExecutionPlanAndRun()` -> Generates plan, runs tasks, verifies real files on disk with SHA-256.
6. `runQualityAssurance()` -> Verifies artifacts exist and tasks passed; blocks delivery (`QA_BLOCKED`) on failure.
7. `deliverAndRecordAcceptance()` -> Packages delivery manifest + QA evidence + client feedback/acceptance.
8. `generateDraftInvoice()` -> Creates draft invoice (`UNPAID`, placeholder GSTINs unless verified).
9. `recordPaymentConfirmation()` -> Requires `referenceId` + `evidenceText` (`PAYMENT_EVIDENCE_REQUIRED` otherwise) -> generates `paymentProofSha256`.
10. `getRevenueReport()` -> Reconciles `actualRevenueReceivedINR` separately from `syntheticTestRevenueINR`.
