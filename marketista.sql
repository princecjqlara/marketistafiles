-- Run as the project owner in Supabase. Only the server's service role may
-- access these tables or invoke the function. The browser never calls it.
begin;

create table if not exists public.marketista_users (
  id uuid primary key default gen_random_uuid(),
  email text unique not null,
  name text not null,
  phone text not null,
  salt text not null,
  hash text not null,
  next_change date not null,
  lessons jsonb not null default '{}',
  last_lesson int,
  last_session text,
  played_at bigint,
  created_at timestamptz not null default now()
);
create table if not exists public.marketista_sessions (
  digest text primary key,
  user_id uuid not null references public.marketista_users(id) on delete cascade,
  expires timestamptz not null
);
create index if not exists marketista_sessions_user on public.marketista_sessions(user_id);
create index if not exists marketista_sessions_expiry on public.marketista_sessions(expires);
create table if not exists public.marketista_attempts (
  bucket text primary key,
  attempts int not null,
  expires timestamptz not null
);
create index if not exists marketista_attempts_expiry on public.marketista_attempts(expires);
alter table public.marketista_users add column if not exists media_credit numeric not null default 180;
alter table public.marketista_users add column if not exists media_updated timestamptz not null default now();

alter table public.marketista_users enable row level security;
alter table public.marketista_sessions enable row level security;
alter table public.marketista_attempts enable row level security;
revoke all on public.marketista_users, public.marketista_sessions, public.marketista_attempts
  from public, anon, authenticated;
grant select, insert, update, delete on public.marketista_users, public.marketista_sessions,
  public.marketista_attempts to service_role;

-- Every action is atomic across serverless instances. Only token digests,
-- salted hashes and hashed rate-limit identifiers reach the database.
create or replace function public.marketista_account(op text, args jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  u public.marketista_users;
  sid text := args->>'session';
  item text;
  n int;
  patch jsonb;
  lesson_key text;
  stale boolean := false;
begin
  if op in ('credentials', 'password_credentials') then
    delete from public.marketista_attempts where expires <= now();
    for item in select jsonb_array_elements_text(args->'buckets') loop
      insert into public.marketista_attempts as t (bucket, attempts, expires)
        values(item, 1, now()+interval '10 minutes')
        on conflict (bucket) do update set attempts=t.attempts+1
        returning attempts into n;
      if n > (case when item like 'ip:%' then 60 else 10 end) then
        return '{"status":429}';
      end if;
    end loop;
  end if;

  if op = 'logout' then
    delete from public.marketista_sessions where digest=sid;
    return '{}';
  elsif op = 'signup' then
    insert into public.marketista_users(email,name,phone,salt,hash,next_change)
      values(args->>'email',args->>'name',args->>'phone',args->>'salt',args->>'hash',
        (args->>'nextChange')::date)
      on conflict (email) do nothing returning * into u;
    if not found then return '{"status":409}'; end if;
  elsif op = 'credentials' then
    select * into u from public.marketista_users where email=args->>'email';
  elsif op = 'login' then
    select * into u from public.marketista_users
      where email=args->>'email' and hash=args->>'verified' for update;
    if not found then return '{"status":401}'; end if;
  elsif op in ('me','lookup','password_credentials','password','lesson') then
    if op in ('lesson','password') then
      select a.* into u from public.marketista_users a
        join public.marketista_sessions s on a.id=s.user_id
        where s.digest=sid and s.expires>now() for update of a;
      if not found then return '{"status":401}'; end if;
    else
      select a.* into u from public.marketista_users a
        join public.marketista_sessions s on a.id=s.user_id
        where s.digest=sid and s.expires>now();
    end if;
  else
    raise exception 'Invalid account operation';
  end if;

  if u.id is null then return '{}'; end if;
  if op in ('credentials','password_credentials') then
    return jsonb_build_object('salt',u.salt,'hash',u.hash);
  end if;
  if op = 'lookup' then
    -- Allow a burst for seeks, then refill at 2.5 times normal playback.
    if (args->>'cost')::numeric > 0 and u.next_change > (now() at time zone 'Asia/Manila')::date then
      update public.marketista_users
        set media_credit=least(180,media_credit+greatest(0,extract(epoch from now()-media_updated))*2.5)-(args->>'cost')::numeric,
          media_updated=greatest(media_updated,now())
        where id=u.id and least(180,media_credit+greatest(0,extract(epoch from now()-media_updated))*2.5)>=(args->>'cost')::numeric;
      if not found then return '{"status":429}'; end if;
    end if;
    return jsonb_build_object('name',u.name,'email',u.email,'phone',u.phone,'nextChange',u.next_change);
  end if;
  if op = 'lesson' then
    if u.next_change <= (now() at time zone 'Asia/Manila')::date then return '{"status":403}'; end if;
    lesson_key := args->>'id';
    patch := jsonb_strip_nulls(jsonb_build_object('saved',args->'saved','complete',args->'complete',
      'seconds',args->'seconds','note',args->'note'));
    if patch ? 'seconds' then
      if u.last_session=sid and u.played_at>(args->>'playedAt')::bigint then
        stale := true;
        patch := patch - 'seconds' - 'complete';
      else
        u.last_lesson := lesson_key::int;
        u.last_session := sid;
        u.played_at := (args->>'playedAt')::bigint;
      end if;
    end if;
    if patch <> '{}'::jsonb then
      patch := coalesce(u.lessons->lesson_key,
        '{"saved":false,"complete":false,"seconds":0,"note":""}'::jsonb) || patch;
      update public.marketista_users set lessons=jsonb_set(u.lessons,array[lesson_key],patch),
        last_lesson=u.last_lesson,last_session=u.last_session,played_at=u.played_at where id=u.id;
    end if;
    if stale then return '{"ok":true,"stale":true}'; end if;
    return '{"ok":true}';
  end if;
  if op = 'password' then
    if u.hash is distinct from args->>'verified' then return '{"status":401}'; end if;
    update public.marketista_users set hash=args->>'hash',salt=args->>'salt',
      next_change=(args->>'nextChange')::date where id=u.id returning * into u;
    delete from public.marketista_sessions where user_id=u.id;
  end if;
  if op in ('login','signup','password') then
    delete from public.marketista_sessions where digest=sid or expires<=now();
    insert into public.marketista_sessions(digest,user_id,expires)
      values(args->>'newSession',u.id,now()+interval '30 days');
    delete from public.marketista_attempts where bucket=args->>'reset';
  end if;
  return jsonb_build_object('name',u.name,'email',u.email,'phone',u.phone,
    'nextChange',u.next_change,'lessons',u.lessons,'lastLesson',u.last_lesson);
end;
$$;
revoke all on function public.marketista_account(text,jsonb) from public, anon, authenticated;
grant execute on function public.marketista_account(text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
