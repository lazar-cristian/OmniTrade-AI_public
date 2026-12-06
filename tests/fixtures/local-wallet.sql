-- Test fixture for isolated integration databases. Excluded from Supabase migrations.
begin;

create table public.wallet_movimenti (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  modalita text not null check (modalita in ('reale', 'demo')),
  tipo text not null check (tipo in ('deposito', 'prelievo')),
  importo numeric not null check (importo > 0 and importo < 'Infinity'::numeric),
  nota text,
  creato_il timestamptz not null default now()
);

create table public.wallet_posizioni (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  modalita text not null check (modalita in ('reale', 'demo')),
  ticker text not null check (ticker ~ '^[A-Z0-9.^=-]{1,40}$'),
  direzione text not null check (direzione in ('long', 'short')),
  quantita numeric not null check (quantita > 0 and quantita < 'Infinity'::numeric),
  prezzo_ingresso numeric not null check (prezzo_ingresso > 0 and prezzo_ingresso < 'Infinity'::numeric),
  rr_pianificato numeric check (rr_pianificato > 0 and rr_pianificato < 'Infinity'::numeric),
  stato text not null default 'aperta' check (stato in ('aperta', 'chiusa')),
  nota text,
  aperta_il timestamptz not null default now(),
  prezzo_uscita numeric check (prezzo_uscita > 0 and prezzo_uscita < 'Infinity'::numeric),
  chiusa_il timestamptz,
  pnl numeric check (pnl > '-Infinity'::numeric and pnl < 'Infinity'::numeric),
  esito text check (esito in ('vincita', 'perdita')),
  check (
    (stato = 'aperta' and chiusa_il is null and prezzo_uscita is null and pnl is null and esito is null)
    or (stato = 'chiusa' and chiusa_il is not null and prezzo_uscita is not null and pnl is not null)
  )
);

alter table public.wallet_movimenti enable row level security;
alter table public.wallet_posizioni enable row level security;
revoke all on public.wallet_movimenti, public.wallet_posizioni from anon;
grant select, insert, update, delete on public.wallet_movimenti, public.wallet_posizioni to authenticated;
create policy "Movimenti del proprietario" on public.wallet_movimenti
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
create policy "Posizioni del proprietario" on public.wallet_posizioni
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

commit;
notify pgrst, 'reload schema';
