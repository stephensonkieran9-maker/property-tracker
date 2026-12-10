-- Offers portal: why an offer was lost (added 10 Dec 2026). Run once in the Supabase SQL Editor
-- (the keapr-training project), after portal_offers.sql and portal_worth.sql. Safe to run again.
-- Adds one column and one index to public.offers. Nothing else changes.

alter table public.offers add column if not exists lost_reason text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'offers_lost_reason_check') then
    alter table public.offers add constraint offers_lost_reason_check
      check (lost_reason is null or lost_reason in ('price', 'dates', 'location', 'property', 'competitor', 'terms', 'no_reply', 'other'));
  end if;
end $$;

-- The "Lost by location" page reads offers by when they were marked won or lost.
create index if not exists offers_outcome_at_idx on public.offers (outcome_at desc) where outcome in ('won', 'lost');
