import fs from 'fs/promises';
import path from 'path';

const DATA_DIR = path.join(process.cwd(), 'data');
const INITIAL_DIR = path.join(DATA_DIR, 'initial');

const DATA_FILES = [
  'inbox.json',
  'finance.json',
  'calendar.json',
  'memory.json',
  'approvals.json',
  'sent_emails.json',
  'drafts.json',
];

export async function readData<T = unknown>(filename: string): Promise<T> {
  const filePath = path.join(DATA_DIR, filename);
  const raw = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

export async function writeData<T = unknown>(filename: string, data: T): Promise<void> {
  const filePath = path.join(DATA_DIR, filename);
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export async function resetAllData(): Promise<void> {
  for (const file of DATA_FILES) {
    const src = path.join(INITIAL_DIR, file);
    const dest = path.join(DATA_DIR, file);
    const content = await fs.readFile(src, 'utf-8');
    await fs.writeFile(dest, content, 'utf-8');
  }
}
