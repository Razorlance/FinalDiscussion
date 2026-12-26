import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { activeWork, terminalStages, type Attachment, type Message, type Run } from './contracts';

const globalStore = globalThis as typeof globalThis & { councilDb?: { path: string; handle: DatabaseSync } };
type JsonRow = { data: string };
export type Conversation = { id: string; title: string; updatedAt: string };

function db() {
  const directory = resolve(/* turbopackIgnore: true */ process.env.COUNCIL_DATA_DIR || './data');
  if (globalStore.councilDb?.path === directory) return globalStore.councilDb.handle;
  mkdirSync(directory, { recursive: true, mode: 0o700 });
  const handle = new DatabaseSync(resolve(directory, 'council.sqlite'));
  handle.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000; PRAGMA secure_delete = ON;');
  const version = Number(handle.prepare('PRAGMA user_version').get()?.user_version);
  if (version > 1) throw new Error('Unsupported database version');
  if (version < 1) handle.exec(`
    BEGIN IMMEDIATE;
    CREATE TABLE conversations (id TEXT PRIMARY KEY, title TEXT NOT NULL, updated_at TEXT NOT NULL);
    CREATE TABLE attachments (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, data TEXT NOT NULL, original BLOB NOT NULL);
    CREATE INDEX attachments_conversation ON attachments(conversation_id);
    CREATE TABLE runs (id TEXT PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, stage TEXT NOT NULL, data TEXT NOT NULL);
    CREATE INDEX runs_conversation ON runs(conversation_id);
    CREATE UNIQUE INDEX runs_one_active ON runs(conversation_id) WHERE stage NOT IN ('complete','cancelled');
    CREATE TABLE messages (id TEXT PRIMARY KEY, run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, data TEXT NOT NULL);
    CREATE INDEX messages_run ON messages(run_id);
    CREATE TABLE tasks (run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE, key TEXT NOT NULL, data TEXT NOT NULL, PRIMARY KEY (run_id, key));
    CREATE TABLE events (id INTEGER PRIMARY KEY AUTOINCREMENT, conversation_id TEXT NOT NULL REFERENCES conversations(id) ON DELETE CASCADE, kind TEXT NOT NULL);
    CREATE INDEX events_conversation ON events(conversation_id, id);
    PRAGMA user_version = 1;
    COMMIT;
  `);
  globalStore.councilDb?.handle.close();
  globalStore.councilDb = { path: directory, handle };
  return handle;
}

function transaction<T>(operation: () => T): T {
  const handle = db();
  handle.exec('BEGIN IMMEDIATE');
  try {
    const result = operation();
    handle.exec('COMMIT');
    return result;
  } catch (error) {
    handle.exec('ROLLBACK');
    throw error;
  }
}

const now = () => new Date().toISOString();
function change(id: string, kind: string) {
  db().prepare('UPDATE conversations SET updated_at=? WHERE id=?').run(now(), id);
  db().prepare('INSERT INTO events(conversation_id,kind) VALUES (?,?)').run(id, kind);
}

export function listConversations() {
  return db().prepare('SELECT id,title,updated_at AS updatedAt FROM conversations ORDER BY updated_at DESC,rowid DESC').all() as Conversation[];
}

export function getConversation(id: string) {
  return db().prepare('SELECT id,title,updated_at AS updatedAt FROM conversations WHERE id=?').get(id) as Conversation | undefined;
}

export function createConversation() {
  const id = randomUUID();
  db().prepare('INSERT INTO conversations VALUES (?,?,?)').run(id, 'Новая сессия', now());
  return id;
}

export function renameConversation(id: string, title: string) {
  transaction(() => {
    db().prepare('UPDATE conversations SET title=? WHERE id=?').run(title, id);
    change(id, 'renamed');
  });
}

export function deleteConversation(id: string) {
  db().prepare('DELETE FROM conversations WHERE id=?').run(id);
  db().exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

export function listAttachments(id: string) {
  return (db().prepare('SELECT data FROM attachments WHERE conversation_id=? ORDER BY rowid').all(id) as JsonRow[])
    .map(row => JSON.parse(row.data) as Attachment);
}

export function saveAttachment(id: string, attachment: Attachment, bytes: Buffer) {
  transaction(() => {
    db().prepare('INSERT INTO attachments VALUES (?,?,?,?)').run(attachment.id, id, JSON.stringify(attachment), bytes);
    change(id, 'attachment');
  });
}

export function removeAttachment(id: string, attachmentId: string) {
  transaction(() => {
    db().prepare('DELETE FROM attachments WHERE conversation_id=? AND id=?').run(id, attachmentId);
    change(id, 'attachment-removed');
  });
  db().exec('PRAGMA wal_checkpoint(TRUNCATE)');
}

function hydrate(row: JsonRow): Run {
  const run = JSON.parse(row.data) as Run;
  run.messages = (db().prepare('SELECT data FROM messages WHERE run_id=? ORDER BY rowid').all(run.id) as JsonRow[])
    .map(msg => JSON.parse(msg.data) as Message);
  return run;
}

export function getRun(id: string) {
  const row = db().prepare('SELECT data FROM runs WHERE id=?').get(id) as JsonRow | undefined;
  return row && hydrate(row);
}

export function listRuns(id: string) {
  return (db().prepare('SELECT data FROM runs WHERE conversation_id=? ORDER BY rowid').all(id) as JsonRow[]).map(hydrate);
}

export function activeRun(id: string) {
  const row = db().prepare('SELECT data FROM runs WHERE conversation_id=? AND stage NOT IN (?,?)').get(id, ...terminalStages) as JsonRow | undefined;
  return row && hydrate(row);
}

export function nextWork() {
  const row = db().prepare(`SELECT data FROM runs WHERE stage IN (${activeWork.map(() => '?').join(',')}) ORDER BY rowid LIMIT 1`)
    .get(...activeWork) as JsonRow | undefined;
  return row && hydrate(row);
}

function insertMessage(id: string, message: Omit<Message, 'id' | 'at'>) {
  const entry: Message = { ...message, id: randomUUID(), at: now() };
  db().prepare('INSERT INTO messages VALUES (?,?,?)').run(entry.id, id, JSON.stringify(entry));
}

export function createRun(run: Run, initial: Omit<Message, 'id' | 'at'>) {
  transaction(() => {
    db().prepare('INSERT INTO runs VALUES (?,?,?,?)').run(run.id, run.conversationId, run.stage, JSON.stringify({ ...run, messages: [] }));
    db().prepare("UPDATE conversations SET title=? WHERE id=? AND title='Новая сессия' AND (SELECT COUNT(*) FROM runs WHERE conversation_id=?)=1")
      .run(Array.from(run.question.replace(/\s+/g, ' ')).slice(0, 64).join(''), run.conversationId, run.conversationId);
    insertMessage(run.id, initial);
    change(run.conversationId, 'started');
  });
}

export function commitStage(id: string, patch: Partial<Run>, messages: Omit<Message, 'id' | 'at'>[] = [], event = 'stage') {
  transaction(() => {
    const row = db().prepare('SELECT data FROM runs WHERE id=?').get(id) as JsonRow | undefined;
    if (!row) return;
    const previous = JSON.parse(row.data) as Run;
    const next = { ...previous, ...patch, id: previous.id, conversationId: previous.conversationId, messages: [] };
    db().prepare('UPDATE runs SET stage=?,data=? WHERE id=?').run(next.stage, JSON.stringify(next), id);
    for (const message of messages) insertMessage(id, message);
    change(previous.conversationId, event);
  });
}

export function updateRun(id: string, patch: Partial<Run>, event?: string) {
  commitStage(id, patch, [], event);
}

export function addMessage(runId: string, msg: Omit<Message, 'id' | 'at'>) {
  commitStage(runId, {}, [msg], 'message');
}

export function getTask(runId: string, key: string): unknown | undefined {
  const row = db().prepare('SELECT data FROM tasks WHERE run_id=? AND key=?').get(runId, key) as JsonRow | undefined;
  return row && JSON.parse(row.data);
}

export function saveTask(runId: string, key: string, value: unknown, message?: Omit<Message, 'id' | 'at'>) {
  const insert = () => db().prepare('INSERT OR IGNORE INTO tasks VALUES (?,?,?)').run(runId, key, JSON.stringify(value));
  if (!message) { insert(); return; }
  transaction(() => {
    if (!insert().changes) return;
    insertMessage(runId, message);
    const row = db().prepare('SELECT conversation_id FROM runs WHERE id=?').get(runId);
    if (row) change(String(row.conversation_id), 'message');
  });
}

export function latestEvent(id: string) {
  return Number(db().prepare('SELECT COALESCE(MAX(id),0) AS latest FROM events WHERE conversation_id=?').get(id)?.latest);
}

export function eventsAfter(id: string, after: number) {
  return db().prepare('SELECT id,kind FROM events WHERE conversation_id=? AND id>? ORDER BY id LIMIT 100').all(id, after) as { id: number; kind: string }[];
}
