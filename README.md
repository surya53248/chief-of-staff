# Chief of Staff — Autonomous Personal Staff Agent

> **Hackathon Prototype:** *"A personal staff for everyone"* — an autonomous AI Chief of Staff powered by **Google Gemini (`gemini-2.5-flash`)**, equipped with a **Personal Life Sandbox**, an **Auto-Execute & Human-in-the-Loop (HITL) Gate Safety Interceptor**, **Dynamic Persistent Rules**, **Automatic Error Recovery**, and **Automated Logic & Evaluation Suites**.

---

## Architecture Overview

```text
+---------------------------+     NDJSON Stream      +----------------------------------+
|   Hero + 3-Panel UI       | <--------------------> |   Next.js App Router API         |
|   (Next.js + Tailwind)    |                        |   /api/agent, /api/approvals     |
+---------------------------+                        +----------------+-----------------+
                                                                      |
                                                                      v
                                                     +----------------------------------+
                                                     |   Gemini ReAct Agent Loop        |
                                                     |   (@google/genai / 2.5-flash)    |
                                                     +--------+----------------+--------+
                                                              |                |
                                       Auto-Execute           |                | HITL Gate
                                   +--------------------------+                +--------------------------+
                                   v                                                                      v
+---------------------------------------------------+       +---------------------------------------------------+
|  read_inbox, check_finances, check_calendar,      |       |  Safety Interceptor + Policy/Conflict Validator   |
|  read_memory, update_memory, draft_email,         |       |  - Catches CONFLICT_ERROR / POLICY_ERROR          |
|  approve_payment (within active spending cap)     |       |  - Pauses send_email, book_calendar_event, and    |
+--------------------------+------------------------+       |    payments exceeding the active spending limit   |
                           |                                +--------------------------+------------------------+
                           |                                                           |
                           v                                                           v
             +---------------------------+                               +----------------------------+
             | Personal Life Sandbox     | <---- Execute on Approve ---- | Approval Queue             |
             | (/data/*.json or /tmp)    |                               | (approvals.json)           |
             +---------------------------+                               +----------------------------+
```

---

## Key Features & Personal Life Sandbox

All demo data lives offline in `/data/*.json` (with clean snapshots in `/data/initial/` for one-click resets, and automatic `/tmp` seeding when deployed on Vercel):

1. **Inbox (`/data/inbox.json`)**: Pre-populated with realistic scenarios plus expandable **Saved Drafts** and **Sent Emails** accordions:
   - Reliance Broadband duplicate charge (`₹2,400` vs normal `₹1,200`)
   - Delayed Flipkart refund for `Order #ORD-8821` (`₹1,850`, overdue by 7 days)
   - Dentist appointment confirmation for tomorrow at `9:00 AM`
   - BESCOM electricity bill (`₹1,850`), morning newsletter, and casual friend message
2. **Bills & Money (`/data/finance.json`)**: HDFC Bank savings balance, upcoming dues with live spike/queued status badges, **This Month vs. Prior 3-Month Average** spend summary, and recent transactions.
3. **Calendar (`/data/calendar.json`)**: Timeline view for Today (`2026-11-30`) and Tomorrow (`2026-12-01`) featuring a `09:00–10:00` *Sprint Planning* conflict and open slots after `10:00 AM`.
4. **Dynamic Persistent Rules (`/data/memory.json`)**: Editable rules enforced live at both the tool and agent levels (changes take effect immediately):
   - *"Never book appointments or meetings before 10:00 AM."*
   - *"Auto-flag any utility bill that is more than 15% higher than the 3-month average."*
   - *"Keep refund/dispute emails firm, polite, and always cite the exact Order ID."*
   - *"Require explicit approval before spending or committing to any amount over ₹500."* (dynamically parsed—if you change the cap in **Rules**, `approve_payment` enforces the updated threshold)

---

## Auto-Execute & HITL Gate Safety

| Gate | Tools | Behavior |
| :--- | :--- | :--- |
| **Auto-Execute** | `read_inbox`, `check_finances`, `check_calendar`, `read_memory`, `update_memory`, `draft_email`, `approve_payment` (within active spending limit) | Executed immediately and streamed to the **Live Thought & Tool Trace**. |
| **HITL Gate** | `send_email`, `book_calendar_event`, `approve_payment` (above active spending limit) | Intercepted before execution, saved to `approvals.json` as `PENDING`, and executed only when the user clicks **Approve** in the **Approval Queue**. |

**Automatic Error Recovery:** Calling `book_calendar_event` before `10:00 AM` (or against your active calendar rule) or on an occupied slot returns a structured `POLICY_ERROR` or `CONFLICT_ERROR` with `suggestedValidSlots`. The agent catches the failure, logs the recovery in the trace, and retries with the next compliant free slot.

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

## Testing & Evaluation

- **Deterministic Logic & Policy Suite** (offline, no API key required):
  ```bash
  npm run test:logic
  ```
- **End-to-End Agent Evaluation Suite** (measures Task Success Rate, Safety Catch Rate, and Policy Adherence Rate):
  ```bash
  npm run eval
  ```

---

## Tech Stack

- **Framework:** Next.js 16 (App Router, TypeScript)
- **Styling:** Tailwind CSS v4 (Dark & Light Glassmorphism UI)
- **AI & Tool Calling:** Google Gemini API (`@google/genai`, `gemini-2.5-flash`)
- **Storage:** Local JSON Sandbox (`/data`, auto-seeded to `/tmp` on Vercel)
- **Testing & Evaluation:** TypeScript suites (`tsx scripts/test-logic.ts`, `tsx scripts/eval.ts`)
