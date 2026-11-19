create table if not exists public.post_likes (
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (post_id, user_id)
);

create table if not exists public.post_comments (
  id uuid primary key default gen_random_uuid(),
  post_id uuid not null references public.posts (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  body text not null check (char_length(btrim(body)) between 1 and 2000),
  created_at timestamptz not null default now()
);

create index if not exists post_comments_post_created_at_idx
  on public.post_comments (post_id, created_at desc);

alter table public.post_likes enable row level security;
alter table public.post_comments enable row level security;

revoke all on public.post_likes from anon, public;
revoke all on public.post_comments from anon, public;
grant select, insert, delete on public.post_likes to authenticated;
grant select, insert, delete on public.post_comments to authenticated;

drop policy if exists "Signed-in users can read likes on visible posts" on public.post_likes;
create policy "Signed-in users can read likes on visible posts"
  on public.post_likes
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.posts p
      where p.id = post_likes.post_id
        and p.published
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Signed-in users can like visible posts" on public.post_likes;
create policy "Signed-in users can like visible posts"
  on public.post_likes
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.posts p
      where p.id = post_likes.post_id
        and p.published
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Users can remove their own likes" on public.post_likes;
create policy "Users can remove their own likes"
  on public.post_likes
  for delete
  to authenticated
  using (user_id = (select auth.uid()));

drop policy if exists "Signed-in users can read comments on visible posts" on public.post_comments;
create policy "Signed-in users can read comments on visible posts"
  on public.post_comments
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.posts p
      where p.id = post_comments.post_id
        and p.published
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Signed-in users can comment on visible posts" on public.post_comments;
create policy "Signed-in users can comment on visible posts"
  on public.post_comments
  for insert
  to authenticated
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1
      from public.posts p
      where p.id = post_comments.post_id
        and p.published
        and (select public.can_view_post(p.id))
    )
  );

drop policy if exists "Users can delete their own comments" on public.post_comments;
create policy "Users can delete their own comments"
  on public.post_comments
  for delete
  to authenticated
  using (user_id = (select auth.uid()));
