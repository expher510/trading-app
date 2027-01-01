-- TeleTrade PostgreSQL / Supabase Schema
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- 1. Users (Supports Telegram Mini App initData & Web Email/Password Auth)
CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  telegram_id BIGINT UNIQUE,
  email TEXT UNIQUE,
  password_hash TEXT,
  first_name TEXT,
  username TEXT,
  photo_url TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Challenge Tiers
CREATE TABLE IF NOT EXISTS challenge_tiers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT UNIQUE NOT NULL,
  name_ar TEXT NOT NULL,
  name_en TEXT NOT NULL,
  description_ar TEXT,
  account_size NUMERIC(18,2) NOT NULL,
  price_usd NUMERIC(18,2) NOT NULL,
  daily_dd_pct NUMERIC(5,2) NOT NULL DEFAULT 3.00,
  max_dd_pct NUMERIC(5,2) NOT NULL DEFAULT 5.00,
  profit_target_pct NUMERIC(5,2) NOT NULL DEFAULT 10.00,
  profit_split_pct NUMERIC(5,2) NOT NULL DEFAULT 80.00,
  max_leverage INT NOT NULL DEFAULT 100,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sort_order INT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 3. Payments (NOWPayments Invoices & IPN Webhooks)
CREATE TABLE IF NOT EXISTS payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier_id UUID NOT NULL REFERENCES challenge_tiers(id),
  order_id TEXT UNIQUE NOT NULL,
  nowpayments_invoice_id TEXT,
  nowpayments_payment_id TEXT,
  price_amount NUMERIC(18,2) NOT NULL,
  price_currency TEXT NOT NULL DEFAULT 'usd',
  pay_currency TEXT,
  pay_amount NUMERIC(24,8),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending','waiting','confirming','confirmed','finished','completed','failed','expired','refunded')
  ),
  invoice_url TEXT,
  raw_webhook_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 4. Challenge Accounts (Server-Authoritative Prop Firm Accounts)
CREATE TABLE IF NOT EXISTS challenge_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tier_id UUID NOT NULL REFERENCES challenge_tiers(id),
  payment_id UUID UNIQUE REFERENCES payments(id),
  status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE','PASSED','FAILED')),
  fail_reason TEXT,
  starting_balance NUMERIC(18,2) NOT NULL,
  balance NUMERIC(18,2) NOT NULL,
  equity NUMERIC(18,2) NOT NULL,
  daily_start_equity NUMERIC(18,2) NOT NULL,
  daily_reset_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  high_water_mark NUMERIC(18,2) NOT NULL,
  qualifying_profit NUMERIC(18,2) NOT NULL DEFAULT 0,
  margin_used NUMERIC(18,2) NOT NULL DEFAULT 0,
  free_margin NUMERIC(18,2) NOT NULL,
  leverage INT NOT NULL DEFAULT 100,
  passed_at TIMESTAMPTZ,
  failed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 5. Positions (Active & Pending Orders)
CREATE TABLE IF NOT EXISTS positions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id UUID NOT NULL REFERENCES challenge_accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY','SELL')),
  order_type TEXT NOT NULL CHECK (order_type IN ('MARKET','LIMIT','STOP')),
  status TEXT NOT NULL DEFAULT 'OPEN' CHECK (status IN ('PENDING','OPEN','CLOSED','CANCELED')),
  quantity NUMERIC(18,4) NOT NULL,
  contract_size NUMERIC(18,4) NOT NULL,
  requested_price NUMERIC(18,6),
  stop_price NUMERIC(18,6),
  entry_price NUMERIC(18,6),
  stop_loss NUMERIC(18,6),
  take_profit NUMERIC(18,6),
  commission NUMERIC(18,4) NOT NULL DEFAULT 0,
  margin NUMERIC(18,2) NOT NULL DEFAULT 0,
  unrealized_pnl NUMERIC(18,2) NOT NULL DEFAULT 0,
  opened_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 6. Trades History (Closed Trades + Anti-Cheat Metrics)
CREATE TABLE IF NOT EXISTS trades_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  position_id UUID REFERENCES positions(id) ON DELETE SET NULL,
  account_id UUID NOT NULL REFERENCES challenge_accounts(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  symbol TEXT NOT NULL,
  side TEXT NOT NULL CHECK (side IN ('BUY','SELL')),
  quantity NUMERIC(18,4) NOT NULL,
  entry_price NUMERIC(18,6) NOT NULL,
  exit_price NUMERIC(18,6) NOT NULL,
  commission NUMERIC(18,4) NOT NULL DEFAULT 0,
  gross_pnl NUMERIC(18,2) NOT NULL,
  net_pnl NUMERIC(18,2) NOT NULL,
  hold_seconds INT NOT NULL DEFAULT 0,
  qualifies_for_target BOOLEAN NOT NULL DEFAULT TRUE,
  capped_target_profit NUMERIC(18,2) NOT NULL DEFAULT 0,
  close_reason TEXT NOT NULL DEFAULT 'MANUAL',
  opened_at TIMESTAMPTZ NOT NULL,
  closed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 7. Payout Requests (Unlocked only for PASSED challenge accounts)
CREATE TABLE IF NOT EXISTS payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES challenge_accounts(id) ON DELETE CASCADE,
  amount NUMERIC(18,2) NOT NULL,
  wallet_address TEXT NOT NULL,
  network TEXT NOT NULL DEFAULT 'TRC20',
  status TEXT NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','APPROVED','REJECTED','PAID')),
  admin_note TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ
);

-- 8. Link Codes (Telegram <-> Web Account Linking)
CREATE TABLE IF NOT EXISTS link_codes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT UNIQUE NOT NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  telegram_id BIGINT,
  expires_at TIMESTAMPTZ NOT NULL,
  used BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 9. Admin Audit Logs
CREATE TABLE IF NOT EXISTS admin_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  action TEXT NOT NULL,
  target_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  details TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_users_telegram_id ON users(telegram_id);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);
CREATE INDEX IF NOT EXISTS idx_payments_order_id ON payments(order_id);
CREATE INDEX IF NOT EXISTS idx_payments_user_id ON payments(user_id);
CREATE INDEX IF NOT EXISTS idx_challenge_accounts_user_status ON challenge_accounts(user_id, status);
CREATE INDEX IF NOT EXISTS idx_positions_account_status ON positions(account_id, status);
CREATE INDEX IF NOT EXISTS idx_positions_status_symbol ON positions(status, symbol);
CREATE INDEX IF NOT EXISTS idx_trades_history_account_closed ON trades_history(account_id, closed_at DESC);
CREATE INDEX IF NOT EXISTS idx_payout_requests_user_status ON payout_requests(user_id, status);
CREATE INDEX IF NOT EXISTS idx_link_codes_code ON link_codes(code);
CREATE INDEX IF NOT EXISTS idx_admin_logs_created ON admin_logs(created_at DESC);
