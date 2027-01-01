-- جدول‌ها با پیشوند vp_ ساخته می‌شوند تا با جدول‌های دیگر دیتابیس تداخل نکنند.
CREATE TABLE IF NOT EXISTS vp_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  uuid TEXT NOT NULL UNIQUE,
  token TEXT NOT NULL UNIQUE,
  enabled INTEGER NOT NULL DEFAULT 1,
  quota_bytes INTEGER NOT NULL DEFAULT 0,
  used_bytes INTEGER NOT NULL DEFAULT 0,
  expires_at INTEGER,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS vp_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
