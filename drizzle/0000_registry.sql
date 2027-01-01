CREATE TABLE blocks (
  height INTEGER PRIMARY KEY CHECK (height > 1),
  digest TEXT NOT NULL,
  action TEXT NOT NULL CHECK (action IN ('issue', 'revoke')),
  payload TEXT NOT NULL,
  UNIQUE (digest, action)
);
--> statement-breakpoint
CREATE TABLE issuer_sessions (
  tokenHash TEXT PRIMARY KEY,
  keyHash TEXT NOT NULL,
  expiresAt INTEGER NOT NULL
);
