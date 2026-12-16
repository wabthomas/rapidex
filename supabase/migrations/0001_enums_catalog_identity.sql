-- ============================================================
-- MG-Exchange — Migration 0001 : énumérations, catalogue, identité, sécurité
-- PostgreSQL 17 / Supabase
-- ============================================================

-- ---------- Extensions ----------
create extension if not exists pgcrypto;

-- ---------- Énumérations ----------
create type order_status as enum (
  'DRAFT', 'PAYMENT_PENDING', 'PAYMENT_SUBMITTED', 'PAYMENT_UNDER_REVIEW',
  'PAYMENT_RECEIVED', 'CRYPTO_PROCESSING', 'CRYPTO_BROADCAST', 'BLOCKCHAIN_CONFIRMING',
  'COMPLETED', 'REJECTED', 'DISPUTED', 'REFUND_PENDING', 'REFUNDED'
);

create type order_side as enum ('BUY', 'SELL');

create type verification_level as enum ('DOCUMENTARY', 'FINANCIAL');

create type payment_decision as enum (
  'CONFIRMED',          -- paiement confirmé
  'NOT_FOUND',          -- paiement introuvable
  'AMOUNT_MISMATCH',    -- montant incorrect
  'INCONSISTENT',       -- informations incohérentes
  'SUSPICIOUS',         -- justificatif suspect
  'DUPLICATE',          -- paiement déjà utilisé
  'INFO_REQUESTED',     -- demande de complément d'information
  'REJECTED'            -- rejet général (motif précisé dans la justification)
);

create type submission_status as enum ('PENDING', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED', 'SUPERSEDED');

create type kyc_status as enum ('NOT_REQUIRED', 'PENDING', 'APPROVED', 'REJECTED');

create type kyc_document_type as enum ('NATIONAL_ID', 'PASSPORT', 'DRIVER_LICENSE', 'VOTER_CARD');

create type user_status as enum ('ACTIVE', 'SUSPENDED', 'CLOSED');

create type transfer_status as enum ('PENDING', 'BROADCAST', 'CONFIRMED', 'FAILED');

create type blockchain_tx_status as enum ('SEEN', 'CONFIRMING', 'CONFIRMED', 'FAILED', 'DROPPED');

create type dispute_status as enum ('OPEN', 'UNDER_REVIEW', 'RESOLVED', 'REJECTED');

create type refund_status as enum ('PENDING', 'APPROVED', 'REJECTED', 'COMPLETED');

create type notification_channel as enum ('IN_APP', 'EMAIL', 'SMS', 'WHATSAPP');

create type ledger_direction as enum ('DEBIT', 'CREDIT');

create type ledger_account_type as enum ('ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE');

create type fee_type as enum ('PERCENTAGE', 'FIXED', 'HYBRID');

-- ---------- Fonction utilitaire updated_at ----------
create or replace function set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ============================================================
-- CATALOGUE
-- ============================================================

create table cryptocurrencies (
  id                uuid primary key default gen_random_uuid(),
  symbol            text not null unique check (symbol ~ '^[A-Z0-9]{2,10}$'),
  name              text not null,
  decimals          smallint not null default 8 check (decimals between 0 and 30),
  min_order_amount  numeric(36,18) not null default 0 check (min_order_amount >= 0),
  max_order_amount  numeric(36,18) check (max_order_amount is null or max_order_amount > 0),
  is_active         boolean not null default true,
  sort_order        int not null default 0,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create trigger trg_crypto_updated_at before update on cryptocurrencies
  for each row execute function set_updated_at();

create table blockchain_networks (
  id                      uuid primary key default gen_random_uuid(),
  code                    text not null unique check (code ~ '^[A-Z0-9_]{2,20}$'),
  name                    text not null,
  chain_type              text not null check (chain_type in ('EVM', 'BTC', 'TRON', 'SOL')),
  chain_id                numeric(30,0),
  explorer_base_url       text not null,
  confirmations_required  int not null default 3 check (confirmations_required between 1 and 500),
  avg_block_seconds       int not null default 60 check (avg_block_seconds > 0),
  is_active               boolean not null default true,
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);
create trigger trg_network_updated_at before update on blockchain_networks
  for each row execute function set_updated_at();

create table crypto_networks (
  id                uuid primary key default gen_random_uuid(),
  crypto_id         uuid not null references cryptocurrencies(id) on delete cascade,
  network_id        uuid not null references blockchain_networks(id) on delete cascade,
  contract_address  text,
  min_transfer      numeric(36,18) not null default 0 check (min_transfer >= 0),
  max_transfer      numeric(36,18) check (max_transfer is null or max_transfer > 0),
  is_active         boolean not null default true,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (crypto_id, network_id)
);
create trigger trg_cryptonetwork_updated_at before update on crypto_networks
  for each row execute function set_updated_at();

create table exchange_rates (
  id              uuid primary key default gen_random_uuid(),
  crypto_id       uuid not null references cryptocurrencies(id) on delete restrict,
  quote_currency  char(3) not null check (quote_currency ~ '^[A-Z]{3}$'),
  rate            numeric(24,12) not null check (rate > 0), -- 1 crypto = rate unités fiat
  source          text not null default 'MANUAL',
  effective_from  timestamptz not null default now(),
  effective_to    timestamptz,
  created_by      uuid,
  created_at      timestamptz not null default now(),
  check (effective_to is null or effective_to > effective_from)
);
create index idx_rates_lookup on exchange_rates (crypto_id, quote_currency, effective_from desc);

create table fees (
  id              uuid primary key default gen_random_uuid(),
  code            text not null unique,
  name            text not null,
  fee_type        fee_type not null default 'PERCENTAGE',
  percentage      numeric(8,4) not null default 0 check (percentage >= 0 and percentage <= 100),
  fixed_amount    numeric(18,2) not null default 0 check (fixed_amount >= 0),
  currency        char(3) check (currency is null or currency ~ '^[A-Z]{3}$'),
  min_amount      numeric(18,2) check (min_amount is null or min_amount >= 0),
  max_amount      numeric(18,2) check (max_amount is null or max_amount >= 0),
  is_active       boolean not null default true,
  updated_by      uuid,
  updated_at      timestamptz not null default now(),
  created_at      timestamptz not null default now()
);
create trigger trg_fees_updated_at before update on fees
  for each row execute function set_updated_at();

create table payment_methods (
  id            uuid primary key default gen_random_uuid(),
  code          text not null unique check (code ~ '^[A-Z0-9_]{2,30}$'),
  name          text not null,
  countries     text[] not null default '{}',
  currencies    text[] not null default '{}',
  is_active     boolean not null default true,
  sort_order    int not null default 0,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create trigger trg_pm_updated_at before update on payment_methods
  for each row execute function set_updated_at();

create table payment_accounts (
  id                  uuid primary key default gen_random_uuid(),
  payment_method_id   uuid not null references payment_methods(id) on delete restrict,
  label               text not null,
  account_number      text not null,
  account_holder_name text not null,
  country             char(2) not null check (country ~ '^[A-Z]{2}$'),
  currency            char(3) not null check (currency ~ '^[A-Z]{3}$'),
  instructions        text,
  is_active           boolean not null default true,
  created_by          uuid,
  updated_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create trigger trg_pa_updated_at before update on payment_accounts
  for each row execute function set_updated_at();

create table platform_settings (
  key         text primary key,
  value       jsonb not null,
  description text,
  updated_by  uuid,
  updated_at  timestamptz not null default now(),
  created_at  timestamptz not null default now()
);
create trigger trg_settings_updated_at before update on platform_settings
  for each row execute function set_updated_at();

-- ============================================================
-- IDENTITÉ & SÉCURITÉ
-- ============================================================

create table users (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text not null,
  phone         text,
  full_name     text,
  country       char(2) check (country is null or country ~ '^[A-Z]{2}$'),
  status        user_status not null default 'ACTIVE',
  kyc_status    kyc_status not null default 'NOT_REQUIRED',
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create unique index uq_users_email_lower on users (lower(email));
create trigger trg_users_updated_at before update on users
  for each row execute function set_updated_at();

create table user_profiles (
  user_id             uuid primary key references users(id) on delete cascade,
  date_of_birth       date,
  city                text,
  address             text,
  preferred_language  text not null default 'fr' check (preferred_language in ('fr', 'en', 'sw')),
  preferred_currency  char(3) not null default 'RWF' check (preferred_currency ~ '^[A-Z]{3}$'),
  avatar_url          text,
  updated_at          timestamptz not null default now(),
  created_at          timestamptz not null default now()
);
create trigger trg_profiles_updated_at before update on user_profiles
  for each row execute function set_updated_at();

create table identity_verifications (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references users(id) on delete cascade,
  document_type      kyc_document_type not null,
  document_number    text not null,
  document_front_path text not null,
  selfie_path        text not null,
  country            char(2) not null check (country ~ '^[A-Z]{2}$'),
  status             kyc_status not null default 'PENDING',
  decision_reason    text,
  submitted_at       timestamptz not null default now(),
  reviewed_by        uuid,
  reviewed_at        timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create unique index uq_kyc_one_pending on identity_verifications (user_id) where status = 'PENDING';
create trigger trg_kyc_updated_at before update on identity_verifications
  for each row execute function set_updated_at();

create table roles (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (code ~ '^[A-Z_]{2,30}$'),
  name        text not null,
  description text,
  is_system   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table permissions (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  description text,
  created_at  timestamptz not null default now()
);

create table role_permissions (
  role_id       uuid not null references roles(id) on delete cascade,
  permission_id uuid not null references permissions(id) on delete cascade,
  created_at    timestamptz not null default now(),
  primary key (role_id, permission_id)
);

create table admin_users (
  id                  uuid primary key default gen_random_uuid(),
  auth_user_id        uuid not null unique references auth.users(id) on delete cascade,
  full_name           text not null,
  role_id             uuid not null references roles(id) on delete restrict,
  is_active           boolean not null default true,
  totp_enabled        boolean not null default false,
  totp_secret_enc     text,
  totp_enrolled_at    timestamptz,
  last_login_at       timestamptz,
  created_by          uuid,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create trigger trg_admin_updated_at before update on admin_users
  for each row execute function set_updated_at();

create table audit_logs (
  id           bigserial primary key,
  actor_id     uuid,
  actor_role   text,
  action       text not null,
  entity_type  text,
  entity_id    text,
  ip           text,
  user_agent   text,
  data         jsonb not null default '{}',
  created_at   timestamptz not null default now()
);
create index idx_audit_entity on audit_logs (entity_type, entity_id, created_at desc);
create index idx_audit_actor on audit_logs (actor_id, created_at desc);
create index idx_audit_action on audit_logs (action, created_at desc);

create table login_attempts (
  id         bigserial primary key,
  identifier text not null,
  ip         text,
  success    boolean not null default false,
  created_at timestamptz not null default now()
);
create index idx_login_attempts on login_attempts (identifier, created_at desc);

-- Vue : échecs récents par identifiant (rate-limit applicatif)
create or replace view v_recent_login_failures as
select identifier,
       count(*) as failures,
       max(created_at) as last_failure_at
from login_attempts
where success = false
  and created_at > now() - interval '15 minutes'
group by identifier;
