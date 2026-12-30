-- 旧库缺少 note 列时，先单独执行一次：ALTER TABLE links ADD COLUMN note TEXT NOT NULL DEFAULT '';
CREATE TABLE IF NOT EXISTS links (
  `id` integer PRIMARY KEY NOT NULL,
  `url` text,
  `slug` text,
  `ua` text,
  `ip` text,
  `status` int,
  `create_time` DATE,
  `note` TEXT NOT NULL DEFAULT ''
);
CREATE TABLE IF NOT EXISTS logs (
  `id` integer PRIMARY KEY NOT NULL,
  `url` text,
  `slug` text,
  `referer` text,
  `ua` text,
  `ip` text,
  `create_time` DATE
);

CREATE TABLE IF NOT EXISTS passkeys (
  id TEXT PRIMARY KEY NOT NULL,
  public_key TEXT NOT NULL,
  counter INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS passkey_challenges (
  id TEXT PRIMARY KEY NOT NULL,
  purpose TEXT NOT NULL,
  session_id TEXT NOT NULL,
  challenge TEXT NOT NULL,
  pending TEXT,
  expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS passkey_expiry ON passkey_challenges(expires_at);
