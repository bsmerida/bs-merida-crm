// Empuja a Proppit las propiedades marcadas con "publicar_proppit" y retira
// (DELETE) las que ya se habían mandado pero dejaron de calificar (se
// despublicaron, se vendió/rentó, se les quitó el check). Guarda el id que
// Proppit asigna en properties.proppit_listing_id para poder actualizar o
// borrar sin volver a crear.
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  propiedadAAd, propiedadIncompleta, crearListing, actualizarListing, eliminarListing,
  obtenerTiposPropiedad, TIPOS_PROPPIT,
} from "@/lib/proppit";

// Límite de Proppit: ~60 escrituras/minuto para TODA la integración.
const RETARDO_MS = 1100;
const COLUMNS = `id, title, description, type, operation, price, currency, address, zone, city, state,
  lat, lng, bedrooms, bathrooms, m2_construction, m2_land, parking, development, amenities,
  is_published, status, publicar_proppit, proppit_listing_id,
  images:property_images(url, is_cover, position)`;

// Catálogo real de amenidades permitidas por tipo de propiedad. Si no se
// puede traer (sin credenciales, API caída) se sigue sincronizando todo lo
// demás sin amenidades, en vez de tronar la corrida completa por esto.
async function amenidadesPorTipo(): Promise<Map<string, Set<string>>> {
  const mapa = new Map<string, Set<string>>();
  try {
    const tipos = await obtenerTiposPropiedad();
    for (const t of tipos) mapa.set(t.id, new Set(t.amenities || []));
  } catch (e: any) {
    console.error("[proppit-sync] no se pudo traer /property-types, se omiten amenidades:", e.message);
  }
  return mapa;
}

// process.env.VITEST: Vitest lo pone solo; sin esto cada prueba tarda de más
// esperando el límite de envíos por minuto de Proppit, que no aplica aquí.
const dormir = (ms: number) => (process.env.VITEST ? Promise.resolve() : new Promise(r => setTimeout(r, ms)));

export async function sincronizarProppit(db: SupabaseClient) {
  // Trae todo y filtra en JS (son cientos de filas, no miles): candidatas a
  // publicarse + las que ya estaban en Proppit y hay que revisar si retirar.
  const { data: todas, error } = await db.from("properties").select(COLUMNS);
  if (error) throw new Error(error.message);
  const props = (todas || []).filter((p: any) => p.publicar_proppit || p.proppit_listing_id);
  const mapaAmenidades = await amenidadesPorTipo();

  const resultado = {
    creados: 0, actualizados: 0, eliminados: 0,
    omitidos: [] as { id: string; motivo: string }[],
    errores: [] as { id: string; mensaje: string }[],
  };

  for (const p of (props || []) as any[]) {
    const activa = p.publicar_proppit && p.is_published && !["Vendida", "Rentada", "Pausada"].includes(p.status);
    try {
      if (!activa) {
        if (p.proppit_listing_id) {
          await eliminarListing(p.proppit_listing_id);
          await db.from("properties").update({ proppit_listing_id: null, proppit_synced_at: new Date().toISOString() }).eq("id", p.id);
          resultado.eliminados++;
          await dormir(RETARDO_MS);
        }
        continue;
      }

      const motivo = propiedadIncompleta(p);
      if (motivo) {
        resultado.omitidos.push({ id: p.id, motivo });
        continue;
      }

      const fotos = [...(p.images || [])].sort((a: any, b: any) => (b.is_cover ? 1 : 0) - (a.is_cover ? 1 : 0) || a.position - b.position);
      const ad = propiedadAAd(p, fotos, mapaAmenidades.get(TIPOS_PROPPIT[p.type]));

      if (p.proppit_listing_id) {
        await actualizarListing(p.proppit_listing_id, ad);
        await db.from("properties").update({ proppit_synced_at: new Date().toISOString() }).eq("id", p.id);
        resultado.actualizados++;
      } else {
        const creado: any = await crearListing(ad);
        await db.from("properties").update({ proppit_listing_id: creado.id, proppit_synced_at: new Date().toISOString() }).eq("id", p.id);
        resultado.creados++;
      }
      await dormir(RETARDO_MS);
    } catch (e: any) {
      resultado.errores.push({ id: p.id, mensaje: e.body?.error || e.message });
    }
  }

  return resultado;
}
