export interface MemoryRuleLike {
  id: string;
  rule: string;
  active: boolean;
}

export interface BillHistoryLike {
  month: string;
  vendor: string;
  amount: number;
}

export interface BillAnalysisItem {
  category: string;
  vendor: string;
  previousThreeMonthAvg: number;
  latestMonth: string;
  latestAmount: number;
  percentChange: number;
  thresholdPercent: number | null;
  isAnomaly: boolean;
}

export interface ParsedCalendarConstraint {
  rule: MemoryRuleLike;
  direction: 'before' | 'after';
  limitMinutes: number;
  timeLabel: string;
}

const CALENDAR_KEYWORDS = [
  'meeting',
  'appointment',
  'book',
  'schedule',
  'calendar',
  'slot',
  'event',
  'call',
];

export function isCalendarRule(ruleText: string): boolean {
  const lower = ruleText.toLowerCase();
  return CALENDAR_KEYWORDS.some((kw) => lower.includes(kw));
}

export function getActiveCalendarRules<T extends MemoryRuleLike>(rules: T[]): T[] {
  return rules.filter((r) => r.active && isCalendarRule(r.rule));
}

function to24HourMinutes(
  hourRaw: number,
  minuteRaw: number,
  meridiemRaw?: string,
  direction?: 'before' | 'after'
): number | null {
  if (minuteRaw < 0 || minuteRaw > 59) return null;
  let hour = hourRaw;
  const m = meridiemRaw?.toLowerCase().replace(/\./g, '');
  if (m === 'am') {
    if (hour < 1 || hour > 12) return null;
    if (hour === 12) hour = 0;
  } else if (m === 'pm') {
    if (hour < 1 || hour > 12) return null;
    if (hour !== 12) hour += 12;
  } else {
    if (hour < 0 || hour > 23) return null;
    // Bare "after 6" / "after 5" in work schedules refers to evening (18:00 / 17:00)
    if (direction === 'after' && hour >= 1 && hour <= 7) {
      hour += 12;
    }
  }
  return hour * 60 + minuteRaw;
}

function formatMinutes(total: number): string {
  const h = Math.floor(total / 60);
  const m = total % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

export function parseCalendarTimeConstraints(
  rules: MemoryRuleLike[]
): ParsedCalendarConstraint[] {
  const constraints: ParsedCalendarConstraint[] = [];
  const pattern =
    /\b(before|after)\s+(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\b/gi;

  for (const rule of getActiveCalendarRules(rules)) {
    const lower = rule.rule.toLowerCase();
    const isRestriction =
      /\b(no|never|don't|do not|avoid|not|cannot|can't|restrict)\b/.test(lower);
    if (!isRestriction) continue;

    pattern.lastIndex = 0;
    let match: RegExpExecArray | null;
    while ((match = pattern.exec(rule.rule)) !== null) {
      const direction = match[1].toLowerCase() as 'before' | 'after';
      const hour = Number(match[2]);
      const minute = match[3] ? Number(match[3]) : 0;
      const meridiem = match[4];
      const limitMinutes = to24HourMinutes(hour, minute, meridiem, direction);
      if (limitMinutes !== null) {
        constraints.push({
          rule,
          direction,
          limitMinutes,
          timeLabel: formatMinutes(limitMinutes),
        });
      }
    }
  }

  return constraints;
}

export function parseSpendingThresholdRule(
  rules: MemoryRuleLike[]
): { rule: MemoryRuleLike; threshold: number } | null {
  // Check newest active rules first so user-added overrides take precedence
  for (const rule of [...rules].reverse()) {
    if (!rule.active) continue;
    const lower = rule.rule.toLowerCase();
    const mentionsSpend =
      lower.includes('spend') ||
      lower.includes('approval') ||
      lower.includes('amount') ||
      lower.includes('payment') ||
      lower.includes('pay ') ||
      lower.includes('commit');
    if (!mentionsSpend) continue;

    // Exclude bill-spike rules that mention % rather than payment approval
    if (lower.includes('%') && lower.includes('bill')) continue;

    const currencyMatch = rule.rule.match(
      /(?:₹|rs\.?|inr)\s*([\d,]+(?:\.\d+)?)/i
    );
    if (currencyMatch) {
      const val = Number(currencyMatch[1].replace(/,/g, ''));
      if (Number.isFinite(val) && val >= 0) {
        return { rule, threshold: val };
      }
    }

    const plainNumMatch = rule.rule.match(
      /\b(?:over|above|under|below|exceeding|more than|less than|up to)\s+([\d,]+(?:\.\d+)?)\b|\b([\d,]+(?:\.\d+)?)\s*(?:rupees|inr)\b/i
    );
    const numStr = plainNumMatch?.[1] ?? plainNumMatch?.[2];
    if (numStr) {
      const val = Number(numStr.replace(/,/g, ''));
      if (Number.isFinite(val) && val >= 0) {
        return { rule, threshold: val };
      }
    }

    if (/\ball\s+(?:payments|spending|amounts)\b/i.test(lower)) {
      return { rule, threshold: 0 };
    }
  }
  return null;
}

export function parseBillAnomalyThreshold(
  rules: MemoryRuleLike[]
): { rule: MemoryRuleLike; percent: number } | null {
  for (const rule of rules) {
    if (!rule.active) continue;
    const lower = rule.rule.toLowerCase();
    const mentionsBills =
      lower.includes('bill') ||
      lower.includes('utility') ||
      lower.includes('charge') ||
      lower.includes('average');
    if (!mentionsBills) continue;

    const match = rule.rule.match(/(\d+(?:\.\d+)?)\s*%/);
    if (match) {
      const pct = Number(match[1]);
      if (Number.isFinite(pct) && pct > 0) {
        return { rule, percent: pct };
      }
    }
  }
  return null;
}

export function analyzeMonthlyBills(
  monthlyBillHistory: Record<string, BillHistoryLike[]>,
  rules: MemoryRuleLike[]
): BillAnalysisItem[] {
  const thresholdInfo = parseBillAnomalyThreshold(rules);
  const thresholdPercent = thresholdInfo ? thresholdInfo.percent : null;

  return Object.entries(monthlyBillHistory)
    .filter(([, entries]) => Array.isArray(entries) && entries.length > 0)
    .map(([category, entries]) => {
      const sorted = [...entries].sort((a, b) => a.month.localeCompare(b.month));
      const latest = sorted[sorted.length - 1];
      const priorThree = sorted.slice(
        Math.max(0, sorted.length - 4),
        sorted.length - 1
      );
      const avg =
        priorThree.length > 0
          ? priorThree.reduce((sum, e) => sum + e.amount, 0) / priorThree.length
          : latest.amount;
      const percentChange =
        avg > 0 ? Math.round(((latest.amount - avg) / avg) * 100) : 0;

      return {
        category,
        vendor: latest.vendor ?? category,
        previousThreeMonthAvg: Math.round(avg),
        latestMonth: latest.month ?? '',
        latestAmount: latest.amount ?? 0,
        percentChange,
        thresholdPercent,
        isAnomaly:
          thresholdPercent !== null && percentChange > thresholdPercent,
      };
    });
}
