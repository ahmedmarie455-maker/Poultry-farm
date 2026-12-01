-- Mar3y Poultry Farm ERP v3 — Multi-User Relational Reference Schema (SQLite / PostgreSQL)
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  username TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, -- Server-side scrypt hash
  role TEXT NOT NULL,
  permissions_json TEXT NOT NULL,
  active INTEGER DEFAULT 1,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS snapshots (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  farm_id TEXT NOT NULL DEFAULT 'FARM-1',
  schema_version INTEGER NOT NULL DEFAULT 3,
  checksum TEXT NOT NULL,
  saved_at INTEGER NOT NULL,
  updated_by TEXT NOT NULL,
  payload_json TEXT NOT NULL,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  user_name TEXT NOT NULL,
  action TEXT NOT NULL,
  details TEXT,
  ref_id TEXT,
  created_at TEXT DEFAULT CURRENT_TIMESTAMP
);
