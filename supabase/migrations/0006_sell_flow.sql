-- ============================================================================
-- 0006 — Flux VENTE (SELL) : crypto → Mobile Money
-- Aucun statut ni transition ajouté : le cycle SELL réutilise les 13 statuts
-- et les 29 transitions existants (sémantique documentée dans architecture.md §11).
-- ============================================================================

-- ---------- 1) Colonnes SELL sur exchange_orders ----------
alter table exchange_orders
  add column payout_momo_number   text check (payout_momo_number is null or length(btrim(payout_momo_number)) between 6 and 30),
  add column payout_momo_operator text check (payout_momo_operator is null or length(btrim(payout_momo_operator)) between 2 and 30),
  add column deposit_txid         text check (deposit_txid is null or length(btrim(deposit_txid)) between 8 and 128),
  add column deposit_amount       numeric(36,18) check (deposit_amount is null or deposit_amount > 0),
  add column rate_expires_at      timestamptz;

-- Empreinte du TXID de dépôt (anti-réutilisation inter-ordres)
alter table exchange_orders
  add column deposit_txid_norm text
  generated always as (case when deposit_txid is null then null else lower(btrim(deposit_txid)) end) stored;

create unique index uq_orders_deposit_txid
  on exchange_orders (deposit_txid_norm)
  where deposit_txid_norm is not null;

-- ---------- 2) Adresses de dépôt de la plateforme (par réseau) ----------
create table deposit_addresses (
  id          uuid primary key default gen_random_uuid(),
  network_id  uuid not null references blockchain_networks(id) on delete cascade,
  address     text not null check (length(btrim(address)) between 26 and 200),
  label       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
-- Une seule adresse active par réseau
create unique index uq_deposit_address_network
  on deposit_addresses (network_id) where is_active;
create trigger trg_deposit_addresses_updated_at
  before update on deposit_addresses
  for each row execute function set_updated_at();

alter table deposit_addresses enable row level security;
create policy "deposit_addresses_read_active" on deposit_addresses
  for select using (is_active = true);
-- écritures : service_role uniquement (pas de policy insert/update/anon)

-- ---------- 3) Crédits Mobile Money (payouts VENTE) ----------
create table fiat_payouts (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references exchange_orders(id) on delete cascade,
  amount_fiat    numeric(18,2) not null check (amount_fiat > 0),
  currency       char(3) not null check (currency ~ '^[A-Z]{3}$'),
  momo_number    text not null check (length(btrim(momo_number)) between 6 and 30),
  momo_operator  text not null check (length(btrim(momo_operator)) between 2 and 30),
  momo_reference text not null check (length(btrim(momo_reference)) between 3 and 60),
  status         transfer_status not null default 'PENDING',
  sent_by        uuid references admin_users(id) on delete set null,
  sent_at        timestamptz,
  confirmed_at   timestamptz,
  failure_reason text,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
-- Un seul payout actif, un seul confirmé par commande
create unique index uq_fiat_payout_order_active
  on fiat_payouts (order_id) where status in ('PENDING', 'BROADCAST');
create unique index uq_fiat_payout_order_confirmed
  on fiat_payouts (order_id) where status = 'CONFIRMED';
create index idx_fiat_payouts_status on fiat_payouts (status, created_at desc);
create trigger trg_fiat_payouts_updated_at
  before update on fiat_payouts
  for each row execute function set_updated_at();

alter table fiat_payouts enable row level security;
-- aucun policy : lecture/écriture service_role (les routes admin passent par le
-- client service ; le client lit via l'API qui filtre)

-- ---------- 4) Réglage : durée de garantie du taux VENTE ----------
insert into platform_settings (key, value, description)
values ('sell_rate_ttl_seconds', '900'::jsonb,
        'Durée de validité garantie du taux VENTE (secondes)')
on conflict (key) do nothing;
