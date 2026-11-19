create extension if not exists pg_net with schema extensions;

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_id uuid not null constraint notifications_recipient_id_fkey
    references public.profiles (id) on delete cascade,
  actor_id uuid not null constraint notifications_actor_id_fkey
    references public.profiles (id) on delete cascade,
  kind text not null check (kind in ('like', 'comment', 'follow', 'mention')),
  post_id uuid constraint notifications_post_id_fkey
    references public.posts (id) on delete cascade,
  comment_id uuid constraint notifications_comment_id_fkey
    references public.post_comments (id) on delete set null,
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (recipient_id <> actor_id)
);

create index if not exists notifications_recipient_created_idx
  on public.notifications (recipient_id, created_at desc);
create index if not exists notifications_unread_recipient_idx
  on public.notifications (recipient_id, created_at desc)
  where read_at is null;

alter table public.notifications enable row level security;
revoke all on public.notifications from anon, public, authenticated;
grant select, update (read_at) on public.notifications to authenticated;

drop policy if exists "Users can read their notifications" on public.notifications;
create policy "Users can read their notifications"
  on public.notifications
  for select
  to authenticated
  using (recipient_id = (select auth.uid()));

drop policy if exists "Users can mark their notifications as read" on public.notifications;
create policy "Users can mark their notifications as read"
  on public.notifications
  for update
  to authenticated
  using (recipient_id = (select auth.uid()))
  with check (recipient_id = (select auth.uid()));

create table if not exists public.expo_push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null check (platform in ('ios', 'android')),
  created_at timestamptz not null default now()
);

create index if not exists expo_push_tokens_user_id_idx
  on public.expo_push_tokens (user_id);

alter table public.expo_push_tokens enable row level security;
revoke all on public.expo_push_tokens from anon, public, authenticated;

create or replace function public.register_expo_push_token(p_token text, p_platform text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := (select auth.uid());
begin
  if authenticated_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to register push notifications.';
  end if;
  if p_token !~ '^(Expo|Exponent)PushToken\[[^]]+\]$' then
    raise exception using errcode = '22023', message = 'Invalid Expo push token.';
  end if;
  if p_platform not in ('ios', 'android') then
    raise exception using errcode = '22023', message = 'Unsupported push platform.';
  end if;

  delete from public.expo_push_tokens where expo_push_tokens.token = p_token;
  insert into public.expo_push_tokens (token, user_id, platform)
  values (p_token, authenticated_user_id, p_platform);
end;
$$;

revoke all on function public.register_expo_push_token(text, text) from public, anon;
grant execute on function public.register_expo_push_token(text, text) to authenticated;

create or replace function public.unregister_expo_push_token(p_token text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  authenticated_user_id uuid := (select auth.uid());
begin
  if authenticated_user_id is null then
    raise exception using errcode = '42501', message = 'Sign in to unregister push notifications.';
  end if;

  delete from public.expo_push_tokens
  where token = p_token and user_id = authenticated_user_id;
end;
$$;

revoke all on function public.unregister_expo_push_token(text) from public, anon;
grant execute on function public.unregister_expo_push_token(text) to authenticated;

create or replace function public.create_activity_notification(
  p_recipient_id uuid,
  p_actor_id uuid,
  p_kind text,
  p_post_id uuid default null,
  p_comment_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  created_notification_id uuid;
  actor_name text;
  push_body text;
  device_token text;
begin
  if p_recipient_id is null or p_actor_id is null or p_recipient_id = p_actor_id then
    return;
  end if;

  insert into public.notifications (recipient_id, actor_id, kind, post_id, comment_id)
  values (p_recipient_id, p_actor_id, p_kind, p_post_id, p_comment_id)
  returning id into created_notification_id;

  select coalesce(nullif(profile.full_name, ''), profile.username)
  into actor_name
  from public.profiles as profile
  where profile.id = p_actor_id;

  push_body := coalesce(actor_name, 'Someone') || case p_kind
    when 'like' then ' liked your post.'
    when 'comment' then ' commented on your post.'
    when 'follow' then ' started following you.'
    when 'mention' then ' mentioned you in a comment.'
    else ' sent you an update.'
  end;

  for device_token in
    select token
    from public.expo_push_tokens
    where user_id = p_recipient_id
  loop
    begin
      perform net.http_post(
        url := 'https://exp.host/--/api/v2/push/send',
        headers := '{"Content-Type":"application/json"}'::jsonb,
        body := jsonb_build_object(
          'to', device_token,
          'title', 'Gwaliorwale',
          'body', push_body,
          'sound', 'default',
          'channelId', 'default',
          'data', jsonb_build_object(
            'notificationId', created_notification_id,
            'postId', p_post_id,
            'kind', p_kind
          )
        ),
        timeout_milliseconds := 5000
      );
    exception when others then
      raise warning 'Could not queue push notification %: %', created_notification_id, sqlerrm;
    end;
  end loop;
end;
$$;

revoke all on function public.create_activity_notification(uuid, uuid, text, uuid, uuid)
  from public, anon, authenticated;

create or replace function public.notify_post_like()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author_id uuid;
begin
  select author_id into post_author_id
  from public.posts
  where id = new.post_id and published;

  perform public.create_activity_notification(
    post_author_id,
    new.user_id,
    'like',
    new.post_id
  );
  return new;
end;
$$;

create or replace function public.notify_post_comment()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  post_author_id uuid;
  mentioned_user_id uuid;
begin
  select author_id into post_author_id
  from public.posts
  where id = new.post_id and published;

  for mentioned_user_id in
    select distinct profile.id
    from regexp_matches(new.body, '@([[:alnum:]_]+)', 'gi') as mention(parts)
    join public.profiles as profile
      on lower(profile.username) = lower(mention.parts[1])
    join public.posts as mentioned_post
      on mentioned_post.id = new.post_id
    where profile.id <> new.user_id
      and (
        mentioned_post.author_id = profile.id
        or mentioned_post.visibility = 'all'
        or (
          mentioned_post.visibility = 'selected'
          and profile.id = any(mentioned_post.audience_user_ids)
        )
        or (
          mentioned_post.visibility = 'friends'
          and exists (
            select 1
            from public.friendships as friendship
            where friendship.status = 'accepted'
              and (
                (
                  friendship.requester_id = mentioned_post.author_id
                  and friendship.addressee_id = profile.id
                )
                or (
                  friendship.addressee_id = mentioned_post.author_id
                  and friendship.requester_id = profile.id
                )
              )
          )
        )
      )
  loop
    perform public.create_activity_notification(
      mentioned_user_id,
      new.user_id,
      'mention',
      new.post_id,
      new.id
    );
  end loop;

  if post_author_id is not null
    and post_author_id <> new.user_id
    and not exists (
      select 1
      from regexp_matches(new.body, '@([[:alnum:]_]+)', 'gi') as mention(parts)
      join public.profiles as profile
        on lower(profile.username) = lower(mention.parts[1])
      where profile.id = post_author_id
    )
  then
    perform public.create_activity_notification(
      post_author_id,
      new.user_id,
      'comment',
      new.post_id,
      new.id
    );
  end if;
  return new;
end;
$$;

create or replace function public.notify_new_follower()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform public.create_activity_notification(
    new.following_id,
    new.follower_id,
    'follow'
  );
  return new;
end;
$$;

revoke all on function public.notify_post_like() from public, anon, authenticated;
revoke all on function public.notify_post_comment() from public, anon, authenticated;
revoke all on function public.notify_new_follower() from public, anon, authenticated;

drop trigger if exists notify_post_like on public.post_likes;
create trigger notify_post_like
  after insert on public.post_likes
  for each row execute function public.notify_post_like();

drop trigger if exists notify_post_comment on public.post_comments;
create trigger notify_post_comment
  after insert on public.post_comments
  for each row execute function public.notify_post_comment();

drop trigger if exists notify_new_follower on public.follows;
create trigger notify_new_follower
  after insert on public.follows
  for each row execute function public.notify_new_follower();

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
    and not exists (
      select 1
      from pg_publication_tables
      where pubname = 'supabase_realtime'
        and schemaname = 'public'
        and tablename = 'notifications'
    )
  then
    alter publication supabase_realtime add table public.notifications;
  end if;
end
$$;
