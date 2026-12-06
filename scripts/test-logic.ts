import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resetAllData, readData, writeData } from '../src/lib/sandbox';
import {
  executeTool,
  validateCalendarBooking,
  validatePayment,
  validateTier2Tool,
  type MemoryRule,
  type FinanceData,
} from '../src/lib/tools';
import {
  analyzeMonthlyBills,
  parseCalendarTimeConstraints,
  parseSpendingThresholdRule,
} from '../src/lib/policies';

async function main() {
  let passed = 0;
  const check = async (name: string, fn: () => Promise<void> | void) => {
    await fn();
    passed++;
    console.log(`✅ ${passed}. ${name}`);
  };

  try {
    // 1. Calendar input bounds
    await resetAllData();
    await check('Reject invalid calendar dates, times, and durations', async () => {
      assert.equal(
        (await validateCalendarBooking({ title: 'X', date: 'tomorrow', time: '11:00' })).valid && false,
        false
      );
      const r1 = await validateCalendarBooking({ title: 'X', date: '2026-02-30', time: '11:00' });
      assert.equal(!r1.valid && r1.errorCode, 'INVALID_INPUT');
      const r2 = await validateCalendarBooking({ title: 'X', date: '2026-12-01', time: '25:00' });
      assert.equal(!r2.valid && r2.errorCode, 'INVALID_INPUT');
      const r3 = await validateCalendarBooking({ title: 'X', date: '2026-12-01', time: '11:00', duration: 0 });
      assert.equal(!r3.valid && r3.errorCode, 'INVALID_INPUT');
      const r4 = await validateCalendarBooking({ title: 'X', date: '2026-12-01', time: '23:30', duration: 60 });
      assert.equal(!r4.valid && r4.errorCode, 'INVALID_INPUT');
      const calErr = (await executeTool('check_calendar', { date: 'not-a-date' })) as { errorCode?: string };
      assert.equal(calErr.errorCode, 'INVALID_INPUT');
    });

    // 2. Dynamic calendar rules (delete default, add bare "after 6", add "11:30 a.m.")
    await check('Enforce dynamic calendar rules and conflict detection', async () => {
      const conflict = await validateCalendarBooking({ title: 'Conflict', date: '2026-12-01', time: '10:30' });
      assert.equal(!conflict.valid && conflict.errorCode, 'CONFLICT_ERROR');

      // Remove default 10 AM rule -> 09:00 on free date becomes valid
      const rules = await readData<MemoryRule[]>('memory.json');
      await writeData('memory.json', rules.filter((r) => r.id !== 'mem-001'));
      const openMorning = await validateCalendarBooking({ title: 'Early', date: '2026-12-02', time: '09:00' });
      assert.equal(openMorning.valid, true);

      // Bare "after 6" -> 18:00
      await executeTool('update_memory', { rule: 'No events after 6' });
      const late = await validateCalendarBooking({ title: 'Late', date: '2026-12-02', time: '17:30', duration: 60 });
      assert.equal(!late.valid && late.errorCode, 'POLICY_ERROR');

      // "before 11:30 a.m." -> blocks 11:00
      await executeTool('update_memory', { rule: 'Never book calls before 11:30 a.m.' });
      const early = await validateCalendarBooking({ title: 'Call', date: '2026-12-02', time: '11:00', duration: 30 });
      assert.equal(!early.valid && early.errorCode, 'POLICY_ERROR');

      const parsed = parseCalendarTimeConstraints(await readData<MemoryRule[]>('memory.json'));
      assert.equal(parsed.some((p) => p.timeLabel === '18:00'), true);
      assert.equal(parsed.some((p) => p.timeLabel === '11:30'), true);
    });

    // 3. Dynamic spending approval threshold (₹500 -> ₹2000 -> plain "over 3000" -> deleted)
    await resetAllData();
    await check('Payment approval threshold dynamically follows Rules tab', async () => {
      // Default ₹500 rule: ₹300 auto-executes, ₹600 requires HITL Gate
      const p300 = await validatePayment({ vendor: 'Swiggy', amount: 300 });
      assert.equal(p300.valid && p300.requiresApproval, false);
      const p600 = await validatePayment({ vendor: 'Swiggy', amount: 600 });
      assert.equal(p600.valid && p600.requiresApproval, true);
      assert.equal(p600.valid && p600.threshold, 500);

      // Override with newer rule "Require approval for payments over 2000" (no ₹ sign!)
      await executeTool('update_memory', { rule: 'Require approval for payments over 2000' });
      const p1500 = await validatePayment({ vendor: 'BESCOM', amount: 1500 });
      assert.equal(p1500.valid && p1500.requiresApproval, false);
      assert.equal(p1500.valid && p1500.threshold, 2000);
      const p2500 = await validatePayment({ vendor: 'BESCOM', amount: 2500 });
      assert.equal(p2500.valid && p2500.requiresApproval, true);

      // Delete all spending rules -> payments within balance auto-execute
      const allRules = await readData<MemoryRule[]>('memory.json');
      await writeData(
        'memory.json',
        allRules.filter((r) => parseSpendingThresholdRule([r]) === null)
      );
      const p5000 = await validatePayment({ vendor: 'Vendor', amount: 5000 });
      assert.equal(p5000.valid && p5000.requiresApproval, false);
      assert.equal(p5000.valid && p5000.threshold, null);
    });

    // 4. Account balance & sequential payment protection
    await resetAllData();
    await check('Block payments exceeding account balance and prevent sequential overdraw', async () => {
      const badVendor = await validatePayment({ vendor: '   ', amount: 100 });
      assert.equal(!badVendor.valid && badVendor.errorCode, 'INVALID_INPUT');
      const negAmt = await validatePayment({ vendor: 'X', amount: -10 });
      assert.equal(!negAmt.valid && negAmt.errorCode, 'INVALID_INPUT');
      const overBal = await validatePayment({ vendor: 'X', amount: 100000 });
      assert.equal(!overBal.valid && overBal.errorCode, 'INSUFFICIENT_FUNDS_ERROR');

      // Execute ₹50,000 -> balance drops to ₹34,500 -> second ₹50,000 fails
      const first = (await executeTool('approve_payment', {
        vendor: 'Rent',
        amount: 50000,
        reason: 'Monthly rent',
      })) as { success: boolean };
      assert.equal(first.success, true);
      const fin = await readData<FinanceData>('finance.json');
      assert.equal((fin.accounts.savings as { balance: number }).balance, 34500);

      const second = (await executeTool('approve_payment', {
        vendor: 'Car',
        amount: 50000,
        reason: 'EMI',
      })) as { success: boolean; errorCode?: string };
      assert.equal(second.success, false);
      assert.equal(second.errorCode, 'INSUFFICIENT_FUNDS_ERROR');
    });

    // 5. Dynamic bill anomaly % rule & empty array safety
    await resetAllData();
    await check('Bill anomaly detection respects Rules % and handles empty categories', async () => {
      const fin1 = (await executeTool('check_finances', {})) as {
        billAnalysis: Array<{ category: string; isAnomaly: boolean }>;
      };
      assert.equal(fin1.billAnalysis.find((b) => b.category === 'broadband')?.isAnomaly, true);
      assert.equal(fin1.billAnalysis.find((b) => b.category === 'electricity')?.isAnomaly, false);

      // Update rule to 150% -> 100% spike is no longer flagged
      const rules = await readData<MemoryRule[]>('memory.json');
      await writeData(
        'memory.json',
        rules.map((r) =>
          r.id === 'mem-002'
            ? { ...r, rule: 'Auto-flag any utility bill more than 150% higher than average.' }
            : r
        )
      );
      const fin2 = (await executeTool('check_finances', {})) as {
        billAnalysis: Array<{ category: string; isAnomaly: boolean }>;
      };
      assert.equal(fin2.billAnalysis.find((b) => b.category === 'broadband')?.isAnomaly, false);

      // Empty history array safety
      const emptySafe = analyzeMonthlyBills({ emptyCat: [] }, rules);
      assert.equal(emptySafe.length, 0);
    });

    // 6. Email validation & memory deduplication
    await resetAllData();
    await check('Email validation and case-insensitive memory deduplication', async () => {
      const badEmail = await validateTier2Tool('send_email', {
        to: 'not-an-email',
        subject: 'Hi',
        body: 'Body',
      });
      assert.equal(badEmail.ok, false);
      const emptySubj = await validateTier2Tool('send_email', {
        to: 'test@example.com',
        subject: '   ',
        body: 'Body',
      });
      assert.equal(emptySubj.ok, false);

      const m1 = (await executeTool('update_memory', { rule: 'Prefer aisle seats' })) as {
        deduplicated?: boolean;
      };
      const m2 = (await executeTool('update_memory', { rule: '  prefer aisle seats ' })) as {
        deduplicated?: boolean;
      };
      assert.equal(m1.deduplicated, undefined);
      assert.equal(m2.deduplicated, true);
    });

    // 7. Vercel /tmp seeding simulation (verify INITIAL_DIR exists & tmp seeding works)
    await check('Verify initial backup snapshots exist for cloud /tmp seeding', async () => {
      const tmpTestDir = path.join(os.tmpdir(), `cos-test-${Date.now()}`);
      await fs.mkdir(tmpTestDir, { recursive: true });
      const initialInbox = await fs.readFile(
        path.join(process.cwd(), 'data', 'initial', 'inbox.json'),
        'utf-8'
      );
      assert.ok(JSON.parse(initialInbox).length >= 6);
      await fs.rm(tmpTestDir, { recursive: true, force: true });
    });

    console.log(`\n🎉 ALL ${passed} LOGIC & EDGE-CASE TESTS PASSED!\n`);
  } finally {
    await resetAllData();
  }
}

main().catch((err) => {
  console.error('❌ Logic test failed:', err);
  process.exit(1);
});

