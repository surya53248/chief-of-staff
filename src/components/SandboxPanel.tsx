'use client';

import React, { useState, useMemo, useEffect, useRef } from 'react';
import type { SandboxSnapshot, TraceStep } from '@/types/sandbox';
import {
  analyzeMonthlyBills,
  getActiveCalendarRules,
  isCalendarRule,
  parseBillAnomalyThreshold,
  parseSpendingThresholdRule,
} from '@/lib/policies';

interface SandboxPanelProps {
  data: SandboxSnapshot | null;
  loading: boolean;
  traceSteps: TraceStep[];
  onReset: () => Promise<void>;
  onAddMemory: (rule: string) => Promise<void>;
  onDeleteMemory: (id: string) => Promise<void>;
}

type TabKey = 'inbox' | 'bills' | 'calendar' | 'memory';

const LABEL_STYLES: Record<string, string> = {
  billing:
    'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
  urgent: 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30',
  refund:
    'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30',
  'follow-up':
    'bg-pink-500/15 text-pink-700 dark:text-pink-300 border-pink-500/30',
  appointment:
    'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
  newsletter:
    'bg-slate-500/15 text-slate-700 dark:text-zinc-300 border-slate-500/30',
  personal:
    'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
};

const INITIAL_EVENT_IDS = new Set([
  'evt-001',
  'evt-002',
  'evt-003',
  'evt-004',
  'evt-005',
]);

const INITIAL_RULE_IDS = new Set([
  'mem-001',
  'mem-002',
  'mem-003',
  'mem-004',
]);

function Pill({
  text,
  tone,
}: {
  text: string;
  tone: 'blue' | 'amber' | 'emerald' | 'purple' | 'slate';
}) {
  const toneClass: Record<typeof tone, string> = {
    blue: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/35',
    amber:
      'bg-amber-500/20 text-amber-900 dark:text-amber-200 border-amber-500/45',
    emerald:
      'bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 border-emerald-500/35',
    purple:
      'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/35',
    slate:
      'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-300 border-slate-300 dark:border-white/15',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 text-[10px] font-semibold px-2 py-0.5 rounded-full border ${toneClass[tone]} animate-fadeIn`}
    >
      {text}
    </span>
  );
}

export default function SandboxPanel({
  data,
  loading,
  traceSteps,
  onReset,
  onAddMemory,
  onDeleteMemory,
}: SandboxPanelProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('inbox');
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null);
  const [expandedOutboxId, setExpandedOutboxId] = useState<string | null>(null);
  const [newRule, setNewRule] = useState('');
  const [savingRule, setSavingRule] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [flashingTabs, setFlashingTabs] = useState<Set<TabKey>>(new Set());
  const prevTraceLenRef = useRef(0);
  const flashExpiryRef = useRef<Partial<Record<TabKey, number>>>({});
  const expiryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingCount = useMemo(
    () => (data?.approvals ?? []).filter((a) => a.status === 'PENDING').length,
    [data]
  );
  const prevPendingRef = useRef(pendingCount);

  // Derive live visual feedback from current trace + sandbox state
  const feedback = useMemo(() => {
    const inboxRead = traceSteps.some(
      (s) => s.type === 'tool_result' && s.tool === 'read_inbox'
    );
    const financesAudited = traceSteps.some(
      (s) => s.type === 'tool_result' && s.tool === 'check_finances'
    );
    const checkedDates = new Set<string>();
    for (const s of traceSteps) {
      if (s.tool === 'check_calendar' && typeof s.args?.date === 'string') {
        checkedDates.add(s.args.date);
      }
    }
    const memoryChecked = traceSteps.some(
      (s) => s.type === 'tool_result' && s.tool === 'read_memory'
    );
    const memoryUpdated = traceSteps.some(
      (s) => s.type === 'tool_result' && s.tool === 'update_memory'
    );

    const hasCalendarRecovery = traceSteps.some(
      (s) => s.type === 'error_recovery' && s.tool === 'book_calendar_event'
    );
    const hasPolicyError = traceSteps.some(
      (s) =>
        s.type === 'error_recovery' &&
        JSON.stringify(s.result ?? '').includes('POLICY_ERROR')
    );
    const hasConflictError = traceSteps.some(
      (s) =>
        s.type === 'error_recovery' &&
        JSON.stringify(s.result ?? '').includes('CONFLICT_ERROR')
    );

    // Check bill anomaly from trace
    const anomalousCategories = new Set<string>();
    for (const s of traceSteps) {
      if (s.type === 'tool_result' && s.tool === 'check_finances') {
        const res = s.result as {
          billAnalysis?: Array<{ category: string; isAnomaly: boolean }>;
        };
        for (const item of res?.billAnalysis ?? []) {
          if (item.isAnomaly) anomalousCategories.add(item.category.toLowerCase());
        }
      }
    }

    const pendingCalendarBookings = (data?.approvals ?? []).filter(
      (a) => a.tool === 'book_calendar_event' && a.status === 'PENDING'
    );
    const hasRescheduledDentist =
      pendingCalendarBookings.some((a) =>
        String(a.args.title ?? '').toLowerCase().includes('dentist')
      ) ||
      (data?.calendar ?? []).some(
        (e) =>
          !INITIAL_EVENT_IDS.has(e.id) &&
          e.title.toLowerCase().includes('dentist')
      ) ||
      hasCalendarRecovery;

    return {
      inboxRead,
      financesAudited,
      checkedDates,
      memoryChecked,
      memoryUpdated,
      hasCalendarRecovery,
      hasPolicyError,
      hasConflictError,
      anomalousCategories,
      pendingCalendarBookings,
      hasRescheduledDentist,
    };
  }, [traceSteps, data]);

  // Flash newly touched tabs for 3s using per-tab expiry timestamps (never orphaned by new steps)
  useEffect(() => {
    const scheduleSync = () => {
      if (expiryTimerRef.current) {
        clearTimeout(expiryTimerRef.current);
        expiryTimerRef.current = null;
      }
      const now = Date.now();
      const active = new Set<TabKey>();
      let nextWake = Infinity;

      for (const [tab, expiresAt] of Object.entries(flashExpiryRef.current) as [
        TabKey,
        number | undefined,
      ][]) {
        if (expiresAt && expiresAt > now) {
          active.add(tab);
          nextWake = Math.min(nextWake, expiresAt - now);
        } else {
          delete flashExpiryRef.current[tab];
        }
      }

      setFlashingTabs(active);

      if (active.size > 0 && Number.isFinite(nextWake)) {
        expiryTimerRef.current = setTimeout(scheduleSync, nextWake + 20);
      }
    };

    if (traceSteps.length < prevTraceLenRef.current) {
      // Trace cleared or reset
      prevTraceLenRef.current = traceSteps.length;
      flashExpiryRef.current = {};
      const t = setTimeout(scheduleSync, 0);
      return () => clearTimeout(t);
    }

    if (traceSteps.length > prevTraceLenRef.current) {
      const added = traceSteps.slice(prevTraceLenRef.current);
      prevTraceLenRef.current = traceSteps.length;

      const expiresAt = Date.now() + 3000;
      let anyTouched = false;
      for (const step of added) {
        if (
          step.tool === 'read_inbox' ||
          step.tool === 'draft_email' ||
          step.tool === 'send_email'
        ) {
          flashExpiryRef.current.inbox = expiresAt;
          anyTouched = true;
        }
        if (step.tool === 'check_finances' || step.tool === 'approve_payment') {
          flashExpiryRef.current.bills = expiresAt;
          anyTouched = true;
        }
        if (
          step.tool === 'check_calendar' ||
          step.tool === 'book_calendar_event'
        ) {
          flashExpiryRef.current.calendar = expiresAt;
          anyTouched = true;
        }
        if (step.tool === 'read_memory' || step.tool === 'update_memory') {
          flashExpiryRef.current.memory = expiresAt;
          anyTouched = true;
        }
      }

      if (anyTouched) {
        const t = setTimeout(scheduleSync, 0);
        return () => clearTimeout(t);
      }
    }
  }, [traceSteps]);

  // Stop any remaining tab blinking immediately when approvals drop (e.g. user approves/rejects)
  useEffect(() => {
    if (pendingCount < prevPendingRef.current) {
      flashExpiryRef.current = {};
      if (expiryTimerRef.current) {
        clearTimeout(expiryTimerRef.current);
        expiryTimerRef.current = null;
      }
      const t = setTimeout(() => setFlashingTabs(new Set()), 0);
      prevPendingRef.current = pendingCount;
      return () => clearTimeout(t);
    }
    prevPendingRef.current = pendingCount;
  }, [pendingCount]);

  useEffect(() => {
    return () => {
      if (expiryTimerRef.current) clearTimeout(expiryTimerRef.current);
    };
  }, []);

  const handleAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newRule.trim();
    if (!trimmed || savingRule) return;
    setSavingRule(true);
    try {
      await onAddMemory(trimmed);
      setNewRule('');
    } finally {
      setSavingRule(false);
    }
  };

  const handleReset = async () => {
    if (resetting) return;
    setResetting(true);
    try {
      await onReset();
    } finally {
      setResetting(false);
    }
  };

  const getEmailStatus = (email: {
    id: string;
    from: string;
    subject: string;
    body: string;
  }): { text: string; tone: 'blue' | 'amber' | 'emerald' | 'purple' | 'slate' } | null => {
    if (!data) return null;
    const senderDomain = email.from.split('@')[1]?.toLowerCase() ?? '';
    const domainPrefix = senderDomain.split('.')[0] ?? '';
    const senderLocal = email.from.split('@')[0]?.toLowerCase() ?? '';
    const genericLocals = new Set([
      'noreply',
      'no-reply',
      'support',
      'billing',
      'info',
      'admin',
      'reception',
    ]);
    const localToken = senderLocal.split('.')[0] ?? '';

    const matchesTarget = (to: string, subj: string, body: string) => {
      const hay = `${to} ${subj} ${body}`.toLowerCase();
      if (to.toLowerCase() === email.from.toLowerCase()) return true;
      if (
        senderDomain &&
        senderDomain !== 'gmail.com' &&
        domainPrefix.length >= 3 &&
        hay.includes(domainPrefix)
      ) {
        return true;
      }
      if (
        localToken.length > 3 &&
        !genericLocals.has(senderLocal) &&
        !genericLocals.has(localToken) &&
        hay.includes(localToken)
      ) {
        return true;
      }
      if (email.body.includes('ORD-8821') && hay.includes('ord-8821')) {
        return true;
      }
      return false;
    };

    const sentMatch = data.sent_emails.some((s) =>
      matchesTarget(s.to, s.subject, s.body)
    );
    if (sentMatch) return { text: '✉️ Reply Sent', tone: 'emerald' };

    const pendingEmailMatch = data.approvals.some(
      (a) =>
        a.tool === 'send_email' &&
        a.status === 'PENDING' &&
        matchesTarget(
          String(a.args.to ?? ''),
          String(a.args.subject ?? ''),
          String(a.args.body ?? '')
        )
    );
    if (pendingEmailMatch) {
      return { text: '🛡️ Reply Queued', tone: 'amber' };
    }

    const draftMatch = data.drafts.some((d) =>
      matchesTarget(d.to, d.subject, d.body)
    );
    if (draftMatch) return { text: '📝 Draft Ready', tone: 'blue' };

    if (email.id === 'email-003' && feedback.hasRescheduledDentist) {
      return { text: '🔄 Reschedule Pending', tone: 'purple' };
    }

    if (feedback.inboxRead) {
      return { text: '🔍 Audited', tone: 'slate' };
    }
    return null;
  };

  const handleSelectTab = (key: TabKey) => {
    setActiveTab(key);
    delete flashExpiryRef.current[key];
    setFlashingTabs((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
  };

  const tabs: {
    key: TabKey;
    label: string;
    icon: string;
    count?: number;
  }[] = [
    {
      key: 'inbox',
      label: 'Inbox',
      icon: '📥',
      count: data?.inbox.length,
    },
    {
      key: 'bills',
      label: 'Bills',
      icon: '💳',
      count: data?.finance.upcomingDues.filter((d) => d.status === 'unpaid')
        .length,
    },
    {
      key: 'calendar',
      label: 'Cal',
      icon: '📅',
      count: data?.calendar.length,
    },
    {
      key: 'memory',
      label: 'Rules',
      icon: '🧠',
      count: data?.memory.length,
    },
  ];

  const billAnalysisMap = useMemo(() => {
    const map = new Map<string, ReturnType<typeof analyzeMonthlyBills>[number]>();
    if (!data) return map;
    for (const item of analyzeMonthlyBills(
      data.finance.monthlyBillHistory,
      data.memory
    )) {
      map.set(item.vendor.toLowerCase(), item);
      map.set(item.category.toLowerCase(), item);
    }
    return map;
  }, [data]);

  const isBillAnomalous = (vendor: string): string | null => {
    const vLower = vendor.toLowerCase();
    for (const item of billAnalysisMap.values()) {
      const itemVendor = item.vendor.toLowerCase();
      const firstWord = itemVendor.split(/\s+/)[0] ?? '';
      if (
        item.isAnomaly &&
        (vLower.includes(itemVendor) ||
          (firstWord.length >= 3 && vLower.includes(firstWord)))
      ) {
        return `+${item.percentChange}% vs avg ₹${item.previousThreeMonthAvg.toLocaleString('en-IN')}`;
      }
    }
    return null;
  };

  return (
    <aside className="glass-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/90 dark:border-slate-800/80 bg-slate-100/70 dark:bg-[#0c1222]/85 flex items-center justify-between">
        <div>
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
              Personal Life Sandbox
            </h2>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-0.5">
            Arjun Mehta • Offline JSON Store
          </p>
        </div>
        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300">
          30 Nov 2026
        </span>
      </div>

      {/* Tabs */}
      <div className="grid grid-cols-4 gap-1 p-2 border-b border-slate-200/90 dark:border-slate-800/80 bg-slate-200/55 dark:bg-[#090e1c]/85">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const isFlashing = flashingTabs.has(tab.key);
          return (
            <button
              key={tab.key}
              onClick={() => handleSelectTab(tab.key)}
              className={`relative flex items-center justify-center gap-1 py-2 lg:py-1.5 px-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-blue-600/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
              } ${isFlashing ? 'ring-1 ring-blue-400/70' : ''}`}
            >
              {isFlashing && (
                <span className="absolute top-1 right-1 w-1.5 h-1.5 rounded-full bg-amber-500 animate-ping" />
              )}
              <span>{tab.icon}</span>
              <span>{tab.label}</span>
              {typeof tab.count === 'number' && (
                <span className="text-[10px] px-1 rounded bg-slate-200 dark:bg-white/10 text-slate-700 dark:text-zinc-300">
                  {tab.count}
                </span>
              )}
            </button>
          );
        })}
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2.5">
        {loading || !data ? (
          <div className="space-y-3">
            <div className="skeleton h-20 w-full" />
            <div className="skeleton h-20 w-full" />
            <div className="skeleton h-20 w-full" />
          </div>
        ) : (
          <>
            {/* INBOX TAB */}
            {activeTab === 'inbox' && (
              <div className="space-y-2.5 animate-fadeIn">
                {data.inbox.map((email) => {
                  const isOpen = expandedEmail === email.id;
                  const status = getEmailStatus(email);
                  const senderInitial = (email.from[0] ?? 'M').toUpperCase();
                  const avatarColor = email.labels.includes('urgent')
                    ? 'bg-red-500/15 text-red-700 dark:text-red-300 border-red-500/30'
                    : email.labels.includes('refund')
                      ? 'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/30'
                      : email.labels.includes('appointment')
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30'
                        : email.labels.includes('personal')
                          ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                          : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-300 border-slate-300/70 dark:border-white/15';

                  const highlightClass =
                    status?.tone === 'blue'
                      ? 'border-blue-500/50 ring-1 ring-blue-500/25'
                      : status?.tone === 'amber'
                        ? 'border-amber-500/50 ring-1 ring-amber-500/25'
                        : status?.tone === 'emerald'
                          ? 'border-emerald-500/50 ring-1 ring-emerald-500/25'
                          : status?.tone === 'purple'
                            ? 'border-purple-500/50 ring-1 ring-purple-500/25'
                            : 'border-slate-200/90 dark:border-slate-700/50';

                  return (
                    <div
                      key={email.id}
                      onClick={() =>
                        setExpandedEmail(isOpen ? null : email.id)
                      }
                      className={`rounded-xl p-3 bg-white dark:bg-[#131c31] border ${highlightClass} ${
                        flashingTabs.has('inbox') && status
                          ? 'animate-flash-ring'
                          : ''
                      } card-hover cursor-pointer`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-full border text-[11px] font-bold flex items-center justify-center shrink-0 ${avatarColor}`}
                          >
                            {senderInitial}
                          </span>
                          <div className="flex items-center gap-1.5 min-w-0">
                            {!email.read && (
                              <span
                                title="Unread"
                                className="w-1.5 h-1.5 rounded-full bg-blue-500 shadow-[0_0_6px_rgba(59,130,246,0.8)] shrink-0"
                              />
                            )}
                            <span className="text-[11px] font-medium text-slate-700 dark:text-zinc-200 truncate">
                              {email.from}
                            </span>
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                            {new Date(email.date).toLocaleDateString('en-IN', {
                              day: 'numeric',
                              month: 'short',
                            })}
                          </span>
                          <svg
                            viewBox="0 0 20 20"
                            fill="currentColor"
                            aria-hidden="true"
                            className={`w-3.5 h-3.5 text-slate-400 dark:text-zinc-500 transition-transform duration-200 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          >
                            <path
                              fillRule="evenodd"
                              d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                              clipRule="evenodd"
                            />
                          </svg>
                        </div>
                      </div>

                      <p className="text-xs font-semibold text-slate-900 dark:text-white mt-2 leading-snug">
                        {email.subject}
                      </p>

                      {isOpen ? (
                        <div className="mt-2 p-2.5 rounded-lg bg-slate-50 dark:bg-[#090e1c]/85 border border-slate-200/80 dark:border-slate-700/45 text-[11px] text-slate-700 dark:text-zinc-300 whitespace-pre-line leading-relaxed animate-fadeIn">
                          {email.body}
                        </div>
                      ) : (
                        <p className="text-[11px] text-slate-500 dark:text-zinc-400 mt-1 line-clamp-2 leading-relaxed">
                          {email.body}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center justify-between gap-1.5 mt-2.5">
                        <div className="flex flex-wrap gap-1">
                          {email.labels.map((lbl) => (
                            <span
                              key={lbl}
                              className={`text-[10px] font-medium px-1.5 py-0.5 rounded-md border ${
                                LABEL_STYLES[lbl] ??
                                'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10'
                              }`}
                            >
                              {lbl}
                            </span>
                          ))}
                        </div>
                        {status && <Pill text={status.text} tone={status.tone} />}
                      </div>
                    </div>
                  );
                })}

                {(data.drafts.length > 0 || data.sent_emails.length > 0) && (
                  <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
                    {[
                      {
                        title: `📝 Saved Drafts (${data.drafts.length})`,
                        wrapperClass:
                          'bg-blue-500/10 dark:bg-blue-500/5 border-blue-500/25',
                        titleClass: 'text-blue-700 dark:text-blue-300',
                        items: data.drafts.map((d) => ({
                          id: d.id,
                          to: d.to,
                          subject: d.subject,
                          body: d.body,
                          time: d.createdAt,
                        })),
                      },
                      {
                        title: `✉️ Sent Emails (${data.sent_emails.length})`,
                        wrapperClass:
                          'bg-emerald-500/10 dark:bg-emerald-500/5 border-emerald-500/25',
                        titleClass: 'text-emerald-700 dark:text-emerald-300',
                        items: data.sent_emails.map((s) => ({
                          id: s.id,
                          to: s.to,
                          subject: s.subject,
                          body: s.body,
                          time: s.sentAt,
                        })),
                      },
                    ]
                      .filter((group) => group.items.length > 0)
                      .map((group) => (
                        <div
                          key={group.title}
                          className={`rounded-xl p-2.5 border ${group.wrapperClass}`}
                        >
                          <p
                            className={`text-[11px] font-semibold mb-1 ${group.titleClass}`}
                          >
                            {group.title}
                          </p>
                          {group.items.map((item) => {
                            const isOpen = expandedOutboxId === item.id;
                            return (
                              <div
                                key={item.id}
                                className="text-[11px] text-slate-700 dark:text-zinc-300 mt-1 border-t border-slate-200/60 dark:border-white/5 pt-1"
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    setExpandedOutboxId(isOpen ? null : item.id)
                                  }
                                  aria-expanded={isOpen}
                                  className="w-full flex items-start justify-between gap-2 text-left cursor-pointer hover:opacity-90 py-0.5"
                                >
                                  <span className="min-w-0 flex-1">
                                    <span className="text-slate-500 dark:text-zinc-400">
                                      To: {item.to}
                                    </span>{' '}
                                    —{' '}
                                    <span className="font-medium text-slate-900 dark:text-white">
                                      {item.subject}
                                    </span>
                                  </span>
                                  <svg
                                    viewBox="0 0 20 20"
                                    fill="currentColor"
                                    aria-hidden="true"
                                    className={`w-4 h-4 shrink-0 text-slate-500 dark:text-zinc-400 transition-transform duration-200 mt-0.5 ${
                                      isOpen ? 'rotate-180' : ''
                                    }`}
                                  >
                                    <path
                                      fillRule="evenodd"
                                      d="M5.23 7.21a.75.75 0 011.06.02L10 11.168l3.71-3.938a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
                                      clipRule="evenodd"
                                    />
                                  </svg>
                                </button>
                                {isOpen && (
                                  <div className="mt-1.5 p-2 rounded-lg bg-white/90 dark:bg-[#090e1c]/85 border border-slate-200/80 dark:border-slate-700/50 text-[11px] text-slate-700 dark:text-zinc-200 whitespace-pre-wrap leading-relaxed animate-fadeIn">
                                    {item.body}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {/* BILLS / MONEY TAB */}
            {activeTab === 'bills' && (
              <div className="space-y-3.5 animate-fadeIn">
                {data.finance.accounts.savings && (
                  <div className="relative overflow-hidden rounded-2xl p-3.5 bg-gradient-to-br from-blue-600/15 via-indigo-500/10 to-emerald-500/15 dark:from-blue-600/20 dark:via-indigo-500/15 dark:to-emerald-500/10 border border-blue-500/30 shadow-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono uppercase tracking-wider text-slate-600 dark:text-zinc-300">
                        🏦 {data.finance.accounts.savings.bank} • Savings
                      </span>
                      <div className="flex items-center gap-1.5">
                        {feedback.financesAudited && (
                          <Pill text="🔍 Audited" tone="blue" />
                        )}
                        <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30">
                          UPI Active
                        </span>
                      </div>
                    </div>
                    <p className="text-2xl font-extrabold font-mono tracking-tight text-slate-900 dark:text-white mt-1.5">
                      ₹
                      {data.finance.accounts.savings.balance.toLocaleString(
                        'en-IN'
                      )}
                    </p>
                    <p className="text-[10px] text-slate-600 dark:text-zinc-400 mt-1">
                      Linked via {data.finance.accounts.upi?.app ?? 'Google Pay'} • Available Balance
                    </p>
                  </div>
                )}

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Upcoming Dues
                  </h3>
                  <div className="space-y-2">
                    {data.finance.upcomingDues.map((due, idx) => {
                      const anomaly = isBillAnomalous(due.vendor);
                      const paymentApproval = data.approvals.find((a) => {
                        if (a.tool !== 'approve_payment') return false;
                        const argVendor = String(a.args.vendor ?? '')
                          .trim()
                          .toLowerCase();
                        if (!argVendor) return false;
                        const firstToken = argVendor.split(/\s+/)[0] ?? '';
                        const dueLower = due.vendor.toLowerCase();
                        return (
                          dueLower.includes(argVendor) ||
                          (firstToken.length >= 2 && dueLower.includes(firstToken))
                        );
                      });
                      const isAlert = Boolean(anomaly && due.status === 'unpaid');
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl p-2.5 border ${
                            isAlert
                              ? 'bg-red-500/10 border-red-500/40 ring-1 ring-red-500/25 border-l-4 border-l-red-500'
                              : due.status === 'paid'
                                ? 'bg-white dark:bg-[#131c31] border-emerald-500/35 border-l-4 border-l-emerald-500'
                                : 'bg-white dark:bg-[#131c31] border-slate-200/90 dark:border-slate-700/50'
                          } ${
                            flashingTabs.has('bills') && anomaly
                              ? 'animate-flash-ring'
                              : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-slate-900 dark:text-white">
                              {due.vendor}
                            </span>
                            <span className="text-xs font-mono font-bold text-slate-900 dark:text-white">
                              ₹{due.amount.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between gap-1.5 mt-1.5">
                            <span className="text-[10px] font-mono text-slate-500 dark:text-zinc-400">
                              Due {due.dueDate}
                            </span>
                            <div className="flex items-center gap-1">
                              {paymentApproval?.status === 'PENDING' && (
                                <Pill text="🛡️ Queued" tone="amber" />
                              )}
                              {feedback.financesAudited && anomaly && (
                                <Pill text="⚠️ Flagged" tone="amber" />
                              )}
                              <span
                                className={`inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                                  due.status === 'paid'
                                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-200/80 dark:bg-white/10 text-slate-700 dark:text-zinc-300'
                                }`}
                              >
                                <span
                                  className={`w-1.5 h-1.5 rounded-full ${
                                    due.status === 'paid'
                                      ? 'bg-emerald-500'
                                      : 'bg-slate-400 dark:bg-zinc-400'
                                  }`}
                                />
                                {due.status.toUpperCase()}
                              </span>
                            </div>
                          </div>
                          {anomaly && (
                            <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-1.5 font-medium">
                              ⚠️ Spike: {anomaly}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Monthly Spend (This Month vs. Prior 3 Mos)
                  </h3>
                  {(() => {
                    const items = analyzeMonthlyBills(
                      data.finance.monthlyBillHistory,
                      data.memory
                    );
                    const billsThisMonth = items.reduce(
                      (sum, i) => sum + i.latestAmount,
                      0
                    );
                    const priorAvgTotal = items.reduce(
                      (sum, i) => sum + i.previousThreeMonthAvg,
                      0
                    );
                    const cardSpendThisMonth = data.finance.recentTransactions
                      .filter((tx) => tx.amount < 0)
                      .reduce((sum, tx) => sum + Math.abs(tx.amount), 0);

                    return (
                      <div className="grid grid-cols-2 gap-2">
                        <div className="rounded-xl p-2.5 bg-white dark:bg-[#131c31] border border-slate-200/90 dark:border-slate-700/50">
                          <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                            Spent This Month
                          </p>
                          <p className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                            ₹{cardSpendThisMonth.toLocaleString('en-IN')}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-zinc-500">
                            + ₹{billsThisMonth.toLocaleString('en-IN')} bills
                          </p>
                        </div>
                        <div className="rounded-xl p-2.5 bg-white dark:bg-[#131c31] border border-slate-200/90 dark:border-slate-700/50">
                          <p className="text-[10px] text-slate-500 dark:text-zinc-400">
                            Prior 3-Mo Avg
                          </p>
                          <p className="text-sm font-bold font-mono text-slate-900 dark:text-white mt-0.5">
                            ₹{priorAvgTotal.toLocaleString('en-IN')}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-zinc-500">
                            Aug – Oct bills
                          </p>
                        </div>
                      </div>
                    );
                  })()}
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Recent Transactions
                  </h3>
                  <div className="space-y-1.5">
                    {data.finance.recentTransactions.map((tx, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl p-2.5 bg-white dark:bg-[#131c31] border border-slate-200/90 dark:border-slate-700/50 flex items-center justify-between gap-2"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`w-6 h-6 rounded-lg text-[11px] flex items-center justify-center shrink-0 ${
                              tx.amount > 0
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                : tx.amount === 0
                                  ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                  : 'bg-slate-100 dark:bg-white/5 text-slate-600 dark:text-zinc-400'
                            }`}
                          >
                            {tx.amount > 0 ? '↙' : tx.amount === 0 ? '⏳' : '↗'}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs text-slate-800 dark:text-zinc-200 truncate font-medium">
                              {tx.description}
                            </p>
                            <p className="text-[10px] text-slate-500 dark:text-zinc-500">
                              {tx.date}
                              {tx.note ? ` • ${tx.note}` : ''}
                            </p>
                          </div>
                        </div>
                        <span
                          className={`text-xs font-mono font-semibold shrink-0 ${
                            tx.amount > 0
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : tx.amount === 0
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-slate-800 dark:text-zinc-200'
                          }`}
                        >
                          {tx.amount > 0
                            ? `+₹${tx.amount.toLocaleString('en-IN')}`
                            : tx.amount === 0
                              ? 'PENDING'
                              : `-₹${Math.abs(tx.amount).toLocaleString('en-IN')}`}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            )}

            {/* CALENDAR TAB */}
            {activeTab === 'calendar' && (
              <div className="space-y-3 animate-fadeIn">
                {(() => {
                  const activeCalRules = getActiveCalendarRules(data.memory);
                  if (activeCalRules.length === 0) {
                    return (
                      <div className="rounded-xl p-2.5 bg-slate-100 dark:bg-white/[0.04] border border-slate-200 dark:border-white/10 text-[11px] text-slate-600 dark:text-zinc-400">
                        ✓ No active calendar time policies in Rules
                      </div>
                    );
                  }
                  return (
                    <div className="rounded-xl p-2.5 bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200 space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold">
                          🛡️ Active Calendar {activeCalRules.length === 1 ? 'Policy' : 'Policies'}
                        </span>
                        {feedback.hasPolicyError && (
                          <Pill text="Enforced" tone="amber" />
                        )}
                      </div>
                      {activeCalRules.map((r) => (
                        <p key={r.id} className="leading-snug">
                          • {r.rule}
                        </p>
                      ))}
                    </div>
                  );
                })()}

                {Array.from(
                  new Set([
                    ...data.calendar.map((e) => e.date),
                    ...feedback.pendingCalendarBookings.map((a) =>
                      String(a.args.date ?? '')
                    ),
                  ])
                )
                  .filter(Boolean)
                  .sort()
                  .map((dateStr) => {
                    const events = data.calendar
                      .filter((e) => e.date === dateStr)
                      .sort((a, b) => a.startTime.localeCompare(b.startTime));
                    const pendingForDay = feedback.pendingCalendarBookings.filter(
                      (a) => String(a.args.date ?? '') === dateStr
                    );
                    const wasChecked = feedback.checkedDates.has(dateStr);
                    const label =
                      dateStr === '2026-11-30'
                        ? 'Today — 30 Nov 2026'
                        : dateStr === '2026-12-01'
                          ? 'Tomorrow — 1 Dec 2026'
                          : dateStr;
                    return (
                      <div key={dateStr} className="space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:text-zinc-300">
                              {label}
                            </h3>
                            <span className="text-[10px] font-mono px-1.5 py-0.2 rounded-md bg-slate-200/70 dark:bg-white/10 text-slate-600 dark:text-zinc-400">
                              {events.length}
                            </span>
                          </div>
                          {wasChecked && (
                            <Pill text="🔍 Checked" tone="blue" />
                          )}
                        </div>

                        <div className="relative pl-3.5 border-l-2 border-slate-200 dark:border-slate-700/60 space-y-2">
                          {events.map((evt) => {
                            const isNineAmSlot =
                              dateStr === '2026-12-01' &&
                              evt.startTime === '09:00';
                            const isModifiedDentistSlot =
                              isNineAmSlot && feedback.hasRescheduledDentist;
                            const isNewlyBooked = !INITIAL_EVENT_IDS.has(
                              evt.id
                            );

                            const dotColor = isNewlyBooked
                              ? 'bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.85)]'
                              : isModifiedDentistSlot
                                ? 'bg-amber-500 shadow-[0_0_6px_rgba(245,158,11,0.85)]'
                                : 'bg-blue-500';

                            return (
                              <div
                                key={evt.id}
                                className={`relative rounded-xl p-2.5 bg-white dark:bg-[#131c31] border ${
                                  isNewlyBooked
                                    ? 'border-emerald-500/50 ring-1 ring-emerald-500/30'
                                    : isModifiedDentistSlot
                                      ? 'border-amber-500/45 ring-1 ring-amber-500/25'
                                      : 'border-slate-200/90 dark:border-slate-700/50'
                                } ${
                                  flashingTabs.has('calendar') &&
                                  (isNewlyBooked || isModifiedDentistSlot)
                                    ? 'animate-flash-ring'
                                    : ''
                                } card-hover`}
                              >
                                <span
                                  aria-hidden="true"
                                  className={`absolute -left-[19px] top-3.5 w-2 h-2 rounded-full ring-2 ring-white dark:ring-[#0f1627] ${dotColor}`}
                                />
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-blue-500/10 dark:bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/20">
                                    {evt.startTime} – {evt.endTime}
                                  </span>
                                  {isNewlyBooked ? (
                                    <Pill text="✨ Booked" tone="emerald" />
                                  ) : isModifiedDentistSlot ? (
                                    <Pill
                                      text={
                                        feedback.hasConflictError
                                          ? '⚠️ Conflict • Moved'
                                          : '🔄 Rescheduled'
                                      }
                                      tone="amber"
                                    />
                                  ) : evt.location ? (
                                    <span className="text-[10px] text-slate-500 dark:text-zinc-400 truncate">
                                      📍 {evt.location}
                                    </span>
                                  ) : null}
                                </div>
                                <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1.5">
                                  {evt.title}
                                </p>
                                {evt.notes && (
                                  <p className="text-[11px] text-slate-600 dark:text-zinc-400 mt-0.5">
                                    {evt.notes}
                                  </p>
                                )}
                              </div>
                            );
                          })}

                          {/* Pending HITL Gate Calendar Bookings Preview */}
                          {pendingForDay.map((appr) => (
                            <div
                              key={appr.id}
                              className="relative rounded-xl p-2.5 bg-purple-500/10 border border-dashed border-purple-500/50 animate-slideUp"
                            >
                              <span
                                aria-hidden="true"
                                className="absolute -left-[19px] top-3.5 w-2 h-2 rounded-full bg-purple-500 ring-2 ring-white dark:ring-[#0f1627] animate-pulse"
                              />
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[10px] font-mono font-semibold px-2 py-0.5 rounded-md bg-purple-500/15 text-purple-700 dark:text-purple-300 border border-purple-500/25">
                                  {String(appr.args.time ?? '')} (
                                  {String(appr.args.duration ?? 60)}m)
                                </span>
                                <Pill text="⏳ Queued" tone="purple" />
                              </div>
                              <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1.5">
                                {String(appr.args.title ?? 'Proposed Event')}
                              </p>
                              <p className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                                Approve in the right panel to confirm on calendar.
                              </p>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
              </div>
            )}

            {/* MEMORY TAB */}
            {activeTab === 'memory' && (
              <div className="space-y-2.5 animate-fadeIn">
                <form onSubmit={handleAddRule} className="flex gap-1.5">
                  <input
                    type="text"
                    value={newRule}
                    onChange={(e) => setNewRule(e.target.value)}
                    placeholder="Add a preference rule..."
                    className="flex-1 bg-white dark:bg-black/40 border border-slate-300 dark:border-white/10 rounded-lg px-2.5 py-2 lg:py-1.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-blue-500/60"
                  />
                  <button
                    type="submit"
                    disabled={savingRule || !newRule.trim()}
                    className="px-3 py-2 lg:py-1.5 rounded-lg bg-blue-600 hover:bg-blue-500 disabled:opacity-40 text-xs font-medium text-white transition-colors cursor-pointer"
                  >
                    {savingRule ? '...' : 'Add'}
                  </button>
                </form>

                {data.memory.map((rule) => {
                  const lower = rule.rule.toLowerCase();
                  const isNewRule = !INITIAL_RULE_IDS.has(rule.id);
                  const billRule = parseBillAnomalyThreshold(data.memory);
                  const spendRule = parseSpendingThresholdRule(data.memory);
                  const isEnforced =
                    (isCalendarRule(rule.rule) &&
                      (feedback.hasPolicyError ||
                        feedback.checkedDates.size > 0)) ||
                    (billRule?.rule.id === rule.id &&
                      feedback.anomalousCategories.size > 0) ||
                    (lower.includes('order id') &&
                      (data.drafts.some((d) => d.body.includes('ORD-8821')) ||
                        data.sent_emails.some((s) =>
                          s.body.includes('ORD-8821')
                        ) ||
                        data.approvals.some((a) =>
                          String(a.args.body ?? '').includes('ORD-8821')
                        ))) ||
                    (spendRule?.rule.id === rule.id &&
                      data.approvals.some(
                        (a) =>
                          a.tool === 'approve_payment' &&
                          Number(a.args.amount ?? 0) > spendRule.threshold
                      ));

                  return (
                    <div
                      key={rule.id}
                      className={`rounded-xl p-3 bg-white dark:bg-[#131c31] border ${
                        isNewRule
                          ? 'border-emerald-500/50 ring-1 ring-emerald-500/25'
                          : isEnforced
                            ? 'border-blue-500/45 ring-1 ring-blue-500/20'
                            : 'border-slate-200/90 dark:border-slate-700/50'
                      } ${
                        flashingTabs.has('memory') && (isNewRule || isEnforced)
                          ? 'animate-flash-ring'
                          : ''
                      } flex items-start justify-between gap-2 group`}
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-start gap-2">
                          <span className="text-xs mt-0.5">📌</span>
                          <p className="text-xs text-slate-800 dark:text-zinc-200 leading-relaxed">
                            {rule.rule}
                          </p>
                        </div>
                        {(isNewRule || isEnforced || feedback.memoryChecked) && (
                          <div className="pl-5">
                            {isNewRule ? (
                              <Pill text="✨ Newly Added" tone="emerald" />
                            ) : isEnforced ? (
                              <Pill text="🛡️ Enforced" tone="blue" />
                            ) : (
                              <Pill text="🔍 Checked" tone="slate" />
                            )}
                          </div>
                        )}
                      </div>
                      <button
                        onClick={() => onDeleteMemory(rule.id)}
                        title="Delete rule"
                        className="text-slate-400 dark:text-zinc-500 hover:text-red-500 dark:hover:text-red-400 text-xs px-1.5 py-0.5 rounded hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                      >
                        ✕
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer: Reset Demo Data */}
      <div className="p-3 border-t border-slate-200/90 dark:border-slate-800/80 bg-slate-100/80 dark:bg-[#0c1222]/85">
        <button
          onClick={handleReset}
          disabled={resetting}
          className="w-full py-2 px-3 rounded-xl bg-white hover:bg-slate-100 dark:bg-[#131c31] dark:hover:bg-[#1a2642] border border-slate-300/80 dark:border-slate-700/60 text-xs font-medium text-slate-700 dark:text-slate-200 hover:text-slate-900 dark:hover:text-white transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <span>🔄</span>
          <span>{resetting ? 'Resetting Sandbox...' : 'Reset Demo Data'}</span>
        </button>
      </div>
    </aside>
  );
}
