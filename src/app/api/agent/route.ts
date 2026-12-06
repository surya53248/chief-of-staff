import { NextRequest, NextResponse } from 'next/server';
import { runAgent, type ChatHistoryTurn } from '@/lib/agent';

export const maxDuration = 60;

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { message, stream, history } = body as {
      message: string;
      stream?: boolean;
      history?: ChatHistoryTurn[];
    };

    const safeHistory = Array.isArray(history) ? history : [];

    if (!message || typeof message !== 'string' || !message.trim()) {
      return NextResponse.json(
        { error: 'Missing or invalid "message" field.' },
        { status: 400 }
      );
    }

    if (
      !process.env.GEMINI_API_KEY ||
      process.env.GEMINI_API_KEY === 'your_gemini_api_key_here'
    ) {
      return NextResponse.json(
        {
          error:
            'GEMINI_API_KEY is missing or still set to placeholder in .env.local.',
        },
        { status: 500 }
      );
    }

    if (stream) {
      const encoder = new TextEncoder();
      const readable = new ReadableStream({
        async start(controller) {
          const sendEvent = (payload: Record<string, unknown>) => {
            controller.enqueue(encoder.encode(JSON.stringify(payload) + '\n'));
          };

          try {
            const result = await runAgent(
              message,
              (step) => {
                sendEvent({ event: 'step', step });
              },
              safeHistory
            );
            sendEvent({
              event: 'done',
              response: result.response,
              trace: result.trace,
              approvals: result.approvals,
            });
          } catch (err) {
            const errorMessage =
              err instanceof Error
                ? err.message
                : 'An unexpected agent error occurred.';
            sendEvent({ event: 'error', error: errorMessage });
          } finally {
            controller.close();
          }
        },
      });

      return new Response(readable, {
        headers: {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-cache, no-transform',
        },
      });
    }

    const result = await runAgent(message, undefined, safeHistory);
    return NextResponse.json({
      response: result.response,
      trace: result.trace,
      approvals: result.approvals,
    });
  } catch (err) {
    console.error('Agent API error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'An unexpected error occurred.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
