-- ============================================================
-- Défraiement (licence prise en charge par un coach) et mode ANCV
-- ============================================================
-- Un défraiement est une simple mention : le coach prend en charge ce qui reste
-- à payer. Le joueur reste « Dû » tant que ce montant n'est pas comptabilisé
-- comme déduit, ce qui crée alors un paiement de mode « defraiement ».
-- Le montant à déduire se recalcule tout seul (cf. la vue defraiement_etats).

alter type public.payment_mode add value if not exists 'ancv';
alter type public.payment_mode add value if not exists 'defraiement';

create table if not exists public.defraiements (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  saison_start int not null,
  coach text not null check (length(trim(coach)) > 0),
  created_at timestamptz not null default now(),
  created_by uuid references auth.users (id),
  unique (player_id, saison_start)
);

alter table public.defraiements enable row level security;

drop policy if exists "defraiements_select" on public.defraiements;
create policy "defraiements_select" on public.defraiements
  for select to authenticated using (true);
drop policy if exists "defraiements_insert" on public.defraiements;
create policy "defraiements_insert" on public.defraiements
  for insert to authenticated
  with check (public.is_admin_or_manager(auth.uid()));
drop policy if exists "defraiements_update" on public.defraiements;
create policy "defraiements_update" on public.defraiements
  for update to authenticated
  using (public.is_admin_or_manager(auth.uid()));
drop policy if exists "defraiements_delete" on public.defraiements;
create policy "defraiements_delete" on public.defraiements
  for delete to authenticated
  using (public.is_admin_or_manager(auth.uid()));

grant select, insert, update, delete on public.defraiements to authenticated;

-- « couvert » : ce que la famille a déjà réglé ou prévu (chèques à encaisser et
-- prélèvements planifiés compris ; ni impayés, ni rendus, ni échecs, ni
-- annulés). « reste » : ce que le coach a encore à prendre en charge.
create or replace view public.defraiement_etats
with (security_invoker = true) as
select
  d.id,
  d.player_id,
  d.saison_start,
  d.coach,
  d.created_at,
  coalesce(ps.licence_price, p.licence_price) as prix,
  coalesce(couvert.total, 0) as couvert,
  coalesce(deduit.total, 0) as deduit,
  greatest(
    coalesce(ps.licence_price, p.licence_price)
      - coalesce(couvert.total, 0)
      - coalesce(deduit.total, 0),
    0
  ) as reste
from public.defraiements d
join public.players p on p.id = d.player_id
left join public.player_seasons ps
  on ps.player_id = d.player_id and ps.saison_start = d.saison_start
left join lateral (
  select sum(parts.montant) as total
  from (
    select pay.amount as montant
    from public.payments pay
    where pay.player_id = d.player_id
      and pay.saison_start = d.saison_start
      and pay.mode::text not in ('cheque', 'prelevement', 'defraiement')
    union all
    select c.montant
    from public.payments pay
    join public.cheques c on c.payment_id = pay.id
    where pay.player_id = d.player_id
      and pay.saison_start = d.saison_start
      and pay.mode::text = 'cheque'
      and c.statut::text not in ('impaye', 'rendu')
    union all
    select pr.montant
    from public.payments pay
    join public.prelevements pr on pr.payment_id = pay.id
    where pay.player_id = d.player_id
      and pay.saison_start = d.saison_start
      and pay.mode::text = 'prelevement'
      and pr.statut::text in ('prevu', 'preleve')
  ) parts
) couvert on true
left join lateral (
  select sum(pay.amount) as total
  from public.payments pay
  where pay.player_id = d.player_id
    and pay.saison_start = d.saison_start
    and pay.mode::text = 'defraiement'
) deduit on true;

grant select on public.defraiement_etats to authenticated;

-- ---------- Historique : le défraiement y est tracé aussi ----------

alter table public.payment_events
  drop constraint if exists payment_events_entity_check;
alter table public.payment_events
  add constraint payment_events_entity_check
  check (entity in ('payment', 'cheque', 'prelevement', 'defraiement'));

create or replace function public.log_defraiement_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _row record := case when tg_op = 'DELETE' then old else new end;
  _name text;
begin
  -- Joueur supprimé : son défraiement part avec lui, rien à journaliser.
  if not exists (select 1 from public.players where id = _row.player_id) then
    return coalesce(new, old);
  end if;

  select coalesce(nullif(full_name, ''), email) into _name
  from public.profiles where id = auth.uid();

  insert into public.payment_events (
    player_id, payment_id, entity, action, old_data, new_data,
    changed_by, changed_by_name
  ) values (
    _row.player_id,
    _row.id,
    'defraiement',
    lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end,
    auth.uid(),
    coalesce(_name, auth.jwt() ->> 'email')
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists defraiements_log on public.defraiements;
create trigger defraiements_log
  after insert or update or delete on public.defraiements
  for each row execute function public.log_defraiement_event();
