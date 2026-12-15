-- ============================================================
-- MG-Exchange — Migration 0003 : notifications, litiges, remboursements, comptabilité
-- ============================================================

-- ============================================================
-- NOTIFICATIONS
-- ============================================================

create table notifications (
  id           bigserial primary key,
  user_id      uuid not null references users(id) on delete cascade,
  type         text not null, -- ex: 'order.created', 'payment.confirmed', ...
  title        text not null,
  body         text not null,
  data         jsonb not null default '{}',
  channel      notification_channel not null default 'IN_APP',
  read_at      timestamptz,
  email_sent_at timestamptz,
  created_at   timestamptz not null default now()
);
create index idx_notifications_user on notifications (user_id, created_at desc);
create index idx_notifications_unread on notifications (user_id) where read_at is null;

-- ============================================================
-- LITIGES & REMBOURSEMENTS
-- ============================================================

create table disputes (
  id           uuid primary key default gen_random_uuid(),
  order_id     uuid not null references exchange_orders(id) on delete cascade,
  user_id      uuid not null references users(id) on delete cascade,
  reason       text not null,
  description  text not null,
  status       dispute_status not null default 'OPEN',
  resolution   text,
  created_by   uuid,
  created_at   timestamptz not null default now(),
  resolved_by  uuid,
  resolved_at  timestamptz,
  updated_at   timestamptz not null default now()
);
create index idx_disputes_order on disputes (order_id, created_at desc);
create index idx_disputes_status on disputes (status, created_at desc);
create unique index uq_dispute_open on disputes (order_id) where status in ('OPEN', 'UNDER_REVIEW');
create trigger trg_disputes_updated_at before update on disputes
  for each row execute function set_updated_at();

create table refunds (
  id             uuid primary key default gen_random_uuid(),
  order_id       uuid not null references exchange_orders(id) on delete cascade,
  dispute_id     uuid references disputes(id) on delete set null,
  amount         numeric(18,2) not null check (amount > 0),
  currency       char(3) not null check (currency ~ '^[A-Z]{3}$'),
  reason         text not null,
  status         refund_status not null default 'PENDING',
  momo_reference text,
  requested_by   uuid,
  requested_at   timestamptz not null default now(),
  approved_by    uuid,
  approved_at    timestamptz,
  processed_at   timestamptz,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index idx_refunds_order on refunds (order_id, created_at desc);
create index idx_refunds_status on refunds (status, created_at desc);
create unique index uq_refund_pending on refunds (order_id) where status = 'PENDING';
create trigger trg_refunds_updated_at before update on refunds
  for each row execute function set_updated_at();

-- ============================================================
-- COMPTABILITÉ — PARTIE DOUBLE
-- ============================================================

create table ledger_accounts (
  id         uuid primary key default gen_random_uuid(),
  code       text not null unique,
  name       text not null,
  type       ledger_account_type not null,
  currency   char(3) not null check (currency ~ '^[A-Z]{3}$'),
  is_system  boolean not null default false,
  created_at timestamptz not null default now()
);

create table ledger_transactions (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid references exchange_orders(id) on delete set null,
  type        text not null, -- ORDER_SALE, FEE_EARNED, REFUND_ISSUED, CRYPTO_SENT, ...
  description text not null,
  reference   text,
  created_by  uuid,
  created_at  timestamptz not null default now()
);
create index idx_ledger_tx_order on ledger_transactions (order_id, created_at);

create table ledger_entries (
  id             bigserial primary key,
  transaction_id uuid not null references ledger_transactions(id) on delete cascade,
  account_id     uuid not null references ledger_accounts(id) on delete restrict,
  direction      ledger_direction not null,
  amount         numeric(18,2) not null check (amount > 0),
  currency       char(3) not null check (currency ~ '^[A-Z]{3}$'),
  memo           text,
  created_at     timestamptz not null default now()
);
create index idx_entries_tx on ledger_entries (transaction_id);
create index idx_entries_account on ledger_entries (account_id, created_at);

-- Contrainte déclenchée (différée) : chaque écriture doit être équilibrée
create or replace function check_ledger_transaction_balanced()
returns trigger
language plpgsql
as $$
declare
  v_debit numeric(18,2);
  v_credit numeric(18,2);
begin
  select
    coalesce(sum(amount) filter (where direction = 'DEBIT'), 0),
    coalesce(sum(amount) filter (where direction = 'CREDIT'), 0)
  into v_debit, v_credit
  from ledger_entries
  where transaction_id = new.transaction_id;

  if v_debit <> v_credit then
    raise exception 'Écriture comptable non équilibrée % : débit % ≠ crédit %',
      new.transaction_id, v_debit, v_credit
      using errcode = 'check_violation';
  end if;
  return null;
end;
$$;

create constraint trigger trg_ledger_balanced
  after insert on ledger_entries
  deferrable initially deferred
  for each row execute function check_ledger_transaction_balanced();

-- ============================================================
-- VUES DE REPORTING
-- ============================================================

-- État financier d'une commande (réconciliation)
create or replace view v_order_financial_state as
select
  o.id,
  o.reference,
  o.status,
  o.fiat_currency,
  o.total_fiat_amount,
  o.fee_amount,
  o.crypto_amount,
  o.crypto_received,
  coalesce(sub.declared_total, 0) as declared_total,
  sub.declared_count,
  c.symbol as crypto_symbol,
  n.code as network_code,
  o.created_at,
  o.received_at,
  o.completed_at
from exchange_orders o
join cryptocurrencies c on c.id = o.crypto_id
join blockchain_networks n on n.id = o.network_id
left join lateral (
  select sum(declared_amount) as declared_total, count(*) as declared_count
  from payment_submissions s
  where s.order_id = o.id
) sub on true;

-- Soldes du ledger (réconciliation partie double)
create or replace view v_ledger_balance as
select
  a.id,
  a.code,
  a.name,
  a.type,
  a.currency,
  coalesce(sum(e.amount) filter (where e.direction = 'DEBIT'), 0) as total_debit,
  coalesce(sum(e.amount) filter (where e.direction = 'CREDIT'), 0) as total_credit,
  coalesce(sum(e.amount) filter (where e.direction = 'DEBIT'), 0)
    - coalesce(sum(e.amount) filter (where e.direction = 'CREDIT'), 0) as balance
from ledger_accounts a
left join ledger_entries e on e.account_id = a.id
group by a.id, a.code, a.name, a.type, a.currency;

-- Tableau de bord administrateur
create or replace view v_admin_dashboard_stats as
select
  count(*) as total_orders,
  count(*) filter (where status = 'PAYMENT_PENDING') as awaiting_payment,
  count(*) filter (where status in ('PAYMENT_SUBMITTED', 'PAYMENT_UNDER_REVIEW')) as payments_declared,
  count(*) filter (where status = 'PAYMENT_RECEIVED') as payments_confirmed,
  count(*) filter (where status in ('CRYPTO_PROCESSING', 'CRYPTO_BROADCAST', 'BLOCKCHAIN_CONFIRMING')) as cryptos_sent,
  count(*) filter (where status = 'COMPLETED') as completed,
  count(*) filter (where status = 'REJECTED') as rejected,
  coalesce(sum(total_fiat_amount) filter (where status in
    ('PAYMENT_RECEIVED','CRYPTO_PROCESSING','CRYPTO_BROADCAST','BLOCKCHAIN_CONFIRMING','COMPLETED')), 0) as volume_processed,
  coalesce(sum(fee_amount) filter (where status in
    ('PAYMENT_RECEIVED','CRYPTO_PROCESSING','CRYPTO_BROADCAST','BLOCKCHAIN_CONFIRMING','COMPLETED')), 0) as commissions_generated
from exchange_orders;
