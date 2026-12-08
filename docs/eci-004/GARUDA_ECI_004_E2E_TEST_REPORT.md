# GARUDA-ECI-004 — E2E & Regression Test Report

## 1. Synthetic 12-Step E2E Validation (`tests/garuda_eci_004_e2e.test.js`)
- **Client:** `SYNTHETIC_CLIENT: Apex Dental Demo` (`isSynthetic: true`)
- **Project:** `AI-powered WhatsApp Booking Website` (`INR 35,000` synthetic value)
- **Verified Gates:**
  - Unapproved execution blocked (`FOUNDER_APPROVAL_REQUIRED_BEFORE_EXECUTION`).
  - Deliverable artifacts (`booking-portal.html`, `qa-checklist.md`) created & SHA-256 verified.
  - QA gate passed (`checkedArtifacts: 2`).
  - Payment without evidence blocked (`PAYMENT_EVIDENCE_REQUIRED`).
  - Test payment reconciled into `syntheticTestRevenueINR: 35000` while `actualRevenueReceivedINR: 0`.
- **Result:** **PASS** (`12.90ms`).

## 2. Full Regression Results
- `node --test tests/garuda_eci_004_e2e.test.js tests/garuda_eci_001.test.js tests/garuda_eci_002.test.js tests/garuda_eci_003.test.js`: **11/11 PASS**, `0` fail (`ECI_ALL_EXIT=0`, `4534.32ms`).
- `npm run test:shield`: **19/19 PASS**, `0` fail (`SHIELD_EXIT=0`, `384.22ms`).
- Pre-audit existing suites: `governedProjectDeliveryService.test.js` (`10/10` PASS), `gst.test.js` (`5/5` PASS), `razorpayTestPaymentService.test.js` (PASS), `revenuePilotLedgerService.test.js` (PASS).
