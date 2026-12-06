'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import LandingHero from '@/components/LandingHero';
import SandboxPanel from '@/components/SandboxPanel';
import CommandPanel, { type ChatTurn } from '@/components/CommandPanel';
import ApprovalQueuePanel from '@/components/ApprovalQueuePanel';
import { parseSpendingThresholdRule } from '@/lib/policies';
import type { Approval, SandboxSnapshot, TraceStep } from '@/types/sandbox';

type MobileView = 'command' | 'sandbox' | 'approvals';

export default function DashboardPage() {
  const [sandbox, setSandbox] = useState<SandboxSnapshot | null>(null);
  const [loadingSandbox, setLoadingSandbox] = useState(true);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [isRunning, setIsRunning] = useState(false);
  const [mobileView, setMobileView] = useState<MobileView>('command');
  const [workspaceRevealed, setWorkspaceRevealed] = useState(false);
  const [viewingWorkspace, setViewingWorkspace] = useState(false);

  const workspaceRef = useRef<HTMLElement>(null);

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

  const scrollToHero = () => {
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const scrollToWorkspace = () => {
    setWorkspaceRevealed(true);
    workspaceRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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

  // Always start fresh at top of Page 1 on reload
  useEffect(() => {
    if ('scrollRestoration' in history) {
      history.scrollRestoration = 'manual';
    }
    window.scrollTo(0, 0);
  }, []);

  // Trigger-once scroll reveal for Page 2 (#workspace)
  useEffect(() => {
    const target = workspaceRef.current;
    if (!target || workspaceRevealed) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            setWorkspaceRevealed(true);
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, [workspaceRevealed]);

  // Continuous lightweight observer to highlight navbar context when viewing Page 2
  useEffect(() => {
    const target = workspaceRef.current;
    if (!target) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          setViewingWorkspace(entry.isIntersecting);
        }
      },
      { threshold: 0.2 }
    );

    observer.observe(target);
    return () => observer.disconnect();
  }, []);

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
    setWorkspaceRevealed(true);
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

      const processNdjsonLine = (rawLine: string) => {
        const trimmed = rawLine.trim();
        if (!trimmed) return;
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
      };

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          processNdjsonLine(line);
        }
      }
      buffer += decoder.decode();
      if (buffer.trim()) {
        processNdjsonLine(buffer);
      }
      setTurns((prev) =>
        prev.map((t) =>
          t.id === turnId && t.status === 'running'
            ? {
                ...t,
                status: 'error',
                error: 'Stream ended before receiving a final response.',
              }
            : t
        )
      );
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

  const latestTraceSteps =
    turns.length > 0 ? turns[turns.length - 1].trace : [];

  const spendingThreshold = sandbox
    ? (parseSpendingThresholdRule(sandbox.memory)?.threshold ?? null)
    : 500;

  const columnRevealBase =
    'transition-all duration-1000 ease-out motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0';
  const columnRevealState = workspaceRevealed
    ? 'opacity-100 translate-y-0'
    : 'opacity-0 translate-y-6 pointer-events-none';

  return (
    <div className="min-h-screen w-full flex flex-col">
      {/* Sticky Global Navbar */}
      <header className="sticky top-0 z-50 w-full h-14 px-3 sm:px-6 backdrop-blur-xl bg-white/82 dark:bg-[#070b16]/82 border-b border-slate-200/90 dark:border-slate-800/80 flex items-center justify-between gap-3">
        {/* Left Branding — smoothly scrolls back to Page 1 */}
        <button
          type="button"
          onClick={scrollToHero}
          title="Back to overview"
          className="flex items-center gap-2.5 min-w-0 cursor-pointer text-left group"
        >
          <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 flex items-center justify-center text-sm shadow-sm shrink-0 group-hover:scale-105 transition-transform">
            ✨
          </div>
          <div className="flex items-center gap-2 min-w-0">
            <span className="text-sm sm:text-base font-bold tracking-tight text-slate-900 dark:text-white truncate">
              Chief of Staff
            </span>
            <span className="hidden md:inline-block text-[10px] font-medium px-2 py-0.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/25 text-blue-700 dark:text-blue-300">
              Autonomous Personal Staff
            </span>
          </div>
        </button>

        {/* Center / Right Quick-Jump + Theme Toggle */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          <button
            type="button"
            onClick={scrollToWorkspace}
            className={`px-3 py-1.5 rounded-xl border text-xs font-semibold transition-all flex items-center gap-1.5 cursor-pointer ${
              viewingWorkspace
                ? 'bg-blue-600/20 dark:bg-blue-500/25 border-blue-500/60 text-blue-800 dark:text-blue-200 shadow-sm ring-1 ring-blue-500/30'
                : 'bg-blue-600/10 hover:bg-blue-600/20 dark:bg-blue-500/15 dark:hover:bg-blue-500/25 border-blue-500/30 text-blue-700 dark:text-blue-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full transition-all ${
                viewingWorkspace
                  ? 'bg-emerald-400 shadow-[0_0_8px_rgba(16,185,129,0.9)] animate-pulse'
                  : 'bg-emerald-500/70'
              }`}
            />
            <span>Live Workspace</span>
            {pendingCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-amber-500 text-white dark:bg-orange-500 dark:text-zinc-950">
                {pendingCount}
              </span>
            )}
          </button>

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
        </div>
      </header>

      {/* Page 1: Landing Hero */}
      <LandingHero
        onEnterWorkspace={scrollToWorkspace}
        spendingThreshold={spendingThreshold}
      />

      {/* Page 2: Interactive 3-Column Live Workspace (Scroll-Triggered Reveal Once) */}
      <section
        id="workspace"
        ref={workspaceRef}
        className="scroll-mt-14 min-h-[calc(100vh-4rem)] w-full px-2 sm:px-3 md:px-4 pt-4 pb-4 flex flex-col gap-3 border-t border-slate-300/70 dark:border-slate-800/80"
      >
        {/* Clean Section Transition Strip + Mobile Panel Switcher */}
        <div
          className={`flex flex-wrap items-center justify-between gap-2 px-1 shrink-0 ${columnRevealBase} delay-[150ms] ${columnRevealState}`}
        >
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold uppercase tracking-widest px-2.5 py-1 rounded-full bg-gradient-to-r from-blue-600/15 via-indigo-500/15 to-cyan-500/15 dark:from-blue-500/20 dark:via-indigo-500/20 dark:to-cyan-500/15 border border-blue-500/35 dark:border-blue-400/35 text-blue-700 dark:text-blue-200 shadow-sm shadow-blue-500/10">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shadow-[0_0_6px_rgba(16,185,129,0.85)]" />
              <span>Live Workspace</span>
            </span>
            <p className="text-xs text-slate-700 dark:text-zinc-300 hidden sm:block">
              Inspect sandbox state, trigger autonomous tasks, and approve HITL Gate actions
            </p>
          </div>

          {/* Mobile/Tablet View Tabs (hidden on lg+ desktop where all 3 panels show side-by-side) */}
          <nav
            aria-label="Mobile Panel Switcher"
            className="flex lg:hidden items-center gap-1 bg-slate-200/70 dark:bg-black/30 p-1 rounded-xl border border-slate-300/60 dark:border-white/10 ml-auto"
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
              <span
                className={`px-1.5 py-0.2 rounded-full text-[10px] font-bold ${
                  pendingCount > 0
                    ? 'bg-amber-500 text-white dark:bg-orange-500 dark:text-zinc-950'
                    : 'bg-slate-300/80 dark:bg-zinc-700 text-slate-700 dark:text-zinc-300'
                }`}
              >
                {pendingCount}
              </span>
            </button>
          </nav>
        </div>

        {/* Bounded 3-Column Grid with Left-to-Right Boot Stagger (250ms -> 450ms -> 650ms) */}
        <div className="h-[calc(100dvh-8.5rem)] min-h-[540px] lg:h-[calc(100dvh-7.5rem)] lg:min-h-[600px] grid grid-cols-1 lg:grid-cols-[330px_1fr_360px] gap-3.5">
          <div
            className={`min-h-0 h-full ${columnRevealBase} delay-[250ms] ${columnRevealState} ${
              mobileView === 'sandbox' ? 'block' : 'hidden lg:block'
            }`}
          >
            <SandboxPanel
              data={sandbox}
              loading={loadingSandbox}
              traceSteps={latestTraceSteps}
              onReset={handleResetSandbox}
              onAddMemory={handleAddMemory}
              onDeleteMemory={handleDeleteMemory}
            />
          </div>

          <div
            className={`min-h-0 h-full ${columnRevealBase} delay-[450ms] ${columnRevealState} ${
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
              spendingThreshold={spendingThreshold}
            />
          </div>

          <div
            className={`min-h-0 h-full ${columnRevealBase} delay-[650ms] ${columnRevealState} ${
              mobileView === 'approvals' ? 'block' : 'hidden lg:block'
            }`}
          >
            <ApprovalQueuePanel
              approvals={sandbox?.approvals ?? []}
              onAction={handleApprovalAction}
            />
          </div>
        </div>
      </section>
    </div>
  );
}
