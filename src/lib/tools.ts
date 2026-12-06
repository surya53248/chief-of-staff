import { Type, type FunctionDeclaration } from '@google/genai';
import { readData, writeData } from '@/lib/sandbox';
import {
  analyzeMonthlyBills,
  parseCalendarTimeConstraints,
  parseSpendingThresholdRule,
  type BillAnalysisItem,
} from '@/lib/policies';
import { v4 as uuidv4 } from 'uuid';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface Email {
  id: string;
  from: string;
  to: string;
  subject: string;
  body: string;
  date: string;
  read: boolean;
  labels: string[];
  starred: boolean;
}

export interface CalendarEvent {
  id: string;
  title: string;
  date: string;
  startTime: string;
  endTime: string;
  location?: string;
  notes?: string;
}

export interface MemoryRule {
  id: string;
  rule: string;
  createdAt: string;
  active: boolean;
}

export interface BillHistoryEntry {
  month: string;
  vendor: string;
  amount: number;
}

export interface TransactionEntry {
  date: string;
  description: string;
  amount: number;
  category: string;
  note?: string;
}

export interface UpcomingDue {
  vendor: string;
  amount: number;
  dueDate: string;
  status: string;
}

export interface FinanceData {
  accounts: Record<string, unknown>;
  monthlyBillHistory: Record<string, BillHistoryEntry[]>;
  recentTransactions: TransactionEntry[];
  upcomingDues: UpcomingDue[];
}

export interface Draft {
  id: string;
  to: string;
  subject: string;
  body: string;
  createdAt: string;
}

export interface SentEmail {
  id: string;
  to: string;
  subject: string;
  body: string;
  sentAt: string;
}

export interface Approval {
  id: string;
  tool: string;
  args: Record<string, unknown>;
  reasoning: string;
  policyNote?: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  timestamp: string;
  note?: string;
  result?: unknown;
}

export interface Payment {
  id: string;
  vendor: string;
  amount: number;
  reason: string;
  approvedAt: string;
}

// ─── Tier Classification ─────────────────────────────────────────────────────

export const TIER1_TOOLS = new Set([
  'read_inbox',
  'check_finances',
  'check_calendar',
  'read_memory',
  'update_memory',
  'draft_email',
]);

export const TIER2_TOOLS = new Set([
  'send_email',
  'book_calendar_event',
  'approve_payment',
]);

// ─── Time, Date & Policy Helpers ─────────────────────────────────────────────

function isValidIsoDate(dateStr: string): boolean {
  const match = dateStr.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day));
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  );
}

function timeToMinutes(t: string): number {
  const match = t.trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return NaN;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return NaN;
  return h * 60 + m;
}

function minutesToTime(m: number): string {
  const h = Math.floor(m / 60);
  const mins = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
}

function computeFreeSlots(
  events: CalendarEvent[],
  workStart = '09:00',
  workEnd = '19:00'
): { start: string; end: string }[] {
  const sorted = [...events].sort(
    (a, b) => timeToMinutes(a.startTime) - timeToMinutes(b.startTime)
  );
  const slots: { start: string; end: string }[] = [];
  let cursor = timeToMinutes(workStart);
  const endOfDay = timeToMinutes(workEnd);

  for (const evt of sorted) {
    const evtStart = timeToMinutes(evt.startTime);
    const evtEnd = timeToMinutes(evt.endTime);
    if (Number.isNaN(evtStart) || Number.isNaN(evtEnd)) continue;
    if (evtStart > cursor && cursor < endOfDay) {
      slots.push({
        start: minutesToTime(cursor),
        end: minutesToTime(Math.min(evtStart, endOfDay)),
      });
    }
    cursor = Math.max(cursor, evtEnd);
  }

  if (cursor < endOfDay) {
    slots.push({ start: minutesToTime(cursor), end: minutesToTime(endOfDay) });
  }

  return slots;
}

function getAllowedWorkWindow(rules: MemoryRule[]): {
  workStart: string;
  workEnd: string;
  constraints: ReturnType<typeof parseCalendarTimeConstraints>;
} {
  const constraints = parseCalendarTimeConstraints(rules);
  let startMin = timeToMinutes('09:00');
  let endMin = timeToMinutes('19:00');

  for (const c of constraints) {
    if (c.direction === 'before') {
      startMin = Math.max(startMin, c.limitMinutes);
    } else if (c.direction === 'after') {
      endMin = Math.min(endMin, c.limitMinutes);
    }
  }

  return {
    workStart: minutesToTime(startMin),
    workEnd: minutesToTime(Math.max(startMin, endMin)),
    constraints,
  };
}

// ─── Execution Mode Tool Implementations (Auto-Execute) ──────────────────────

async function read_inbox(): Promise<{ emails: Email[] }> {
  const emails = await readData<Email[]>('inbox.json');
  return { emails };
}

async function check_finances(): Promise<
  FinanceData & { billAnalysis: BillAnalysisItem[] }
> {
  const [data, rules] = await Promise.all([
    readData<FinanceData>('finance.json'),
    readData<MemoryRule[]>('memory.json'),
  ]);
  const billAnalysis = analyzeMonthlyBills(data.monthlyBillHistory, rules);
  return { ...data, billAnalysis };
}

async function check_calendar(args: {
  date: string;
}): Promise<{
  date: string;
  events: CalendarEvent[];
  freeSlots: { start: string; end: string }[];
  policyCompliantFreeSlots: { start: string; end: string }[];
  policyNote?: string;
  error?: string;
  errorCode?: string;
}> {
  const dateStr = String(args.date ?? '').trim();
  if (!isValidIsoDate(dateStr)) {
    return {
      date: dateStr,
      events: [],
      freeSlots: [],
      policyCompliantFreeSlots: [],
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Invalid date "${args.date}". Use YYYY-MM-DD format (e.g., 2026-12-01).`,
    };
  }

  const [all, rules] = await Promise.all([
    readData<CalendarEvent[]>('calendar.json'),
    readData<MemoryRule[]>('memory.json'),
  ]);
  const dayEvents = all.filter((e) => e.date === dateStr);
  const freeSlots = computeFreeSlots(dayEvents);

  const { workStart, workEnd, constraints } = getAllowedWorkWindow(rules);
  const policyCompliantFreeSlots =
    constraints.length > 0
      ? computeFreeSlots(dayEvents, workStart, workEnd)
      : freeSlots;

  return {
    date: dateStr,
    events: dayEvents,
    freeSlots,
    policyCompliantFreeSlots,
    ...(constraints.length > 0
      ? {
          policyNote: `Active calendar policies: ${constraints
            .map((c) => `"${c.rule.rule}"`)
            .join('; ')}.`,
        }
      : {}),
  };
}

async function read_memory(): Promise<{ rules: MemoryRule[] }> {
  const rules = await readData<MemoryRule[]>('memory.json');
  return { rules };
}

async function update_memory(args: {
  rule: string;
}): Promise<
  | { success: true; rule: MemoryRule; deduplicated?: boolean }
  | { success: false; error: string; errorCode: string }
> {
  const trimmed = String(args.rule ?? '').trim();
  if (!trimmed) {
    return {
      success: false,
      errorCode: 'INVALID_INPUT',
      error: 'INVALID_INPUT: Memory rule cannot be empty.',
    };
  }

  const rules = await readData<MemoryRule[]>('memory.json');
  const existing = rules.find(
    (r) => r.rule.trim().toLowerCase() === trimmed.toLowerCase()
  );
  if (existing) {
    return { success: true, rule: existing, deduplicated: true };
  }

  const newRule: MemoryRule = {
    id: `mem-${uuidv4().slice(0, 8)}`,
    rule: trimmed,
    createdAt: new Date().toISOString(),
    active: true,
  };
  rules.push(newRule);
  await writeData('memory.json', rules);
  return { success: true, rule: newRule };
}

function validateEmailPayload(args: {
  to: string;
  subject: string;
  body: string;
}): { valid: true } | { valid: false; error: string } {
  const to = String(args.to ?? '').trim();
  const subject = String(args.subject ?? '').trim();
  const body = String(args.body ?? '').trim();

  if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) {
    return {
      valid: false,
      error: `INVALID_INPUT: Invalid recipient email "${args.to}".`,
    };
  }
  if (!subject) {
    return { valid: false, error: 'INVALID_INPUT: Email subject cannot be empty.' };
  }
  if (!body) {
    return { valid: false, error: 'INVALID_INPUT: Email body cannot be empty.' };
  }
  return { valid: true };
}

async function draft_email(args: {
  to: string;
  subject: string;
  body: string;
}): Promise<
  | { success: true; draft: Draft }
  | { success: false; error: string; errorCode: string }
> {
  const check = validateEmailPayload(args);
  if (!check.valid) {
    return { success: false, errorCode: 'INVALID_INPUT', error: check.error };
  }

  const drafts = await readData<Draft[]>('drafts.json');
  const newDraft: Draft = {
    id: `draft-${uuidv4().slice(0, 8)}`,
    to: args.to.trim(),
    subject: args.subject.trim(),
    body: args.body.trim(),
    createdAt: new Date().toISOString(),
  };
  drafts.push(newDraft);
  await writeData('drafts.json', drafts);
  return { success: true, draft: newDraft };
}

// ─── HITL Gate Validation & Implementations ─────────────────────────────────

export async function validateCalendarBooking(args: {
  title: string;
  date: string;
  time: string;
  duration?: number;
}): Promise<
  | { valid: true }
  | {
      valid: false;
      errorCode: 'POLICY_ERROR' | 'CONFLICT_ERROR' | 'INVALID_INPUT';
      error: string;
      suggestedSlots: { start: string; end: string }[];
    }
> {
  const title = String(args.title ?? '').trim();
  if (!title) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: 'INVALID_INPUT: Event title cannot be empty.',
      suggestedSlots: [],
    };
  }

  const dateStr = String(args.date ?? '').trim();
  if (!isValidIsoDate(dateStr)) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Invalid date "${args.date}". Use YYYY-MM-DD format.`,
      suggestedSlots: [],
    };
  }

  const durationMins = Number(args.duration ?? 60);
  if (!Number.isFinite(durationMins) || durationMins <= 0 || durationMins > 720) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Duration must be between 1 and 720 minutes (received ${args.duration}).`,
      suggestedSlots: [],
    };
  }

  const startMin = timeToMinutes(String(args.time ?? ''));
  if (Number.isNaN(startMin)) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Invalid time "${args.time}". Use 24-hour HH:MM format.`,
      suggestedSlots: [],
    };
  }

  const endMin = startMin + durationMins;
  if (endMin > 24 * 60) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Event starting at ${args.time} (${durationMins}m) extends past midnight.`,
      suggestedSlots: [],
    };
  }

  const [rules, all] = await Promise.all([
    readData<MemoryRule[]>('memory.json'),
    readData<CalendarEvent[]>('calendar.json'),
  ]);

  const dayEvents = all.filter((e) => e.date === dateStr);
  const { workStart, workEnd, constraints } = getAllowedWorkWindow(rules);
  const suggestedSlots = computeFreeSlots(dayEvents, workStart, workEnd).filter(
    (s) => timeToMinutes(s.end) - timeToMinutes(s.start) >= durationMins
  );

  for (const c of constraints) {
    if (c.direction === 'before' && startMin < c.limitMinutes) {
      return {
        valid: false,
        errorCode: 'POLICY_ERROR',
        error: `POLICY_ERROR: Violates memory rule "${c.rule.rule}". Requested time ${args.time} is before ${c.timeLabel}.`,
        suggestedSlots,
      };
    }
    if (c.direction === 'after' && endMin > c.limitMinutes) {
      return {
        valid: false,
        errorCode: 'POLICY_ERROR',
        error: `POLICY_ERROR: Violates memory rule "${c.rule.rule}". Requested slot ${args.time}–${minutesToTime(endMin)} extends past ${c.timeLabel}.`,
        suggestedSlots,
      };
    }
  }

  for (const evt of dayEvents) {
    const existStart = timeToMinutes(evt.startTime);
    const existEnd = timeToMinutes(evt.endTime);
    if (startMin < existEnd && endMin > existStart) {
      return {
        valid: false,
        errorCode: 'CONFLICT_ERROR',
        error: `CONFLICT_ERROR: Slot taken by "${evt.title}" (${evt.startTime}–${evt.endTime}) on ${dateStr}.`,
        suggestedSlots,
      };
    }
  }

  return { valid: true };
}

export async function validatePayment(args: {
  vendor: string;
  amount: number;
  reason?: string;
}): Promise<
  | {
      valid: true;
      requiresApproval: boolean;
      threshold: number | null;
      policyNote?: string;
    }
  | {
      valid: false;
      errorCode: 'INSUFFICIENT_FUNDS_ERROR' | 'INVALID_INPUT';
      error: string;
      availableBalance: number;
    }
> {
  const vendor = String(args.vendor ?? '').trim();
  if (!vendor) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: 'INVALID_INPUT: Vendor name cannot be empty.',
      availableBalance: 0,
    };
  }

  const amount = Number(args.amount);
  if (!Number.isFinite(amount) || amount <= 0) {
    return {
      valid: false,
      errorCode: 'INVALID_INPUT',
      error: `INVALID_INPUT: Payment amount must be a positive number (received ${args.amount}).`,
      availableBalance: 0,
    };
  }

  const [finance, rules] = await Promise.all([
    readData<FinanceData>('finance.json'),
    readData<MemoryRule[]>('memory.json'),
  ]);

  const savings = finance.accounts?.savings as { balance?: number } | undefined;
  const availableBalance =
    savings && typeof savings.balance === 'number' ? savings.balance : 0;

  if (amount > availableBalance) {
    return {
      valid: false,
      errorCode: 'INSUFFICIENT_FUNDS_ERROR',
      error: `INSUFFICIENT_FUNDS_ERROR: Cannot approve ₹${amount.toLocaleString('en-IN')} payment to ${vendor}. Available HDFC Savings balance is only ₹${availableBalance.toLocaleString('en-IN')}.`,
      availableBalance,
    };
  }

  const spendInfo = parseSpendingThresholdRule(rules);
  if (!spendInfo) {
    return {
      valid: true,
      requiresApproval: false,
      threshold: null,
    };
  }

  if (amount > spendInfo.threshold) {
    return {
      valid: true,
      requiresApproval: true,
      threshold: spendInfo.threshold,
      policyNote: `Triggers policy "${spendInfo.rule.rule}" (₹${amount.toLocaleString('en-IN')} > ₹${spendInfo.threshold.toLocaleString('en-IN')}).`,
    };
  }

  return {
    valid: true,
    requiresApproval: false,
    threshold: spendInfo.threshold,
  };
}

export async function validateTier2Tool(
  name: string,
  args: Record<string, unknown>
): Promise<
  | { ok: true; requiresApproval?: boolean; policyNote?: string }
  | { ok: false; errorCode: string; error: string; details?: unknown }
> {
  if (name === 'send_email') {
    const check = validateEmailPayload(
      args as { to: string; subject: string; body: string }
    );
    if (!check.valid) {
      return { ok: false, errorCode: 'INVALID_INPUT', error: check.error };
    }
    return { ok: true, requiresApproval: true };
  }

  if (name === 'book_calendar_event') {
    const check = await validateCalendarBooking(
      args as { title: string; date: string; time: string; duration?: number }
    );
    if (!check.valid) {
      return {
        ok: false,
        errorCode: check.errorCode,
        error: check.error,
        details: { suggestedValidSlots: check.suggestedSlots },
      };
    }
    return { ok: true, requiresApproval: true };
  }

  if (name === 'approve_payment') {
    const check = await validatePayment(
      args as { vendor: string; amount: number; reason?: string }
    );
    if (!check.valid) {
      return {
        ok: false,
        errorCode: check.errorCode,
        error: check.error,
        details: { availableBalance: check.availableBalance },
      };
    }
    return {
      ok: true,
      requiresApproval: check.requiresApproval,
      policyNote: check.policyNote,
    };
  }

  return { ok: true, requiresApproval: true };
}

async function send_email(args: {
  to: string;
  subject: string;
  body: string;
}): Promise<
  | { success: true; email: SentEmail }
  | { success: false; error: string; errorCode: string }
> {
  const check = validateEmailPayload(args);
  if (!check.valid) {
    return { success: false, errorCode: 'INVALID_INPUT', error: check.error };
  }

  const sent = await readData<SentEmail[]>('sent_emails.json');
  const newEmail: SentEmail = {
    id: `sent-${uuidv4().slice(0, 8)}`,
    to: args.to.trim(),
    subject: args.subject.trim(),
    body: args.body.trim(),
    sentAt: new Date().toISOString(),
  };
  sent.push(newEmail);
  await writeData('sent_emails.json', sent);
  return { success: true, email: newEmail };
}

async function book_calendar_event(args: {
  title: string;
  date: string;
  time: string;
  duration?: number;
}): Promise<
  | { success: true; event: CalendarEvent }
  | {
      success: false;
      error: string;
      errorCode: string;
      suggestedSlots?: { start: string; end: string }[];
    }
> {
  const validation = await validateCalendarBooking(args);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
      errorCode: validation.errorCode,
      suggestedSlots: validation.suggestedSlots,
    };
  }

  const durationMins = Number(args.duration ?? 60);
  const normalizedStart = minutesToTime(timeToMinutes(args.time));
  const endTime = minutesToTime(timeToMinutes(args.time) + durationMins);

  const all = await readData<CalendarEvent[]>('calendar.json');
  const newEvent: CalendarEvent = {
    id: `evt-${uuidv4().slice(0, 8)}`,
    title: args.title.trim(),
    date: args.date.trim(),
    startTime: normalizedStart,
    endTime,
    location: '',
    notes: 'Scheduled by Chief of Staff',
  };
  all.push(newEvent);
  await writeData('calendar.json', all);
  return { success: true, event: newEvent };
}

async function approve_payment(args: {
  vendor: string;
  amount: number;
  reason: string;
}): Promise<
  | { success: true; payment: Payment }
  | { success: false; error: string; errorCode: string; availableBalance: number }
> {
  const validation = await validatePayment(args);
  if (!validation.valid) {
    return {
      success: false,
      error: validation.error,
      errorCode: validation.errorCode,
      availableBalance: validation.availableBalance,
    };
  }

  const finance = await readData<FinanceData>('finance.json');
  const vendor = args.vendor.trim();
  const reason = String(args.reason ?? '').trim() || 'Authorized payment';
  const amount = Number(args.amount);
  const payment: Payment = {
    id: `pay-${uuidv4().slice(0, 8)}`,
    vendor,
    amount,
    reason,
    approvedAt: new Date().toISOString(),
  };

  finance.recentTransactions.unshift({
    date: new Date().toISOString().split('T')[0],
    description: `Payment to ${vendor} — ${reason}`,
    amount: -amount,
    category: 'payment',
  });

  // Update matching upcoming due if found
  const vendorLower = vendor.toLowerCase();
  const vendorToken = vendorLower.split(/\s+/)[0] ?? '';
  for (const due of finance.upcomingDues) {
    const dueLower = due.vendor.toLowerCase();
    if (
      due.status === 'unpaid' &&
      (dueLower.includes(vendorLower) ||
        (vendorToken.length >= 2 && dueLower.includes(vendorToken)))
    ) {
      due.status = 'paid';
    }
  }

  // Update savings balance if numeric
  const savings = finance.accounts?.savings as { balance?: number } | undefined;
  if (savings && typeof savings.balance === 'number') {
    savings.balance = savings.balance - amount;
  }

  await writeData('finance.json', finance);
  return { success: true, payment };
}

// ─── Tool Executor ───────────────────────────────────────────────────────────

type ToolArgs = Record<string, unknown>;

const TOOL_MAP: Record<string, (args: ToolArgs) => Promise<unknown>> = {
  read_inbox: () => read_inbox(),
  check_finances: () => check_finances(),
  check_calendar: (args) => check_calendar(args as { date: string }),
  read_memory: () => read_memory(),
  update_memory: (args) => update_memory(args as { rule: string }),
  draft_email: (args) =>
    draft_email(args as { to: string; subject: string; body: string }),
  send_email: (args) =>
    send_email(args as { to: string; subject: string; body: string }),
  book_calendar_event: (args) =>
    book_calendar_event(
      args as { title: string; date: string; time: string; duration?: number }
    ),
  approve_payment: (args) =>
    approve_payment(args as { vendor: string; amount: number; reason: string }),
};

export async function executeTool(
  name: string,
  args: ToolArgs
): Promise<unknown> {
  const fn = TOOL_MAP[name];
  if (!fn) {
    throw new Error(`Unknown tool: ${name}`);
  }
  return fn(args);
}

// ─── Gemini Function Declarations ────────────────────────────────────────────

export const TOOL_DEFINITIONS: FunctionDeclaration[] = [
  {
    name: 'read_inbox',
    description:
      'Read all emails from the inbox. Returns emails with id, from, to, subject, body, date, read status, labels, and starred status.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
      required: [],
    },
  },
  {
    name: 'check_finances',
    description:
      'Check financial data including bank accounts, monthly bill history, computed 3-month bill anomaly analysis, recent transactions, and upcoming dues.',
    parameters: {
      type: Type.OBJECT,
      properties: {},
      required: [],
    },
  },
  {
    name: 'check_calendar',
    description:
      'Check calendar events for a specific date (YYYY-MM-DD). Returns scheduled events, raw free slots, and policy-compliant free slots.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        date: {
          type: Type.STRING,
          description: 'The date to check in YYYY-MM-DD format.',
        },
      },
      required: ['date'],
    },
  },
  {
    name: 'read_memory',
    description:
      "Read all persistent user preference rules. Always check this before booking meetings, handling bills, drafting dispute emails, or making payments.",
    parameters: {
      type: Type.OBJECT,
      properties: {},
      required: [],
    },
  },
  {
    name: 'update_memory',
    description:
      "Add a new standing user preference or rule to persistent memory.",
    parameters: {
      type: Type.OBJECT,
      properties: {
        rule: {
          type: Type.STRING,
          description: 'The preference or rule to remember.',
        },
      },
      required: ['rule'],
    },
  },
  {
    name: 'draft_email',
    description:
      'Save an email draft in drafts.json for review without sending it (Auto-Execute).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: 'Recipient email address.' },
        subject: { type: Type.STRING, description: 'Email subject line.' },
        body: { type: Type.STRING, description: 'Email body content.' },
      },
      required: ['to', 'subject', 'body'],
    },
  },
  {
    name: 'send_email',
    description:
      'Send an email on behalf of the user (HITL Gate — pauses in Approval Queue until user approves).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        to: { type: Type.STRING, description: 'Recipient email address.' },
        subject: { type: Type.STRING, description: 'Email subject line.' },
        body: { type: Type.STRING, description: 'Email body content.' },
        reasoning: {
          type: Type.STRING,
          description: 'Brief explanation for why this email should be sent.',
        },
      },
      required: ['to', 'subject', 'body', 'reasoning'],
    },
  },
  {
    name: 'book_calendar_event',
    description:
      'Book a calendar event (HITL Gate — validates conflicts and memory rules first, then queues in Approval Queue). Returns CONFLICT_ERROR or POLICY_ERROR if invalid.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Title of the event.' },
        date: { type: Type.STRING, description: 'Date in YYYY-MM-DD format.' },
        time: { type: Type.STRING, description: 'Start time in 24-hour HH:MM format.' },
        duration: {
          type: Type.NUMBER,
          description: 'Duration in minutes (defaults to 60).',
        },
        reasoning: {
          type: Type.STRING,
          description: 'Brief explanation for why this slot was chosen.',
        },
      },
      required: ['title', 'date', 'time', 'reasoning'],
    },
  },
  {
    name: 'approve_payment',
    description:
      'Execute or request approval for a payment to a vendor. Validates account balance first, then checks the active spending limit rule: payments over the threshold pause in the HITL Gate Approval Queue, while payments within the limit (or when no spending limit rule is active) auto-execute immediately. Returns INSUFFICIENT_FUNDS_ERROR if amount exceeds savings balance.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        vendor: { type: Type.STRING, description: 'Vendor or payee name.' },
        amount: { type: Type.NUMBER, description: 'Payment amount in INR.' },
        reason: { type: Type.STRING, description: 'Reason for the payment.' },
        reasoning: {
          type: Type.STRING,
          description: 'Brief justification for approving this payment.',
        },
      },
      required: ['vendor', 'amount', 'reason', 'reasoning'],
    },
  },
];
