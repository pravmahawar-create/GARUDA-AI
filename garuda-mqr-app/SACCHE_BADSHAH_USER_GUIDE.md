# Sacche Badshah — Complete Video-Ready User Guide (Hinglish)

> **Purpose:** Yeh guide un sabhi logon ke liye hai jo **Sacche Badshah** system ko use karenge ya iska training/demo video banayenge. Har button, har tab, aur har rule seedha **actual working code** ke hisaab se likha gaya hai — koi hawa-hawai baat nahi.

---

## 1. APK vs Chrome Web Link — Kaise Chalega? (Download Zaroori Hai Ya Nahi?)

Sabse pehle sabse bada confusion clear kar lo:

### Option A: Chrome Browser Link (Bina Kisi Download Ke)
- **Teeno Panels (Operator App, Manager Panel, Admin Console)** seedhe **Google Chrome** me URL daal kar chal sakte hain. **Koi app download karne ki zaroorat nahi hai.**
- Phone ke Chrome me link kholo → upar right side me **3 dots (⋮)** dabao → **"Add to Home screen"** dabao → phone ke home screen par icon ban jayega aur bilkul app ki tarah khulega.
- **Local Preview Links (Testing / Video Shoot ke liye):**
  - **Backend API Server:** `http://127.0.0.1:3099`
  - **Operator App (`Sacche Badshah`):** `http://127.0.0.1:5174/` (ya deployed URL)
  - **Manager Panel (`Pandey Ji`):** `http://127.0.0.1:5174/manager.html` (ya `VITE_APP_PANEL=manager` build)
  - **Founder / Admin Console (Private):** `http://127.0.0.1:5174/admin.html` (ya `VITE_APP_PANEL=admin` build)

### Option B: Ek Single Android APK (Saare Operators Ke Liye)
- Operator App ko **ek single `.apk` file** ke roop me sabhi operators ke Android phones par install kiya ja sakta hai.
- **Har operator ke liye alag APK nahi banana padta.** Ek hi APK sab phone me chalega — bas har operator apna **Operator ID + 4-digit PIN** daal kar login karega aur uska phone **Device Binding** se lock ho jayega.
- **Manager aur Admin** apne browser (Chrome) se hi kaam karenge — unke liye APK ki zaroorat nahi hoti.

---

## 2. 3-Tier System Overview (Teen Alag Panels)

System 3 levels me banta hua hai taaki kaam saaf rahe aur security leak na ho:

| Panel | Kiske Liye Hai | Login Kaise Hota Hai | Kya-Kya Kar Sakta Hai |
| :--- | :--- | :--- | :--- |
| **1. `Sacche Badshah` Operator App** | Field / Desk Operators (`OP-101`, etc.) | **Merchant ID + Operator ID + 4-digit PIN** + **Device Approval** | QR banana, WhatsApp par bhejna, PNG download karna, 12-digit UTR submit karna, History dekhna |
| **2. `Pandey Ji` Manager Panel** | Merchant Manager (`MGR-PANDEY`) | **Merchant ID + Manager ID + PIN** (`5678` preview me) | UTR Verify/Reject karna, VPA Pause/Activate & Tier (`ALL`/`TRIAL`/`CLEAN`) set karna, Sweep-Out Reset, Team Leads & Operators banana, Devices Approve/Revoke karna, Kill Switch |
| **3. Private Founder / Admin Console** | Sirf Owner / Super Admin | **Admin Secret Token** (`x-mqr-admin-secret` / Bearer) | Naye Merchants & Flows banana, Naye VPAs (UPI IDs) Pool me add karna, Global Kill Switch, Cross-Merchant Blacklist (Block/Unblock), I4C/1930 Exposure Log & VPA Quarantine, BSA Section 63 Evidence Export |

> **Preview Login Credentials (Local Testing `m_raipur_dev`):**
> - **Operator:** Merchant `m_raipur_dev` | Operator ID `OP-101` | PIN `1234`
> - **Manager:** Merchant `m_raipur_dev` | Manager ID `MGR-PANDEY` | PIN `5678`

---

## 3. Feature-by-Feature How-To (Add / Edit / Pause-Subtract / Delete / Verify)

### A. Receiving VPAs / UPI Pool (Paisay Aane Wale UPI Accounts)

1. **Naya VPA (UPI ID) Kaise ADD Karein?**
   - **Kahan:** **Admin Console** → **`UPI Pool`** tab → neeche **`Create Account`** form.
   - **Kya Bharein:** Merchant ID (`m_raipur_dev`), UPI ID (e.g. `sacchebadshah13@okaxis`), Payee Name (e.g. `SACCHE BADSHAH POOL 13`), Bank Name, Daily Limit (INR, e.g. `50000`), Tx Count Limit (e.g. `50`), Cooldown Seconds, aur Tier (`ALL` / `TRIAL` / `CLEAN`).
   - **Submit:** **`Create Account`** button dabayein.
   - *(Note: Manager Panel me naya VPA add karne ka form nahi hai — Manager sirf maujooda VPAs ko control karta hai.)*

2. **VPA Tier (`ALL` / `TRIAL` / `CLEAN`) Kaise Badlein? (Anti-Freeze Protection)**
   - **Kahan:** **Manager Panel** → **`Pool`** tab (ya **Admin Console** → **`UPI Pool`** tab) → har VPA card ke neeche right side me **Tier dropdown** hai (`Tier: ALL (Any)`, `Tier: TRIAL (New)`, `Tier: CLEAN (Verified)`).
   - **Matlab:**
     - **`TRIAL`**: Sirf **naye / unknown** customers ke QR ispar jayenge (taaki naya fraud aapke main clean account ko freeze na kare).
     - **`CLEAN`**: Sirf **verified repeat clients** (jo Saved Client Base me hain ya jinka pehle se ek payment `BANK_VERIFIED` ho chuka hai) unke QR ispar jayenge.
     - **`ALL`**: Sabhi customers ke liye general pool.

3. **VPA ko PAUSE / ACTIVATE (Band / Chalu) Kaise Karein?**
   - **Kahan:** **Manager Panel** → **`Pool`** tab me **`Pause Account`** / **`Resume Account`** button (ya **Admin Console** → **`UPI Pool`** tab me **`Set PAUSED`** / **`Set ACTIVE`** button).
   - **Note:** Financial audit trail bachane ke liye VPA ko **hard delete** nahi kiya jaata — usko **`PAUSED`** kar diya jaata hai taaki uspar koi naya QR na bane, par purana hisaab safe rahe.

4. **80% / 100% Sweep-Out Alert & `Mark Swept` Kaise Kaam Karta Hai?**
   - Jab kisi VPA ki daily limit ka **80% ya 100%** bhar jaata hai, toh **Manager Panel → `Overview`** tab me upar red/amber **Sweep-Out Alert** dikhta hai.
   - Bank se paisa nikaal (sweep-out) karne ke baad **`Mark Swept`** button dabayein (yeh button `Overview` alert me bhi hai aur `Pool` tab me alert wale VPA card par bhi hai).
   - Isse us VPA ka aaj ka `dailyUsedMinor` aur `txCountToday` **0 par reset** ho jaata hai aur VPA wapas active ho jaata hai.

---

### B. Team Leads ("Main Aadmi"), Operators & Devices

1. **Naya Team Lead ("Main Aadmi") Kaise ADD aur PAUSE Karein?**
   - **Kahan:** **Manager Panel** → **`Team & Devices`** tab → **Team Leads** card.
   - **Add:** Neeche form me **Team Lead Name**, **Phone**, aur **WhatsApp Number** daal kar **`Add Team Lead`** dabayein.
   - **Pause / Activate:** Har Team Lead ke saamne **`Pause`** / **`Activate`** button hai.

2. **Naya Operator Kaise ADD Karein?**
   - **Kahan:** **Manager Panel** → **`Team & Devices`** tab → neeche **`Add New Operator`** card (ya **Admin Console** → **`Operators & Devices`** tab).
   - **Kya Bharein:** Operator ID (e.g. `OP-102`), Name, Phone, **Bound WhatsApp Number**, **Team Lead** select karein, aur **4-digit PIN** set karein → **`Create Operator`** dabayein.

3. **Operator ke Liye Link / APK Kaise Bhejein?**
   - **Kahan:** **Manager Panel** → **`Team & Devices`** tab:
     - Sabse upar **`Multi-Operator Onboarding (Single APK)`** card me **`Copy App / Web Link`** button hai — yeh sabhi operators ke liye common APK/Web link copy karta hai.
     - Niche Operators list me har operator card ke paas **`Copy Invite`** button hai — yeh us operator ke specific login details (Merchant ID, Operator ID, Team Lead, Bound WA, App Link) copy karta hai.

4. **Operator ko PAUSE / ACTIVATE ya Team Lead / WhatsApp Update Kaise Karein?**
   - Har operator card par **`Pause`** / **`Activate`** button hai (hard delete ki jagah Pause hota hai taaki operator ke purane QR/UTR records na udd jaayein).
   - Card par **`Assign`** button dabane par Team Lead dropdown aur Bound WhatsApp input khulta hai — badal kar **`Save Assignment`** dabayein.

5. **Device Binding — `Approve` (`BIND`) / `Revoke` Kaise Karein?**
   - Jab koi operator naye phone/Chrome se pehli baar login karta hai, toh uska device **Pending** me chala jaata hai (preview server me auto-bind enabled hai; live production me Manager/Admin approval zaroori hai).
   - **Kahan:** **Manager Panel** → **`Team & Devices`** tab → **Devices** section (ya **Admin Console** → **`Operators & Devices`** tab).
   - **`Approve`** dabane par woh phone lock-in hokar chalne lagega.
   - Agar kisi operator ka phone chori ho jaaye ya usko hatana ho, toh **`Revoke`** dabayein — turant us device ka access band ho jayega.

---

### C. Saved Client Directory (Permanently Saved Customers)

1. **Client Kaise ADD Karein?**
   - **Operator App se:** **`Pay`** tab → **`Saved Client Base`** section → **`+ Save Client`** button → Client Name, 10+ digit WhatsApp Number, aur optional Payer Ref daal kar **`Save to Directory`** dabayein.
   - **Manager Panel se:** **`Team & Devices`** tab → neeche **`Saved Client Base Directory`** → Client Name, WhatsApp Number, aur optional Team Lead select karke **`Save Client`** dabayein.

2. **1-Tap Client Select Kaise Karein?**
   - **Operator App → `Pay` tab** me saved clients ki horizontal list (chips) dikhti hai (4 se zyada clients hone par search box bhi khul jaata hai).
   - Kisi bhi client ke naam par **1 tap** karte hi uska **Payer Ref** aur **WhatsApp Number** auto-fill ho jaata hai.

3. **Client Delete / Archive Kaise Hota Hai?**
   - *Honest Status:* Abhi UI me Saved Client ko **Delete ya Archive karne ka button nahi hai** (sirf Add aur Search/Select available hai).

---

### D. QR Generation, WhatsApp Share, PNG Download & 12-Digit UTR

1. **Dynamic QR Kaise Banayein? (Operator App → `Pay` tab)**
   - Client chip select karein (ya manually **Payer Ref** daalein).
   - **Business Flow** chunein (e.g. `Client Service`, `Amazon Affiliate`, etc.).
   - **Amount (INR)** daalein aur **`GENERATE QR`** dabayein.
   - *(Note: Dynamic QR banane ke liye internet hona zaroori hai; offline me QR generate nahi hoga.)*

2. **QR Share / Download Kaise Karein? (Operator App → `Session` tab)**
   - QR screen par active session ka **upiId**, **Amount**, aur **Txn Ref** dikhta hai (session tab tak active rehta hai jab tak operator UTR submit ya session cancel na kare).
   - **`WHATSAPP SHARE`**: Seedha customer ke WhatsApp par payment details + link bhejta hai (aur share log record karta hai).
   - **`SHARE QR IMAGE`**: Phone ke share sheet (WhatsApp/Telegram) se QR image share karta hai.
   - **`DOWNLOAD QR PNG`**: Branded QR card image (`.png`) download karta hai jise aap kisi bhi WhatsApp/Telegram chat me bhej sakte hain.

3. **12-Digit UTR Kaise Submit Karein? (Operator App → `Session` tab)**
   - Customer payment karne ke baad jo **12-digit numeric UTR** bheje, use **`ENTER 12-DIGIT UTR`** box me daalein aur **`SUBMIT FOR VERIFICATION`** dabayein (ya session band karne ke liye **`CANCEL SESSION`** dabayein).
   - **Offline Queue:** Agar UTR submit karte waqt internet chala jaaye, toh app UTR ko **IndexedDB offline queue** me save kar leti hai aur network aate hi automatically server par sync kar deti hai.

---

### E. Manager UTR Reconciliation (`Verify Credit` vs `Reject`)

- **Kahan:** **Manager Panel** → **`UTR Queue`** tab.
- Filter chips se `ALL`, `UTR SUBMITTED`, `LATE PAYMENT REVIEW`, `BANK VERIFIED`, `REJECTED` dekh sakte hain.
- Har pending entry par optional **reconciliation note** likh kar 2 buttons me se ek dabayein:
  - **`Verify Credit`**: Bank me paisa aane ki pushti hone par. Payment `BANK_VERIFIED` ho jayega aur customer ka Payer Ref aage ke liye `CLEAN` VPA tier ke layak ban jayega.
  - **`Reject`**: Agar UTR galat hai ya bank me paisa nahi aaya.

---

### F. Kill Switch, Blacklist, I4C/1930 Exposure & BSA Section 63 Evidence

1. **Kill Switch (Turant Poora System Rokna)**
   - **Merchant Kill Switch:** **Manager Panel → `Overview`** tab (`Merchant Operations Switch` card) me **`Pause Merchant`** / **`Resume Operations`** button (ya **Admin Console → `Merchants & Flows`**). Isse us merchant ke saare naye QR turant ruk jaate hain.
   - **Global Kill Switch:** **Admin Console → `Command & Splits`** tab (`Global System Kill Switch` card) me **`PAUSE GLOBAL`** / **`RESUME GLOBAL`** — poore platform ke sabhi merchants par QR generation band/chalu kar deta hai.

2. **Global Cross-Merchant Blacklist (Fraud Customer Block & Unblock)**
   - **Kahan:** **Admin Console** → **`Reconcile & BSA Evidence`** tab → **Global Blacklist** section.
   - **Block:** Identifier (VPA jaise `fraud@okaxis`, Payer Ref, ya Phone), Identifier Type, aur Reason daal kar **`Block Globally`** dabayein. Ab woh fraudster kisi bhi merchant par QR nahi bana payega.
   - **Unblock / Remove:** Blacklist table me har entry ke saamne **`Unblock`** button hai — dabane par block hat jaata hai.

3. **I4C / 1930 Exposure Logging & VPA Quarantine**
   - **Kahan:** **Admin Console** → **`Reconcile & BSA Evidence`** tab → **`Log I4C / 1930 Exposure`** form.
   - Account ID, Complaint Ref, Source (`I4C_NCRP` etc.), aur Disputed Amount daal kar **`Quarantine Account`** dabayein — woh VPA turant pool se quarantine (freeze-shield) ho jaata hai.

4. **BSA Section 63 Evidence Export**
   - **Admin Console → `Reconcile & BSA Evidence`** tab me **`Export BSA Bundle`** button se poora tamper-evident SHA-256 audit log JSON download hota hai.
   - **Operator App → `History`** tab me kisi bhi transaction par tap karke us single transaction ka **`Export Evidence JSON`** bhi nikaala ja sakta hai.

---

## 4. Honest Scope — Kya Hai aur Kya Nahi Hai (100% Sach)

Video banate waqt sirf wahi features dikhayein jo neeche **"Kya Hai"** me likhe hain. Jo **"Kya Nahi Hai"** me hai, uska jhootha claim mat karein:

### Kya Hai (Built & Working)
- Teeno panels (**Operator App**, **Manager Panel**, **Admin Console**) Chrome URL par bina download ke chalte hain, aur Operator App ek single **Android APK** me bhi build hota hai.
- **12+ VPA Pool Routing** with daily INR limit, daily txn count limit, cooldown, aur **3-tier routing (`ALL` / `TRIAL` / `CLEAN`)**.
- **80% / 100% Sweep-Out Alert** aur 1-tap **`Mark Swept`**.
- **ECDSA P-256 Hardware/WebCrypto Device Binding** + Manager/Admin **Approve / Revoke**.
- **Team Leads ("Main Aadmi")**, **Operators** (Bound WhatsApp + PIN), aur **Saved Client Base** (Add + 1-tap select).
- **Dynamic UPI QR** (long-lived session — jab tak UTR submit ya cancel na ho), **WhatsApp Share**, **PNG Download**, aur **12-digit UTR Submission** (with **IndexedDB Offline Queue**).
- **Manager UTR Reconciliation** (`Verify Credit` / `Reject`) aur **Kill Switch** (Merchant + Global).
- **Admin Console:** Add Merchant/Flow, Add VPA, **Global Cross-Merchant Blacklist (Block & Unblock)**, **I4C/1930 Exposure Quarantine**, aur **BSA Section 63 Evidence JSON Export**.

### Kya Nahi Hai (Not Built Yet — Video Me Claim Na Karein)
- **Auto Bank Statement / SMS / Webhook Se Automatic UTR Verify Nahi Hota:** UTR verification **manual** hai — Manager ko apna bank app check karke **`Verify Credit`** ya **`Reject`** dabana padta hai.
- **Saved Client Delete / Archive Button Nahi Hai:** Abhi Saved Client ko Add aur Select kiya ja sakta hai, delete/archive button UI me nahi hai.
- **Hard Delete Button (VPA / Operator / Team Lead) Nahi Hai:** Audit trail safe rakhne ke liye hard delete ki jagah **Pause / Activate** aur **Revoke** diya gaya hai (sirf Blacklist me **Unblock** button hai).
- **Manager Panel Se Naya VPA Add Nahi Hota:** Naya VPA (UPI ID) add karne ke liye **Admin Console → `UPI Pool`** use karna hota hai; Manager Panel sirf existing VPAs ko Pause/Tier/Sweep-Reset karta hai.

---

## 5. Quick 5-Minute Video Shoot Checklist (Dalip & Team Ke Liye)

1. **Minute 0:00 – 0:45 (Intro + No Download Needed):** Chrome me `Sacche Badshah` link khol kar dikhayein + "Add to Home Screen" aur batayein ki ek hi APK sab operators ke liye kaam karta hai.
2. **Minute 0:45 – 1:45 (Operator QR Flow):** `OP-101` (PIN `1234`) se login → `Pay` tab → Saved Client 1-tap select → Amount daal kar `GENERATE QR` → `WHATSAPP SHARE` aur `DOWNLOAD QR PNG` dikhayein.
3. **Minute 1:45 – 2:30 (UTR Submit):** Customer payment ke baad `Session` tab me 12-digit UTR daal kar `SUBMIT FOR VERIFICATION` aur `History` tab me `Pending` status dikhayein.
4. **Minute 2:30 – 3:45 (Pandey Ji Manager Panel):** `MGR-PANDEY` (PIN `5678`) se login → `UTR Queue` me `Verify Credit` → `Pool` tab me Tier dropdown (`ALL` / `TRIAL` / `CLEAN`), `Pause Account`, aur `Mark Swept` dikhayein → `Team & Devices` me Team Lead, Operator, aur Device `Approve`/`Revoke` dikhayein.
5. **Minute 3:45 – 4:30 (Admin Console Power):** Naya VPA add karna, Global Blacklist me Block/Unblock, aur `Export BSA Bundle` dikha kar video close karein.
