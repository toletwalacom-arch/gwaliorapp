create table if not exists public.marketplace_company_profiles (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null unique references public.profiles (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 2 and 120),
  about text not null default '' check (char_length(about) <= 2000),
  locality text not null default 'Gwalior' check (char_length(btrim(locality)) between 2 and 80),
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.marketplace_company_profiles
  add column if not exists about text not null default '',
  add column if not exists locality text not null default 'Gwalior',
  add column if not exists contact_phone text,
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists updated_at timestamptz not null default now();

alter table public.marketplace_listings
  add column if not exists company_profile_id uuid;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.marketplace_listings'::regclass
      and conname = 'marketplace_listings_company_profile_id_fkey'
  ) then
    alter table public.marketplace_listings
      add constraint marketplace_listings_company_profile_id_fkey
      foreign key (company_profile_id)
      references public.marketplace_company_profiles (id);
  end if;
end
$$;

alter table public.marketplace_company_profiles enable row level security;
revoke all on public.marketplace_company_profiles from anon, public;
grant select, insert, update on public.marketplace_company_profiles to authenticated;

drop policy if exists "Authenticated users can view marketplace company profiles" on public.marketplace_company_profiles;
create policy "Authenticated users can view marketplace company profiles"
  on public.marketplace_company_profiles
  for select
  to authenticated
  using (true);

drop policy if exists "Business owners can create their company profile" on public.marketplace_company_profiles;
create policy "Business owners can create their company profile"
  on public.marketplace_company_profiles
  for insert
  to authenticated
  with check (owner_id = (select auth.uid()));

drop policy if exists "Business owners can update their company profile" on public.marketplace_company_profiles;
create policy "Business owners can update their company profile"
  on public.marketplace_company_profiles
  for update
  to authenticated
  using (owner_id = (select auth.uid()))
  with check (owner_id = (select auth.uid()));

drop policy if exists "Users can create their own marketplace listings" on public.marketplace_listings;
create policy "Users can create their own marketplace listings"
  on public.marketplace_listings
  for insert
  to authenticated
  with check (
    seller_id = (select auth.uid())
    and (
      company_profile_id is null
      or exists (
        select 1
        from public.marketplace_company_profiles as company
        where company.id = marketplace_listings.company_profile_id
          and company.owner_id = (select auth.uid())
      )
    )
  );

drop policy if exists "Users can update their own marketplace listings" on public.marketplace_listings;
create policy "Users can update their own marketplace listings"
  on public.marketplace_listings
  for update
  to authenticated
  using (seller_id = (select auth.uid()))
  with check (
    seller_id = (select auth.uid())
    and (
      company_profile_id is null
      or exists (
        select 1
        from public.marketplace_company_profiles as company
        where company.id = marketplace_listings.company_profile_id
          and company.owner_id = (select auth.uid())
      )
    )
  );

notify pgrst, 'reload schema';
