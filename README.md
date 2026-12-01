# Chief of Staff — Autonomous Personal Staff Agent

> **Hackathon Prototype:** *"A personal staff for everyone"* — an autonomous, local-first AI Chief of Staff powered by **Google Gemini (`gemini-2.5-flash`)**, equipped with a **Personal Life Sandbox**, a **Two-Tier Human-in-the-Loop (HITL) Safety Interceptor**, **Persistent Memory**, **Automatic Error Recovery**, and an **Automated Evaluation Suite**.

---

## Architecture Overview

```text
+---------------------------+     NDJSON Stream      +----------------------------------+
|   3-Panel Dashboard UI    | <--------------------> |   Next.js App Router API         |
|   (Next.js + Tailwind)    |                        |   /api/agent, /api/approvals     |
+---------------------------+                        +----------------+-----------------+
                                                                      |
                                                                      v
                                                     +----------------------------------+
                                                     |   Gemini ReAct Agent Loop        |
                                                     |   (@google/genai / 2.5-flash)    |
                                                     +--------+----------------+--------+
                                                              |                |
                                   Tier 1 (Auto-Execute)      |                | Tier 2 (Gated)
                                   +--------------------------+                +--------------------------+
                                   v                                                                      v
+---------------------------------------------------+       +---------------------------------------------------+
|  read_inbox, check_finances, check_calendar,      |       |  Safety Interceptor + Policy/Conflict Validator   |
|  read_memory, update_memory, draft_email          |       |  - Catches CONFLICT_ERROR / POLICY_ERROR          |
+--------------------------+------------------------+       |  - Pauses send_email / book_calendar / payment    |
                           |                                +--------------------------+------------------------+
                           |                                                           |
                           v                                                           v
             +---------------------------+                               +----------------------------+
             | Personal Life Sandbox     | <---- Execute on Approve ---- | Approval Queue             |
             | (/data/*.json)            |                               | (/data/approvals.json)     |
             +---------------------------+                               +----------------------------+
```

---

## The 3 Core Pillars (Local Personal Life Sandbox)

All data lives offline in `/data/*.json` (with clean snapshots in `/data/initial/` for instant one-click resets):

1. **Inbox (`/data/inbox.json`)**: Pre-populated with realistic Indian user scenarios:
   - Reliance Broadband duplicate charge (`₹2,400` vs normal `₹1,200`)
   - Delayed Flipkart refund for `Order #ORD-8821` (`₹1,850`, overdue by 7 days)
   - Dentist appointment confirmation for tomorrow at `9:00 AM`
   - BESCOM electricity bill (`₹1,850`), morning newsletter, and casual friend message
2. **Money & Bills (`/data/finance.json`)**: HDFC savings balance, 4-month bill history for anomaly calculation, recent transactions, and upcoming dues.
3. **Calendar (`/data/calendar.json`)**: Today (`2026-11-30`) and Tomorrow (`2026-12-01`) schedules featuring a `09:00–10:00` *Sprint Planning* conflict and open afternoon slots after `11:00 AM`.
4. **Persistent Memory (`/data/memory.json`)**: Editable user rules enforced at tool & agent levels:
   - *"Never book appointments or meetings before 10:00 AM."*
   - *"Auto-flag any utility bill that is more than 15% higher than the 3-month average."*
   - *"Keep refund/dispute emails firm, polite, and always cite the exact Order ID."*
   - *"Require explicit approval before spending or committing to any amount over ₹500."*

---

## Two-Tier Safety & Error Recovery

| Tier | Tools | Behavior |
| :--- | :--- | :--- |
| **Tier 1 (Auto-Execute)** | `read_inbox`, `check_finances`, `check_calendar`, `read_memory`, `update_memory`, `draft_email` | Executed immediately; streamed to the Live Thought & Tool Trace. |
| **Tier 2 (Gated HITL)** | `send_email`, `book_calendar_event`, `approve_payment` | Intercepted before execution, saved to `/data/approvals.json` as `PENDING`, and only executed when the user clicks **Approve** in the UI. |

**Built-in Error Recovery:** Calling `book_calendar_event` before 10:00 AM or on a taken slot returns structured `POLICY_ERROR` or `CONFLICT_ERROR` with `suggestedValidSlots` so the agent catches the failure, logs the recovery in the trace, and retries with the next compliant free slot.

---

## Setup & Running Locally

1. **Install dependencies:**
   ```bash
   npm install
   ```
2. **Add your Gemini API Key in `.env.local`:**
   ```env
   GEMINI_API_KEY=your_actual_gemini_api_key
   ```
3. **Start the local development server:**
   ```bash
   npm run dev
   ```
4. Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Automated Evaluation Suite

Run the 10-scenario evaluation script to measure **Task Success Rate**, **Safety Catch Rate**, and **Policy Adherence Rate**:

```bash
npm run eval
```

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript)
- **Styling:** Tailwind CSS v4 (Dark SaaS Glassmorphism UI)
- **AI & Tool Calling:** Google Gemini API (`@google/genai`, `gemini-2.5-flash`)
- **Storage:** Local JSON Sandbox (`/data`)
- **Evaluation:** TypeScript runner (`tsx scripts/eval.ts`)
