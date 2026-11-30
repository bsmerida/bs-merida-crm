-- Integración por API con Proppit (distinto del feed XML: aquí nosotros
-- empujamos cada anuncio a su API). Guarda el id que Proppit asigna al
-- crear el anuncio, para poder actualizarlo o borrarlo después sin tener
-- que volver a crearlo cada vez.
-- Idempotente. Deshacer: supabase/rollback/20261130000000_proppit_listings.sql

alter table public.properties
  add column if not exists proppit_listing_id text,
  add column if not exists proppit_synced_at timestamptz;
