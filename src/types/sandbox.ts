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
  accounts: {
    savings?: {
      bank: string;
      balance: number;
      currency: string;
    };
    upi?: {
      app: string;
      linkedAccount: string;
    };
  };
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

export interface TraceStep {
  id: string;
  type:
    | 'thought'
    | 'tool_call'
    | 'tool_result'
    | 'error_recovery'
    | 'approval_queued'
    | 'final_response';
  tool?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  thought?: string;
  timestamp: string;
}

export interface SandboxSnapshot {
  inbox: Email[];
  finance: FinanceData;
  calendar: CalendarEvent[];
  memory: MemoryRule[];
  approvals: Approval[];
  drafts: Draft[];
  sent_emails: SentEmail[];
}

