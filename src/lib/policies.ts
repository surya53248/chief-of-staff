export interface MemoryRuleLike {
  id: string;
  rule: string;
  active: boolean;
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
  meridiem?: string
): number | null {
  if (minuteRaw < 0 || minuteRaw > 59) return null;
  let hour = hourRaw;
  const m = meridiem?.toLowerCase();
  if (m === 'am') {
    if (hour < 1 || hour > 12) return null;
    if (hour === 12) hour = 0;
  } else if (m === 'pm') {
    if (hour < 1 || hour > 12) return null;
    if (hour !== 12) hour += 12;
  } else if (hour < 0 || hour > 23) {
    return null;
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
  const pattern = /\b(before|after)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)?\b/gi;

  for (const rule of getActiveCalendarRules(rules)) {
    const lower = rule.rule.toLowerCase();
    // Only enforce restrictions framed negatively (no / never / don't / avoid / not)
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
      const limitMinutes = to24HourMinutes(hour, minute, meridiem);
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

