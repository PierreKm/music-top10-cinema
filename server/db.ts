import fs from 'node:fs';
import path from 'node:path';
import type { Top10Report } from '../src/types/music.js';

interface SqliteStatement {
  run: (...params: unknown[]) => unknown;
  get: (...params: unknown[]) => { payload?: string } | undefined;
}

interface SqliteDb {
  exec: (sql: string) => void;
  prepare: (sql: string) => SqliteStatement;
}

let dbInstance: SqliteDb | null = null;
let jsonFallbackPath: string | null = null;
let initPromise: Promise<void> | null = null;

function resolveDataDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'data'),
    '/tmp/music-top10-data',
  ];
  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const testFile = path.join(dir, '.write-check');
      fs.writeFileSync(testFile, 'ok');
      fs.unlinkSync(testFile);
      return dir;
    } catch {
      continue;
    }
  }
  return '/tmp';
}

async function ensureInitialized(): Promise<void> {
  if (dbInstance || jsonFallbackPath) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const dataDir = resolveDataDir();
    try {
      const sqliteModule = await import('node:sqlite');
      const DatabaseSync = (sqliteModule as unknown as {
        DatabaseSync: new (filePath: string) => SqliteDb;
      }).DatabaseSync;
      const dbPath = path.join(dataDir, 'reports.db');
      const db = new DatabaseSync(dbPath);
      db.exec(`
        CREATE TABLE IF NOT EXISTS reports (
          id TEXT PRIMARY KEY,
          payload TEXT NOT NULL,
          created_at TEXT NOT NULL
        );
      `);
      dbInstance = db;
    } catch (err) {
      console.warn('[db] node:sqlite unavailable, falling back to JSON store:', err);
      jsonFallbackPath = path.join(dataDir, 'reports.json');
      if (!fs.existsSync(jsonFallbackPath)) {
        fs.writeFileSync(jsonFallbackPath, '{}', 'utf-8');
      }
    }
  })();

  return initPromise;
}

function readJsonStore(): Record<string, Top10Report> {
  if (!jsonFallbackPath) return {};
  try {
    const raw = fs.readFileSync(jsonFallbackPath, 'utf-8');
    return JSON.parse(raw) as Record<string, Top10Report>;
  } catch {
    return {};
  }
}

function writeJsonStore(store: Record<string, Top10Report>): void {
  if (!jsonFallbackPath) return;
  const tmp = `${jsonFallbackPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(store), 'utf-8');
  fs.renameSync(tmp, jsonFallbackPath);
}

export async function saveReport(report: Top10Report): Promise<void> {
  await ensureInitialized();
  const payload = JSON.stringify(report);
  if (dbInstance) {
    dbInstance
      .prepare(
        'INSERT OR REPLACE INTO reports (id, payload, created_at) VALUES (?, ?, ?)',
      )
      .run(report.id, payload, report.createdAt);
    return;
  }
  const store = readJsonStore();
  store[report.id] = report;
  writeJsonStore(store);
}

export async function getReport(id: string): Promise<Top10Report | null> {
  await ensureInitialized();
  if (dbInstance) {
    const row = dbInstance
      .prepare('SELECT payload FROM reports WHERE id = ? LIMIT 1')
      .get(id);
    if (!row?.payload) return null;
    try {
      return JSON.parse(row.payload) as Top10Report;
    } catch {
      return null;
    }
  }
  const store = readJsonStore();
  return store[id] ?? null;
}
