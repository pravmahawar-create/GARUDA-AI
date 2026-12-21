# GARUDA 2 GB Free RAM Safe Growth Stack (Steps 1–4)

> **Golden Hardware Rule**: 8.2 GB RAM (~2 GB free) laptop par kabhi bhi local Ollama, local Whisper, Docker-compose, ya ComfyUI mat chalao. Saara heavy AI cloud APIs par aur heavy automation cloud servers par chalao.

---

## 1. Cashflow Engine (`Godzilladn/maps-business-finder`)
- **Installed At**: `external-tools/maps-business-finder/` (zero Chrome, zero dependencies, ~20 MB RAM).
- **Verified Sample**: `data/leads/maps_raipur_dental.csv` (181 businesses, 66 with websites, real phone numbers).
- **Run Any City / Niche**:
  ```powershell
  node external-tools/maps-business-finder/maps-business-finder.mjs "dental clinics in Indore" --format csv --out data/leads/maps_indore_dental.csv
  ```
- **Next**: Generated CSV ko `/wa-campaigns` (`http://localhost:5000/wa-campaigns`) aur `billing/` / Razorpay (`GARUDA_PAYMENT_PAGE_URL`) ke saath clients close karne ke liye use karein.

---

## 2. Viral Video Factory (`lcy362/agnes-video-generator` + `Remotion`)
- **Installed At**: `external-tools/agnes-video-generator/` (Python 3.11.9 verified, zero GPU required).
- **Setup (1-Time)**:
  1. Free API key lein: `https://platform.agnes-ai.com`
  2. `external-tools/agnes-video-generator/.env` mein `AGNES_API_KEY=...` paste karein.
  3. Lightweight dependencies install karein (`pip install -r external-tools/agnes-video-generator/requirements.txt`) aur `python external-tools/agnes-video-generator/server.py` (`PORT=8765`) chalayein.
- **Programmatic Templates**: Bulk promo/story overlays ke liye `remotion-dev/remotion` ko `creativeProductionWorker.js` (`FFmpeg`) ke saath pair karein.

---

## 3. Max Free Tokens (`OpenRouter :free` + `LiteLLM` / `One-API`)
- **`core/intelligence/ModelRouter.js` Upgraded**:
  - Naya `openrouter` adapter wired hai (free `:free` models: `meta-llama/llama-3.3-70b-instruct:free`, `qwen/qwen-2.5-coder-32b-instruct:free`, `google/gemma-3-27b-it:free`).
  - `.env` mein sirf `OPENROUTER_API_KEY=...` daalte hi automatic free fallback pool active ho jayega.
  - Agar aap cloud par `BerriAI/litellm` ya `songquanpeng/one-api` host karein, toh `.env` mein `LITELLM_BASE_URL` / `ONE_API_BASE_URL` set karke 100+ providers pool kar sakte hain.

---

## 4. Cloud Automation & Recurring CRM Stack (0 MB Laptop RAM)
- **WhatsApp SaaS Gateway**: `watahub/watahub` ko Cloudflare Workers (free tier) par deploy karein — 0 MB laptop RAM.
- **Workflow & AI Receptionist**: `n8n-io/n8n` / `activepieces/activepieces` + `Hiberius/whatsapp-receptionist` / `twentyhq/twenty` ko Render/Oracle cloud par host karein (local laptop par Docker mat chalayein).
- **GARUDA Native Routes Already Ready**: `/api/whatsapp-campaigns`, `/api/digital-studio`, `/api/revenue/pipeline/*`.
