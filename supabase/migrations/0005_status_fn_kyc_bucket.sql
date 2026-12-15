-- ============================================================
-- MG-Exchange — Migration 0005 : fonction de transition atomique, bucket KYC,
-- compte de dépassement (surpaiement)
-- ============================================================

-- Transition de statut ATOMIQUE : set_config (acteur, commentaire) + UPDATE
-- dans une même transaction. Le trigger de la base valide la transition,
-- exige le commentaire si requis, et historise automatiquement.
create or replace function app_set_order_status(
  p_order_id uuid,
  p_to order_status,
  p_actor_id uuid default null,
  p_actor_role text default 'SYSTEM',
  p_comment text default null
)
returns setof exchange_orders
language plpgsql
security definer
set search_path = public
as $$
begin
  perform set_config('app.actor_id', coalesce(p_actor_id::text, ''), true);
  perform set_config('app.actor_role', coalesce(p_actor_role, 'SYSTEM'), true);
  perform set_config('app.status_comment', coalesce(p_comment, ''), true);
  return query
    update exchange_orders
    set status = p_to
    where id = p_order_id
      and status <> p_to
    returning *;
end;
$$;

revoke execute on function app_set_order_status(uuid, order_status, uuid, text, text) from public;
revoke execute on function app_set_order_status(uuid, order_status, uuid, text, text) from anon;
revoke execute on function app_set_order_status(uuid, order_status, uuid, text, text) from authenticated;
grant execute on function app_set_order_status(uuid, order_status, uuid, text, text) to service_role;

-- Compte de dépassement pour paiements supérieurs au montant attendu
insert into ledger_accounts (code, name, type, currency, is_system) values
  ('2015_CUSTOMER_OVERPAYMENTS', 'Créances clients — surpaiements', 'LIABILITY', 'RWF', true)
on conflict (code) do nothing;

-- ============================================================
-- Stockage des documents d'identité (KYC) — bucket privé
-- ============================================================

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kyc-documents', 'kyc-documents', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "kyc_upload_own_folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'kyc-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

create policy "kyc_read_own_folder" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'kyc-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
