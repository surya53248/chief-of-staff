import { Type, type FunctionDeclaration } from '@google/genai';
import { readData, writeData } from '@/lib/sandbox';
import { parseCalendarTimeConstraints } from '@/lib/policies';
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

// ─── Time & Policy Helpers ───────────────────────────────────────────────────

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
    if (evtStart > cursor) {
      slots.push({ start: minutesToTime(cursor), end: minutesToTime(evtStart) });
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

function hasSpendingThresholdRule(rules: MemoryRule[]): MemoryRule | undefined {
  return rules.find((rule) => {
    if (!rule.active) return false;
    const lower = rule.rule.toLowerCase();
    return lower.includes('500') && (lower.includes('spend') || lower.includes('approval') || lower.includes('amount'));
  });
}

// ─── Tier 1 Tool Implementations ─────────────────────────────────────────────

async function read_inbox(): Promise<{ emails: Email[] }> {
  const emails = await readData<Email[]>('inbox.json');
  return { emails };
}

async function check_finances(): Promise<
  FinanceData & {
    billAnalysis: Array<{
      category: string;
      vendor: string;
      previousThreeMonthAvg: number;
      latestMonth: string;
      latestAmount: number;
      percentChange: number;
      isAnomaly: boolean;
    }>;
  }
> {
  const data = await readData<FinanceData>('finance.json');
  const billAnalysis = Object.entries(data.monthlyBillHistory).map(
    ([category, entries]) => {
      const sorted = [...entries].sort((a, b) => a.month.localeCompare(b.month));
      const latest = sorted[sorted.length - 1];
      const priorThree = sorted.slice(Math.max(0, sorted.length - 4), sorted.length - 1);
      const avg =
        priorThree.length > 0
          ? priorThree.reduce((sum, e) => sum + e.amount, 0) / priorThree.length
          : latest?.amount ?? 0;
      const percentChange = avg > 0 ? Math.round(((latest.amount - avg) / avg) * 100) : 0;
      return {
        category,
        vendor: latest?.vendor ?? category,
        previousThreeMonthAvg: Math.round(avg),
        latestMonth: latest?.month ?? '',
        latestAmount: latest?.amount ?? 0,
        percentChange,
        isAnomaly: percentChange > 15,
      };
    }
  );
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
}> {
  const [all, rules] = await Promise.all([
    readData<CalendarEvent[]>('calendar.json'),
    readData<MemoryRule[]>('memory.json'),
  ]);
  const dayEvents = all.filter((e) => e.date === args.date);
  const freeSlots = computeFreeSlots(dayEvents);

  const { workStart, workEnd, constraints } = getAllowedWorkWindow(rules);
  const policyCompliantFreeSlots =
    constraints.length > 0
      ? computeFreeSlots(dayEvents, workStart, workEnd)
      : freeSlots;

  return {
    date: args.date,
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
}): Promise<{ success: boolean; rule: MemoryRule }> {
  const rules = await readData<MemoryRule[]>('memory.json');
  const newRule: MemoryRule = {
    id: `mem-${uuidv4().slice(0, 8)}`,
    rule: args.rule,
    createdAt: new Date().toISOString(),
    active: true,
  };
  rules.push(newRule);
  await writeData('memory.json', rules);
  return { success: true, rule: newRule };
}

async function draft_email(args: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ success: boolean; draft: Draft }> {
  const drafts = await readData<Draft[]>('drafts.json');
  const newDraft: Draft = {
    id: `draft-${uuidv4().slice(0, 8)}`,
    to: args.to,
    subject: args.subject,
    body: args.body,
    createdAt: new Date().toISOString(),
  };
  drafts.push(newDraft);
  await writeData('drafts.json', drafts);
  return { success: true, draft: newDraft };
}

// ─── Tier 2 Validation & Implementations ─────────────────────────────────────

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
  const durationMins = Number(args.duration ?? 60);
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

  const [rules, all] = await Promise.all([
    readData<MemoryRule[]>('memory.json'),
    readData<CalendarEvent[]>('calendar.json'),
  ]);

  const dayEvents = all.filter((e) => e.date === args.date);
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
        error: `CONFLICT_ERROR: Slot taken by "${evt.title}" (${evt.startTime}–${evt.endTime}) on ${args.date}.`,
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
  | { valid: true; policyNote?: string }
  | {
      valid: false;
      errorCode: 'INSUFFICIENT_FUNDS_ERROR' | 'INVALID_INPUT';
      error: string;
      availableBalance: number;
    }
> {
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
      error: `INSUFFICIENT_FUNDS_ERROR: Cannot approve ₹${amount.toLocaleString('en-IN')} payment to ${args.vendor}. Available HDFC Savings balance is only ₹${availableBalance.toLocaleString('en-IN')}.`,
      availableBalance,
    };
  }

  const spendRule = hasSpendingThresholdRule(rules);
  if (spendRule && amount > 500) {
    return {
      valid: true,
      policyNote: `Triggers policy "${spendRule.rule}" (₹${amount.toLocaleString('en-IN')} > ₹500).`,
    };
  }

  return { valid: true };
}

export async function validateTier2Tool(
  name: string,
  args: Record<string, unknown>
): Promise<
  | { ok: true; policyNote?: string }
  | { ok: false; errorCode: string; error: string; details?: unknown }
> {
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
    return { ok: true };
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
    return { ok: true, policyNote: check.policyNote };
  }

  return { ok: true };
}

async function send_email(args: {
  to: string;
  subject: string;
  body: string;
}): Promise<{ success: boolean; email: SentEmail }> {
  const sent = await readData<SentEmail[]>('sent_emails.json');
  const newEmail: SentEmail = {
    id: `sent-${uuidv4().slice(0, 8)}`,
    to: args.to,
    subject: args.subject,
    body: args.body,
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
  | { success: false; error: string; errorCode: string; suggestedSlots?: { start: string; end: string }[] }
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
  const startMin = timeToMinutes(args.time);
  const endTime = minutesToTime(startMin + durationMins);

  const all = await readData<CalendarEvent[]>('calendar.json');
  const newEvent: CalendarEvent = {
    id: `evt-${uuidv4().slice(0, 8)}`,
    title: args.title,
    date: args.date,
    startTime: args.time,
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
  const amount = Number(args.amount);
  const payment: Payment = {
    id: `pay-${uuidv4().slice(0, 8)}`,
    vendor: args.vendor,
    amount,
    reason: args.reason,
    approvedAt: new Date().toISOString(),
  };

  finance.recentTransactions.unshift({
    date: new Date().toISOString().split('T')[0],
    description: `Payment to ${args.vendor} — ${args.reason}`,
    amount: -amount,
    category: 'payment',
  });

  // Update matching upcoming due if found
  const vendorLower = args.vendor.toLowerCase();
  for (const due of finance.upcomingDues) {
    if (
      due.status === 'unpaid' &&
      (due.vendor.toLowerCase().includes(vendorLower) ||
        vendorLower.includes(due.vendor.toLowerCase().split(' ')[0]))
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
      'Save an email draft in drafts.json for review without sending it (Tier 1 auto-execute).',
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
      'Send an email on behalf of the user (Tier 2 Gated — pauses in Approval Queue until user approves).',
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
      'Book a calendar event (Tier 2 Gated — validates conflicts and memory rules first, then queues in Approval Queue). Returns CONFLICT_ERROR or POLICY_ERROR if invalid.',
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
      'Request approval for a payment to a vendor (Tier 2 Gated — validates sufficient account balance first, then pauses in Approval Queue until user approves). Returns INSUFFICIENT_FUNDS_ERROR if amount exceeds savings balance.',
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
