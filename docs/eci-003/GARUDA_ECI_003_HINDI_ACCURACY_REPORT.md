# GARUDA-ECI-003 — Hindi / Hinglish Transcription & Extraction Report

## 1. Sequential Model Comparison (`faster-whisper` `tiny` vs `small` on CPU `int8`)
Host RAM before test: `8.25 GB` total (`1.31 GB` free). Disk free: `22.42 GB` (`D:`).

| Run | Model | Lang | Latency | Transcript Output | Decisions | Actions | Requirements |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `en_tiny` | `tiny` | `en` | `1565.45ms` | `"Client requirement is a 24-7 WhatsApp booking bot. We approved a budget of 50,000 rupees. Action item deliver the prototype by Friday."` | `1` | `1` | `2` |
| `en_small` | `small` | `en` | `85979.84ms` (incl. 244MB download) | `"Client requirement is a 24-7 WhatsApp booking bot. We approved a budget of Rs 50,000. Action item, deliver the prototype by Friday."` | `1` | `1` | `2` |
| `hi_tiny` | `tiny` | `hi` | `1514.64ms` | `"client co 1 WhatsApp booking website chehi wemne budget 50,000 approfed kya hai action item Friday tuk demo bhejna hai"` | `0` | `1` | `1` |
| `hi_small` | `small` | `hi` | `5637.91ms` (warm) | `"ख्लाँद को एक वद्साब बुकिंग वेप्साइच चाहिए हमने बजज्ट फ्टी ख्फ्टी ख्फ्टी आप्रूट क्या है आख्छन अईटिम फ्रटे तक देमो भेजना है"` | `0` | `0` | `0` |

## 2. Exact Findings & Limitations
- **Why `tiny` remains default (`GARUDA_WHISPER_MODEL || "tiny"`):** `tiny` is **3.7x faster** on CPU (`1.51s` vs `5.64s` warm) and keeps Hinglish loanwords in Roman script (`WhatsApp`, `budget`, `action item`).
- **Why `hi_small` scored `0` on extraction:** `small` output phonetic Devanagari transliteration (`"ख्लाँद"`, `"वद्साब"`, `"आप्रूट"`, `"आख्छन अईटिम"`), which broke keyword matching.
- **Why `hi_tiny` missed `decisions`:** `tiny` transcribed `"approved"` as `"approfed"`. Per anti-fabrication rules, GARUDA **never invents** missing decisions.
- **Extraction Improvement (`splitClauses`):** Unpunctuated Hinglish text passed directly to `processMeetingTranscript()` now splits on Hinglish discourse markers (`Action item`, `We approved`, `Humne`, `Client ko`) and extracts `decisions: 1`, `actionItems: 1`, `clientRequirements: 2` accurately (verified in `tests/garuda_eci_003.test.js`).
- **Resource Metric Note:** `peakRssMb` returned `null` in `local_whisper_stt.py` due to `psapi` WinDLL binding; process execution remained stable within `1.31 GB` free RAM.
