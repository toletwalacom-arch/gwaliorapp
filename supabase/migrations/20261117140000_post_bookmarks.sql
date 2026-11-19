create table if not exists public.post_bookmarks (
  user_id uuid not null references auth.users (id) on delete cascade,
  post_id uuid not null references public.posts (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, post_id)
);

create index if not exists post_bookmarks_user_created_idx
  on public.post_bookmarks (user_id, created_at desc);

alter table public.post_bookmarks enable row level security;
revoke all on public.post_bookmarks from anon, public;
grant select, insert, delete on public.post_bookmarks to authenticated;

drop policy if exists "Users can view their post bookmarks" on public.post_bookmarks;
create policy "Users can view their post bookmarks"
  on public.post_bookmarks
  for select
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Users can bookmark visible allowed posts" on public.post_bookmarks;
create policy "Users can bookmark visible allowed posts"
  on public.post_bookmarks
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.posts p
      where p.id = post_bookmarks.post_id
        and p.published
        and p.allow_bookmarks
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Users can remove their post bookmarks" on public.post_bookmarks;
create policy "Users can remove their post bookmarks"
  on public.post_bookmarks
  for delete
  to authenticated
  using (user_id = (select auth.uid()));
