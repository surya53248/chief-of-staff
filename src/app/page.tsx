'use client';

import React, { useState, useEffect, useCallback } from 'react';
import SandboxPanel from '@/components/SandboxPanel';
import CommandPanel, { type ChatTurn } from '@/components/CommandPanel';
import ApprovalQueuePanel from '@/components/ApprovalQueuePanel';
import type { Approval, SandboxSnapshot, TraceStep } from '@/types/sandbox';

type MobileView = 'command' | 'sandbox' | 'approvals';

export default function DashboardPage() {
  const [sandbox, setSandbox] = useState<SandboxSnapshot | null>(null);
  const [loadingSandbox, setLoadingSandbox] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [mobileView, setMobileView] = useState<MobileView>('command');

  const toggleTheme = () => {
    const currentlyDark = document.documentElement.classList.contains('dark');
    const next = currentlyDark ? 'light' : 'dark';
    document.documentElement.classList.toggle('dark', next === 'dark');
    try {
      localStorage.setItem('cos-theme', next);
    } catch {
      // ignore storage failure
    }
  };

  const fetchSandbox = useCallback(async () => {
    try {
      const res = await fetch('/api/sandbox', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as SandboxSnapshot;
      setSandbox(data);
    } finally {
      setLoadingSandbox(false);
    }
  }, []);

  const fetchApprovals = useCallback(async () => {
    try {
      const res = await fetch('/api/approvals', { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as { approvals: Approval[] };
      setSandbox((prev) =>
        prev ? { ...prev, approvals: data.approvals } : prev
      );
    } catch {
      // Ignore transient poll errors
    }
  }, []);

  useEffect(() => {
    fetchSandbox();
  }, [fetchSandbox]);

  useEffect(() => {
    if (!isRunning) return;
    const timer = setInterval(() => {
      fetchApprovals();
    }, 2000);
    return () => clearInterval(timer);
  }, [isRunning, fetchApprovals]);

  const handleSendMessage = async (message: string) => {
    if (isRunning) return;
    const turnId = `turn-${Date.now()}`;
    const history = turns
      .filter((t) => t.status === 'done' && t.response)
      .flatMap((t) => [
        { role: 'user' as const, content: t.userMessage },
        { role: 'assistant' as const, content: t.response! },
      ]);
    setIsRunning(true);
    setMobileView('command');
    setTurns((prev) => [
      ...prev,
      {
        id: turnId,
        userMessage: message,
        trace: [],
        status: 'running',
      },
    ]);

    try {
      const res = await fetch('/api/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ message, stream: true, history }),
      });

      if (!res.ok) {
        const errBody = await res.json().catch(() => ({}));
        throw new Error(errBody.error || `Request failed (${res.status})`);
      }

      if (!res.body) {
        throw new Error('Streaming response body unavailable.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          const payload = JSON.parse(trimmed) as
            | { event: 'step'; step: TraceStep }
            | {
                event: 'done';
                response: string;
                trace: TraceStep[];
                approvals: Approval[];
              }
            | { event: 'error'; error: string };

          if (payload.event === 'step') {
            setTurns((prev) =>
              prev.map((t) =>
                t.id === turnId
                  ? { ...t, trace: [...t.trace, payload.step] }
                  : t
              )
            );
            if (payload.step.type === 'approval_queued') {
              fetchApprovals();
            }
          } else if (payload.event === 'done') {
            setTurns((prev) =>
              prev.map((t) =>
                t.id === turnId
                  ? {
                      ...t,
                      trace: payload.trace,
                      response: payload.response,
                      status: 'done',
                    }
                  : t
              )
            );
          } else if (payload.event === 'error') {
            throw new Error(payload.error);
          }
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Agent execution failed.';
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId ? { ...t, error: msg, status: 'error' } : t
        )
      );
    } finally {
      setIsRunning(false);
      await fetchSandbox();
    }
  };

  const handleResetSandbox = async () => {
    await fetch('/api/sandbox', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'reset' }),
    });
    setTurns([]);
    await fetchSandbox();
  };

  const handleAddMemory = async (rule: string) => {
    await fetch('/api/sandbox/memory', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ rule }),
    });
    await fetchSandbox();
  };

  const handleDeleteMemory = async (id: string) => {
    await fetch('/api/sandbox/memory', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    });
    await fetchSandbox();
  };

  const handleApprovalAction = async (
    id: string,
    action: 'approve' | 'reject',
    note?: string
  ) => {
    const res = await fetch('/api/approvals', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id, action, note }),
    });
    const body = await res.json();
    if (!res.ok) {
      throw new Error(body.error || 'Approval action failed.');
    }
    await fetchSandbox();
  };

  const pendingCount =
    sandbox?.approvals.filter((a) => a.status === 'PENDING').length ?? 0;

  return (
    <div className="h-[100dvh] w-full p-2 sm:p-3 md:p-4 flex flex-col gap-2.5 overflow-hidden">
      {/* Top Bar: Mobile Switcher + Theme Toggle (works on both Phone and Laptop) */}
      <header className="glass-panel rounded-2xl px-3.5 py-2 flex items-center justify-between gap-2 shrink-0">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-sm shadow-sm shrink-0">
            ✨
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-bold tracking-tight text-slate-900 dark:text-white truncate">
                Chief of Staff
              </span>
              <span className="hidden sm:inline-block text-[10px] font-mono px-2 py-0.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/25 text-blue-700 dark:text-blue-300">
                Personal Staff Prototype
              </span>
            </div>
          </div>
        </div>

        {/* Mobile/Tablet View Tabs (hidden on lg+ desktop where all 3 panels show side-by-side) */}
        <nav
          aria-label="Mobile Panel Switcher"
          className="flex lg:hidden items-center gap-1 bg-slate-200/70 dark:bg-black/30 p-1 rounded-xl border border-slate-300/60 dark:border-white/10"
        >
          <button
            type="button"
            onClick={() => setMobileView('command')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              mobileView === 'command'
                ? 'bg-white dark:bg-blue-500/25 text-blue-700 dark:text-blue-200 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            🤖 Agent
          </button>
          <button
            type="button"
            onClick={() => setMobileView('sandbox')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all cursor-pointer ${
              mobileView === 'sandbox'
                ? 'bg-white dark:bg-blue-500/25 text-blue-700 dark:text-blue-200 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            📂 Data
          </button>
          <button
            type="button"
            onClick={() => setMobileView('approvals')}
            className={`px-2.5 py-1 rounded-lg text-xs font-medium transition-all flex items-center gap-1 cursor-pointer ${
              mobileView === 'approvals'
                ? 'bg-white dark:bg-blue-500/25 text-blue-700 dark:text-blue-200 shadow-sm'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            <span>🛡️</span>
            <span className="hidden xs:inline">Queue</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white">
                {pendingCount}
              </span>
            )}
          </button>
        </nav>

        {/* Dark / Light Mode Toggle */}
        <button
          type="button"
          onClick={toggleTheme}
          aria-label="Toggle dark or light mode"
          className="px-3 py-1.5 rounded-xl bg-slate-200/80 hover:bg-slate-300/80 dark:bg-white/5 dark:hover:bg-white/10 border border-slate-300/70 dark:border-white/10 text-xs font-medium text-slate-800 dark:text-zinc-200 transition-all flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <span className="hidden dark:inline">☀️</span>
          <span className="inline dark:hidden">🌙</span>
          <span className="hidden sm:dark:inline">Light Mode</span>
          <span className="hidden sm:inline dark:hidden">Dark Mode</span>
        </button>
      </header>

      {/* Main 3-Panel Grid (Desktop side-by-side; Mobile switches via tabs cleanly) */}
      <div className="flex-1 grid grid-cols-1 lg:grid-cols-[330px_1fr_360px] gap-3.5 min-h-0">
        <div
          className={`min-h-0 h-full ${
            mobileView === 'sandbox' ? 'block' : 'hidden lg:block'
          }`}
        >
          <SandboxPanel
            data={sandbox}
            loading={loadingSandbox}
            onReset={handleResetSandbox}
            onAddMemory={handleAddMemory}
            onDeleteMemory={handleDeleteMemory}
          />
        </div>

        <div
          className={`min-h-0 h-full ${
            mobileView === 'command' ? 'block' : 'hidden lg:block'
          }`}
        >
          <CommandPanel
            turns={turns}
            isRunning={isRunning}
            onSendMessage={handleSendMessage}
            onClearHistory={() => setTurns([])}
            pendingApprovalsCount={pendingCount}
            onOpenApprovalsMobile={() => setMobileView('approvals')}
          />
        </div>

        <div
          className={`min-h-0 h-full ${
            mobileView === 'approvals' ? 'block' : 'hidden lg:block'
          }`}
        >
          <ApprovalQueuePanel
            approvals={sandbox?.approvals ?? []}
            onAction={handleApprovalAction}
          />
        </div>
      </div>
    </div>
  );
}
