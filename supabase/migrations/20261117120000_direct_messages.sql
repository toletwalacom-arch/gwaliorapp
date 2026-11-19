create table if not exists public.direct_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  body text not null default '' check (char_length(body) <= 5000),
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  check (sender_id <> recipient_id),
  check (char_length(btrim(body)) > 0 or jsonb_array_length(attachments) > 0)
);

create index if not exists direct_messages_sender_created_idx
  on public.direct_messages (sender_id, created_at desc);
create index if not exists direct_messages_recipient_created_idx
  on public.direct_messages (recipient_id, created_at desc);

alter table public.direct_messages enable row level security;
revoke all on public.direct_messages from anon, public;
grant select, insert, delete on public.direct_messages to authenticated;

drop policy if exists "Participants can read their direct messages" on public.direct_messages;
create policy "Participants can read their direct messages"
  on public.direct_messages
  for select
  to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));

drop policy if exists "Users can send direct messages" on public.direct_messages;
create policy "Users can send direct messages"
  on public.direct_messages
  for insert
  to authenticated
  with check (
    sender_id = (select auth.uid())
    and recipient_id <> (select auth.uid())
  );

drop policy if exists "Senders can delete their own messages" on public.direct_messages;
create policy "Senders can delete their own messages"
  on public.direct_messages
  for delete
  to authenticated
  using (sender_id = (select auth.uid()));

create or replace function public.mark_direct_messages_read(other_user_id uuid)
returns void
language sql
security definer
set search_path = ''
as $$
  update public.direct_messages
  set read_at = now()
  where sender_id = other_user_id
    and recipient_id = (select auth.uid())
    and read_at is null;
$$;

revoke all on function public.mark_direct_messages_read(uuid) from public, anon;
grant execute on function public.mark_direct_messages_read(uuid) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit)
values ('message-media', 'message-media', false, 26214400)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit;

drop policy if exists "Senders can upload their message media" on storage.objects;
create policy "Senders can upload their message media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'message-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and exists (
      select 1
      from public.profiles p
      where p.id::text = (storage.foldername(name))[2]
    )
  );

drop policy if exists "Participants can read their message media" on storage.objects;
create policy "Participants can read their message media"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'message-media'
    and exists (
      select 1
      from public.direct_messages m
      where m.sender_id::text = (storage.foldername(name))[1]
        and m.recipient_id::text = (storage.foldername(name))[2]
        and m.attachments @> jsonb_build_array(jsonb_build_object('path', name))
        and (select auth.uid()) in (m.sender_id, m.recipient_id)
    )
  );

drop policy if exists "Senders can delete their message media" on storage.objects;
create policy "Senders can delete their message media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'message-media'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
