-- ============================================================
-- Demandes de paiement envoyées par les familles
-- ============================================================
-- Le formulaire public ne peut que DÉPOSER une demande, via la fonction
-- soumettre_demande. Il ne peut rien lire. Rien n'arrive sur la fiche d'un
-- licencié tant que le bureau n'a pas validé la demande.

create table if not exists public.demandes_paiement (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  payload jsonb not null,
  statut text not null default 'en_attente'
    check (statut in ('en_attente', 'validee', 'refusee')),
  traitee_par uuid references auth.users (id),
  traitee_par_nom text,
  traitee_at timestamptz,
  erreur text
);

create index if not exists demandes_paiement_statut_idx
  on public.demandes_paiement (statut, created_at);

alter table public.demandes_paiement enable row level security;

drop policy if exists "demandes_select" on public.demandes_paiement;
create policy "demandes_select" on public.demandes_paiement
  for select to authenticated using (true);
drop policy if exists "demandes_update" on public.demandes_paiement;
create policy "demandes_update" on public.demandes_paiement
  for update to authenticated
  using (public.is_admin_or_manager(auth.uid()));
drop policy if exists "demandes_delete" on public.demandes_paiement;
create policy "demandes_delete" on public.demandes_paiement
  for delete to authenticated
  using (public.is_admin_or_manager(auth.uid()));

revoke all on public.demandes_paiement from anon;
revoke insert on public.demandes_paiement from authenticated;
grant select, update, delete on public.demandes_paiement to authenticated;

create or replace function public.soumettre_demande(_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  _id uuid;
begin
  -- Garde-fous : la fonction est appelable sans être connecté.
  if _payload is null
     or pg_column_size(_payload) > 10000
     or jsonb_typeof(_payload -> 'licencies') is distinct from 'array'
     or jsonb_array_length(_payload -> 'licencies') not between 1 and 4
  then
    raise exception 'DEMANDE_INVALIDE';
  end if;

  if (select count(*) from public.demandes_paiement
      where created_at > now() - interval '10 minutes') >= 40
     or (select count(*) from public.demandes_paiement
         where statut = 'en_attente') >= 500
  then
    raise exception 'TROP_DE_DEMANDES';
  end if;

  insert into public.demandes_paiement (payload)
  values (_payload)
  returning id into _id;
  return _id;
end;
$$;

revoke all on function public.soumettre_demande(jsonb) from public;
grant execute on function public.soumettre_demande(jsonb) to anon, authenticated;
