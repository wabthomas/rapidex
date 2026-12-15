-- ============================================================
-- MG-Exchange — Migration 0004 : RLS, stockage privé, seeds
-- ============================================================

-- ============================================================
-- 1. ROW LEVEL SECURITY
--    Principe : le navigateur (clé anon) ne lit que SES données ;
--    toutes les écritures passent par l'API serveur (clé service_role,
--    qui contourne le RLS de façon contrôlée).
-- ============================================================

-- ---------- users / profils ----------
alter table users enable row level security;
create policy "users_select_own" on users
  for select to authenticated using (auth.uid() = id);

alter table user_profiles enable row level security;
create policy "profiles_select_own" on user_profiles
  for select to authenticated using (auth.uid() = user_id);
create policy "profiles_update_own" on user_profiles
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

alter table identity_verifications enable row level security;
create policy "kyc_select_own" on identity_verifications
  for select to authenticated using (auth.uid() = user_id);

-- ---------- catalogue (lecture publique) ----------
alter table cryptocurrencies enable row level security;
create policy "crypto_read_all" on cryptocurrencies for select using (true);

alter table blockchain_networks enable row level security;
create policy "networks_read_all" on blockchain_networks for select using (true);

alter table crypto_networks enable row level security;
create policy "crypto_networks_read_all" on crypto_networks for select using (true);

alter table payment_methods enable row level security;
create policy "payment_methods_read_active" on payment_methods
  for select using (is_active = true);

-- ---------- commandes & paiements (propriétaire) ----------
alter table exchange_orders enable row level security;
create policy "orders_select_own" on exchange_orders
  for select to authenticated using (auth.uid() = user_id);

alter table order_status_histories enable row level security;
create policy "history_select_own" on order_status_histories
  for select to authenticated using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );

alter table payment_submissions enable row level security;
create policy "submissions_select_own" on payment_submissions
  for select to authenticated using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );

alter table payment_proofs enable row level security;
create policy "proofs_select_own" on payment_proofs
  for select to authenticated using (
    exists (
      select 1 from payment_submissions s
      join exchange_orders o on o.id = s.order_id
      where s.id = submission_id and o.user_id = auth.uid()
    )
  );

alter table payment_verifications enable row level security;
create policy "verifications_select_own" on payment_verifications
  for select to authenticated using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );

alter table crypto_transfers enable row level security;
create policy "transfers_select_own" on crypto_transfers
  for select to authenticated using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );

alter table blockchain_transactions enable row level security;
create policy "bctx_select_own" on blockchain_transactions
  for select to authenticated using (
    exists (
      select 1 from crypto_transfers t
      join exchange_orders o on o.id = t.order_id
      where t.id = transfer_id and o.user_id = auth.uid()
    )
  );

-- ---------- notifications ----------
alter table notifications enable row level security;
create policy "notifications_select_own" on notifications
  for select to authenticated using (auth.uid() = user_id);
create policy "notifications_update_own" on notifications
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- ---------- litiges / remboursements ----------
alter table disputes enable row level security;
create policy "disputes_select_own" on disputes
  for select to authenticated using (auth.uid() = user_id);

alter table refunds enable row level security;
create policy "refunds_select_own" on refunds
  for select to authenticated using (
    exists (select 1 from exchange_orders o where o.id = order_id and o.user_id = auth.uid())
  );

-- ---------- tables sans accès client (service_role uniquement) ----------
-- roles, permissions, role_permissions, admin_users, audit_logs, login_attempts,
-- exchange_rates, fees, payment_accounts, platform_settings, order_status_transitions,
-- payment_claims, ledger_accounts, ledger_transactions, ledger_entries
-- → enable RLS sans policy = aucun accès hors service_role.
alter table roles enable row level security;
alter table permissions enable row level security;
alter table role_permissions enable row level security;
alter table admin_users enable row level security;
alter table audit_logs enable row level security;
alter table login_attempts enable row level security;
alter table exchange_rates enable row level security;
alter table fees enable row level security;
alter table payment_accounts enable row level security;
alter table platform_settings enable row level security;
alter table order_status_transitions enable row level security;
alter table payment_claims enable row level security;
alter table ledger_accounts enable row level security;
alter table ledger_transactions enable row level security;
alter table ledger_entries enable row level security;

-- ============================================================
-- 2. STOCKAGE PRIVÉ DES JUSTIFICATIFS
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-proofs', 'payment-proofs', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "proofs_upload_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'payment-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "proofs_read_own_folder" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'payment-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ============================================================
-- 3. SEEDS — Rôles & permissions
-- ============================================================

insert into permissions (code, name, description) values
  ('orders.read',        'Lire les commandes',            'Consulter les commandes et leurs détails'),
  ('orders.create',      'Créer des commandes',           'Créer une demande d''achat'),
  ('orders.cancel',      'Annuler une commande',          'Annuler / rejeter une commande non confirmée'),
  ('payments.read',      'Lire les paiements',            'Consulter les soumissions et vérifications'),
  ('payments.review',    'Réviser les paiements',         'Ouvrir un dossier de vérification'),
  ('payments.confirm',   'Confirmer les paiements',       'Valider la réception financière des fonds'),
  ('payments.decide',    'Décider sur les paiements',     'Rejeter ou demander un complément (avec justification)'),
  ('transfers.execute',  'Exécuter les transferts crypto', 'Démarrer / relancer l''exécution d''un transfert'),
  ('transfers.record',   'Enregistrer les transferts',    'Enregistrer TXID, adresses et montants'),
  ('transfers.track',    'Suivre les transactions',       'Suivre les confirmations blockchain'),
  ('refunds.request',    'Demander un remboursement',     'Initier un remboursement'),
  ('refunds.approve',    'Approuver les remboursements',  'Approuver (superviseur)'),
  ('refunds.execute',    'Exécuter les remboursements',   'Marquer un remboursement comme effectué'),
  ('disputes.manage',    'Gérer les litiges',             'Ouvrir, examiner et résoudre les litiges'),
  ('kyc.review',         'Réviser le KYC',                'Examiner les vérifications d''identité'),
  ('users.read',         'Lire les utilisateurs',         'Consulter les comptes clients'),
  ('users.manage',       'Gérer les utilisateurs',        'Suspendre / réactiver un compte'),
  ('roles.manage',       'Gérer les rôles',               'Administrer rôles et permissions'),
  ('settings.manage',    'Gérer les paramètres',          'Taux, frais, comptes Mobile Money, délais'),
  ('audit.read',         'Lire les journaux d''audit',    'Consulter les audit_logs'),
  ('reports.export',     'Exporter les rapports',         'Exporter CSV et rapports financiers'),
  ('notifications.manage','Gérer les notifications',      'Paramétrer et relancer les notifications');

insert into roles (code, name, description) values
  ('ADMIN',     'Administrateur', 'Vérification des paiements, gestion des commandes et du KYC'),
  ('OPERATOR',  'Opérateur crypto', 'Exécution des transferts blockchain et suivi des confirmations'),
  ('SUPERVISOR','Superviseur',   'Contrôle des opérations sensibles, remboursements, paramètres, audit');

-- ADMIN : vérification
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.code in (
  'orders.read','orders.cancel','payments.read','payments.review','payments.confirm',
  'payments.decide','disputes.manage','kyc.review','users.read','notifications.manage'
) where r.code = 'ADMIN';

-- OPERATOR : exécution crypto
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p on p.code in (
  'orders.read','payments.read','transfers.execute','transfers.record','transfers.track'
) where r.code = 'OPERATOR';

-- SUPERVISOR : contrôle total
insert into role_permissions (role_id, permission_id)
select r.id, p.id from roles r join permissions p
where r.code = 'SUPERVISOR';

-- ============================================================
-- 4. SEEDS — Catalogue crypto & réseaux (données de démonstration)
-- ============================================================

insert into cryptocurrencies (symbol, name, decimals, min_order_amount, max_order_amount, sort_order) values
  ('BTC',  'Bitcoin',   8, 0.0001,   10,          1),
  ('ETH',  'Ethereum',  18, 0.001,    1000,        2),
  ('USDT', 'Tether USD', 6, 10,       500000,      3),
  ('USDC', 'USD Coin',  6, 10,       500000,      4),
  ('SOL',  'Solana',    9, 0.01,     10000,       5),
  ('TRX',  'TRON',      6, 100,      5000000,     6);

insert into blockchain_networks (code, name, chain_type, chain_id, explorer_base_url, confirmations_required, avg_block_seconds) values
  ('BTC',      'Bitcoin',        'BTC',   null,       'https://mempool.space/tx/',            2,   600),
  ('ETH',      'Ethereum',       'EVM',   1,          'https://etherscan.io/tx/',             12,  12),
  ('BSC',      'BNB Smart Chain','EVM',   56,         'https://bscscan.com/tx/',              15,  3),
  ('TRON',     'TRON',           'TRON',  null,       'https://tronscan.org/#/transaction/',  19,  3),
  ('POLYGON',  'Polygon',        'EVM',   137,        'https://polygonscan.com/tx/',          64,  2),
  ('SOL',      'Solana',         'SOL',   null,       'https://solscan.io/tx/',               32,  1);

insert into crypto_networks (crypto_id, network_id, min_transfer, max_transfer)
select c.id, n.id, 0, null
from cryptocurrencies c
join blockchain_networks n
on (c.symbol = 'BTC'  and n.code = 'BTC')
or (c.symbol = 'ETH'  and n.code = 'ETH')
or (c.symbol = 'TRX'  and n.code = 'TRON')
or (c.symbol = 'SOL'  and n.code = 'SOL');

insert into crypto_networks (crypto_id, network_id, contract_address, min_transfer, max_transfer)
select c.id, n.id, ca.contract, 10, null
from (values
  ('USDT', 'TRON',    'TR7NHqjeKQxGTC98A6D6q7Cpj8QQff7Bfn'),
  ('USDT', 'ETH',     '0xdAC17F958D2ee523a2206206994597C13D831ec7'),
  ('USDT', 'BSC',     '0x55d398326f99059fF775485246999027B3197955'),
  ('USDT', 'POLYGON', '0xc2132D05D31c914a87C6611C10748AEb04B58e8F'),
  ('USDC', 'ETH',     '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48'),
  ('USDC', 'POLYGON', '0x3c499c542cEF5E3811e1192ce70d8cC03d5c3359'),
  ('USDC', 'BSC',     '0x8AC76a51cc950d9822D68b83fE1Ad97B32Cd580d')
) as ca(sym, net, contract)
join cryptocurrencies c on c.symbol = ca.sym
join blockchain_networks n on n.code = ca.net;

-- ============================================================
-- 5. SEEDS — Taux, frais, Mobile Money, paramètres (DÉMO FICTIF)
--    ⚠️ Données de démonstration clairement identifiées — jamais en production.
-- ============================================================

insert into exchange_rates (crypto_id, quote_currency, rate, source)
select id, 'RWF', v.rate, 'DEMO_FICTIONAL'
from cryptocurrencies
join (values
  ('BTC',  135000000),
  ('ETH',  7200000),
  ('USDT', 1355),
  ('USDC', 1355),
  ('SOL',  210000),
  ('TRX',  420)
) as v(sym, rate) on v.sym = cryptocurrencies.symbol;

insert into fees (code, name, fee_type, percentage, fixed_amount, is_active) values
  ('PLATFORM_FEE', 'Frais de service MG-Exchange', 'PERCENTAGE', 1.50, 0, true),
  ('MIN_FEE_FLOOR', 'Frais minimum', 'FIXED', 0, 500, true);

insert into payment_methods (code, name, countries, currencies, sort_order) values
  ('MTN_MOMO',     'MTN Mobile Money',  array['RW','UG','GH','CI','CM','ZM','TZ'], array['RWF','UGX','GHS','XAF','ZMW','TZS'], 1),
  ('AIRTEL_MONEY', 'Airtel Money',      array['RW','KE','TZ','UG','NG','ZM'],      array['RWF','KES','TZS','UGX','NGN','ZMW'], 2),
  ('ORANGE_MONEY', 'Orange Money',      array['CI','SN','CM','ML','BF','GN'],      array['XAF','XOF'],                          3),
  ('MPESA',        'M-Pesa',            array['KE','TZ','MZ','CD'],                array['KES','TZS','MZN','CDF'],              4),
  ('WAVE',         'Wave',              array['SN','CI','BF','ML'],                array['XOF'],                                5);

-- Comptes bénéficiaires DÉMO (numéros fictifs)
insert into payment_accounts (payment_method_id, label, account_number, account_holder_name, country, currency, instructions)
select pm.id, v.label, v.number, 'MG Exchange Ltd', 'RW', 'RWF', v.instructions
from payment_methods pm
join (values
  ('MTN_MOMO',     'MTN MoMo — Compte principal', '+250 788 000 111',
   'Utilisez le transfert de fonds (Transfer Money). Envoyez EXACTEMENT le montant indiqué, puis déposez la référence de la transaction.'),
  ('AIRTEL_MONEY', 'Airtel Money — Compte principal', '+250 720 000 222',
   'Utilisez l''envoi d''argent vers +250 720 000 222. Envoyez EXACTEMENT le montant indiqué, puis déposez la référence de la transaction.')
) as v(method, label, number, instructions) on v.method = pm.code;

insert into platform_settings (key, value, description) values
  ('payment_deadline_minutes', '30'::jsonb,           'Délai (minutes) pour payer après création de la commande'),
  ('default_currency',         '"RWF"'::jsonb,        'Devise fiat par défaut'),
  ('min_order_fiat',           '1000'::jsonb,         'Montant minimum d''ordre en fiat'),
  ('max_order_fiat',           '5000000'::jsonb,      'Montant maximum d''ordre en fiat'),
  ('kyc_required_above_fiat',  '1000000'::jsonb,      'KYC obligatoire au-delà de ce montant'),
  ('support_email',            '"support@mg-exchange.example"'::jsonb, 'Email du support'),
  ('demo_mode',                'true'::jsonb,         'Mode démonstration (données fictives marquées)'),
  ('required_proof_types',     '["image/jpeg","image/png","image/webp"]'::jsonb, 'Formats de justificatifs acceptés'),
  ('max_proof_size_bytes',     '5242880'::jsonb,      'Taille max des justificatifs (5 Mo)');

-- ============================================================
-- 6. SEEDS — Comptes du ledger (partie double)
-- ============================================================

insert into ledger_accounts (code, name, type, currency, is_system) values
  ('1010_MOMO_CASH',          'Cash Mobile Money (bénéficiaire)', 'ASSET',    'RWF', true),
  ('1100_CRYPTO_INVENTORY',   'Stock cryptomonnaies',             'ASSET',    'RWF', true),
  ('2010_CUSTOMER_PAYABLE',   'Dettes envers les clients (crypto)','LIABILITY','RWF', true),
  ('4010_EXCHANGE_FEES',      'Revenus — frais de change',        'INCOME',   'RWF', true),
  ('5010_NETWORK_FEES',       'Frais réseau blockchain',          'EXPENSE',  'RWF', true),
  ('3000_OWNER_EQUITY',       'Capitaux propres',                 'EQUITY',   'RWF', true);
