import Database, { type Database as DatabaseType } from 'better-sqlite3';
import path from 'path';

const DB_PATH = process.env.DB_PATH ?? path.join(__dirname, '..', 'data.db');

const db: DatabaseType = new Database(DB_PATH);

db.exec(`
  CREATE TABLE IF NOT EXISTS patients (
    id           TEXT PRIMARY KEY,
    legacy_id    TEXT UNIQUE NOT NULL,
    first_name   TEXT,
    last_name    TEXT,
    date_of_birth TEXT,
    sex          TEXT
  );

  CREATE TABLE IF NOT EXISTS observations (
    id            TEXT PRIMARY KEY,
    legacy_obs_id TEXT UNIQUE NOT NULL,
    patient_id    TEXT NOT NULL REFERENCES patients(id),
    metric_name   TEXT,
    value         REAL,
    unit          TEXT,
    recorded_at   TEXT
  );
`);

export default db;
