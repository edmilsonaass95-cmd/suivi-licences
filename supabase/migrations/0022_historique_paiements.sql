-- ============================================================
-- Historique des paiements (qui, quand, quoi) et chèques rendus
-- ============================================================
-- Toute création, modification ou suppression d'un paiement, d'un chèque ou
-- d'une échéance de prélèvement est journalisée par la base elle-même : aucun
-- écran de l'application ne peut l'oublier, ni modifier le journal ensuite.

-- Chèque rendu à la famille (remplacé par un autre règlement, ou repris) : il
-- reste visible sur la fiche mais ne compte plus comme réglé.
alter type public.cheque_statut add value if not exists 'rendu';

create table if not exists public.payment_events (
  id bigint generated always as identity primary key,
  -- Pas de clé étrangère : l'historique survit à la suppression d'un paiement.
  player_id uuid not null,
  payment_id uuid not null,
  entity text not null check (entity in ('payment', 'cheque', 'prelevement')),
  action text not null check (action in ('insert', 'update', 'delete')),
  old_data jsonb,
  new_data jsonb,
  -- Changement fait par l'application (date d'encaissement dépassée).
  automatic boolean not null default false,
  changed_by uuid,
  changed_by_name text,
  changed_at timestamptz not null default now()
);

create index if not exists payment_events_player_idx
  on public.payment_events (player_id, changed_at desc);

alter table public.payment_events enable row level security;

-- Lecture pour les utilisateurs connectés ; aucune écriture directe (seuls les
-- déclencheurs ci-dessous écrivent).
drop policy if exists "payment_events_select" on public.payment_events;
create policy "payment_events_select" on public.payment_events
  for select to authenticated
  using (true);

revoke insert, update, delete on public.payment_events from anon, authenticated;
grant select on public.payment_events to authenticated;

create or replace function public.log_payment_event()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  _old jsonb := case when tg_op = 'INSERT' then null else to_jsonb(old) end;
  _new jsonb := case when tg_op = 'DELETE' then null else to_jsonb(new) end;
  _row jsonb := coalesce(_new, _old);
  _entity text := case tg_table_name
    when 'payments' then 'payment'
    when 'cheques' then 'cheque'
    else 'prelevement'
  end;
  _payment_id uuid;
  _player_id uuid;
  _name text;
begin
  if tg_op = 'UPDATE' and _old = _new then
    return new;
  end if;

  if tg_table_name = 'payments' then
    _payment_id := (_row ->> 'id')::uuid;
    _player_id := (_row ->> 'player_id')::uuid;
    -- Un paiement supprimé emporte ses chèques et échéances : on les garde avec.
    if tg_op = 'DELETE' then
      _old := _old || jsonb_build_object(
        'cheques',
        coalesce((select jsonb_agg(to_jsonb(c)) from public.cheques c
                  where c.payment_id = _payment_id), '[]'::jsonb),
        'prelevements',
        coalesce((select jsonb_agg(to_jsonb(p)) from public.prelevements p
                  where p.payment_id = _payment_id), '[]'::jsonb)
      );
    end if;
  else
    _payment_id := (_row ->> 'payment_id')::uuid;
    select player_id into _player_id from public.payments where id = _payment_id;
    -- Suppression en cascade : déjà journalisée avec le paiement.
    if _player_id is null then
      return coalesce(new, old);
    end if;
  end if;

  select coalesce(nullif(full_name, ''), email) into _name
  from public.profiles where id = auth.uid();

  insert into public.payment_events (
    player_id, payment_id, entity, action, old_data, new_data,
    automatic, changed_by, changed_by_name
  ) values (
    _player_id, _payment_id, _entity, lower(tg_op), _old, _new,
    coalesce(current_setting('app.automatic', true), '') = 'on',
    auth.uid(),
    coalesce(_name, auth.jwt() ->> 'email')
  );

  return coalesce(new, old);
end;
$$;

drop trigger if exists payments_log_change on public.payments;
create trigger payments_log_change
  after insert or update on public.payments
  for each row execute function public.log_payment_event();

drop trigger if exists payments_log_delete on public.payments;
create trigger payments_log_delete
  before delete on public.payments
  for each row execute function public.log_payment_event();

drop trigger if exists cheques_log on public.cheques;
create trigger cheques_log
  after insert or update or delete on public.cheques
  for each row execute function public.log_payment_event();

drop trigger if exists prelevements_log on public.prelevements;
create trigger prelevements_log
  after insert or update or delete on public.prelevements
  for each row execute function public.log_payment_event();

-- Passage automatique en « encaissé » / « prélevé » une fois la date dépassée,
-- marqué comme tel dans l'historique (au lieu d'être attribué à la personne qui
-- se trouve ouvrir une page à ce moment-là).
create or replace function public.sync_overdue_statuts()
returns void
language plpgsql
security invoker
set search_path = public
as $$
begin
  perform set_config('app.automatic', 'on', true);

  update public.cheques
  set statut = 'encaisse'
  where statut = 'a_encaisser' and date_encaissement < current_date;

  -- Les échéances importées gardent le statut de la plateforme.
  update public.prelevements
  set statut = 'preleve'
  where statut = 'prevu'
    and reference_externe is null
    and date_prelevement < current_date;

  perform set_config('app.automatic', 'off', true);
end;
$$;

grant execute on function public.sync_overdue_statuts() to authenticated;
