// Cliente + mapeo para la API de Proppit (push: nosotros les mandamos cada
// anuncio, a diferencia del feed XML de lib/portal-feed.ts donde los portales
// jalan los datos). Docs: https://real-time.proppit.com/api/v2/docs
import { FEED_PROVIDER } from "@/lib/portal-feed";

const TOKEN_BASE = "https://real-time.proppit.com/api/v2";
const LISTINGS_BASE = "https://real-time.proppit.com/api";
const PAIS = "MX";

// Nuestros tipos (español) → los que pide Proppit. "Local" y "Bodega" son la
// mejor suposición a partir del ejemplo de la documentación (MX incluye
// "commercial" e "industrial unit" entre sus tipos); falta confirmarlo contra
// [GET] /proppit/MX/property-types en cuanto haya credenciales.
export const TIPOS_PROPPIT: Record<string, string> = {
  Casa: "house",
  Departamento: "apartment",
  Terreno: "land",
  Oficina: "office",
  Local: "commercial",
  Bodega: "industrial unit",
};

// Property types para los que, además de floorArea, se puede/debe mandar
// totalArea (m² de terreno) según la documentación.
const TIPOS_CON_TERRENO = new Set(["Casa", "Local", "Bodega"]);

let tokenCache: { token: string; expira: number } | null = null;

async function obtenerToken(): Promise<string> {
  const ahora = Math.floor(Date.now() / 1000);
  if (tokenCache && tokenCache.expira - 60 > ahora) return tokenCache.token;

  const user = process.env.PROPPIT_USER;
  const password = process.env.PROPPIT_PASSWORD;
  if (!user || !password) throw new Error("Faltan PROPPIT_USER/PROPPIT_PASSWORD en las variables de entorno");

  const res = await fetch(`${TOKEN_BASE}/token`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ user, password }),
  });
  if (!res.ok) throw new Error(`Proppit token: ${res.status} ${(await res.text()).slice(0, 300)}`);
  const data = await res.json();
  tokenCache = { token: data.token, expira: data.expiration };
  return data.token;
}

async function llamar(base: string, path: string, opciones: RequestInit = {}) {
  const token = await obtenerToken();
  const res = await fetch(`${base}${path}`, {
    ...opciones,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}`, ...opciones.headers },
  });
  if (res.status === 204) return null;
  const texto = await res.text();
  // Un 502/504 de un proxy intermedio puede traer HTML en vez de JSON — que
  // no se pueda parsear no debe tapar el status real con un SyntaxError.
  let data: any = null;
  try {
    data = texto ? JSON.parse(texto) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const error: any = new Error(data?.error || `Proppit respondió ${res.status}: ${texto.slice(0, 300)}`);
    error.status = res.status;
    error.body = data;
    throw error;
  }
  return data;
}

// ── Publisher (agencia) — se crea/actualiza una sola vez, a mano ──
export type DatosPublisher = { id: string; name: string; email: string; phone: string };

export const crearPublisher = (datos: DatosPublisher) =>
  llamar(TOKEN_BASE, `/proppit/${PAIS}/publishers`, { method: "POST", body: JSON.stringify(datos) });

export const actualizarPublisher = (id: string, datos: Omit<DatosPublisher, "id">) =>
  llamar(TOKEN_BASE, `/proppit/${PAIS}/publishers/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(datos) });

export const obtenerPublisher = (id: string) =>
  llamar(TOKEN_BASE, `/proppit/${PAIS}/publishers/${encodeURIComponent(id)}`, { method: "GET" });

// Catálogo real de Proppit (amenidades/nearbyLocations/rules permitidos por
// tipo de propiedad). Se usa para filtrar las amenidades antes de mandarlas:
// mandar una que Proppit no reconoce para ese tipo rechaza el anuncio
// completo, así que es más seguro no adivinar la lista permitida.
export const obtenerTiposPropiedad = (): Promise<{ id: string; amenities?: string[] }[]> =>
  llamar(TOKEN_BASE, `/proppit/${PAIS}/property-types`, { method: "GET" });

// ── Listings (anuncios) ──
export const crearListing = (ad: Record<string, unknown>) =>
  llamar(LISTINGS_BASE, "/proppit/listings", { method: "POST", body: JSON.stringify(ad) });

export const actualizarListing = (id: string, ad: Record<string, unknown>) =>
  llamar(LISTINGS_BASE, `/proppit/listings/${encodeURIComponent(id)}`, { method: "PUT", body: JSON.stringify(ad) });

export const eliminarListing = (id: string) =>
  llamar(LISTINGS_BASE, `/proppit/listings/${encodeURIComponent(id)}`, { method: "DELETE" });

// ── Mapeo: propiedad del CRM → Ad de Proppit ──
type Propiedad = {
  id: string; title: string; description: string | null; type: string; operation: string;
  price: number | string | null; currency: string | null; address: string | null; zone: string | null;
  city: string | null; state: string | null; lat: number | null; lng: number | null;
  bedrooms: number | null; bathrooms: number | null; m2_construction: number | null; m2_land: number | null;
  parking: number | null; development: string | null; amenities: string[] | null;
};
type Foto = { url: string };

const normalizar = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").trim();

// Traducciones de términos comunes en bienes raíces en México. Es una
// apuesta razonable a partir de texto libre (`properties.amenities` tiene
// ~1500 variantes distintas, muchas frases de marketing) — NO es la lista
// oficial de Proppit. Lo que decide si una amenidad se manda es que además
// esté en la lista real de `/property-types` para ese tipo de propiedad
// (ver `propiedadAAd`); una traducción de más aquí simplemente no se manda.
const TRADUCCION_AMENIDADES: Record<string, string> = {
  "aire acondicionado": "air conditioning",
  "alberca": "swimming pool",
  "piscina": "swimming pool",
  "gimnasio": "gym",
  "jardin": "garden",
  "terraza": "terrace",
  "balcon": "balcony",
  "elevador": "elevator",
  "ascensor": "elevator",
  "seguridad": "security",
  "vigilancia": "security",
  "estacionamiento": "parking",
  "amueblado": "furnished",
  "calefaccion": "heating",
  "chimenea": "fireplace",
  "paneles solares": "solar panels",
  "mascotas": "pet friendly",
  "casa club": "clubhouse",
  "roof garden": "roof garden",
  "cuarto de servicio": "maid's room",
};

export function traducirAmenidades(amenidades: string[] | null | undefined): string[] {
  const encontradas = new Set<string>();
  for (const texto of amenidades || []) {
    const norm = normalizar(texto);
    for (const [es, en] of Object.entries(TRADUCCION_AMENIDADES)) {
      if (norm.includes(es)) encontradas.add(en);
    }
  }
  return [...encontradas];
}

// null = se puede mandar a Proppit. Si no, el motivo por el que se omite
// (campo requerido por Proppit que a esta propiedad le falta).
export function propiedadIncompleta(p: Propiedad): string | null {
  if (!TIPOS_PROPPIT[p.type]) return `tipo "${p.type}" sin mapeo a Proppit`;
  if (!p.title?.trim()) return "sin título";
  if (!p.description?.trim()) return "sin descripción";
  if (!(Number(p.price) > 0)) return "sin precio";
  if (!p.address?.trim() && !(p.lat && p.lng)) return "sin dirección ni coordenadas";
  if (p.type === "Terreno") {
    if (!(Number(p.m2_land) > 0)) return "terreno sin m² de terreno";
  } else if (!(Number(p.m2_construction) > 0)) {
    return "sin m² de construcción";
  }
  return null;
}

export function propiedadAAd(p: Propiedad, fotos: Foto[], amenidadesPermitidas?: Set<string>): Record<string, unknown> {
  const tipo = TIPOS_PROPPIT[p.type];
  const amenidades = amenidadesPermitidas
    ? traducirAmenidades(p.amenities).filter(a => amenidadesPermitidas.has(a))
    : [];
  const conCoordenadas = Boolean(p.lat && p.lng);
  const direccion = [p.address, p.zone, p.city || "Mérida", p.state || "Yucatán"].filter(Boolean).join(", ");

  // bathrooms puede venir con .5 (medio baño, ej. 2.5) — Proppit separa
  // baños completos de halfBathrooms en vez de aceptar decimales.
  const bathrooms = p.bathrooms != null ? Number(p.bathrooms) : null;
  const banosCompletos = bathrooms != null ? Math.floor(bathrooms) : null;
  const medioBano = bathrooms != null && bathrooms - Math.floor(bathrooms) >= 0.5 ? 1 : 0;

  const area: Record<string, unknown> = {};
  if (p.type === "Terreno") {
    area.totalArea = { value: Number(p.m2_land) || 0, unit: "sqm" };
  } else {
    area.floorArea = { value: Number(p.m2_construction) || 0, unit: "sqm" };
    if (TIPOS_CON_TERRENO.has(p.type) && Number(p.m2_land) > 0) {
      area.totalArea = { value: Number(p.m2_land), unit: "sqm" };
    }
  }

  return {
    referenceId: p.id,
    publisher: { externalId: process.env.PROPPIT_PUBLISHER_ID },
    contact: { name: FEED_PROVIDER.name, email: FEED_PROVIDER.email, phone: FEED_PROVIDER.phone },
    property: {
      type: tipo,
      location: {
        countryCode: PAIS,
        visibility: conCoordenadas ? "accurate" : "approximate",
        ...(conCoordenadas ? { coordinates: { lat: p.lat, long: p.lng } } : {}),
        address: direccion,
      },
      ...(p.development ? { project: { name: p.development } } : {}),
    },
    operations: [{
      type: p.operation === "Renta" ? "rent" : "sell",
      price: { value: Number(p.price) || 0, currency: p.currency || "MXN" },
    }],
    title: { locale: "es-MX", text: p.title },
    description: { locale: "es-MX", text: p.description || p.title },
    ...(fotos.length ? { multimedia: { pictures: fotos.map(f => ({ url: f.url })) } } : {}),
    ...(amenidades.length ? { amenities: amenidades } : {}),
    ...(p.bedrooms != null ? { bedrooms: Number(p.bedrooms) } : {}),
    ...(banosCompletos != null ? { bathrooms: banosCompletos, halfBathrooms: medioBano } : {}),
    ...(p.parking != null ? { parkingSpaces: Number(p.parking) } : {}),
    ...area,
  };
}
