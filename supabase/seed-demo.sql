-- ============================================================================
-- MG-Exchange — Jeu de données de DÉMONSTRATION (100 % fictif)
-- À exécuter APRÈS les migrations 0001-0005, uniquement en environnement
-- de démonstration / staging. Jamais en production.
--
-- Comptes créés (mots de passe fictifs : Demo!2026) :
--   admin@demo.mg-exchange.local   → rôle ADMIN (back-office /admin)
--   client@demo.mg-exchange.local  → client avec 3 commandes de démo + KYC en attente
--
-- Idempotent : réexécution sans effet (garde WHERE not exists / metadata demo).
-- ============================================================================

-- ---------- 1) Comptes auth (fictifs, confirmés) ----------
insert into auth.users (instance_id, id, aud, role, email, encrypted_password,
                        email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
                        created_at, updated_at, confirmation_token, recovery_token,
                        email_change, email_change_token_new, email_change_token_current,
                        phone_change, phone_change_token, reauthentication_token)
select '00000000-0000-0000-0000-000000000000', g.id, 'authenticated', 'authenticated',
       g.email, crypt('Demo!2026', gen_salt('bf')), now() - interval '30 days',
       '{"provider":"email","providers":["email"]}'::jsonb,
       jsonb_build_object('full_name', g.full_name),
       now() - interval '30 days', now() - interval '30 days', '', '', '', '', '', '', '', ''
from (values
  ('11111111-1111-4111-8111-111111111111'::uuid, 'admin@demo.mg-exchange.local',   'Admin Démo MG-Exchange'),
  ('22222222-2222-4222-8222-222222222222'::uuid, 'client@demo.mg-exchange.local',  'Client Démo MG-Exchange')
) as g(id, email, full_name)
where not exists (select 1 from auth.users u where lower(u.email) = lower(g.email));

insert into auth.identities (provider_id, user_id, provider, identity_data,
                             last_sign_in_at, created_at, updated_at)
select u.id::text, u.id, 'email',
       jsonb_build_object('sub', u.id::text, 'email', u.email, 'email_verified', true),
       now(), now() - interval '30 days', now() - interval '30 days'
from auth.users u
where lower(u.email) in ('admin@demo.mg-exchange.local', 'client@demo.mg-exchange.local')
  and not exists (
    select 1 from auth.identities i
    where i.provider = 'email' and i.provider_id = u.id::text
  );

-- ---------- 2) Profils applicatifs ----------
insert into public.users (id, email, full_name, country, status, kyc_status)
select u.id, u.email, u.raw_user_meta_data ->> 'full_name', 'RW', 'ACTIVE', 'NOT_REQUIRED'
from auth.users u
where lower(u.email) = 'admin@demo.mg-exchange.local'
on conflict (id) do nothing;

insert into public.users (id, email, full_name, country, status, kyc_status)
select u.id, u.email, u.raw_user_meta_data ->> 'full_name', 'RW', 'ACTIVE', 'PENDING'
from auth.users u
where lower(u.email) = 'client@demo.mg-exchange.local'
on conflict (id) do nothing;

insert into user_profiles (user_id)
select u.id from auth.users u
where lower(u.email) in ('admin@demo.mg-exchange.local', 'client@demo.mg-exchange.local')
on conflict (user_id) do nothing;

-- ---------- 3) Administrateur (rôle ADMIN) ----------
insert into admin_users (auth_user_id, full_name, role_id, created_at)
select u.id, 'Admin Démo MG-Exchange', r.id, now() - interval '30 days'
from auth.users u
join roles r on r.code = 'ADMIN'
where lower(u.email) = 'admin@demo.mg-exchange.local'
on conflict (auth_user_id) do nothing;

-- ---------- 4) Commandes de démonstration ----------
-- A : en attente de paiement (file « à payer » du client + file admin)
insert into exchange_orders
  (user_id, side, crypto_id, network_id, crypto_amount, crypto_received,
   wallet_address, wallet_address_confirmed, fiat_currency, rate, fee_amount,
   total_fiat_amount, status, payment_account_id, payment_deadline,
   created_at, metadata)
select u.id, 'BUY', cy.id, n.id, 50, 50,
       'TDemoMGXWallet000000000000000001', true, 'RWF', 1355, 1016.25,
       68766.25, 'PAYMENT_PENDING', pa.id, now() + interval '45 minutes',
       now() - interval '15 minutes',
       jsonb_build_object('demo', 'A', 'note', 'Donnée de démonstration — fictive')
from auth.users u
join cryptocurrencies cy on cy.symbol = 'USDT'
join blockchain_networks n on n.code = 'TRON'
cross join lateral (select id from payment_accounts where is_active order by label limit 1) pa
where lower(u.email) = 'client@demo.mg-exchange.local'
  and not exists (select 1 from exchange_orders o where o.metadata ->> 'demo' = 'A');

-- B : paiement déclaré, en cours de vérification (centre de vérification admin)
insert into exchange_orders
  (user_id, side, crypto_id, network_id, crypto_amount, crypto_received,
   wallet_address, wallet_address_confirmed, fiat_currency, rate, fee_amount,
   total_fiat_amount, status, payment_account_id, payment_deadline,
   received_at, created_at, metadata)
select u.id, 'BUY', cy.id, n.id, 0.005, 0.005,
       'bc1qdemowallet000000000000000000000000', true, 'RWF', 135000000, 10125,
       685125, 'PAYMENT_UNDER_REVIEW', pa.id, now() - interval '2 hours',
       now() - interval '3 hours', now() - interval '5 hours',
       jsonb_build_object('demo', 'B', 'note', 'Donnée de démonstration — fictive')
from auth.users u
join cryptocurrencies cy on cy.symbol = 'BTC'
join blockchain_networks n on n.code = 'BTC'
cross join lateral (select id from payment_accounts where is_active order by label limit 1) pa
where lower(u.email) = 'client@demo.mg-exchange.local'
  and not exists (select 1 from exchange_orders o where o.metadata ->> 'demo' = 'B');

-- B → déclaration de paiement + réclamation de référence (dédoublonnée)
with target as (
  select o.id as order_id from exchange_orders o where o.metadata ->> 'demo' = 'B'
), ins_sub as (
  insert into payment_submissions
    (order_id, sender_number, sender_name, transaction_reference, paid_at,
     declared_amount, currency, confirmation_declared, status, submitted_at)
  select order_id, '0788123456', 'Client Démo', 'MGXD0C0DEMO2',
         now() - interval '3 hours', 685125, 'RWF', true, 'UNDER_REVIEW',
         now() - interval '3 hours'
  from target
  returning id, order_id
)
insert into payment_claims (order_id, submission_id, reference_norm, claimed_at)
select order_id, id, 'mgxd0c0demo2', now() - interval '3 hours' from ins_sub
where not exists (select 1 from payment_claims c where c.order_id = ins_sub.order_id);

-- C : terminée, crypto envoyée (reçu + journal)
insert into exchange_orders
  (user_id, side, crypto_id, network_id, crypto_amount, crypto_received,
   wallet_address, wallet_address_confirmed, fiat_currency, rate, fee_amount,
   total_fiat_amount, status, payment_account_id,
   created_at, received_at, completed_at, metadata)
select u.id, 'BUY', cy.id, n.id, 0.05, 0.05,
       '0xDEaD000000000000000000000000000000000001', true, 'RWF', 350000, 262.50,
       17762.50, 'COMPLETED', pa.id,
       now() - interval '2 days', now() - interval '1 day', now() - interval '23 hours',
       jsonb_build_object('demo', 'C', 'note', 'Donnée de démonstration — fictive')
from auth.users u
join cryptocurrencies cy on cy.symbol = 'ETH'
join blockchain_networks n on n.code = 'ETH'
cross join lateral (select id from payment_accounts where is_active order by label limit 1) pa
where lower(u.email) = 'client@demo.mg-exchange.local'
  and not exists (select 1 from exchange_orders o where o.metadata ->> 'demo' = 'C');

-- C → transfert crypto fictif (TXID fictif, jamais valide sur un explorer)
insert into crypto_transfers
  (order_id, crypto_id, network_id, quantity, from_address, to_address, txid,
   status, sent_at, confirmations, required_confirmations, sent_by)
select o.id, o.crypto_id, o.network_id, o.crypto_received,
       'MGXDemoHotWallet000000000000000000000', o.wallet_address,
       'DEMO000000000000000000000000000000000000000000000000000000000001',
       'CONFIRMED', now() - interval '23 hours', 12, 3, a.id
from exchange_orders o
cross join lateral (select id from admin_users order by created_at limit 1) a
where o.metadata ->> 'demo' = 'C'
  and not exists (select 1 from crypto_transfers t where t.order_id = o.id);

-- ---------- 5) Historique des statuts (démonstration) ----------
insert into order_status_histories (order_id, from_status, to_status, actor_role, comment, created_at)
select o.id, null, o.status, 'SYSTEM',
       'Données de démonstration — commande fictive créée pour le preview',
       o.created_at
from exchange_orders o
where o.metadata ->> 'demo' in ('A', 'B', 'C')
  and not exists (select 1 from order_status_histories h where h.order_id = o.id);

-- ---------- 6) KYC en attente (file de vérification admin) ----------
insert into identity_verifications
  (user_id, document_type, document_number, document_front_path, selfie_path,
   country, status, submitted_at)
select u.id, 'NATIONAL_ID', 'DEMO-123456789',
       'kyc-documents/' || u.id::text || '/front-demo.jpg',
       'kyc-documents/' || u.id::text || '/selfie-demo.jpg',
       'RW', 'PENDING', now() - interval '5 hours'
from auth.users u
where lower(u.email) = 'client@demo.mg-exchange.local'
  and not exists (
    select 1 from identity_verifications v
    where v.user_id = u.id and v.status = 'PENDING'
  );

-- Vérification rapide
select
  (select count(*) from auth.users where lower(email) like '%@demo.mg-exchange.local') as demo_users,
  (select count(*) from admin_users)                                                   as admins,
  (select count(*) from exchange_orders where metadata ->> 'demo' is not null)         as demo_orders,
  (select count(*) from identity_verifications where status = 'PENDING')              as pending_kyc;
