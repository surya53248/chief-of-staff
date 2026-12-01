import { NextRequest, NextResponse } from 'next/server';
import { readData, resetAllData } from '@/lib/sandbox';

export async function GET() {
  try {
    const [inbox, finance, calendar, memory, approvals, drafts, sent_emails] =
      await Promise.all([
        readData('inbox.json'),
        readData('finance.json'),
        readData('calendar.json'),
        readData('memory.json'),
        readData('approvals.json'),
        readData('drafts.json'),
        readData('sent_emails.json'),
      ]);

    return NextResponse.json({
      inbox,
      finance,
      calendar,
      memory,
      approvals,
      drafts,
      sent_emails,
    });
  } catch (err) {
    console.error('Sandbox GET error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to read sandbox data.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { action } = body as { action: string };

    if (action === 'reset') {
      await resetAllData();
      return NextResponse.json({
        success: true,
        message: 'All sandbox data has been reset to initial state.',
      });
    }

    return NextResponse.json(
      { error: `Unknown action: "${action}". Supported actions: "reset".` },
      { status: 400 }
    );
  } catch (err) {
    console.error('Sandbox POST error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to process sandbox action.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
