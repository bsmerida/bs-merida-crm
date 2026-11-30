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

// properties puede pasar de 1000 filas: Supabase trunca sin avisar si no se
// pagina (ver CLAUDE.md). Sin esto, propiedades fuera de la primera página
// nunca se revisan — ni para publicar ni para retirar de Proppit.
async function leerPropiedades(db: SupabaseClient) {
  const filas: any[] = [];
  for (let desde = 0; ; desde += 1000) {
    const { data, error } = await db.from("properties").select(COLUMNS).order("id").range(desde, desde + 999);
    if (error) throw new Error(error.message);
    filas.push(...(data || []));
    if (!data || data.length < 1000) return filas;
  }
}

// Guarda proppit_listing_id/proppit_synced_at después de una llamada que ya
// tuvo éxito en Proppit. Supabase no tira excepción si el update falla (RLS,
// red, etc.) — sin revisar `error` a mano, una propiedad recién creada en
// Proppit se queda con proppit_listing_id en null y la próxima corrida la
// vuelve a crear, duplicando el anuncio. Por eso esto SIEMPRE se reporta
// como error aunque la llamada a Proppit haya salido bien.
async function guardar(db: SupabaseClient, id: string, cambios: Record<string, unknown>, errores: { id: string; mensaje: string }[]) {
  const { error } = await db.from("properties").update({ ...cambios, proppit_synced_at: new Date().toISOString() }).eq("id", id);
  if (error) errores.push({ id, mensaje: `Proppit se actualizó bien, pero no se pudo guardar en la base de datos: ${error.message}` });
}

// Con RETARDO_MS entre cada llamada, una corrida de ~270 propiedades ya toca
// el límite de 300s de Vercel. En vez de rediseñar esto como una cola en
// segundo plano, se parte en lotes con presupuesto de tiempo: cuando se
// acaba, se corta a media lista y avisa en `siguiente` desde dónde seguir.
// Quien llama (la ruta/el botón) repite la llamada con ese `desde` hasta que
// `siguiente` sale null — igual que "siguiente página" de una API paginada.
// `desde`/`siguiente` son el id de la propiedad, no un índice: cada llamada
// vuelve a leer y filtrar la lista desde la base de datos, y un índice
// numérico apuntaría a otra propiedad si algo cambió entre lote y lote
// (una nueva marcada, otra despublicada). El id de por sí ya trae el orden
// correcto porque `leerPropiedades` pagina con `.order("id")`.
type Opciones = { desde?: string; presupuestoMs?: number };

export async function sincronizarProppit(db: SupabaseClient, opciones: Opciones = {}) {
  const { desde, presupuestoMs = 250_000 } = opciones;
  const empezo = Date.now();

  // Candidatas a publicarse + las que ya estaban en Proppit y hay que revisar si retirar.
  const todas = await leerPropiedades(db);
  const props = todas.filter((p: any) => (p.publicar_proppit || p.proppit_listing_id) && (!desde || p.id >= desde));
  // Sin candidatas, ni vale la pena pedir el catálogo de amenidades.
  const mapaAmenidades = props.length ? await amenidadesPorTipo() : new Map<string, Set<string>>();

  const resultado = {
    creados: 0, actualizados: 0, eliminados: 0,
    omitidos: [] as { id: string; motivo: string }[],
    errores: [] as { id: string; mensaje: string }[],
    siguiente: null as string | null,
  };

  for (const p of props as any[]) {
    if (Date.now() - empezo > presupuestoMs) {
      resultado.siguiente = p.id;
      break;
    }
    const activa = p.publicar_proppit && p.is_published && !["Vendida", "Rentada", "Pausada"].includes(p.status);
    // Solo se frena cuando sí se llamó a la API de Proppit (crear/actualizar/
    // borrar), sea que haya salido bien o mal — si no, el retardo no cuenta
    // para el límite de escrituras/minuto y solo hace lenta la corrida.
    let llamoApi = false;
    try {
      if (!activa) {
        if (p.proppit_listing_id) {
          llamoApi = true;
          await eliminarListing(p.proppit_listing_id);
          await guardar(db, p.id, { proppit_listing_id: null }, resultado.errores);
          resultado.eliminados++;
        }
        continue;
      }

      const motivo = propiedadIncompleta(p);
      if (motivo) {
        // Si ya estaba publicada en Proppit, que quede claro que ese anuncio
        // sigue vivo con datos viejos: esta propiedad no se vuelve a tocar
        // (ni se actualiza ni se retira) hasta que se complete de nuevo.
        resultado.omitidos.push({ id: p.id, motivo: p.proppit_listing_id ? `${motivo} (sigue publicada en Proppit con datos viejos)` : motivo });
        continue;
      }

      const fotos = [...(p.images || [])].sort((a: any, b: any) => (b.is_cover ? 1 : 0) - (a.is_cover ? 1 : 0) || a.position - b.position);
      const ad = propiedadAAd(p, fotos, mapaAmenidades.get(TIPOS_PROPPIT[p.type]));

      llamoApi = true;
      if (p.proppit_listing_id) {
        await actualizarListing(p.proppit_listing_id, ad);
        await guardar(db, p.id, {}, resultado.errores);
        resultado.actualizados++;
      } else {
        const creado: any = await crearListing(ad);
        await guardar(db, p.id, { proppit_listing_id: creado.id }, resultado.errores);
        resultado.creados++;
      }
    } catch (e: any) {
      resultado.errores.push({ id: p.id, mensaje: e.body?.error || e.message });
    } finally {
      if (llamoApi) await dormir(RETARDO_MS);
    }
  }

  return resultado;
}
