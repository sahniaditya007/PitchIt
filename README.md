# PitchIt — Adversarial Pitch & Idea Diligence Hotline

A production-ready voice AI application powered by **Speko** (`@spekoai/sdk` & `@spekoai/client`). Founders can dial a real phone number cold, receive an outbound callback, or launch a live browser WebRTC session to get stress-tested by 5 investor/accelerator personas—backed by live mid-call competitor research, accelerator/angel matching, and an auto-generated post-call **Diligence Memo & Shareable Scorecard**.

---

## Architecture Overview

- **Backend (`server/`)**: Node.js + TypeScript + Express + `node:sqlite` (`./data/pitchit.db`)
  - **5 Investor & Accelerator Personas** (`server/src/personas.ts`):
    - `skeptical_seed_vc` — Skeptical Seed VC
    - `unit_economics_hawk` — Unit-Economics Hawk
    - `hype_contrarian` — Hype-Cycle Contrarian
    - `accelerator_partner` — Startup Accelerator Partner (YC / Techstars Style)
    - `operator_angel` — Operator Angel Investor
  - **Live Mid-Call Webhook Tools** (`server/src/routes/tools.ts`, Standard Webhooks verified, strictly bounded < 4000ms):
    - `POST /api/tools/research-competitors` (`research_competitors_and_market`) — queries Tavily / Serper / DuckDuckGo + Speko Router (`speko.complete`) to bring up real competitors and sharper wedges live on the call.
    - `POST /api/tools/match-funding` (`match_accelerators_and_angels`) — matches startup stage, domain, geography, and traction to concrete accelerators (YC, Techstars, Antler, EF, Seedcamp, PearX, Alchemist, a16z Speedrun, etc.) and angel investor profiles.
  - **Speko Router Audio & LLM Pipeline** (`server/src/services/spekoRouter.ts`, `server/src/routes/router.ts`):
    - Connects directly to `https://router.speko.dev` using your single environment `SPEKO_API_KEY`.
    - Enforces `Idempotency-Key` on every `POST`, strict all-or-nothing `routing` objects, and logs + persists `Speko-Request-ID` & `Speko-Attempt-ID` headers on every STT (`/v1/stt/transcriptions`), LLM (`/v1/llm/responses`), and TTS (`/v1/tts/speech`) call for invoice reconciliation.
  - **Lifecycle Webhooks + Sync Fallback** (`server/src/routes/webhooks.ts` & `POST /api/sessions/:id/sync`):
    - Handles `call.pre_call` (hydrates prepared persona & idea brief for inbound phone calls), `call.status`, `call.report`, `call.analysis`, and `call.recording`.
    - Generates structured post-call **Investment & Accelerator Diligence Memos** (`server/src/services/memoGenerator.ts`).
  - **Agent Provisioner** (`server/src/setupAgent.ts`): Creates/updates the Speko Agent, registers both webhook tools, sets custom `extractionFields`, configures the workspace webhook, and optionally binds your Speko phone number.
- **Frontend (`web/`)**: React + TypeScript + Vite + Tailwind CSS ("VC War Room / Diligence Terminal")
  - Hero inbound hotline banner + cold-call & pre-briefed modes
  - 5-persona switcher
  - Live browser voice session via `@spekoai/client` (`VoiceConversation`) with live transcript, mic mute, and typed chat fallback
  - Outbound PSTN callback & inbound session code generator
  - Interactive Diligence Memo + 7-day validation roadmap + downloadable PNG **Shareable Verdict Scorecard**

---

## 1. Prerequisites & Installation

- Node.js `>= 22.13` (uses built-in `node:sqlite`; tested on Node `v26.4.0`)
- A [Speko](https://platform.speko.ai) account & API key (`sk_live_...`)

```bash
npm install
cp .env.example .env
```

Edit `.env` with your server-side secrets (never exposed to the browser):

```env
PORT=3001
SPEKO_API_KEY=sk_live_your_key_here
SPEKO_BASE_URL=https://api.speko.dev

# Optional: Tavily or Serper key for richer live competitor search (falls back to DuckDuckGo + Speko LLM)
TAVILY_API_KEY=
SERPER_API_KEY=
```

---

## 2. Expose Local Webhook URL & Startup Order (for Live Phone Calls & Mid-Call Tools)

Speko requires live `https://` URLs for `call.pre_call`, lifecycle webhooks, and mid-call webhook tools. If you use a Cloudflare Quick Tunnel (`*.trycloudflare.com`), its hostname is **ephemeral**—restarting `cloudflared` generates a new URL and causes the old hostname to fail with `ENOTFOUND` / `PRE_CALL_WEBHOOK_FAILED`.

Follow this exact startup order so Speko never dials against a stale tunnel:

1. **Start the backend server first** (listening on port `3001`):

   ```bash
   npm run dev
   ```

2. **Start your tunnel in a second terminal** and keep that window open for the entire test and video recording session:

   ```bash
   # Cloudflare Quick Tunnel (bind explicitly to 127.0.0.1:3001)
   cloudflared tunnel --url http://127.0.0.1:3001

   # Or ngrok
   ngrok http 3001
   ```

3. **Copy the fresh `https://...` URL into `.env`** (no trailing slash):

   ```env
   PUBLIC_BASE_URL=https://your-fresh-tunnel.trycloudflare.com
   ```

4. **Re-run `npm run setup:agent`** so Speko's agent tools and workspace webhook update to the active tunnel URL (and verify `/api/health` is reachable before registering):

   ```bash
   npm run setup:agent
   ```

> **Important:** Keep the `cloudflared` terminal running continuously. If `cloudflared` restarts, repeat steps 3–4 before placing another phone call.

---

## 3. Provision Your Speko Agent, Tools, Webhooks & Phone Number

Run the automated setup script:

```bash
npm run setup:agent
```

This script:
1. Creates (or updates) the **PitchIt Diligence Hotline** agent on Speko with `extractionFields` (`startup_name`, `verdict`, `target_customer`, `recommended_funding_path`).
2. Prints `SPEKO_AGENT_ID=...` (copy this into `.env`).
3. When `PUBLIC_BASE_URL` is `https://...`, registers both live-call webhook tools (`research_competitors_and_market` and `match_accelerators_and_angels`) and the workspace lifecycle webhook (`/api/webhooks/speko`), and prints `SPEKO_TOOL_SECRET` / `SPEKO_WEBHOOK_SECRET` (copy them into `.env`).
4. Lists phone numbers in your Speko workspace (or binds `SPEKO_PHONE_NUMBER_ID` automatically if set).

### Linking a Phone Number in Speko
If you don't have a phone number yet:
1. Open the [Speko Dashboard](https://platform.speko.ai) → **Phone Numbers** → buy a US number (or import a SIP trunk).
2. Assign it to your **PitchIt Diligence Hotline** agent (or set `SPEKO_PHONE_NUMBER=+1...` and `SPEKO_PHONE_NUMBER_ID=...` in `.env` and re-run `npm run setup:agent`).

---

## 4. Run Locally

```bash
npm run dev
```

- **Web War Room UI:** `http://localhost:5173`
- **API & Webhooks Server:** `http://localhost:3001`

### Production Build

```bash
npm run build
npm start
```

---

## 5. Verify & Run Automated Tests

```bash
npm run typecheck
npm test
```

---

## 6. Recording a 45-Second Viral Demo

1. Open `http://localhost:5173` and select **Hype-Cycle Contrarian** or **Unit-Economics Hawk**.
2. Type a 1-sentence pitch (e.g., *"AI meeting assistant for Zoom"* or *"Autonomous freight claims recovery for 3PL warehouses"*) or dial your Speko phone number live on speakerphone!
3. **0:00–0:15:** Show the live call ringing / connecting and the investor interrupting fluff with pointed questions.
4. **0:15–0:30:** Show the live **Research Tools** panel firing `research_competitors_and_market` and `match_accelerators_and_angels` mid-call while the agent names real competitors & YC/Techstars live.
5. **0:30–0:45:** Click **End & Generate Memo** (or hang up the phone), revealing the **Conviction Score**, **Hard Pass / Term Sheet** badge, **7-Day Validation Roadmap**, and click **Download PNG** on the Shareable Scorecard.
