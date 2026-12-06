'use client';

import React, { useEffect, useState } from 'react';

interface LandingHeroProps {
  onEnterWorkspace: () => void;
  spendingThreshold?: number | null;
}

const LIVE_SCENARIOS = [
  {
    icon: '💸',
    badge: 'BILL ANOMALY',
    badgeStyle:
      'bg-red-500/10 text-red-700 dark:text-red-300 border-red-500/30',
    hoverStyle:
      'hover:border-red-500/70 dark:hover:border-red-400/75 hover:shadow-[0_10px_30px_-8px_rgba(239,68,68,0.28)]',
    title: '₹2,400 Duplicate Broadband Charge',
    detail:
      'Compares November’s ₹2,400 bill against your ₹1,200 3-month average (+100% spike), flags the duplicate, and queues a dispute.',
  },
  {
    icon: '📦',
    badge: 'REFUND CHASE',
    badgeStyle:
      'bg-purple-500/10 text-purple-700 dark:text-purple-300 border-purple-500/30',
    hoverStyle:
      'hover:border-purple-500/70 dark:hover:border-purple-400/75 hover:shadow-[0_10px_30px_-8px_rgba(168,85,247,0.28)]',
    title: 'Flipkart #ORD-8821 Overdue (₹1,850)',
    detail:
      'Spots a 7-day overdue return refund and drafts a firm, polite follow-up that cites the exact Order ID per your rules.',
  },
  {
    icon: '📅',
    badge: 'ERROR RECOVERY',
    badgeStyle:
      'bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/30',
    hoverStyle:
      'hover:border-amber-500/70 dark:hover:border-amber-400/75 hover:shadow-[0_10px_30px_-8px_rgba(245,158,11,0.28)]',
    title: '9:00 AM Dentist Conflict → 11:00 AM',
    detail:
      'Catches the clash with Sprint Planning and your “no bookings before 10 AM” rule, then automatically proposes the next free slot.',
  },
];

const buildSafetySteps = (spendingThreshold: number | null) => [
  {
    step: '01',
    title: 'Read & Audit (Auto-Execute)',
    desc: 'Auto-reads inbox, bills, calendar & memory rules with zero side effects.',
  },
  {
    step: '02',
    title: 'Enforce Policies',
    desc: 'Blocks invalid slots, over-balance payments & rule violations before queuing.',
  },
  {
    step: '03',
    title: 'Approve to Execute (HITL Gate)',
    desc:
      spendingThreshold !== null
        ? `Holds outgoing emails, calendar bookings, and payments above ₹${spendingThreshold.toLocaleString('en-IN')} for your explicit sign-off.`
        : 'Holds outgoing emails and calendar bookings for your sign-off while payments follow your active Rules limit.',
  },
];

export default function LandingHero({
  onEnterWorkspace,
  spendingThreshold = 500,
}: LandingHeroProps) {
  const safetySteps = buildSafetySteps(spendingThreshold);
  const [heroVisible, setHeroVisible] = useState(false);

  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      setHeroVisible(true);
    });
    return () => cancelAnimationFrame(raf);
  }, []);

  const revealClass = heroVisible
    ? 'opacity-100 translate-y-0'
    : 'opacity-0 translate-y-4';

  return (
    <section
      id="hero"
      className="min-h-[calc(100dvh-4rem)] flex flex-col justify-center items-center px-4 sm:px-6 lg:px-8 py-10 sm:py-14 relative"
    >
      {/* Subtle decorative radial glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute top-10 left-1/2 -translate-x-1/2 w-[620px] max-w-[92vw] h-[260px] rounded-full bg-gradient-to-r from-blue-500/15 via-indigo-500/15 to-cyan-500/15 dark:from-blue-500/20 dark:via-indigo-500/20 dark:to-cyan-500/15 blur-3xl -z-10"
      />

      <div className="w-full max-w-6xl mx-auto flex flex-col items-center">
        {/* 1. Top Context Pill — 100ms */}
        <div
          className={`inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-blue-500/10 dark:bg-blue-500/15 border border-blue-500/30 text-xs font-medium text-blue-700 dark:text-blue-300 mb-5 transition-all duration-700 ease-out delay-[100ms] motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${revealClass}`}
        >
          <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          <span>Local-First Sandbox • Powered by Gemini</span>
        </div>

        {/* 2. Headline & Subtitle — 250ms */}
        <div
          className={`flex flex-col items-center text-center transition-all duration-700 ease-out delay-[250ms] motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${revealClass}`}
        >
          <h1 className="text-3xl sm:text-5xl lg:text-[3.4rem] font-extrabold tracking-tight text-slate-900 dark:text-white leading-[1.1] max-w-4xl">
            Stop Juggling Your Inbox, Bills &amp; Calendar.{' '}
            <span className="bg-gradient-to-r from-blue-600 via-indigo-500 to-cyan-500 dark:from-blue-400 dark:via-indigo-400 dark:to-cyan-400 bg-clip-text text-transparent">
              Delegate It Safely.
            </span>
          </h1>

          <p className="mt-4 text-sm sm:text-base text-slate-600 dark:text-zinc-400 max-w-2xl leading-relaxed">
            Built for everyday life: Chief of Staff reads your emails, catches
            overcharges and overdue refunds, reschedules conflicting
            appointments around your rules, and waits for your approval before
            sending or spending.
          </p>
        </div>

        {/* 3. Centered Primary CTA — 400ms */}
        <div
          className={`mt-7 flex items-center justify-center transition-all duration-700 ease-out delay-[400ms] motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${revealClass}`}
        >
          <button
            type="button"
            onClick={onEnterWorkspace}
            className="px-6 py-3.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-sm sm:text-base font-semibold text-white shadow-lg shadow-blue-600/25 hover:shadow-blue-500/40 transition-all cursor-pointer flex items-center gap-2.5"
          >
            <span>Talk to Your Chief of Staff</span>
            <span aria-hidden="true" className="text-lg leading-none">
              ↓
            </span>
          </button>
        </div>

        {/* 4. Real Demo Scenarios Grid — 550ms, 700ms, 850ms */}
        <div className="mt-10 sm:mt-12 w-full">
          <div className="flex items-center justify-between px-1 mb-3">
            <span className="text-[11px] font-mono uppercase tracking-wider text-slate-500 dark:text-zinc-400">
              Pre-Loaded Demo Scenarios Inside Sandbox
            </span>
            <span className="text-[11px] text-slate-500 dark:text-zinc-500 hidden sm:inline">
              Arjun Mehta • 30 Nov 2026 • INR (₹)
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 w-full text-left">
            {LIVE_SCENARIOS.map((item, idx) => {
              const delay =
                idx === 0
                  ? 'delay-[550ms]'
                  : idx === 1
                    ? 'delay-[700ms]'
                    : 'delay-[850ms]';
              return (
                <div
                  key={item.title}
                  className={`transition-all duration-700 ease-out ${delay} motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${revealClass}`}
                >
                  <div
                    className={`glass-panel rounded-2xl p-4 sm:p-5 h-full card-hover ${item.hoverStyle} flex flex-col gap-2.5`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-white/5 border border-slate-200 dark:border-white/10 flex items-center justify-center text-base">
                        {item.icon}
                      </span>
                      <span
                        className={`text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${item.badgeStyle}`}
                      >
                        {item.badge}
                      </span>
                    </div>
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
                      {item.title}
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-zinc-400 leading-relaxed">
                      {item.detail}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* 5. Compact 3-Step Safety Pipeline Strip — 950ms */}
        <div
          className={`mt-5 w-full glass-panel rounded-2xl p-3.5 sm:p-4 grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4 text-left transition-all duration-700 ease-out delay-[950ms] motion-reduce:transition-none motion-reduce:opacity-100 motion-reduce:translate-y-0 ${revealClass}`}
        >
          {safetySteps.map((s) => (
            <div key={s.step} className="flex items-start gap-2.5">
              <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-md bg-blue-500/15 text-blue-700 dark:text-blue-300 border border-blue-500/25 shrink-0 mt-0.5">
                {s.step}
              </span>
              <div>
                <p className="text-xs font-semibold text-slate-900 dark:text-white">
                  {s.title}
                </p>
                <p className="text-[11px] text-slate-600 dark:text-zinc-400 leading-snug mt-0.5">
                  {s.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
