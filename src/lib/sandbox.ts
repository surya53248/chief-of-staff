import fs from 'fs/promises';
import os from 'os';
import path from 'path';

const REPO_DATA_DIR = path.join(process.cwd(), 'data');
const INITIAL_DIR = path.join(REPO_DATA_DIR, 'initial');
const USE_TMP_SANDBOX = Boolean(process.env.VERCEL);
const ACTIVE_DATA_DIR = USE_TMP_SANDBOX
  ? path.join(os.tmpdir(), 'chief-of-staff-data')
  : REPO_DATA_DIR;

const DATA_FILES = [
  'inbox.json',
  'finance.json',
  'calendar.json',
  'memory.json',
  'approvals.json',
  'sent_emails.json',
  'drafts.json',
];

async function ensureSeededFile(filename: string): Promise<string> {
  const targetPath = path.join(ACTIVE_DATA_DIR, filename);
  if (!USE_TMP_SANDBOX) return targetPath;

  await fs.mkdir(ACTIVE_DATA_DIR, { recursive: true });
  try {
    await fs.access(targetPath);
  } catch {
    const initialPath = path.join(INITIAL_DIR, filename);
    const content = await fs.readFile(initialPath, 'utf-8');
    await fs.writeFile(targetPath, content, 'utf-8');
  }
  return targetPath;
}

export async function readData<T = unknown>(filename: string): Promise<T> {
  const filePath = await ensureSeededFile(filename);
  const raw = await fs.readFile(filePath, 'utf-8');
  return JSON.parse(raw) as T;
}

export async function writeData<T = unknown>(filename: string, data: T): Promise<void> {
  const filePath = await ensureSeededFile(filename);
  await fs.writeFile(filePath, JSON.stringify(data, null, 2), 'utf-8');
}

export async function resetAllData(): Promise<void> {
  if (USE_TMP_SANDBOX) {
    await fs.mkdir(ACTIVE_DATA_DIR, { recursive: true });
  }
  for (const file of DATA_FILES) {
    const src = path.join(INITIAL_DIR, file);
    const dest = path.join(ACTIVE_DATA_DIR, file);
    const content = await fs.readFile(src, 'utf-8');
    await fs.writeFile(dest, content, 'utf-8');
  }
}
