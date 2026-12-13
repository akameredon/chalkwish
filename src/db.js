import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export function openDb(dataDir) {
  for (const d of ['videos', 'ids', 'tmp']) fs.mkdirSync(path.join(dataDir, d), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'chalkwish.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS teachers (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL, email TEXT NOT NULL UNIQUE, pass TEXT NOT NULL,
      phone TEXT NOT NULL, school TEXT NOT NULL, state TEXT NOT NULL,
      id_file TEXT NOT NULL,
      bank_code TEXT NOT NULL, account_number TEXT, account_last4 TEXT NOT NULL,
      account_name TEXT NOT NULL,
      subaccount TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','verified','rejected')),
      created TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS wishes (
      id INTEGER PRIMARY KEY,
      teacher_id INTEGER NOT NULL REFERENCES teachers(id),
      title TEXT NOT NULL, story TEXT NOT NULL, category TEXT NOT NULL,
      goal INTEGER NOT NULL CHECK (goal > 0), -- kobo
      video TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','live','rejected','closed')),
      created TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS gifts (
      reference TEXT PRIMARY KEY,
      wish_id INTEGER NOT NULL REFERENCES wishes(id),
      donor_name TEXT NOT NULL, donor_email TEXT NOT NULL, anonymous INTEGER NOT NULL,
      amount INTEGER NOT NULL, -- kobo
      status TEXT NOT NULL DEFAULT 'started' CHECK (status IN ('started','paid')),
      created TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE TABLE IF NOT EXISTS reports (
      id INTEGER PRIMARY KEY, wish_id INTEGER NOT NULL REFERENCES wishes(id),
      reason TEXT NOT NULL, created TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}
