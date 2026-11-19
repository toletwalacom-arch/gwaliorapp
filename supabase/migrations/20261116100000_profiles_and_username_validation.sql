create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text not null,
  username text not null
    check (username ~ '^[a-z0-9_]{3,24}$'),
  created_at timestamptz not null default now()
);

create unique index profiles_username_unique
  on public.profiles (username);

alter table public.profiles enable row level security;

grant select on public.profiles to authenticated;

create policy "Users can read their own profile"
  on public.profiles
  for select
  to authenticated
  using ((select auth.uid()) = id);

create or replace function public.is_username_available(candidate_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select lower(btrim(candidate_username)) ~ '^[a-z0-9_]{3,24}$'
    and not exists (
      select 1
      from public.profiles
      where username = lower(btrim(candidate_username))
    );
$$;

revoke all on function public.is_username_available(text) from public;
grant execute on function public.is_username_available(text) to anon, authenticated;

create or replace function public.create_profile_after_email_confirmation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  profile_username text := lower(btrim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  profile_full_name text := btrim(coalesce(new.raw_user_meta_data ->> 'full_name', ''));
begin
  if tg_op = 'INSERT' and new.email_confirmed_at is not null then
    raise exception using
      errcode = '23514',
      message = 'Email confirmation must be enabled before creating accounts.';
  end if;

  if tg_op = 'UPDATE'
    and new.email_confirmed_at is not null
    and old.email_confirmed_at is null then
    if profile_username !~ '^[a-z0-9_]{3,24}$' or profile_full_name = '' then
      raise exception using
        errcode = '23514',
        message = 'A valid username and name are required to create a profile.';
    end if;

    begin
      insert into public.profiles (id, full_name, username)
      values (new.id, profile_full_name, profile_username);
    exception
      when unique_violation then
        raise exception using
          errcode = '23505',
          message = 'Username is already taken. Choose another one.';
    end;
  end if;

  return new;
end;
$$;

revoke all on function public.create_profile_after_email_confirmation() from public, anon, authenticated;

create trigger create_profile_after_email_confirmation
  after insert or update of email_confirmed_at on auth.users
  for each row
  execute function public.create_profile_after_email_confirmation();
