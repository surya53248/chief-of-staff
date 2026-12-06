'use client';

import React, { useState, useRef, useEffect } from 'react';
import type { TraceStep } from '@/types/sandbox';

export interface ChatTurn {
  id: string;
  userMessage: string;
  trace: TraceStep[];
  response?: string;
  error?: string;
  status: 'running' | 'done' | 'error';
}

interface CommandPanelProps {
  turns: ChatTurn[];
  isRunning: boolean;
  onSendMessage: (message: string) => Promise<void>;
  onClearHistory: () => void;
  pendingApprovalsCount?: number;
  onOpenApprovalsMobile?: () => void;
  spendingThreshold?: number | null;
}

const QUICK_ACTIONS = [
  {
    label: '🌅 Morning Briefing & Errands',
    prompt:
      'Run my morning briefing and handle urgent errands: check my inbox, review my finances for any anomalies or overdue refunds, check my calendar for today and tomorrow, and take appropriate actions while following my memory rules.',
  },
  {
    label: '📊 Check Bills for Anomalies',
    prompt:
      'Check my bills and financial history for any anomalies against my 3-month averages. Flag suspicious charges and draft/queue a dispute email if needed.',
  },
  {
    label: '🦷 Reschedule Dentist',
    prompt:
      'Check the dentist appointment confirmation in my inbox (tomorrow 9:00 AM). Verify my calendar and memory rules, recover from any conflicts or policy restrictions, book the next valid free slot, and queue a reschedule email to the clinic.',
  },
];

function getStepMeta(step: TraceStep): {
  icon: string;
  label: string;
  badgeClass: string;
  borderClass: string;
} {
  if (step.type === 'thought') {
    return {
      icon: '🧠',
      label: 'Reasoning',
      badgeClass:
        'bg-blue-500/15 text-blue-700 dark:text-blue-300 border-blue-500/30',
      borderClass: 'border-blue-500/25',
    };
  }
  if (step.type === 'error_recovery') {
    return {
      icon: '⚠️',
      label: `Error Recovery • ${step.tool ?? 'tool'}`,
      badgeClass:
        'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/40',
      borderClass: 'border-amber-500/40 bg-amber-500/5',
    };
  }
  if (step.type === 'approval_queued') {
    return {
      icon: '🛡️',
      label: `Queued for Approval • ${step.tool}`,
      badgeClass:
        'bg-purple-500/20 text-purple-700 dark:text-purple-300 border-purple-500/40',
      borderClass: 'border-purple-500/30 bg-purple-500/5',
    };
  }
  if (step.type === 'final_response') {
    return {
      icon: '✅',
      label: 'Completed',
      badgeClass:
        'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
      borderClass: 'border-emerald-500/25',
    };
  }
  if (step.type === 'tool_call') {
    const iconMap: Record<string, string> = {
      read_inbox: '🔍',
      check_finances: '📊',
      check_calendar: '📅',
      read_memory: '🧠',
      update_memory: '📌',
      draft_email: '✍️',
      send_email: '🛡️',
      book_calendar_event: '🛡️',
      approve_payment: '🛡️',
    };
    return {
      icon: iconMap[step.tool ?? ''] ?? '⚙️',
      label: `Calling ${step.tool}()`,
      badgeClass:
        'bg-slate-200/80 dark:bg-zinc-700/50 text-slate-800 dark:text-zinc-200 border-slate-300 dark:border-white/10',
      borderClass: 'border-slate-200 dark:border-[#1a1a2e]',
    };
  }
  const resObj = step.result as
    | { billAnalysis?: Array<{ isAnomaly: boolean }> }
    | undefined;
  const hasAnomaly = resObj?.billAnalysis?.some((b) => b.isAnomaly);
  return {
    icon: hasAnomaly ? '⚠️' : '✅',
    label: hasAnomaly
      ? `Anomaly Detected • ${step.tool}`
      : `Result • ${step.tool}`,
    badgeClass: hasAnomaly
      ? 'bg-amber-500/20 text-amber-800 dark:text-amber-300 border-amber-500/30'
      : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
    borderClass: hasAnomaly
      ? 'border-amber-500/40'
      : 'border-slate-200 dark:border-slate-700/50',
  };
}

function TraceStepCard({ step }: { step: TraceStep }) {
  const [expanded, setExpanded] = useState(false);
  const meta = getStepMeta(step);
  const hasPayload =
    (step.args && Object.keys(step.args).length > 0) ||
    step.result !== undefined;

  if (step.type === 'final_response') return null;

  return (
    <div
      className={`rounded-xl p-2.5 bg-slate-50/95 dark:bg-[#11182c]/95 border ${meta.borderClass} animate-slideUp`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm shrink-0">{meta.icon}</span>
          <span
            className={`text-[11px] font-medium px-2 py-0.5 rounded-md border ${meta.badgeClass} truncate`}
          >
            {meta.label}
          </span>
        </div>
        <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
          {hasPayload && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              className="text-[10px] text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-white/5 cursor-pointer"
            >
              {expanded ? 'Hide' : 'JSON'}
            </button>
          )}
          <span className="text-[10px] font-mono text-slate-400 dark:text-zinc-500 hidden sm:inline">
            {new Date(step.timestamp).toLocaleTimeString('en-IN', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })}
          </span>
        </div>
      </div>

      {step.thought && (
        <p className="text-xs text-slate-700 dark:text-zinc-300 mt-1.5 leading-relaxed whitespace-pre-wrap">
          {step.thought}
        </p>
      )}

      {expanded && hasPayload && (
        <pre className="mt-2 p-2 rounded-lg bg-slate-900 text-slate-100 dark:bg-black/50 dark:text-zinc-300 border border-slate-800 dark:border-white/5 text-[10px] font-mono overflow-x-auto max-h-48">
          {JSON.stringify(
            {
              ...(step.args ? { args: step.args } : {}),
              ...(step.result !== undefined ? { result: step.result } : {}),
            },
            null,
            2
          )}
        </pre>
      )}
    </div>
  );
}

export default function CommandPanel({
  turns,
  isRunning,
  onSendMessage,
  onClearHistory,
  pendingApprovalsCount = 0,
  onOpenApprovalsMobile,
  spendingThreshold = 500,
}: CommandPanelProps) {
  const [input, setInput] = useState('');
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (turns.length === 0) return;
    const container = scrollContainerRef.current;
    if (container) {
      container.scrollTo({
        top: container.scrollHeight,
        behavior: 'smooth',
      });
    }
  }, [turns]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || isRunning) return;
    setInput('');
    await onSendMessage(trimmed);
  };

  return (
    <main className="terminal-panel rounded-2xl flex flex-col h-full overflow-hidden">
      {/* Header */}
      <div className="px-4 sm:px-5 py-3 border-b border-slate-200/90 dark:border-slate-800/80 bg-slate-50/85 dark:bg-[#0d1324]/90 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white">
              Executive Command Center
            </h1>
            <span className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/30 text-blue-700 dark:text-blue-300">
              Gemini AI • Safety-Gated
            </span>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
            Autonomous execution trace with real-time policy &amp; approval controls
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {pendingApprovalsCount > 0 && onOpenApprovalsMobile && (
            <button
              type="button"
              onClick={onOpenApprovalsMobile}
              className="lg:hidden text-[11px] font-semibold px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-500/40 text-amber-800 dark:text-amber-300 cursor-pointer"
            >
              🛡️ {pendingApprovalsCount} Pending
            </button>
          )}
          {turns.length > 0 && (
            <button
              onClick={onClearHistory}
              disabled={isRunning}
              className="text-xs px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 border border-slate-200 dark:border-white/10 text-slate-700 dark:text-zinc-300 transition-colors cursor-pointer disabled:opacity-40"
            >
              Clear
            </button>
          )}
        </div>
      </div>

      {/* Quick Action Bar (horizontally scrollable on narrow phones, wrapping on desktop) */}
      <div className="px-3 sm:px-4 py-2.5 border-b border-slate-200/90 dark:border-slate-800/80 bg-slate-100/80 dark:bg-[#0a101f]/90 flex items-center gap-2 overflow-x-auto sm:flex-wrap">
        {QUICK_ACTIONS.map((qa) => (
          <button
            key={qa.label}
            onClick={() => onSendMessage(qa.prompt)}
            disabled={isRunning}
            className="text-xs px-3 py-1.5 rounded-xl bg-white hover:bg-blue-50 dark:bg-[#141d33] dark:hover:bg-blue-500/20 border border-slate-200/90 dark:border-slate-700/60 hover:border-blue-500/50 text-slate-800 dark:text-slate-200 hover:text-blue-700 dark:hover:text-white transition-all cursor-pointer disabled:opacity-40 whitespace-nowrap shrink-0 shadow-2xs"
          >
            {qa.label}
          </button>
        ))}
      </div>

      {/* Live Trace & Chat Area */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-5"
      >
        {turns.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-md mx-auto py-8 sm:py-12 px-2">
            <div className="w-12 h-12 sm:w-14 sm:h-14 rounded-2xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center text-2xl mb-4 animate-pulse-glow">
              🤖
            </div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-white">
              Ready for your command, Arjun
            </h2>
            <p className="text-xs text-slate-600 dark:text-zinc-400 mt-2 leading-relaxed">
              Use a quick action above or ask me to triage your inbox, audit
              your utility bills for anomalies, chase overdue refunds, or
              reschedule appointments safely.
            </p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full mt-5 text-left">
              <div className="rounded-xl p-2.5 bg-white/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                  ⚡ Auto-Execute
                </p>
                <p className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                  Reads inbox, finances, calendar, memory &amp; saves drafts
                  immediately.
                </p>
              </div>
              <div className="rounded-xl p-2.5 bg-white/80 dark:bg-white/[0.03] border border-slate-200 dark:border-white/10">
                <p className="text-[11px] font-semibold text-purple-700 dark:text-purple-300">
                  🛡️ HITL Gate
                </p>
                <p className="text-[10px] text-slate-600 dark:text-zinc-400 mt-0.5">
                  {spendingThreshold !== null
                    ? `Pauses outgoing emails, calendar bookings, and payments above ₹${spendingThreshold.toLocaleString('en-IN')} per your active rules.`
                    : 'Pauses outgoing emails and calendar bookings in the Approval Queue; payments follow your active Rules limit.'}
                </p>
              </div>
            </div>
          </div>
        ) : (
          turns.map((turn) => (
            <div key={turn.id} className="space-y-3">
              {/* User Bubble */}
              <div className="flex justify-end">
                <div className="max-w-[90%] sm:max-w-[85%] rounded-2xl rounded-tr-sm px-4 py-2.5 bg-blue-600 text-white dark:bg-blue-600/25 border border-blue-500/40 text-xs leading-relaxed shadow-sm">
                  {turn.userMessage}
                </div>
              </div>

              {/* Live Trace Steps */}
              {turn.trace.length > 0 && (
                <div className="space-y-2 pl-2 border-l-2 border-blue-500/30">
                  <div className="flex items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-zinc-400 uppercase tracking-wider">
                    <span>Live Thought & Tool Trace</span>
                    {turn.status === 'running' && (
                      <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-blue-500 animate-ping" />
                        Running
                      </span>
                    )}
                  </div>
                  {turn.trace.map((step) => (
                    <TraceStepCard key={step.id} step={step} />
                  ))}
                </div>
              )}

              {/* Final Response or Error */}
              {turn.error && (
                <div className="rounded-xl p-3.5 bg-red-500/10 border border-red-500/35 text-xs text-red-700 dark:text-red-200">
                  <span className="font-semibold">❌ Agent Error: </span>
                  {turn.error}
                </div>
              )}

              {turn.response && (
                <div className="rounded-2xl p-3.5 sm:p-4 bg-slate-50/95 dark:bg-[#131c33] border border-blue-500/35 shadow-md animate-slideUp">
                  <div className="flex items-center gap-2 mb-2">
                    <span className="text-sm">✨</span>
                    <span className="text-xs font-semibold text-blue-700 dark:text-blue-300">
                      Chief of Staff Briefing
                    </span>
                  </div>
                  <div className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed whitespace-pre-wrap">
                    {turn.response}
                  </div>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Chat Input */}
      <form
        onSubmit={handleSubmit}
        className="p-2.5 sm:p-3 border-t border-slate-200/90 dark:border-slate-800/80 bg-slate-50/95 dark:bg-[#0c1222]/95 flex gap-2"
      >
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          disabled={isRunning}
          placeholder="Ask your Chief of Staff..."
          className="flex-1 min-w-0 bg-white dark:bg-[#11192d] border border-slate-300 dark:border-slate-700/60 rounded-xl px-3.5 py-2.5 text-xs text-slate-900 dark:text-white placeholder-slate-400 dark:placeholder-slate-500 focus:outline-none focus:border-blue-500/70 disabled:opacity-50"
        />
        <button
          type="submit"
          disabled={isRunning || !input.trim()}
          className="px-4 sm:px-5 py-2.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 disabled:opacity-40 text-xs font-semibold text-white transition-all shadow-md shadow-blue-600/20 cursor-pointer shrink-0"
        >
          {isRunning ? 'Thinking...' : 'Send'}
        </button>
      </form>
    </main>
  );
}
