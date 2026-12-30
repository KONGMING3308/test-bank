/** SQLite 持久层：数据库同步保存，无外部数据库服务。 */
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export function createStore(dbPath) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS banks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      data_json TEXT NOT NULL,
      question_count INTEGER NOT NULL,
      total_score REAL NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS shares (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT NOT NULL UNIQUE,
      label TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      snapshot_json TEXT NOT NULL,
      duration_minutes INTEGER NOT NULL DEFAULT 0,
      allow_retake INTEGER NOT NULL DEFAULT 1,
      is_active INTEGER NOT NULL DEFAULT 1,
      expires_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_shares_token ON shares(token);

    CREATE TABLE IF NOT EXISTS attempts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      share_id INTEGER NOT NULL REFERENCES shares(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      token_hash TEXT NOT NULL UNIQUE,
      started_at TEXT NOT NULL,
      deadline_at TEXT,
      submitted_at TEXT,
      status TEXT NOT NULL DEFAULT 'in_progress',
      answers_json TEXT NOT NULL DEFAULT '{}',
      result_json TEXT,
      last_saved_at TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_attempts_share ON attempts(share_id);
    CREATE INDEX IF NOT EXISTS idx_attempts_submitted ON attempts(submitted_at);

    CREATE TABLE IF NOT EXISTS admin_sessions (
      token_hash TEXT PRIMARY KEY,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
  `);

  const store = {
    db,
    close() {
      db.close();
    },

    getSetting(key) {
      const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
      return row ? row.value : null;
    },
    setSetting(key, value) {
      db.prepare(
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
      ).run(key, String(value));
    },

    addBank(bank, createdAt) {
      const info = db
        .prepare(
          'INSERT INTO banks (title, data_json, question_count, total_score, created_at) VALUES (?, ?, ?, ?, ?)',
        )
        .run(bank.meta.title, JSON.stringify(bank), bank.meta.questionCount, bank.meta.totalScore, createdAt);
      const id = Number(info.lastInsertRowid);
      store.setSetting('active_bank_id', String(id));
      return id;
    },
    getActiveBankRow() {
      const id = Number(store.getSetting('active_bank_id'));
      if (!Number.isFinite(id)) return null;
      return db.prepare('SELECT * FROM banks WHERE id = ?').get(id) || null;
    },
    getActiveBank() {
      const row = store.getActiveBankRow();
      if (!row) return null;
      return { id: Number(row.id), createdAt: row.created_at, bank: JSON.parse(row.data_json) };
    },
    countBanks() {
      return Number(db.prepare('SELECT COUNT(*) AS n FROM banks').get().n);
    },

    createShare({ token, label, description, snapshot, durationMinutes, allowRetake, expiresAt, createdAt }) {
      const info = db
        .prepare(
          `INSERT INTO shares (
             token, label, description, snapshot_json, duration_minutes, allow_retake, is_active, expires_at, created_at
           ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)`,
        )
        .run(
          token,
          label,
          description || '',
          JSON.stringify(snapshot),
          durationMinutes,
          allowRetake ? 1 : 0,
          expiresAt || null,
          createdAt,
        );
      return Number(info.lastInsertRowid);
    },
    mapShare(row) {
      if (!row) return null;
      return {
        id: Number(row.id),
        token: row.token,
        label: row.label,
        description: row.description,
        snapshot: JSON.parse(row.snapshot_json),
        durationMinutes: Number(row.duration_minutes),
        allowRetake: Boolean(row.allow_retake),
        active: Boolean(row.is_active),
        expiresAt: row.expires_at || null,
        createdAt: row.created_at,
        attemptsCount: row.attempts_count == null ? undefined : Number(row.attempts_count),
        submittedCount: row.submitted_count == null ? undefined : Number(row.submitted_count),
      };
    },
    getShareRowByToken(token) {
      return db.prepare('SELECT * FROM shares WHERE token = ?').get(token) || null;
    },
    getShareByToken(token) {
      return store.mapShare(store.getShareRowByToken(token));
    },
    getShareRowById(id) {
      return db.prepare('SELECT * FROM shares WHERE id = ?').get(id) || null;
    },
    getShareById(id) {
      return store.mapShare(store.getShareRowById(id));
    },
    listShares() {
      const rows = db
        .prepare(
          `SELECT s.*,
             (SELECT COUNT(*) FROM attempts a WHERE a.share_id = s.id) AS attempts_count,
             (SELECT COUNT(*) FROM attempts a WHERE a.share_id = s.id AND a.status = 'submitted') AS submitted_count
           FROM shares s ORDER BY s.id DESC`,
        )
        .all();
      return rows.map((row) => store.mapShare(row));
    },
    setShareActive(id, active) {
      const info = db.prepare('UPDATE shares SET is_active = ? WHERE id = ?').run(active ? 1 : 0, id);
      return Number(info.changes) > 0;
    },
    deleteShare(id) {
      const info = db.prepare('DELETE FROM shares WHERE id = ?').run(id);
      return Number(info.changes) > 0;
    },

    createAttempt({ shareId, name, tokenHash, startedAt, deadlineAt }) {
      const info = db
        .prepare(
          `INSERT INTO attempts (share_id, name, token_hash, started_at, deadline_at, status, answers_json)
           VALUES (?, ?, ?, ?, ?, 'in_progress', '{}')`,
        )
        .run(shareId, name, tokenHash, startedAt, deadlineAt || null);
      return Number(info.lastInsertRowid);
    },
    getAttemptByTokenHash(tokenHash) {
      return db.prepare('SELECT * FROM attempts WHERE token_hash = ?').get(tokenHash) || null;
    },
    getAttemptById(id) {
      return db.prepare('SELECT * FROM attempts WHERE id = ?').get(id) || null;
    },
    saveAttemptDraft(id, answersJson, savedAt) {
      const info = db
        .prepare(
          "UPDATE attempts SET answers_json = ?, last_saved_at = ? WHERE id = ? AND status = 'in_progress'",
        )
        .run(answersJson, savedAt, id);
      return Number(info.changes) === 1;
    },
    finalizeAttempt(id, answersJson, submittedAt, resultJson) {
      const info = db
        .prepare(
          `UPDATE attempts SET answers_json = ?, submitted_at = ?, last_saved_at = ?, result_json = ?, status = 'submitted'
           WHERE id = ? AND status = 'in_progress'`,
        )
        .run(answersJson, submittedAt, submittedAt, resultJson, id);
      return Number(info.changes) === 1;
    },
    listSubmittedAttempts(limit = 100) {
      return db
        .prepare(
          `SELECT a.id, a.share_id, a.name, a.started_at, a.submitted_at, a.result_json, s.label AS share_label
           FROM attempts a JOIN shares s ON s.id = a.share_id
           WHERE a.status = 'submitted'
           ORDER BY a.submitted_at DESC, a.id DESC LIMIT ?`,
        )
        .all(limit);
    },
    getAttemptWithShare(id) {
      return (
        db
          .prepare(
            `SELECT a.*, s.label AS share_label FROM attempts a JOIN shares s ON s.id = a.share_id WHERE a.id = ?`,
          )
          .get(id) || null
      );
    },
    stats() {
      const one = (sql) => Number(db.prepare(sql).get().n);
      return {
        banks: one('SELECT COUNT(*) AS n FROM banks'),
        shares: one('SELECT COUNT(*) AS n FROM shares'),
        activeShares: one('SELECT COUNT(*) AS n FROM shares WHERE is_active = 1'),
        attempts: one('SELECT COUNT(*) AS n FROM attempts'),
        submitted: one("SELECT COUNT(*) AS n FROM attempts WHERE status = 'submitted'"),
      };
    },

    createSession(tokenHash, createdAt, expiresAt) {
      db.prepare('INSERT INTO admin_sessions (token_hash, created_at, expires_at) VALUES (?, ?, ?)').run(
        tokenHash,
        createdAt,
        expiresAt,
      );
    },
    getSession(tokenHash) {
      return db.prepare('SELECT * FROM admin_sessions WHERE token_hash = ?').get(tokenHash) || null;
    },
    deleteSession(tokenHash) {
      db.prepare('DELETE FROM admin_sessions WHERE token_hash = ?').run(tokenHash);
    },
    cleanup(nowIso) {
      db.prepare('DELETE FROM admin_sessions WHERE expires_at < ?').run(nowIso);
    },
  };

  return store;
}
