-- ============================================================
-- MG-Exchange — Migration 0002 : commandes, paiements, transferts
-- ============================================================

-- ============================================================
-- COMMANDES
-- ============================================================

-- Référence non prévisible : MGX- + 12 caractères hex aléatoires (crypto-safe)
create or replace function generate_order_reference()
returns text
language plpgsql
as $$
declare
  ref text;
begin
  loop
    ref := 'MGX-' || upper(substr(encode(gen_random_bytes(10), 'hex'), 1, 12));
    exit when not exists (select 1 from exchange_orders where reference = ref);
  end loop;
  return ref;
end;
$$;

create table exchange_orders (
  id                      uuid primary key default gen_random_uuid(),
  reference               text unique,
  user_id                 uuid not null references users(id) on delete restrict,
  side                    order_side not null default 'BUY',
  crypto_id               uuid not null references cryptocurrencies(id) on delete restrict,
  network_id              uuid not null references blockchain_networks(id) on delete restrict,
  crypto_amount           numeric(36,18) not null check (crypto_amount > 0),
  crypto_received         numeric(36,18) not null check (crypto_received > 0),
  wallet_address          text not null check (length(btrim(wallet_address)) between 26 and 200),
  wallet_address_confirmed boolean not null default false,
  fiat_currency           char(3) not null check (fiat_currency ~ '^[A-Z]{3}$'),
  rate                    numeric(24,12) not null check (rate > 0),
  rate_id                 uuid references exchange_rates(id) on delete set null,
  fee_id                  uuid references fees(id) on delete set null,
  fee_amount              numeric(18,2) not null default 0 check (fee_amount >= 0),
  total_fiat_amount       numeric(18,2) not null check (total_fiat_amount >= 0),
  status                  order_status not null default 'DRAFT',
  payment_account_id      uuid references payment_accounts(id) on delete set null,
  payment_deadline        timestamptz,
  received_at             timestamptz,
  completed_at            timestamptz,
  locked_at               timestamptz,
  created_ip              text,
  metadata                jsonb not null default '{}',
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now()
);

create index idx_orders_user on exchange_orders (user_id, created_at desc);
create index idx_orders_status on exchange_orders (status, created_at desc);
create index idx_orders_reference on exchange_orders (reference);
create trigger trg_orders_updated_at before update on exchange_orders
  for each row execute function set_updated_at();

-- Génération automatique de la référence
create or replace function trg_generate_order_reference()
returns trigger
language plpgsql
as $$
begin
  if new.reference is null or new.reference = '' then
    new.reference := generate_order_reference();
  end if;
  return new;
end;
$$;
create trigger trg_order_reference before insert on exchange_orders
  for each row execute function trg_generate_order_reference();

-- ---------- Machine à états : transitions autorisées ----------
create table order_status_transitions (
  from_status      order_status not null,
  to_status        order_status not null,
  permission_code  text,
  requires_comment boolean not null default false,
  is_system        boolean not null default false,
  description      text,
  primary key (from_status, to_status)
);

-- ============================================================
-- PAIEMENTS
-- ============================================================

create table payment_submissions (
  id                       uuid primary key default gen_random_uuid(),
  order_id                 uuid not null references exchange_orders(id) on delete cascade,
  sender_number            text not null check (length(btrim(sender_number)) between 6 and 30),
  sender_name              text,
  transaction_reference    text not null check (length(btrim(transaction_reference)) between 3 and 60),
  transaction_reference_norm text generated always as (lower(btrim(transaction_reference))) stored,
  paid_at                  timestamptz not null,
  declared_amount          numeric(18,2) not null check (declared_amount > 0),
  currency                 char(3) not null check (currency ~ '^[A-Z]{3}$'),
  confirmation_declared    boolean not null default false check (confirmation_declared = true),
  status                   submission_status not null default 'PENDING',
  superseded_at            timestamptz,
  submitted_at             timestamptz not null default now(),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now()
);
-- Une seule soumission active par commande
create unique index uq_submission_active on payment_submissions (order_id)
  where status in ('PENDING', 'UNDER_REVIEW');
create index idx_submissions_order on payment_submissions (order_id, submitted_at desc);
create index idx_submissions_refnorm on payment_submissions (transaction_reference_norm);
create trigger trg_submissions_updated_at before update on payment_submissions
  for each row execute function set_updated_at();

create table payment_proofs (
  id                uuid primary key default gen_random_uuid(),
  submission_id     uuid not null references payment_submissions(id) on delete cascade,
  storage_path      text not null unique,
  original_filename text not null,
  content_type      text not null check (content_type in ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes        bigint not null check (size_bytes > 0 and size_bytes <= 5242880), -- 5 Mo max
  sha256            char(64) not null check (sha256 ~ '^[0-9a-f]{64}$'),
  created_at        timestamptz not null default now()
);
-- Détection d'images réutilisées (index non bloquant, contrôle à la vérification)
create index idx_proofs_sha256 on payment_proofs (sha256);

create table payment_verifications (
  id                 uuid primary key default gen_random_uuid(),
  order_id           uuid not null references exchange_orders(id) on delete cascade,
  submission_id      uuid references payment_submissions(id) on delete set null,
  admin_id           uuid not null references admin_users(id) on delete restrict,
  level              verification_level not null,
  decision           payment_decision not null,
  justification      text not null check (length(btrim(justification)) >= 5),
  amount_received    numeric(18,2) check (amount_received is null or amount_received >= 0),
  verified_reference text,
  created_at         timestamptz not null default now(),
  -- Une confirmation financière exige le montant réellement reçu
  constraint chk_confirmed_amount check (
    not (level = 'FINANCIAL' and decision = 'CONFIRMED') or amount_received is not null
  )
);
create index idx_verif_order on payment_verifications (order_id, created_at desc);
create index idx_verif_admin on payment_verifications (admin_id, created_at desc);

-- Réclamations de référence de paiement : une référence ne peut valider qu'UNE commande
create table payment_claims (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null unique references exchange_orders(id) on delete cascade,
  submission_id uuid references payment_submissions(id) on delete set null,
  reference_norm text not null unique check (length(reference_norm) between 3 and 60),
  claimed_by    uuid references admin_users(id) on delete set null,
  claimed_at    timestamptz not null default now()
);

-- ============================================================
-- TRANSFERTS CRYPTO
-- ============================================================

create table crypto_transfers (
  id                     uuid primary key default gen_random_uuid(),
  order_id               uuid not null references exchange_orders(id) on delete cascade,
  crypto_id              uuid not null references cryptocurrencies(id) on delete restrict,
  network_id             uuid not null references blockchain_networks(id) on delete restrict,
  quantity               numeric(36,18) not null check (quantity > 0),
  from_address           text not null,
  to_address             text not null,
  txid                   text not null check (length(btrim(txid)) between 8 and 128),
  txid_norm              text generated always as (lower(btrim(txid))) stored,
  status                 transfer_status not null default 'PENDING',
  sent_by                uuid references admin_users(id) on delete set null,
  sent_at                timestamptz not null default now(),
  confirmations           int not null default 0 check (confirmations >= 0),
  required_confirmations  int not null default 3 check (required_confirmations >= 1),
  proof_path             text,
  failure_reason         text,
  created_at             timestamptz not null default now(),
  updated_at             timestamptz not null default now()
);
-- Un TXID ne peut être utilisé que deux fois (pas de réutilisation inter-ordres)
create unique index uq_transfer_txid on crypto_transfers (txid_norm);
-- Jamais deux transferts actifs en parallèle sur une même commande
create unique index uq_transfer_active_order on crypto_transfers (order_id)
  where status in ('PENDING', 'BROADCAST');
-- Jamais deux transferts confirmés sur une même commande
create unique index uq_transfer_confirmed_order on crypto_transfers (order_id)
  where status = 'CONFIRMED';
create index idx_transfers_order on crypto_transfers (order_id, created_at desc);
create trigger trg_transfers_updated_at before update on crypto_transfers
  for each row execute function set_updated_at();

create table blockchain_transactions (
  id                   uuid primary key default gen_random_uuid(),
  transfer_id          uuid not null unique references crypto_transfers(id) on delete cascade,
  txid                 text not null check (length(btrim(txid)) between 8 and 128),
  txid_norm            text generated always as (lower(btrim(txid))) stored,
  network_id           uuid not null references blockchain_networks(id) on delete restrict,
  block_number         numeric(20,0),
  confirmations        int not null default 0 check (confirmations >= 0),
  required_confirmations int not null default 3 check (required_confirmations >= 1),
  status               blockchain_tx_status not null default 'SEEN',
  explorer_url         text,
  first_seen_at        timestamptz not null default now(),
  last_checked_at      timestamptz,
  raw                  jsonb not null default '{}',
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);
create unique index uq_bctx_txid on blockchain_transactions (txid_norm);
create trigger trg_bctx_updated_at before update on blockchain_transactions
  for each row execute function set_updated_at();

-- ============================================================
-- TRIGGERS DE LA MACHINE À ÉTATS
-- ============================================================

-- 1) Validation de transition + verrouillage post-validation + horodatages
create or replace function enforce_order_status_transition()
returns trigger
language plpgsql
as $$
declare
  t record;
  deadline_min int;
begin
  if new.status = old.status then
    return new;
  end if;

  select * into t
  from order_status_transitions
  where from_status = old.status and to_status = new.status;

  if not found then
    raise exception 'Transition de statut non autorisée : % → %', old.status, new.status
      using errcode = 'check_violation';
  end if;

  if t.requires_comment then
    if nullif(current_setting('app.status_comment', true), '') is null then
      raise exception 'Un commentaire/justification est obligatoire pour la transition % → %',
        old.status, new.status
        using errcode = 'check_violation';
    end if;
  end if;

  -- Horodatages automatiques
  if new.status = 'PAYMENT_PENDING' and new.payment_deadline is null then
    select coalesce((value->>'payment_deadline_minutes')::int, 30)
      into deadline_min
    from platform_settings where key = 'payment_deadline_minutes';
    new.payment_deadline = now() + (coalesce(deadline_min, 30) || ' minutes')::interval;
  end if;
  if new.status = 'PAYMENT_RECEIVED' and new.received_at is null then
    new.received_at = now();
  end if;
  if new.status = 'PAYMENT_RECEIVED' and new.locked_at is null then
    new.locked_at = now();
  end if;
  if new.status = 'COMPLETED' and new.completed_at is null then
    new.completed_at = now();
  end if;

  return new;
end;
$$;

create trigger trg_order_status_transition
  before update of status on exchange_orders
  for each row execute function enforce_order_status_transition();

-- 2) Historisation automatique de chaque transition (garantie base de données)
create or replace function log_order_status_history()
returns trigger
language plpgsql
as $$
declare
  actor uuid := nullif(current_setting('app.actor_id', true), '');
  actor_role text := coalesce(nullif(current_setting('app.actor_role', true), ''), 'SYSTEM');
  comment text := nullif(current_setting('app.status_comment', true), '');
begin
  if new.status is distinct from old.status then
    insert into order_status_histories (order_id, from_status, to_status, actor_id, actor_role, comment)
    values (new.id, old.status, new.status, actor, actor_role, comment);
    perform set_config('app.status_comment', '', true);
  end if;
  return new;
end;
$$;

create table order_status_histories (
  id          bigserial primary key,
  order_id    uuid not null references exchange_orders(id) on delete cascade,
  from_status order_status,
  to_status   order_status not null,
  actor_id    uuid,
  actor_role  text not null default 'SYSTEM',
  comment     text,
  created_at  timestamptz not null default now()
);
create index idx_history_order on order_status_histories (order_id, created_at);

create trigger trg_order_status_history
  after update of status on exchange_orders
  for each row execute function log_order_status_history();

-- 3) Verrouillage : aucune modification silencieuse de champs sensibles
--    après validation financière (PAYMENT_RECEIVED et au-delà)
create or replace function prevent_post_validation_mutation()
returns trigger
language plpgsql
as $$
begin
  if old.status in ('PAYMENT_RECEIVED', 'CRYPTO_PROCESSING', 'CRYPTO_BROADCAST',
                    'BLOCKCHAIN_CONFIRMING', 'COMPLETED', 'REFUND_PENDING', 'REFUNDED') then
    if new.crypto_amount   is distinct from old.crypto_amount
    or new.crypto_received is distinct from old.crypto_received
    or new.wallet_address  is distinct from old.wallet_address
    or new.total_fiat_amount is distinct from old.total_fiat_amount
    or new.rate            is distinct from old.rate
    or new.fee_amount      is distinct from old.fee_amount
    or new.fiat_currency   is distinct from old.fiat_currency
    or new.crypto_id       is distinct from old.crypto_id
    or new.network_id      is distinct from old.network_id
    or new.reference       is distinct from old.reference
    or new.payment_account_id is distinct from old.payment_account_id then
      raise exception 'Commande % verrouillée après validation financière : modification interdite de ces champs',
        old.reference
        using errcode = 'check_violation';
    end if;
  end if;
  return new;
end;
$$;

create trigger trg_post_validation_lock
  before update on exchange_orders
  for each row execute function prevent_post_validation_mutation();

-- ============================================================
-- TRANSITIONS AUTORISÉES (seed)
-- permission_code : voir table permissions (migration 0003)
-- ============================================================

insert into order_status_transitions (from_status, to_status, permission_code, requires_comment, is_system, description) values
-- Création & instructions
('DRAFT',                'PAYMENT_PENDING',     null,                    false, false, 'Client confirme la commande → instructions de paiement'),
('DRAFT',                'REJECTED',            'orders.cancel',         true,  false, 'Annulation de la commande avant paiement'),
-- Dépôt du justificatif
('PAYMENT_PENDING',      'PAYMENT_SUBMITTED',   null,                    false, false, 'Dépôt de la preuve de paiement'),
('PAYMENT_PENDING',      'REJECTED',            'orders.cancel',         true,  true,  'Expiration du délai de paiement (système)'),
-- Vérification administrative
('PAYMENT_SUBMITTED',    'PAYMENT_UNDER_REVIEW', 'payments.review',      false, false, 'Ouverture du dossier de vérification'),
('PAYMENT_SUBMITTED',    'DISPUTED',            'disputes.manage',       true,  false, 'Anomalie signalée sur la soumission'),
('PAYMENT_UNDER_REVIEW', 'PAYMENT_SUBMITTED',   'payments.decide',       true,  false, 'Complément d''information demandé au client'),
('PAYMENT_UNDER_REVIEW', 'PAYMENT_RECEIVED',    'payments.confirm',      true,  false, 'Confirmation financière des fonds reçus'),
('PAYMENT_UNDER_REVIEW', 'REJECTED',            'payments.decide',       true,  false, 'Rejet du paiement (motif obligatoire)'),
('PAYMENT_UNDER_REVIEW', 'DISPUTED',            'disputes.manage',       true,  false, 'Anomalie détectée → litige'),
-- Exécution crypto
('PAYMENT_RECEIVED',     'CRYPTO_PROCESSING',   'transfers.execute',     false, false, 'Opérateur démarre l''exécution du transfert'),
('PAYMENT_RECEIVED',     'DISPUTED',            'disputes.manage',       true,  false, 'Litige après réception des fonds'),
('PAYMENT_RECEIVED',     'REFUND_PENDING',      'refunds.request',       true,  false, 'Remboursement demandé'),
('CRYPTO_PROCESSING',    'CRYPTO_BROADCAST',    'transfers.record',      false, false, 'TXID enregistré, transaction diffusée'),
('CRYPTO_PROCESSING',    'DISPUTED',            'disputes.manage',       true,  false, 'Échec ou erreur détectée avant diffusion'),
('CRYPTO_BROADCAST',     'BLOCKCHAIN_CONFIRMING', 'transfers.track',     false, false, 'Transaction vue par le réseau, confirmations en cours'),
('CRYPTO_BROADCAST',     'CRYPTO_PROCESSING',   'transfers.execute',     true,  false, 'Échec de transaction → nouvelle tentative'),
('CRYPTO_BROADCAST',     'DISPUTED',            'disputes.manage',       true,  false, 'Transaction échouée ou bloquée'),
('BLOCKCHAIN_CONFIRMING','COMPLETED',           null,                    false, true,  'Nombre de confirmations requis atteint (système)'),
('BLOCKCHAIN_CONFIRMING','DISPUTED',            'disputes.manage',       true,  false, 'Confirmations bloquées / réorg / échec'),
-- Litiges & remboursements
('DISPUTED',             'REFUND_PENDING',      'refunds.request',       true,  false, 'Litige → remboursement en cours'),
('DISPUTED',             'CRYPTO_PROCESSING',   'transfers.execute',     true,  false, 'Litige résolu → reprise de l''envoi'),
('DISPUTED',             'COMPLETED',           'disputes.manage',       true,  false, 'Litige résolu sans impact → commande finalisée'),
('REJECTED',             'DISPUTED',            'disputes.manage',       true,  false, 'Client conteste le rejet'),
('REJECTED',             'REFUND_PENDING',      'refunds.request',       true,  false, 'Fonds reçus malgré rejet → remboursement'),
('REFUND_PENDING',       'REFUNDED',            'refunds.execute',       true,  false, 'Remboursement effectué'),
('REFUND_PENDING',       'PAYMENT_RECEIVED',    'refunds.request',       true,  false, 'Remboursement annulé → validation du paiement'),
('REFUND_PENDING',       'CRYPTO_PROCESSING',   'transfers.execute',     true,  false, 'Remboursement annulé → exécution crypto'),
-- Contestation tardive
('COMPLETED',            'DISPUTED',            'disputes.manage',       true,  false, 'Contestation après complétion');
