-- Migration "kq_comments": guest comments on nominees.
-- * One comment per phone per nominee (editing replaces it). 1–200 characters, optional name up to 30.
-- * Phones read through RPCs only; device ids are never returned to other phones.
-- * kq_settings.crev counts comment changes so phones can poll counts cheaply (returns only {crev} when unchanged).
-- * Organizer (PIN) can list, delete one, delete all, and switch comments on or off.
-- * Abuse limits: 3 s cooldown per phone, 2,000 comment writes per 5 minutes for everyone.
-- Comments are removed automatically when their nominee is removed.

create table if not exists public.kq_comments (
  id uuid primary key default gen_random_uuid(),
  nominee_id uuid not null references public.kq_nominees(id) on delete cascade,
  device_id uuid not null,
  author text not null default '',
  body text not null check (char_length(body) between 1 and 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (nominee_id, device_id)
);
create index if not exists kq_comments_nominee_at on public.kq_comments (nominee_id, updated_at desc);
create index if not exists kq_comments_device_at on public.kq_comments (device_id, updated_at desc);
create index if not exists kq_comments_at on public.kq_comments (updated_at desc);
alter table public.kq_comments enable row level security;   -- no policies: RPC access only
revoke all on public.kq_comments from anon, authenticated;

alter table public.kq_settings add column if not exists crev bigint not null default 1;
alter table public.kq_settings add column if not exists comments_on boolean not null default true;

create or replace function public.kq_bump_crev() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update kq_settings set crev = crev + 1 where id = 1;
  return null;
end $$;
drop trigger if exists kq_comments_crev on public.kq_comments;
create trigger kq_comments_crev after insert or update or delete on public.kq_comments
  for each statement execute function public.kq_bump_crev();

-- Counts per nominee for the cards. Returns only {crev} when nothing changed since p_crev.
create or replace function public.kq_comment_counts(p_crev bigint default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select case when p_crev is not null and p_crev = s.crev then jsonb_build_object('crev', s.crev)
  else jsonb_build_object(
    'crev', s.crev,
    'on', s.comments_on,
    'counts', coalesce((select jsonb_object_agg(nominee_id, n) from (select nominee_id, count(*) n from kq_comments group by nominee_id) x), '{}'::jsonb)
  ) end
  from kq_settings s where s.id = 1;
$$;

-- Newest 100 comments for one nominee; "mine" marks this phone's comment.
create or replace function public.kq_comments_for(p_nominee uuid, p_device uuid default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'on', (select comments_on from kq_settings where id = 1),
    'total', (select count(*) from kq_comments where nominee_id = p_nominee),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'author', c.author, 'body', c.body, 'at', c.updated_at, 'mine', c.device_id = p_device) order by (c.device_id = p_device) desc, c.updated_at desc)
              from (select * from kq_comments where nominee_id = p_nominee order by (device_id = p_device) desc, updated_at desc limit 100) c), '[]'::jsonb));
$$;

create or replace function public.kq_comment(p_device uuid, p_nominee uuid, p_author text, p_body text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_body text := btrim(regexp_replace(coalesce(p_body, ''), '\s+', ' ', 'g'));
        v_author text := left(btrim(regexp_replace(coalesce(p_author, ''), '\s+', ' ', 'g')), 30);
begin
  if p_device is null or not exists (select 1 from kq_nominees where id = p_nominee) then
    return jsonb_build_object('ok', false, 'error', 'invalid');
  end if;
  if not (select comments_on from kq_settings where id = 1) then return jsonb_build_object('ok', false, 'error', 'comments_off'); end if;
  if char_length(v_body) < 1 then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if char_length(v_body) > 200 then return jsonb_build_object('ok', false, 'error', 'too_long'); end if;
  if exists (select 1 from kq_comments where device_id = p_device and updated_at > now() - interval '3 seconds')
     or (select count(*) from kq_comments where updated_at > now() - interval '5 minutes') >= 2000 then
    return jsonb_build_object('ok', false, 'error', 'slow_down');
  end if;
  insert into kq_comments (nominee_id, device_id, author, body) values (p_nominee, p_device, v_author, v_body)
  on conflict (nominee_id, device_id) do update set author = excluded.author, body = excluded.body, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.kq_uncomment(p_device uuid, p_nominee uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
begin
  delete from kq_comments where device_id = p_device and nominee_id = p_nominee;
  return jsonb_build_object('ok', true);
end $$;

-- ---------- organizer ----------
create or replace function public.kq_admin_comments(p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := kq_check_pin(p_pin);
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  return jsonb_build_object('ok', true,
    'on', (select comments_on from kq_settings where id = 1),
    'total', (select count(*) from kq_comments),
    'items', coalesce((select jsonb_agg(jsonb_build_object('id', c.id, 'nominee', n.name, 'category', n.category, 'author', c.author, 'body', c.body, 'at', c.updated_at) order by c.updated_at desc)
              from (select * from kq_comments order by updated_at desc limit 300) c join kq_nominees n on n.id = c.nominee_id), '[]'::jsonb));
end $$;

create or replace function public.kq_admin_delete_comment(p_pin text, p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := kq_check_pin(p_pin);
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  delete from kq_comments where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.kq_admin_clear_comments(p_pin text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := kq_check_pin(p_pin); v_n int;
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  delete from kq_comments where true;
  get diagnostics v_n = row_count;
  return jsonb_build_object('ok', true, 'deleted', v_n);
end $$;

create or replace function public.kq_admin_set_comments(p_pin text, p_on boolean)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v text := kq_check_pin(p_pin);
begin
  if v <> 'ok' then return jsonb_build_object('ok', false, 'error', v); end if;
  update kq_settings set comments_on = coalesce(p_on, true), crev = crev + 1 where id = 1;
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.kq_bump_crev() from public, anon, authenticated;
revoke all on function public.kq_comment_counts(bigint), public.kq_comments_for(uuid, uuid), public.kq_comment(uuid, uuid, text, text),
  public.kq_uncomment(uuid, uuid), public.kq_admin_comments(text), public.kq_admin_delete_comment(text, uuid),
  public.kq_admin_clear_comments(text), public.kq_admin_set_comments(text, boolean) from public;
grant execute on function public.kq_comment_counts(bigint), public.kq_comments_for(uuid, uuid), public.kq_comment(uuid, uuid, text, text),
  public.kq_uncomment(uuid, uuid), public.kq_admin_comments(text), public.kq_admin_delete_comment(text, uuid),
  public.kq_admin_clear_comments(text), public.kq_admin_set_comments(text, boolean) to anon, authenticated;
