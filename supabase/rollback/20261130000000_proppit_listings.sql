-- DESHACER 20261130000000_proppit_listings.sql
alter table public.properties
  drop column if exists proppit_listing_id,
  drop column if exists proppit_synced_at;
