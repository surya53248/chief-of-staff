import { GoogleGenAI, type Content, type Part } from '@google/genai';
import {
  TOOL_DEFINITIONS,
  TIER1_TOOLS,
  TIER2_TOOLS,
  executeTool,
  validateTier2Tool,
  Approval,
} from '@/lib/tools';
import { readData, writeData } from '@/lib/sandbox';
import { v4 as uuidv4 } from 'uuid';

// ─── Types ───────────────────────────────────────────────────────────────────

export interface TraceStep {
  id: string;
  type:
    | 'thought'
    | 'tool_call'
    | 'tool_result'
    | 'error_recovery'
    | 'approval_queued'
    | 'final_response';
  tool?: string;
  args?: Record<string, unknown>;
  result?: unknown;
  thought?: string;
  timestamp: string;
}

export type OnStepCallback = (step: TraceStep) => void;

export interface ChatHistoryTurn {
  role: 'user' | 'assistant';
  content: string;
}

// ─── System Prompt ───────────────────────────────────────────────────────────

function buildSystemPrompt(): string {
  const realToday = new Date().toLocaleDateString('en-IN', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Kolkata',
  });

  return `You are "Chief of Staff", a versatile AI personal assistant for Arjun Mehta in India.

Sandbox Date Context:
- In the Personal Life Sandbox, "Today" is Monday, 30 November 2026 (2026-11-30) and "Tomorrow" is Tuesday, 1 December 2026 (2026-12-01). Always use 2026-11-30 for today and 2026-12-01 for tomorrow when checking or booking calendar events in the sandbox. (Wall-clock date: ${realToday}.)

How to Handle Different Requests:
1. Casual Greetings & General Conversation / General Knowledge:
   - If the user sends a casual greeting (e.g. "hi", "hello", "hey", "thanks"), small talk, or a general question/task unrelated to their personal sandbox data (e.g. general knowledge, writing, coding, advice, brainstorming), respond naturally, warmly, and concisely WITHOUT calling any sandbox tools and WITHOUT dumping an unsolicited briefing.
   - For simple greetings like "hi", reply briefly (1–2 sentences) and optionally ask if they'd like help with something or want a morning briefing.
2. Personal Staff & Sandbox Requests:
   - When the user asks about their inbox, emails, bills, finances, refunds, calendar, appointments, preferences/memory, or asks for a briefing / to handle errands:
     - Call read_memory() early in your workflow and strictly obey every active rule (e.g., never book before 10:00 AM, cite exact Order IDs in refund disputes, require approval over ₹500).
     - Inbox Triage: Read emails, identify urgent bills, overdue refunds, appointment confirmations, and casual/newsletter items.
     - Money & Bills: Analyze monthly bill history against 3-month averages, flag anomalies (>15% spike, duplicate charges), track overdue refunds, and check upcoming dues.
     - Calendar Management: Inspect schedules and free slots, detect conflicts, enforce user preferences, and reschedule/book events cleanly.
   - If the user asks you to remember a preference or rule, call update_memory() to save it.

Permission & Safety Model:
- Auto-Execute: read_inbox, check_finances, check_calendar, read_memory, update_memory, draft_email (plus approve_payment when within the active spending limit rule or when no spending limit rule is active).
- HITL Gate (Human-in-the-Loop Approval Queue): send_email, book_calendar_event, and approve_payment when the amount exceeds the user's active spending approval limit.
- When an action routes to the HITL Gate, it pauses in the Approval Queue until the user clicks Approve. Always pass a clear "reasoning" field explaining WHY the action is needed.
- If a tool returns POLICY_ERROR, CONFLICT_ERROR, or INSUFFICIENT_FUNDS_ERROR, explain the recovery clearly and immediately propose/retry with a valid alternative or report the limit.
- When chasing refunds or disputing duplicate bills, keep the tone firm, polite, and always cite exact Order IDs (e.g. #ORD-8821) and figures in INR (₹).

Response Format (Very Important):
- Keep every final briefing **short, punchy, and scannable** — maximum **3 to 5 concise bullets (~80–120 words total)**.
- Lead with what was found and what action was taken or queued. Never paste full email text or long tables into the chat reply (users can inspect full emails and reasoning directly in the Approval Queue or Drafts).
- Always finish with a single short closing line telling the user what (if anything) awaits their approval.`;
}

const FALLBACK_MODELS = [
  'gemini-3.5-flash-lite',
  'gemini-3.1-flash-lite',
  'gemini-4-hydrogen',
  'gemini-3.8-flash',
  'gemini-3.7-flash',
  'gemini-3.6-flash',
  'gemini-3.5-flash',
];

let cachedWorkingModel: string | null = null;

function isRetryableModelError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('503') ||
    msg.includes('504') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('DEADLINE_EXCEEDED') ||
    msg.includes('429') ||
    msg.includes('RESOURCE_EXHAUSTED') ||
    msg.includes('404') ||
    msg.includes('NOT_FOUND') ||
    msg.includes('timeout') ||
    msg.includes('aborted')
  );
}

async function generateWithFallback(
  ai: GoogleGenAI,
  contents: Content[],
  systemInstruction: string
) {
  const preferred = process.env.GEMINI_MODEL || cachedWorkingModel;
  const candidates = preferred
    ? [preferred, ...FALLBACK_MODELS.filter((m) => m !== preferred)]
    : FALLBACK_MODELS;

  let lastError: unknown;
  for (const model of candidates) {
    try {
      const res = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
          tools: [{ functionDeclarations: TOOL_DEFINITIONS }],
        },
      });
      cachedWorkingModel = model;
      return res;
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw err;
      }
    }
  }
  throw lastError;
}

// ─── Agent Loop ──────────────────────────────────────────────────────────────

export async function runAgent(
  userMessage: string,
  onStep?: OnStepCallback,
  history: ChatHistoryTurn[] = []
): Promise<{ response: string; trace: TraceStep[]; approvals: Approval[] }> {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_gemini_api_key_here') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Add your key in .env.local and restart the server.'
    );
  }

  const ai = new GoogleGenAI({ apiKey, httpOptions: { timeout: 25000 } });
  const trace: TraceStep[] = [];
  const newApprovals: Approval[] = [];

  const emitStep = (step: Omit<TraceStep, 'id' | 'timestamp'>) => {
    const fullStep: TraceStep = {
      ...step,
      id: `step-${uuidv4().slice(0, 8)}`,
      timestamp: new Date().toISOString(),
    };
    trace.push(fullStep);
    onStep?.(fullStep);
  };

  emitStep({
    type: 'thought',
    thought: `Understanding request: "${userMessage}"`,
  });

  const priorContents: Content[] = history
    .filter((h) => h.content.trim().length > 0)
    .slice(-12)
    .map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content }],
    }));

  const contents: Content[] = [
    ...priorContents,
    {
      role: 'user',
      parts: [{ text: userMessage }],
    },
  ];

  const systemInstruction = buildSystemPrompt();
  const MAX_ITERATIONS = 15;
  let iterations = 0;

  while (iterations < MAX_ITERATIONS) {
    iterations++;

    const response = await generateWithFallback(
      ai,
      contents,
      systemInstruction
    );

    const modelParts = response.candidates?.[0]?.content?.parts ?? [];

    // Emit any intermediate reasoning text if present alongside tool calls
    const functionCalls = response.functionCalls;
    const textSnippets = modelParts
      .filter((p) => typeof p.text === 'string' && p.text.trim().length > 0)
      .map((p) => p.text!.trim());

    if (functionCalls && functionCalls.length > 0 && textSnippets.length > 0) {
      emitStep({
        type: 'thought',
        thought: textSnippets.join('\n'),
      });
    }

    // If no function calls, we have the final response
    if (!functionCalls || functionCalls.length === 0) {
      const finalText =
        response.text?.trim() || 'I have completed the requested actions.';
      emitStep({
        type: 'final_response',
        thought: finalText,
      });
      return { response: finalText, trace, approvals: newApprovals };
    }

    // Append model turn to history
    contents.push({
      role: 'model',
      parts: modelParts as Part[],
    });

    const functionResponseParts: Part[] = [];

    for (const fc of functionCalls) {
      const toolName = fc.name ?? 'unknown_tool';
      const rawArgs = (fc.args ?? {}) as Record<string, unknown>;
      const reasoningArg =
        typeof rawArgs.reasoning === 'string' ? rawArgs.reasoning : undefined;
      const cleanArgs = { ...rawArgs };
      delete cleanArgs.reasoning;

      emitStep({
        type: 'tool_call',
        tool: toolName,
        args: cleanArgs,
      });

      if (TIER1_TOOLS.has(toolName)) {
        try {
          const result = await executeTool(toolName, cleanArgs);
          emitStep({
            type: 'tool_result',
            tool: toolName,
            result,
          });
          functionResponseParts.push({
            functionResponse: {
              name: toolName,
              response: { result },
            },
          });
        } catch (err) {
          const errorMsg =
            err instanceof Error ? err.message : 'Unknown tool error';
          emitStep({
            type: 'error_recovery',
            tool: toolName,
            result: { error: errorMsg },
          });
          functionResponseParts.push({
            functionResponse: {
              name: toolName,
              response: { error: errorMsg },
            },
          });
        }
      } else if (TIER2_TOOLS.has(toolName)) {
        // Pre-flight validation (catches CONFLICT_ERROR / POLICY_ERROR / INSUFFICIENT_FUNDS_ERROR + dynamic payment gating)
        const validation = await validateTier2Tool(toolName, cleanArgs);
        if (!validation.ok) {
          emitStep({
            type: 'error_recovery',
            tool: toolName,
            args: cleanArgs,
            result: {
              errorCode: validation.errorCode,
              error: validation.error,
              details: validation.details,
            },
            thought: `Caught ${validation.errorCode} on ${toolName}. Recovering with valid alternatives.`,
          });
          functionResponseParts.push({
            functionResponse: {
              name: toolName,
              response: {
                errorCode: validation.errorCode,
                error: validation.error,
                details: validation.details,
              },
            },
          });
          continue;
        }

        // Dynamic Auto-Execute when active policy permits (e.g., payment within user's configured limit)
        if (validation.requiresApproval === false) {
          const result = await executeTool(toolName, cleanArgs);
          emitStep({
            type: 'tool_result',
            tool: toolName,
            result: {
              ...(typeof result === 'object' && result !== null ? result : { value: result }),
              autoExecuted: true,
              note: 'Auto-executed within active spending policy and account balance.',
            },
          });
          functionResponseParts.push({
            functionResponse: {
              name: toolName,
              response: { result },
            },
          });
          continue;
        }

        const approval: Approval = {
          id: `appr-${uuidv4().slice(0, 8)}`,
          tool: toolName,
          args: cleanArgs,
          reasoning:
            reasoningArg ||
            `Agent requested ${toolName}. Waiting for explicit human approval before execution.`,
          ...(validation.policyNote ? { policyNote: validation.policyNote } : {}),
          status: 'PENDING',
          timestamp: new Date().toISOString(),
        };

        const existingApprovals = await readData<Approval[]>('approvals.json');
        existingApprovals.push(approval);
        await writeData('approvals.json', existingApprovals);
        newApprovals.push(approval);

        emitStep({
          type: 'approval_queued',
          tool: toolName,
          args: cleanArgs,
          result: {
            approvalId: approval.id,
            status: 'PENDING',
            policyNote: validation.policyNote,
            message: `Action queued for user approval (ID: ${approval.id}).`,
          },
        });

        functionResponseParts.push({
          functionResponse: {
            name: toolName,
            response: {
              result: {
                status: 'PENDING_APPROVAL',
                approvalId: approval.id,
                message: `Action queued for user approval (ID: ${approval.id}). Do not execute directly; inform the user it is awaiting approval in the Approval Queue.`,
              },
            },
          },
        });
      } else {
        functionResponseParts.push({
          functionResponse: {
            name: toolName,
            response: { error: `Unknown tool: ${toolName}` },
          },
        });
      }
    }

    contents.push({
      role: 'user',
      parts: functionResponseParts,
    });
  }

  const fallback =
    'Reached maximum reasoning steps. Please review the trace and Approval Queue for queued actions.';
  emitStep({
    type: 'final_response',
    thought: fallback,
  });
  return { response: fallback, trace, approvals: newApprovals };
}
