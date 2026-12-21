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
alter table public.marketista_users add column if not exists role text not null default 'student'
  check (role in ('student','subadmin','admin'));
alter table public.marketista_users add column if not exists last_active_at timestamptz;
alter table public.marketista_users add column if not exists tutorial_progress jsonb;

create table if not exists public.marketista_comments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.marketista_users on delete cascade,
  lesson int not null check (lesson between 0 and 12),
  body text not null check (length(trim(body)) > 0),
  created_at timestamptz not null default now()
);
create index if not exists marketista_comments_feed on public.marketista_comments(lesson,created_at desc,id);
create table if not exists public.marketista_reactions (
  user_id uuid not null references public.marketista_users on delete cascade,
  lesson int not null check (lesson between 0 and 12),
  reaction text not null check (reaction in ('like','love','wow')),
  primary key (lesson,user_id)
);
create table if not exists public.marketista_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.marketista_users on delete cascade,
  lesson int not null check (lesson between 0 and 12),
  stars int not null check (stars between 1 and 5),
  body text not null,
  created_at timestamptz not null default now(),
  unique (lesson,user_id)
);
create index if not exists marketista_reviews_feed on public.marketista_reviews(lesson,created_at desc,id);
create index if not exists marketista_comments_author on public.marketista_comments(user_id);
create index if not exists marketista_reactions_author on public.marketista_reactions(user_id);
create index if not exists marketista_reviews_author on public.marketista_reviews(user_id);
alter table public.marketista_comments enable row level security;
alter table public.marketista_reactions enable row level security;
alter table public.marketista_reviews enable row level security;
revoke all on public.marketista_comments,public.marketista_reactions,public.marketista_reviews from public,anon,authenticated;
grant select,insert,update,delete on public.marketista_comments,public.marketista_reactions,public.marketista_reviews to service_role;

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
  managed_id uuid;
  today date := (now() at time zone 'Asia/Manila')::date;
  lesson_no int;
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
  elsif op in ('me','lookup','password_credentials','password','lesson',
               'users','create','reset','feed','comment','react','review','activity') then
    if op in ('lesson','password','users','create','reset','feed','comment','react','review','activity') then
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
          media_updated=greatest(media_updated,now()),last_active_at=now()
        where id=u.id and least(180,media_credit+greatest(0,extract(epoch from now()-media_updated))*2.5)>=(args->>'cost')::numeric;
      if not found then return '{"status":429}'; end if;
    end if;
    return jsonb_build_object('name',u.name,'email',u.email,'phone',u.phone,'nextChange',u.next_change,'role',u.role);
  end if;
  if op in ('users','create','reset','feed','comment','react','review','activity') then
    if u.next_change <= today then return '{"status":403}'; end if;
    if op in ('users','reset') and u.role <> 'admin' then return '{"status":403}'; end if;
    if op='create' and (u.role not in ('admin','subadmin') or
        coalesce(args->>'role','') not in ('student','subadmin') or
        (u.role='subadmin' and args->>'role'<>'student')) then return '{"status":403}'; end if;
    update public.marketista_users set last_active_at=now() where id=u.id;
    if op='users' then
      return (with hits as materialized (
        select a.id,a.name,a.email,a.phone,a.role,a.created_at,a.last_active_at,a.last_lesson,a.next_change
        from public.marketista_users a
        where strpos(lower(a.name||' '||a.email),lower(coalesce(args->>'search',''))) > 0
      ), page as (
        select * from hits order by created_at desc,id limit 50 offset greatest(0,(args->>'offset')::int)
      )
      select jsonb_build_object('total',(select count(*) from hits),'users',coalesce(jsonb_agg(
        jsonb_build_object('name',p.name,'email',p.email,'phone',p.phone,'role',p.role,
          'comments',(select count(*) from public.marketista_comments where user_id=p.id),
          'reviews',(select count(*) from public.marketista_reviews where user_id=p.id),
          'reactions',(select count(*) from public.marketista_reactions where user_id=p.id),
          'createdAt',p.created_at,'lastActiveAt',p.last_active_at,'lastLesson',p.last_lesson,'needsChange',p.next_change<=today,'tutorial',a.tutorial_progress,
          'lessons',(select coalesce(jsonb_object_agg(j.key,jsonb_strip_nulls(jsonb_build_object(
            'saved',j.value->'saved','complete',j.value->'complete','seconds',j.value->'seconds',
            'completedAt',j.value->'completedAt'))),'{}'::jsonb) from jsonb_each(a.lessons) j))
          order by p.created_at desc,p.id),'[]'::jsonb)) from page p join public.marketista_users a on a.id=p.id);
    elsif op='create' then
      insert into public.marketista_users(name,email,phone,role,salt,hash,next_change)
        values(args->>'name',args->>'email',args->>'phone',args->>'role',args->>'salt',args->>'hash',today)
        on conflict (email) do nothing;
      if not found then return '{"status":409}'; end if;
    elsif op='reset' then
      update public.marketista_users set salt=args->>'salt',hash=args->>'hash',next_change=today
        where email=args->>'email' and role<>'admin' returning id into managed_id;
      if not found then return '{"status":404}'; end if;
      delete from public.marketista_sessions where user_id=managed_id;
    elsif op='activity' then
      if (args->>'lesson')::int is distinct from 12 or
         coalesce((args->>'chapter')::int,-1) not between 0 and 7 or
         coalesce((args->>'position')::numeric,-1) not between 0 and 86400 then return '{"status":400}'; end if;
      update public.marketista_users set tutorial_progress=jsonb_build_object(
        'chapter', (args->>'chapter')::int,'seconds',(args->>'position')::numeric,'updatedAt',now(),
        'finishedAt',coalesce(tutorial_progress->>'finishedAt',case when (args->>'ended')::boolean then now()::text end))
        where id=u.id;
    else
      lesson_no := (args->>'lesson')::int;
      if lesson_no is null or lesson_no not between 0 and 12 then return '{"status":400}'; end if;
      if op='comment' then
        insert into public.marketista_comments(user_id,lesson,body) values(u.id,lesson_no,args->>'text');
      elsif op='react' then
        if args->>'reaction' is null then
          delete from public.marketista_reactions where user_id=u.id and lesson=lesson_no;
        else
          insert into public.marketista_reactions(user_id,lesson,reaction) values(u.id,lesson_no,args->>'reaction')
            on conflict (lesson,user_id) do update set reaction=excluded.reaction;
        end if;
      elsif op='review' then
        insert into public.marketista_reviews(user_id,lesson,stars,body) values(u.id,lesson_no,(args->>'stars')::int,args->>'text')
          on conflict (lesson,user_id) do update set stars=excluded.stars,body=excluded.body,created_at=now();
      else
        return jsonb_build_object(
          'comments',(select coalesce(jsonb_agg(to_jsonb(c) order by c."createdAt" desc,c.id),'[]'::jsonb) from
            (select c.id,a.name,c.body as text,c.created_at as "createdAt" from public.marketista_comments c
             join public.marketista_users a on a.id=c.user_id where c.lesson=lesson_no order by c.created_at desc,c.id limit 50) c),
          'reviews',(select coalesce(jsonb_agg(to_jsonb(r) order by r."createdAt" desc,r.id),'[]'::jsonb) from
            (select r.id,a.name,r.stars,r.body as text,r.created_at as "createdAt" from public.marketista_reviews r
             join public.marketista_users a on a.id=r.user_id where r.lesson=lesson_no order by r.created_at desc,r.id limit 50) r),
          'reactions',(select jsonb_build_object('like',count(*) filter(where reaction='like'),
            'love',count(*) filter(where reaction='love'),'wow',count(*) filter(where reaction='wow'))
            from public.marketista_reactions where lesson=lesson_no),
          'myReaction',(select reaction from public.marketista_reactions where lesson=lesson_no and user_id=u.id),
          'myReview',(select jsonb_build_object('stars',stars,'text',body) from public.marketista_reviews where lesson=lesson_no and user_id=u.id));
      end if;
    end if;
    return '{"ok":true}';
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
      if patch ? 'complete' then
        if (patch->>'complete')::boolean and not coalesce((u.lessons->lesson_key->>'complete')::boolean,false) then
          patch := patch || jsonb_build_object('completedAt',now());
        elsif not (patch->>'complete')::boolean then
          patch := patch || '{"completedAt":null}'::jsonb;
        end if;
      end if;
      patch := coalesce(u.lessons->lesson_key,
        '{"saved":false,"complete":false,"seconds":0,"note":""}'::jsonb) || patch;
      update public.marketista_users set lessons=jsonb_set(u.lessons,array[lesson_key],patch),
        last_lesson=u.last_lesson,last_session=u.last_session,played_at=u.played_at,last_active_at=now() where id=u.id;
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
    update public.marketista_users set last_active_at=now() where id=u.id;
    delete from public.marketista_sessions where digest=sid or expires<=now();
    insert into public.marketista_sessions(digest,user_id,expires)
      values(args->>'newSession',u.id,now()+interval '30 days');
    delete from public.marketista_attempts where bucket=args->>'reset';
  end if;
  return jsonb_build_object('name',u.name,'email',u.email,'phone',u.phone,
    'nextChange',u.next_change,'lessons',u.lessons,'lastLesson',u.last_lesson,'role',u.role);
end;
$$;
revoke all on function public.marketista_account(text,jsonb) from public, anon, authenticated;
grant execute on function public.marketista_account(text,jsonb) to service_role;
notify pgrst, 'reload schema';
commit;
