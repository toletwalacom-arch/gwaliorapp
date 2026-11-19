create table if not exists public.friendships (
  requester_id uuid not null references auth.users (id) on delete cascade,
  addressee_id uuid not null references auth.users (id) on delete cascade,
  status text not null default 'pending'
    check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (requester_id, addressee_id),
  check (requester_id <> addressee_id)
);

alter table public.friendships enable row level security;

grant select, insert on public.friendships to authenticated;
revoke update on public.friendships from authenticated;
grant update (status) on public.friendships to authenticated;

drop policy if exists "Users can view their friendships" on public.friendships;
create policy "Users can view their friendships"
  on public.friendships
  for select
  to authenticated
  using ((select auth.uid()) in (requester_id, addressee_id));

drop policy if exists "Users can send friend requests" on public.friendships;
create policy "Users can send friend requests"
  on public.friendships
  for insert
  to authenticated
  with check (
    requester_id = (select auth.uid())
    and status = 'pending'
  );

drop policy if exists "Recipients can accept friend requests" on public.friendships;
create policy "Recipients can accept friend requests"
  on public.friendships
  for update
  to authenticated
  using (
    addressee_id = (select auth.uid())
    and status = 'pending'
  )
  with check (
    addressee_id = (select auth.uid())
    and status = 'accepted'
  );

drop policy if exists "Authenticated users can view profile names" on public.profiles;
create policy "Authenticated users can view profile names"
  on public.profiles
  for select
  to authenticated
  using (true);

create table if not exists public.posts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  body text not null default '',
  media jsonb not null default '[]'::jsonb
    check (jsonb_typeof(media) = 'array'),
  visibility text not null default 'all'
    check (visibility in ('all', 'friends', 'private', 'selected')),
  published boolean not null default false,
  audience_user_ids uuid[] not null default '{}',
  latitude double precision,
  longitude double precision,
  allow_bookmarks boolean not null default true,
  created_at timestamptz not null default now(),
  check (body <> '' or jsonb_array_length(media) > 0),
  check (
    (visibility = 'selected' and cardinality(audience_user_ids) between 1 and 10)
    or (visibility <> 'selected' and cardinality(audience_user_ids) = 0)
  ),
  check (
    (latitude is null and longitude is null)
    or (
      latitude between -90 and 90
      and longitude between -180 and 180
    )
  )
);

alter table public.posts
  add column if not exists published boolean not null default false;

alter table public.posts
  alter column author_id set default auth.uid();

create or replace function public.set_post_author_from_auth()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.author_id := (select auth.uid());
  if new.author_id is null then
    raise exception using
      errcode = '42501',
      message = 'You must be signed in to create a post.';
  end if;
  return new;
end;
$$;

revoke all on function public.set_post_author_from_auth() from public, anon, authenticated;

drop trigger if exists set_post_author_from_auth on public.posts;
create trigger set_post_author_from_auth
  before insert on public.posts
  for each row
  execute function public.set_post_author_from_auth();

create index if not exists posts_created_at_idx on public.posts (created_at desc);
create index if not exists posts_author_created_at_idx on public.posts (author_id, created_at desc);

alter table public.posts enable row level security;

grant select, insert, update, delete on public.posts to authenticated;
grant select, insert on public.posts to anon;

create or replace function public.can_view_post(candidate_post_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.posts p
    where p.id = candidate_post_id
      and (
        p.author_id = (select auth.uid())
        or (
          p.published
          and case p.visibility
            when 'all' then true
            when 'selected' then
              (select auth.uid()) = any(p.audience_user_ids)
            when 'friends' then exists (
              select 1
              from public.friendships f
              where f.status = 'accepted'
                and (
                  (f.requester_id = p.author_id and f.addressee_id = (select auth.uid()))
                  or (f.addressee_id = p.author_id and f.requester_id = (select auth.uid()))
                )
            )
            else false
          end
        )
      )
  );
$$;

revoke all on function public.can_view_post(uuid) from public;
grant execute on function public.can_view_post(uuid) to authenticated;

drop policy if exists "Users can read visible posts" on public.posts;
create policy "Users can read visible posts"
  on public.posts
  for select
  to public
  using (
    (select auth.uid()) is not null
    and (
      author_id = (select auth.uid())
      or (
        published
        and case visibility
          when 'all' then true
          when 'selected' then
            (select auth.uid()) = any(audience_user_ids)
          when 'friends' then exists (
            select 1
            from public.friendships f
            where f.status = 'accepted'
              and (
                (f.requester_id = author_id and f.addressee_id = (select auth.uid()))
                or (f.addressee_id = author_id and f.requester_id = (select auth.uid()))
              )
            )
          else false
        end
      )
    )
  );

drop policy if exists "Users can publish their own posts" on public.posts;
create policy "Users can publish their own posts"
  on public.posts
  for insert
  to public
  with check (
    (select auth.uid()) is not null
    and author_id = (select auth.uid())
  );

drop policy if exists "Authors can update their posts" on public.posts;
create policy "Authors can update their posts"
  on public.posts
  for update
  to authenticated
  using (author_id = (select auth.uid()))
  with check (author_id = (select auth.uid()));

drop policy if exists "Authors can delete their posts" on public.posts;
create policy "Authors can delete their posts"
  on public.posts
  for delete
  to authenticated
  using (author_id = (select auth.uid()));

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'post-media',
  'post-media',
  false,
  52428800,
  array['image/*', 'video/*', 'audio/*']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Authors can upload their post media" on storage.objects;
create policy "Authors can upload their post media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.posts p
      where p.id::text = (storage.foldername(name))[2]
        and p.author_id = (select auth.uid())
    )
  );

drop policy if exists "Users can read visible post media" on storage.objects;
create policy "Users can read visible post media"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'post-media'
    and exists (
      select 1
      from public.posts p
      where p.id::text = (storage.foldername(name))[2]
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Authors can delete their post media" on storage.objects;
create policy "Authors can delete their post media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'post-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
