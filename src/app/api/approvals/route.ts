import { NextRequest, NextResponse } from 'next/server';
import { readData, writeData } from '@/lib/sandbox';
import { executeTool, Approval } from '@/lib/tools';

export async function GET() {
  try {
    const approvals = await readData<Approval[]>('approvals.json');
    return NextResponse.json({ approvals });
  } catch (err) {
    console.error('Approvals GET error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to read approvals.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { id, action, note } = body as {
      id: string;
      action: 'approve' | 'reject';
      note?: string;
    };

    if (!id || !action) {
      return NextResponse.json(
        { error: 'Missing required fields: "id" and "action".' },
        { status: 400 }
      );
    }

    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json(
        { error: 'Action must be "approve" or "reject".' },
        { status: 400 }
      );
    }

    const approvals = await readData<Approval[]>('approvals.json');
    const index = approvals.findIndex((a) => a.id === id);

    if (index === -1) {
      return NextResponse.json(
        { error: `Approval with id "${id}" not found.` },
        { status: 404 }
      );
    }

    const approval = approvals[index];

    if (approval.status !== 'PENDING') {
      return NextResponse.json(
        {
          error: `Approval "${id}" has already been ${approval.status.toLowerCase()}.`,
        },
        { status: 400 }
      );
    }

    if (action === 'approve') {
      try {
        const result = (await executeTool(approval.tool, approval.args)) as {
          success?: boolean;
          error?: string;
          errorCode?: string;
        };
        if (result && result.success === false) {
          return NextResponse.json(
            {
              error: result.error || 'Tool rejected execution due to policy/conflict.',
              errorCode: result.errorCode,
            },
            { status: 409 }
          );
        }
        approval.status = 'APPROVED';
        approval.note = note || undefined;
        approval.result = result;
      } catch (err) {
        const errorMsg =
          err instanceof Error ? err.message : 'Tool execution failed.';
        return NextResponse.json(
          { error: `Failed to execute tool: ${errorMsg}` },
          { status: 500 }
        );
      }
    } else {
      approval.status = 'REJECTED';
      approval.note = note || undefined;
    }

    approvals[index] = approval;
    await writeData('approvals.json', approvals);

    return NextResponse.json({ success: true, approval, approvals });
  } catch (err) {
    console.error('Approvals POST error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to process approval.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
