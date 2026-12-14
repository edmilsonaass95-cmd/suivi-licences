-- ============================================================
-- Équipements : packs, commandes, stocks et remises aux licenciés
-- ============================================================
-- Deux stocks distincts :
--   « articles » : ce qui a été reçu et n'est pas assemblé ;
--   « packs »    : les packs complets, prêts à distribuer.
-- Les quantités sont la somme d'un journal de mouvements, et toutes les
-- opérations passent par les fonctions ci-dessous (atomiques, sans stock
-- négatif).

create table if not exists public.equip_packs (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (length(trim(nom)) > 0),
  tailles text[] not null check (array_length(tailles, 1) > 0),
  created_at timestamptz not null default now()
);

create table if not exists public.equip_articles (
  id uuid primary key default gen_random_uuid(),
  pack_id uuid not null references public.equip_packs (id) on delete cascade,
  nom text not null check (length(trim(nom)) > 0),
  -- Nombre d'unités par pack (2 pour les paires de chaussettes).
  quantite int not null default 1 check (quantite between 1 and 20),
  photo_path text,
  ordre int not null default 0
);

create table if not exists public.equip_commandes (
  id uuid primary key default gen_random_uuid(),
  nom text not null check (length(trim(nom)) > 0),
  statut text not null default 'en_attente'
    check (statut in ('en_attente', 'recue')),
  created_at timestamptz not null default now(),
  recue_at timestamptz
);

create table if not exists public.equip_commande_lignes (
  commande_id uuid not null references public.equip_commandes (id) on delete cascade,
  article_id uuid not null references public.equip_articles (id) on delete cascade,
  taille text not null,
  quantite int not null check (quantite >= 0),
  quantite_recue int check (quantite_recue >= 0),
  primary key (commande_id, article_id, taille)
);

create table if not exists public.equip_remises (
  id uuid primary key default gen_random_uuid(),
  player_id uuid not null references public.players (id) on delete cascade,
  saison_start int not null,
  -- Un pack déjà distribué ne peut pas être supprimé.
  pack_id uuid not null references public.equip_packs (id) on delete restrict,
  taille text not null,
  complet boolean not null default false,
  updated_at timestamptz not null default now(),
  updated_by_name text,
  unique (player_id, saison_start, pack_id)
);

create table if not exists public.equip_remise_articles (
  remise_id uuid not null references public.equip_remises (id) on delete cascade,
  article_id uuid not null references public.equip_articles (id) on delete cascade,
  primary key (remise_id, article_id)
);

create table if not exists public.equip_mouvements (
  id bigint generated always as identity primary key,
  stock text not null check (stock in ('articles', 'packs')),
  pack_id uuid not null references public.equip_packs (id) on delete cascade,
  article_id uuid references public.equip_articles (id) on delete cascade,
  taille text not null,
  quantite int not null,
  motif text not null
    check (motif in ('reception', 'assemblage', 'desassemblage', 'remise')),
  remise_id uuid references public.equip_remises (id) on delete set null,
  created_by uuid default auth.uid(),
  created_at timestamptz not null default now()
);

create index if not exists equip_mouvements_stock_idx
  on public.equip_mouvements (pack_id, stock, article_id, taille);
create index if not exists equip_mouvements_remise_idx
  on public.equip_mouvements (remise_id);

-- Lecture pour les connectés ; écriture pour les administrateurs et
-- gestionnaires.
do $$
declare
  _table text;
begin
  foreach _table in array array[
    'equip_packs', 'equip_articles', 'equip_commandes',
    'equip_commande_lignes', 'equip_remises', 'equip_remise_articles',
    'equip_mouvements'
  ] loop
    execute format('alter table public.%I enable row level security', _table);
    execute format('drop policy if exists %I on public.%I', _table || '_select', _table);
    execute format(
      'create policy %I on public.%I for select to authenticated using (true)',
      _table || '_select', _table);
    execute format('drop policy if exists %I on public.%I', _table || '_write', _table);
    execute format(
      'create policy %I on public.%I for all to authenticated
         using (public.is_admin_or_manager(auth.uid()))
         with check (public.is_admin_or_manager(auth.uid()))',
      _table || '_write', _table);
    execute format('grant select, insert, update, delete on public.%I to authenticated', _table);
    execute format('revoke all on public.%I from anon', _table);
  end loop;
end $$;

create or replace view public.equip_stock
with (security_invoker = true) as
select stock, pack_id, article_id, taille, sum(quantite)::int as quantite
from public.equip_mouvements
group by stock, pack_id, article_id, taille;

grant select on public.equip_stock to authenticated;

-- ---------- Réception d'une commande ----------

create or replace function public.equip_recevoir_commande(
  _commande uuid,
  _lignes jsonb
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  _ligne record;
begin
  perform pg_advisory_xact_lock(hashtext('equipements'));

  update public.equip_commandes
  set statut = 'recue', recue_at = now()
  where id = _commande and statut = 'en_attente';
  if not found then
    raise exception 'DEJA_RECUE';
  end if;

  update public.equip_commande_lignes set quantite_recue = 0
  where commande_id = _commande;

  for _ligne in
    select (l ->> 'article_id')::uuid as article_id,
           l ->> 'taille' as taille,
           greatest((l ->> 'quantite')::int, 0) as quantite
    from jsonb_array_elements(_lignes) l
  loop
    insert into public.equip_commande_lignes
      (commande_id, article_id, taille, quantite, quantite_recue)
    values (_commande, _ligne.article_id, _ligne.taille, 0, _ligne.quantite)
    on conflict (commande_id, article_id, taille)
    do update set quantite_recue = excluded.quantite_recue;

    if _ligne.quantite > 0 then
      insert into public.equip_mouvements
        (stock, pack_id, article_id, taille, quantite, motif)
      select 'articles', a.pack_id, a.id, _ligne.taille, _ligne.quantite, 'reception'
      from public.equip_articles a
      where a.id = _ligne.article_id;
    end if;
  end loop;
end;
$$;

-- ---------- Assemblage (nombre positif) et désassemblage (négatif) ----------

create or replace function public.equip_assembler(
  _pack uuid,
  _taille text,
  _nombre int
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  _article record;
  _dispo int;
  _motif text := case when _nombre > 0 then 'assemblage' else 'desassemblage' end;
begin
  if _nombre = 0 then
    return;
  end if;
  perform pg_advisory_xact_lock(hashtext('equipements'));

  if _nombre < 0 then
    select coalesce(sum(quantite), 0) into _dispo from public.equip_mouvements
    where stock = 'packs' and pack_id = _pack and taille = _taille;
    if _dispo < -_nombre then
      raise exception 'STOCK|packs assemblés en %', _taille;
    end if;
  end if;

  for _article in
    select id, nom, quantite from public.equip_articles where pack_id = _pack
  loop
    if _nombre > 0 then
      select coalesce(sum(quantite), 0) into _dispo from public.equip_mouvements
      where stock = 'articles' and article_id = _article.id and taille = _taille;
      if _dispo < _nombre * _article.quantite then
        raise exception 'STOCK|% en %', _article.nom, _taille;
      end if;
    end if;
    insert into public.equip_mouvements
      (stock, pack_id, article_id, taille, quantite, motif)
    values ('articles', _pack, _article.id, _taille,
            -_nombre * _article.quantite, _motif);
  end loop;

  insert into public.equip_mouvements (stock, pack_id, taille, quantite, motif)
  values ('packs', _pack, _taille, _nombre, _motif);
end;
$$;

-- ---------- Remise d'un pack à un licencié ----------
-- _articles : les articles que le licencié a en sa possession après cette
-- remise (liste vide = remise annulée).

create or replace function public.equip_remettre(
  _player uuid,
  _saison int,
  _pack uuid,
  _taille text,
  _articles uuid[]
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  _remise public.equip_remises%rowtype;
  _article record;
  _total int;
  _choisis int;
  _dispo int;
  _name text;
  _depuis_pack boolean := false;
begin
  perform pg_advisory_xact_lock(hashtext('equipements'));

  select * into _remise from public.equip_remises
  where player_id = _player and saison_start = _saison and pack_id = _pack;

  select count(*), count(*) filter (where id = any(_articles))
  into _total, _choisis
  from public.equip_articles where pack_id = _pack;

  select coalesce(nullif(full_name, ''), email) into _name
  from public.profiles where id = auth.uid();

  -- Annulation ou changement de taille : tout ce qui était sorti revient.
  if _remise.id is not null and (_choisis = 0 or _remise.taille <> _taille) then
    insert into public.equip_mouvements
      (stock, pack_id, article_id, taille, quantite, motif, remise_id)
    select stock, pack_id, article_id, taille, -sum(quantite), 'remise', _remise.id
    from public.equip_mouvements
    where remise_id = _remise.id
    group by stock, pack_id, article_id, taille
    having sum(quantite) <> 0;
  end if;

  if _choisis = 0 then
    delete from public.equip_remises where id = _remise.id;
    return;
  end if;

  if _remise.id is not null and _remise.taille = _taille then
    -- Même taille : seuls les articles ajoutés ou retirés bougent.
    for _article in
      select a.id, a.nom, a.quantite,
             a.id = any(_articles) as voulu,
             exists (select 1 from public.equip_remise_articles r
                     where r.remise_id = _remise.id and r.article_id = a.id) as deja
      from public.equip_articles a where a.pack_id = _pack
    loop
      if _article.voulu = _article.deja then
        continue;
      end if;
      if _article.voulu then
        select coalesce(sum(quantite), 0) into _dispo from public.equip_mouvements
        where stock = 'articles' and article_id = _article.id and taille = _taille;
        if _dispo < _article.quantite then
          raise exception 'STOCK|% en %', _article.nom, _taille;
        end if;
      end if;
      insert into public.equip_mouvements
        (stock, pack_id, article_id, taille, quantite, motif, remise_id)
      values ('articles', _pack, _article.id, _taille,
              case when _article.voulu then -_article.quantite else _article.quantite end,
              'remise', _remise.id);
    end loop;
    update public.equip_remises
    set complet = (_choisis = _total), updated_at = now(), updated_by_name = _name
    where id = _remise.id;
  else
    insert into public.equip_remises
      (player_id, saison_start, pack_id, taille, complet, updated_by_name)
    values (_player, _saison, _pack, _taille, _choisis = _total, _name)
    on conflict (player_id, saison_start, pack_id)
    do update set taille = excluded.taille, complet = excluded.complet,
                  updated_at = now(), updated_by_name = excluded.updated_by_name
    returning * into _remise;

    -- Pack complet : on prend un pack assemblé s'il y en a un.
    if _choisis = _total then
      select coalesce(sum(quantite), 0) >= 1 into _depuis_pack
      from public.equip_mouvements
      where stock = 'packs' and pack_id = _pack and taille = _taille;
    end if;

    if _depuis_pack then
      insert into public.equip_mouvements
        (stock, pack_id, taille, quantite, motif, remise_id)
      values ('packs', _pack, _taille, -1, 'remise', _remise.id);
    else
      for _article in
        select id, nom, quantite from public.equip_articles
        where pack_id = _pack and id = any(_articles)
      loop
        select coalesce(sum(quantite), 0) into _dispo from public.equip_mouvements
        where stock = 'articles' and article_id = _article.id and taille = _taille;
        if _dispo < _article.quantite then
          raise exception 'STOCK|% en %', _article.nom, _taille;
        end if;
        insert into public.equip_mouvements
          (stock, pack_id, article_id, taille, quantite, motif, remise_id)
        values ('articles', _pack, _article.id, _taille, -_article.quantite,
                'remise', _remise.id);
      end loop;
    end if;
  end if;

  delete from public.equip_remise_articles where remise_id = _remise.id;
  insert into public.equip_remise_articles (remise_id, article_id)
  select _remise.id, id from public.equip_articles
  where pack_id = _pack and id = any(_articles);
end;
$$;

grant execute on function public.equip_recevoir_commande(uuid, jsonb) to authenticated;
grant execute on function public.equip_assembler(uuid, text, int) to authenticated;
grant execute on function public.equip_remettre(uuid, int, uuid, text, uuid[]) to authenticated;

-- ---------- Photos des articles ----------

insert into storage.buckets (id, name, public)
values ('equipements', 'equipements', false)
on conflict (id) do nothing;

drop policy if exists "equipements_storage_select" on storage.objects;
create policy "equipements_storage_select" on storage.objects
  for select to authenticated
  using (bucket_id = 'equipements');

drop policy if exists "equipements_storage_insert" on storage.objects;
create policy "equipements_storage_insert" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'equipements' and public.is_admin_or_manager(auth.uid())
  );

drop policy if exists "equipements_storage_delete" on storage.objects;
create policy "equipements_storage_delete" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'equipements' and public.is_admin_or_manager(auth.uid())
  );
