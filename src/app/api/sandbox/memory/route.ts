import { NextRequest, NextResponse } from 'next/server';
import { readData, writeData } from '@/lib/sandbox';
import { v4 as uuidv4 } from 'uuid';

interface MemoryRule {
  id: string;
  rule: string;
  createdAt: string;
  active: boolean;
}

export async function GET() {
  try {
    const rules = await readData<MemoryRule[]>('memory.json');
    return NextResponse.json({ rules });
  } catch (err) {
    console.error('Memory GET error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to read memory rules.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { rule } = body as { rule: string };

    if (!rule || typeof rule !== 'string') {
      return NextResponse.json(
        { error: 'Missing or invalid "rule" field.' },
        { status: 400 }
      );
    }

    const rules = await readData<MemoryRule[]>('memory.json');
    const newRule: MemoryRule = {
      id: `mem-${uuidv4().slice(0, 8)}`,
      rule,
      createdAt: new Date().toISOString(),
      active: true,
    };
    rules.push(newRule);
    await writeData('memory.json', rules);

    return NextResponse.json({ success: true, rule: newRule, rules });
  } catch (err) {
    console.error('Memory POST error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to add memory rule.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}

export async function DELETE(request: NextRequest) {
  try {
    const body = await request.json();
    const { id } = body as { id: string };

    if (!id || typeof id !== 'string') {
      return NextResponse.json(
        { error: 'Missing or invalid "id" field.' },
        { status: 400 }
      );
    }

    const rules = await readData<MemoryRule[]>('memory.json');
    const index = rules.findIndex((r) => r.id === id);

    if (index === -1) {
      return NextResponse.json(
        { error: `Memory rule with id "${id}" not found.` },
        { status: 404 }
      );
    }

    const removed = rules.splice(index, 1)[0];
    await writeData('memory.json', rules);

    return NextResponse.json({ success: true, removed, rules });
  } catch (err) {
    console.error('Memory DELETE error:', err);
    const errorMessage =
      err instanceof Error ? err.message : 'Failed to delete memory rule.';
    return NextResponse.json({ error: errorMessage }, { status: 500 });
  }
}
