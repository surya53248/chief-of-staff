'use client';

import React, { useState } from 'react';
import type { Approval } from '@/types/sandbox';

interface ApprovalQueuePanelProps {
  approvals: Approval[];
  onAction: (
    id: string,
    action: 'approve' | 'reject',
    note?: string
  ) => Promise<void>;
}

const TOOL_BADGES: Record<
  string,
  { label: string; style: string; icon: string }
> = {
  send_email: {
    label: 'SEND EMAIL',
    style: 'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/40',
    icon: '✉️',
  },
  book_calendar_event: {
    label: 'BOOK EVENT',
    style:
      'bg-purple-500/15 text-purple-700 dark:text-purple-300 border-purple-500/40',
    icon: '📅',
  },
  approve_payment: {
    label: 'PAYMENT',
    style:
      'bg-amber-500/15 text-amber-800 dark:text-amber-300 border-amber-500/40',
    icon: '💸',
  },
};

export default function ApprovalQueuePanel({
  approvals,
  onAction,
}: ApprovalQueuePanelProps) {
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const pending = approvals.filter((a) => a.status === 'PENDING');
  const history = approvals.filter((a) => a.status !== 'PENDING').reverse();

  const handleDecision = async (id: string, action: 'approve' | 'reject') => {
    setBusyId(id);
    setErrorMsg(null);
    try {
      await onAction(id, action, notes[id]?.trim() || undefined);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Action failed.');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <aside className="glass-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 py-3 border-b border-slate-200/90 dark:border-slate-800/80 bg-slate-100/70 dark:bg-[#0c1222]/85 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="text-base">🛡️</span>
          <div>
            <h2 className="text-sm font-semibold tracking-tight text-slate-900 dark:text-white">
              Approval Queue
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Tier 2 Human-in-the-Loop Gate
            </p>
          </div>
        </div>
        <span
          className={`text-xs font-mono font-bold px-2.5 py-0.5 rounded-full border transition-colors ${
            pending.length > 0
              ? 'bg-amber-500 text-white dark:bg-orange-500 dark:text-zinc-950 border-amber-600 dark:border-orange-400 shadow-sm shadow-amber-500/30 animate-pulse'
              : 'bg-slate-200/80 dark:bg-zinc-800/80 text-slate-600 dark:text-zinc-400 border-slate-300 dark:border-zinc-700/80'
          }`}
        >
          {pending.length} Pending
        </span>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-y-auto p-3 space-y-3">
        {errorMsg && (
          <div className="rounded-xl p-2.5 bg-red-500/15 border border-red-500/40 text-xs text-red-700 dark:text-red-200">
            ⚠️ {errorMsg}
          </div>
        )}

        {pending.length === 0 ? (
          <div className="rounded-2xl p-6 bg-slate-100/80 dark:bg-white/[0.02] border border-slate-200 dark:border-white/5 text-center my-4">
            <div className="text-2xl mb-2">🛡️</div>
            <p className="text-xs font-medium text-slate-700 dark:text-zinc-300">
              No pending approvals
            </p>
            <p className="text-[11px] text-slate-500 dark:text-zinc-500 mt-1 leading-relaxed">
              Your Chief of Staff is running within safe limits. High-risk
              actions (emails, bookings, payments) pause here for your sign-off.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {pending.map((item) => {
              const badge = TOOL_BADGES[item.tool] ?? {
                label: item.tool.toUpperCase(),
                style:
                  'bg-slate-500/15 text-slate-700 dark:text-zinc-300 border-slate-500/30',
                icon: '⚙️',
              };
              const isBusy = busyId === item.id;

              return (
                <div
                  key={item.id}
                  className="rounded-2xl p-3.5 bg-white dark:bg-[#131c31] border border-amber-500/45 shadow-md space-y-2.5 animate-slideUp"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-md border flex items-center gap-1 ${badge.style}`}
                    >
                      <span>{badge.icon}</span>
                      <span>{badge.label}</span>
                    </span>
                    <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500">
                      {item.id}
                    </span>
                  </div>

                  {/* Exact Parameters */}
                  <div className="rounded-xl p-2.5 bg-slate-100/90 dark:bg-[#090e1c]/90 border border-slate-200/80 dark:border-slate-700/40 text-xs space-y-1">
                    {item.tool === 'send_email' && (
                      <>
                        <p className="text-slate-700 dark:text-zinc-300">
                          <span className="text-slate-500 dark:text-zinc-500">
                            To:
                          </span>{' '}
                          <span className="font-mono text-blue-700 dark:text-blue-300 break-all">
                            {String(item.args.to ?? '')}
                          </span>
                        </p>
                        <p className="text-slate-900 dark:text-white font-semibold">
                          <span className="text-slate-500 dark:text-zinc-500 font-normal">
                            Subj:
                          </span>{' '}
                          {String(item.args.subject ?? '')}
                        </p>
                        <p className="text-slate-700 dark:text-zinc-300 text-[11px] pt-1 border-t border-slate-200 dark:border-white/5 whitespace-pre-wrap leading-relaxed">
                          {String(item.args.body ?? '')}
                        </p>
                      </>
                    )}

                    {item.tool === 'book_calendar_event' && (
                      <>
                        <p className="text-slate-900 dark:text-white font-semibold">
                          {String(item.args.title ?? '')}
                        </p>
                        <p className="text-slate-700 dark:text-zinc-300 font-mono text-[11px]">
                          📅 {String(item.args.date ?? '')} at{' '}
                          {String(item.args.time ?? '')} (
                          {String(item.args.duration ?? 60)} mins)
                        </p>
                      </>
                    )}

                    {item.tool === 'approve_payment' && (
                      <>
                        <div className="flex items-center justify-between">
                          <span className="text-slate-900 dark:text-white font-semibold">
                            {String(item.args.vendor ?? '')}
                          </span>
                          <span className="text-sm font-bold text-amber-700 dark:text-amber-300">
                            ₹
                            {Number(item.args.amount ?? 0).toLocaleString(
                              'en-IN'
                            )}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-zinc-400">
                          {String(item.args.reason ?? '')}
                        </p>
                      </>
                    )}
                  </div>

                  {item.policyNote && (
                    <div className="rounded-lg px-2.5 py-1.5 bg-amber-500/15 border border-amber-500/35 text-[11px] text-amber-900 dark:text-amber-200">
                      ⚠️ {item.policyNote}
                    </div>
                  )}

                  <div className="text-[11px] text-slate-700 dark:text-zinc-300 leading-relaxed">
                    <span className="text-slate-500 dark:text-zinc-500 font-semibold">
                      Why:{' '}
                    </span>
                    {item.reasoning}
                  </div>

                  <input
                    type="text"
                    value={notes[item.id] ?? ''}
                    onChange={(e) =>
                      setNotes((prev) => ({
                        ...prev,
                        [item.id]: e.target.value,
                      }))
                    }
                    placeholder="Optional note (e.g., reason if rejecting)..."
                    className="w-full bg-slate-50 dark:bg-black/40 border border-slate-300 dark:border-white/10 rounded-lg px-2.5 py-2 lg:py-1.5 text-[11px] text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-zinc-500 focus:outline-none focus:border-blue-500/50"
                  />

                  <div className="grid grid-cols-2 gap-2 pt-0.5">
                    <button
                      onClick={() => handleDecision(item.id, 'approve')}
                      disabled={isBusy}
                      className="py-2.5 lg:py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-xs font-semibold text-white transition-all cursor-pointer"
                    >
                      {isBusy ? 'Working...' : '✓ Approve'}
                    </button>
                    <button
                      onClick={() => handleDecision(item.id, 'reject')}
                      disabled={isBusy}
                      className="py-2.5 lg:py-2 px-3 rounded-xl bg-red-600/15 hover:bg-red-600/25 border border-red-500/40 disabled:opacity-40 text-xs font-semibold text-red-700 dark:text-red-300 transition-all cursor-pointer"
                    >
                      ✕ Reject
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {history.length > 0 && (
          <div className="pt-3 border-t border-slate-200 dark:border-white/10 space-y-2">
            <h3 className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Decision History ({history.length})
            </h3>
            {history.map((item) => (
              <div
                key={item.id}
                className="rounded-xl p-2.5 bg-white/90 dark:bg-[#131c31]/85 border border-slate-200/90 dark:border-slate-700/45 text-[11px] space-y-1"
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-slate-700 dark:text-zinc-300">
                    {item.tool}
                  </span>
                  <span
                    className={`text-[10px] font-bold px-1.5 py-0.5 rounded ${
                      item.status === 'APPROVED'
                        ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                        : 'bg-red-500/20 text-red-700 dark:text-red-300'
                    }`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="text-slate-600 dark:text-zinc-400 truncate">
                  {item.tool === 'send_email'
                    ? `${String(item.args.to)} — ${String(item.args.subject)}`
                    : item.tool === 'book_calendar_event'
                      ? `${String(item.args.title)} (${String(item.args.date)} ${String(item.args.time)})`
                      : `${String(item.args.vendor)} — ₹${String(item.args.amount)}`}
                </p>
                {item.note && (
                  <p className="text-[10px] text-slate-500 dark:text-zinc-500 italic">
                    Note: {item.note}
                  </p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
}
