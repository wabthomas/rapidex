-- ============================================================================
-- 0007 — v3 : notifications sortantes (push FCM + WhatsApp) + paiement PawaPay
-- Docs : architecture.md §12 · database-schema.md §14 · ui-mockups.md §7
-- ============================================================================

-- ---------- 1) Jetons d'appareil (push FCM) ----------
create table device_tokens (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references users(id) on delete cascade,
  token        text not null unique check (length(btrim(token)) between 20 and 4096),
  platform     text not null check (platform in ('ANDROID', 'IOS', 'WEB')),
  enabled      boolean not null default true,
  last_seen_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);
create index idx_device_tokens_user on device_tokens (user_id) where enabled;
create trigger trg_device_tokens_updated_at
  before update on device_tokens
  for each row execute function set_updated_at();

alter table device_tokens enable row level security;
create policy "device_tokens_owner_read" on device_tokens
  for select using (user_id = auth.uid());
-- écritures : service_role uniquement (routes /api/me/device-tokens)

-- ---------- 2) Tentatives de notifications sortantes (observabilité) ----------
create table notification_deliveries (
  id                  uuid primary key default gen_random_uuid(),
  user_id             uuid not null references users(id) on delete cascade,
  channel             text not null check (channel in ('WHATSAPP', 'PUSH')),
  type                text not null,
  title               text not null,
  body                text not null,
  data                jsonb not null default '{}',
  status              text not null default 'PENDING'
                      check (status in ('PENDING', 'SENT', 'FAILED', 'SKIPPED')),
  provider_message_id text,
  error               text,
  attempts            integer not null default 0,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);
create index idx_deliveries_user on notification_deliveries (user_id, created_at desc);
create index idx_deliveries_pending on notification_deliveries (created_at) where status = 'PENDING';
create trigger trg_notification_deliveries_updated_at
  before update on notification_deliveries
  for each row execute function set_updated_at();

alter table notification_deliveries enable row level security;
create policy "deliveries_admin_read" on notification_deliveries
  for select using (false); -- admin via service_role uniquement

-- ---------- 3) Dépôts PawaPay (ACHAT Mobile Money) ----------
create table pawapay_deposits (
  id                    uuid primary key default gen_random_uuid(),
  order_id              uuid not null references exchange_orders(id) on delete cascade,
  -- NOTRE UUIDv4, généré et persisté AVANT l'appel PawaPay (idempotence)
  deposit_id            uuid not null unique,
  amount                numeric(18,2) not null check (amount > 0),
  currency              char(3) not null check (currency ~ '^[A-Z]{3}$'),
  phone_number          text not null check (length(btrim(phone_number)) between 6 and 20),
  provider              text, -- ex. MTN_MOMO_RWA ; null = routage PawaPay par MSISDN
  status                text not null default 'INITIATED'
                        check (status in ('INITIATED','ACCEPTED','SUBMITTED','COMPLETED','FAILED','REJECTED','NOT_FOUND')),
  failure_reason        jsonb,
  provider_transaction_id text,
  requested_at          timestamptz not null default now(),
  completed_at          timestamptz,
  last_payload          jsonb,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
create index idx_pawapay_order on pawapay_deposits (order_id, created_at desc);
create index idx_pawapay_status on pawapay_deposits (status) where status not in ('COMPLETED','FAILED','REJECTED');
create trigger trg_pawapay_deposits_updated_at
  before update on pawapay_deposits
  for each row execute function set_updated_at();

alter table pawapay_deposits enable row level security;
create policy "pawapay_read_own_order" on pawapay_deposits
  for select using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );
-- écritures : service_role uniquement

-- ---------- 4) Activation runtime (onglet Canaux des réglages) ----------
insert into platform_settings (key, value) values
  ('pawapay_enabled', 'false'::jsonb),
  ('whatsapp_enabled', 'false'::jsonb),
  ('push_enabled', 'false'::jsonb)
on conflict (key) do nothing;

-- Vérification
select
  (select count(*) from information_schema.tables
     where table_schema = 'public'
       and table_name in ('device_tokens','notification_deliveries','pawapay_deposits')) as new_tables,
  (select count(*) from platform_settings where key in ('pawapay_enabled','whatsapp_enabled','push_enabled')) as channel_settings;
