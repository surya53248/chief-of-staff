'use client';

import React, { useState } from 'react';
import type { SandboxSnapshot } from '@/types/sandbox';

interface SandboxPanelProps {
  data: SandboxSnapshot | null;
  loading: boolean;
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

export default function SandboxPanel({
  data,
  loading,
  onReset,
  onAddMemory,
  onDeleteMemory,
}: SandboxPanelProps) {
  const [activeTab, setActiveTab] = useState<TabKey>('inbox');
  const [expandedEmail, setExpandedEmail] = useState<string | null>(null);
  const [newRule, setNewRule] = useState('');
  const [savingRule, setSavingRule] = useState(false);
  const [resetting, setResetting] = useState(false);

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

  const tabs: { key: TabKey; label: string; icon: string; count?: number }[] = [
    { key: 'inbox', label: 'Inbox', icon: '📥', count: data?.inbox.length },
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
    { key: 'memory', label: 'Rules', icon: '🧠', count: data?.memory.length },
  ];

  const isBillAnomalous = (vendor: string, amount: number): string | null => {
    if (!data) return null;
    const historyGroups = Object.values(data.finance.monthlyBillHistory);
    for (const entries of historyGroups) {
      const match = entries.find(
        (e) =>
          vendor.toLowerCase().includes(e.vendor.toLowerCase()) ||
          e.vendor.toLowerCase().includes(vendor.toLowerCase().split(' ')[0])
      );
      if (match && entries.length >= 2) {
        const sorted = [...entries].sort((a, b) =>
          a.month.localeCompare(b.month)
        );
        const prior = sorted.slice(0, -1);
        const avg = prior.reduce((s, e) => s + e.amount, 0) / prior.length;
        if (avg > 0 && (amount - avg) / avg > 0.15) {
          const pct = Math.round(((amount - avg) / avg) * 100);
          return `+${pct}% vs avg ₹${Math.round(avg).toLocaleString('en-IN')}`;
        }
      }
    }
    return null;
  };

  return (
    <aside className="glass-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/80 dark:border-white/10 flex items-center justify-between">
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
      <div className="grid grid-cols-4 gap-1 p-2 border-b border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-black/20">
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key)}
              className={`flex items-center justify-center gap-1 py-2 lg:py-1.5 px-1.5 rounded-lg text-xs font-medium transition-all cursor-pointer ${
                isActive
                  ? 'bg-blue-600/15 dark:bg-blue-500/20 text-blue-700 dark:text-blue-300 border border-blue-500/30 shadow-sm'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 hover:bg-slate-200/60 dark:hover:bg-white/5 border border-transparent'
              }`}
            >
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
                  return (
                    <div
                      key={email.id}
                      onClick={() =>
                        setExpandedEmail(isOpen ? null : email.id)
                      }
                      className="rounded-xl p-3 bg-white/90 dark:bg-[#10101b]/90 border border-slate-200/90 dark:border-[#1a1a2e] card-hover cursor-pointer"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {!email.read && (
                            <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                          )}
                          <span className="text-xs font-medium text-slate-700 dark:text-zinc-200 truncate">
                            {email.from}
                          </span>
                        </div>
                        <span className="text-[10px] text-slate-400 dark:text-zinc-500 shrink-0">
                          {new Date(email.date).toLocaleDateString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                          })}
                        </span>
                      </div>
                      <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1 leading-snug">
                        {email.subject}
                      </p>
                      <p
                        className={`text-[11px] text-slate-600 dark:text-zinc-400 mt-1 whitespace-pre-line ${
                          isOpen ? '' : 'line-clamp-2'
                        }`}
                      >
                        {email.body}
                      </p>
                      <div className="flex flex-wrap gap-1 mt-2">
                        {email.labels.map((lbl) => (
                          <span
                            key={lbl}
                            className={`text-[10px] px-1.5 py-0.5 rounded border ${
                              LABEL_STYLES[lbl] ??
                              'bg-slate-100 dark:bg-white/5 text-slate-700 dark:text-zinc-300 border-slate-200 dark:border-white/10'
                            }`}
                          >
                            {lbl}
                          </span>
                        ))}
                      </div>
                    </div>
                  );
                })}

                {(data.drafts.length > 0 || data.sent_emails.length > 0) && (
                  <div className="pt-2 border-t border-slate-200 dark:border-white/10 space-y-2">
                    {data.drafts.length > 0 && (
                      <div className="rounded-xl p-2.5 bg-blue-500/10 dark:bg-blue-500/5 border border-blue-500/25">
                        <p className="text-[11px] font-semibold text-blue-700 dark:text-blue-300 mb-1">
                          📝 Saved Drafts ({data.drafts.length})
                        </p>
                        {data.drafts.map((d) => (
                          <div
                            key={d.id}
                            className="text-[11px] text-slate-700 dark:text-zinc-300 mt-1 border-t border-slate-200/60 dark:border-white/5 pt-1"
                          >
                            <span className="text-slate-500 dark:text-zinc-400">
                              To: {d.to}
                            </span>{' '}
                            —{' '}
                            <span className="font-medium text-slate-900 dark:text-white">
                              {d.subject}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {data.sent_emails.length > 0 && (
                      <div className="rounded-xl p-2.5 bg-emerald-500/10 dark:bg-emerald-500/5 border border-emerald-500/25">
                        <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mb-1">
                          ✉️ Sent Emails ({data.sent_emails.length})
                        </p>
                        {data.sent_emails.map((s) => (
                          <div
                            key={s.id}
                            className="text-[11px] text-slate-700 dark:text-zinc-300 mt-1 border-t border-slate-200/60 dark:border-white/5 pt-1"
                          >
                            <span className="text-slate-500 dark:text-zinc-400">
                              To: {s.to}
                            </span>{' '}
                            —{' '}
                            <span className="font-medium text-slate-900 dark:text-white">
                              {s.subject}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* BILLS / MONEY TAB */}
            {activeTab === 'bills' && (
              <div className="space-y-3 animate-fadeIn">
                {data.finance.accounts.savings && (
                  <div className="rounded-xl p-3 bg-gradient-to-br from-blue-500/15 to-emerald-500/10 border border-blue-500/25">
                    <p className="text-[10px] uppercase tracking-wider text-slate-600 dark:text-zinc-400">
                      {data.finance.accounts.savings.bank} Savings
                    </p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white mt-0.5">
                      ₹
                      {data.finance.accounts.savings.balance.toLocaleString(
                        'en-IN'
                      )}
                    </p>
                    <p className="text-[10px] text-emerald-700 dark:text-emerald-300 mt-0.5">
                      UPI Linked ({data.finance.accounts.upi?.app ?? 'Google Pay'})
                    </p>
                  </div>
                )}

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Upcoming Dues
                  </h3>
                  <div className="space-y-1.5">
                    {data.finance.upcomingDues.map((due, idx) => {
                      const anomaly = isBillAnomalous(due.vendor, due.amount);
                      return (
                        <div
                          key={idx}
                          className={`rounded-xl p-2.5 border ${
                            anomaly && due.status === 'unpaid'
                              ? 'bg-red-500/10 border-red-500/35'
                              : 'bg-white/90 dark:bg-[#10101b]/90 border-slate-200/90 dark:border-[#1a1a2e]'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-medium text-slate-900 dark:text-white">
                              {due.vendor}
                            </span>
                            <span className="text-xs font-bold text-slate-900 dark:text-white">
                              ₹{due.amount.toLocaleString('en-IN')}
                            </span>
                          </div>
                          <div className="flex items-center justify-between mt-1">
                            <span className="text-[10px] text-slate-500 dark:text-zinc-400">
                              Due {due.dueDate}
                            </span>
                            <span
                              className={`text-[10px] px-1.5 py-0.5 rounded font-medium ${
                                due.status === 'paid'
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-200 dark:bg-zinc-700/60 text-slate-700 dark:text-zinc-300'
                              }`}
                            >
                              {due.status.toUpperCase()}
                            </span>
                          </div>
                          {anomaly && (
                            <p className="text-[10px] text-amber-700 dark:text-amber-300 mt-1.5 font-medium">
                              ⚠️ Anomaly: {anomaly}
                            </p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    4-Month Bill History
                  </h3>
                  <div className="space-y-2">
                    {Object.entries(data.finance.monthlyBillHistory).map(
                      ([cat, entries]) => (
                        <div
                          key={cat}
                          className="rounded-xl p-2.5 bg-white/90 dark:bg-[#10101b]/90 border border-slate-200/90 dark:border-[#1a1a2e]"
                        >
                          <p className="text-[11px] font-semibold capitalize text-slate-800 dark:text-zinc-200 mb-1.5">
                            {cat}
                          </p>
                          <div className="grid grid-cols-4 gap-1 text-center">
                            {entries.map((entry) => (
                              <div
                                key={entry.month}
                                className="rounded-lg bg-slate-100 dark:bg-black/30 p-1.5"
                              >
                                <p className="text-[9px] text-slate-500 dark:text-zinc-500">
                                  {entry.month.slice(5)}
                                </p>
                                <p className="text-[11px] font-mono text-slate-800 dark:text-zinc-200">
                                  ₹{entry.amount}
                                </p>
                              </div>
                            ))}
                          </div>
                        </div>
                      )
                    )}
                  </div>
                </div>

                <div>
                  <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400 mb-1.5">
                    Recent Transactions
                  </h3>
                  <div className="space-y-1.5">
                    {data.finance.recentTransactions.map((tx, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl p-2.5 bg-white/90 dark:bg-[#10101b]/90 border border-slate-200/90 dark:border-[#1a1a2e] flex items-center justify-between gap-2"
                      >
                        <div className="min-w-0">
                          <p className="text-xs text-slate-800 dark:text-zinc-200 truncate">
                            {tx.description}
                          </p>
                          <p className="text-[10px] text-slate-500 dark:text-zinc-500">
                            {tx.date}
                            {tx.note ? ` • ${tx.note}` : ''}
                          </p>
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
                <div className="rounded-xl p-2.5 bg-amber-500/10 border border-amber-500/25 text-[11px] text-amber-800 dark:text-amber-200">
                  🛡️ Policy Active: No bookings before 10:00 AM
                </div>

                {Array.from(new Set(data.calendar.map((e) => e.date)))
                  .sort()
                  .map((dateStr) => {
                    const events = data.calendar
                      .filter((e) => e.date === dateStr)
                      .sort((a, b) => a.startTime.localeCompare(b.startTime));
                    const label =
                      dateStr === '2026-11-30'
                        ? 'Today — 30 Nov 2026'
                        : dateStr === '2026-12-01'
                          ? 'Tomorrow — 1 Dec 2026'
                          : dateStr;
                    return (
                      <div key={dateStr} className="space-y-1.5">
                        <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
                          {label}
                        </h3>
                        {events.map((evt) => (
                          <div
                            key={evt.id}
                            className="rounded-xl p-2.5 bg-white/90 dark:bg-[#10101b]/90 border border-slate-200/90 dark:border-[#1a1a2e] card-hover"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[11px] font-mono text-blue-600 dark:text-blue-300">
                                {evt.startTime} – {evt.endTime}
                              </span>
                              {evt.location && (
                                <span className="text-[10px] text-slate-500 dark:text-zinc-500 truncate">
                                  {evt.location}
                                </span>
                              )}
                            </div>
                            <p className="text-xs font-semibold text-slate-900 dark:text-white mt-1">
                              {evt.title}
                            </p>
                            {evt.notes && (
                              <p className="text-[11px] text-slate-600 dark:text-zinc-400 mt-0.5">
                                {evt.notes}
                              </p>
                            )}
                          </div>
                        ))}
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

                {data.memory.map((rule) => (
                  <div
                    key={rule.id}
                    className="rounded-xl p-3 bg-white/90 dark:bg-[#10101b]/90 border border-slate-200/90 dark:border-[#1a1a2e] flex items-start justify-between gap-2 group"
                  >
                    <div className="flex items-start gap-2">
                      <span className="text-xs mt-0.5">📌</span>
                      <p className="text-xs text-slate-800 dark:text-zinc-200 leading-relaxed">
                        {rule.rule}
                      </p>
                    </div>
                    <button
                      onClick={() => onDeleteMemory(rule.id)}
                      title="Delete rule"
                      className="text-slate-400 dark:text-zinc-500 hover:text-red-500 dark:hover:text-red-400 text-xs px-1.5 py-0.5 rounded hover:bg-red-500/10 transition-colors cursor-pointer shrink-0"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer: Reset Demo Data */}
      <div className="p-3 border-t border-slate-200/80 dark:border-white/10 bg-slate-100/70 dark:bg-black/20">
        <button
          onClick={handleReset}
          disabled={resetting}
          className="w-full py-2 px-3 rounded-xl bg-white hover:bg-slate-100 dark:bg-white/5 dark:hover:bg-white/10 border border-slate-300/80 dark:border-white/10 text-xs font-medium text-slate-700 dark:text-zinc-300 hover:text-slate-900 dark:hover:text-white transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
        >
          <span>🔄</span>
          <span>{resetting ? 'Resetting Sandbox...' : 'Reset Demo Data'}</span>
        </button>
      </div>
    </aside>
  );
}
