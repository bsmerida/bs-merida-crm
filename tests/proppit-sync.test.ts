import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb } from "./helpers/fake-supabase";

const crearListing = vi.fn();
const actualizarListing = vi.fn();
const eliminarListing = vi.fn();
const propiedadIncompleta = vi.fn(() => null as string | null);
const propiedadAAd = vi.fn((p: any, _fotos?: any, _amenidadesPermitidas?: Set<string>) => ({ referenceId: p.id }));
const obtenerTiposPropiedad = vi.fn(async () => [] as { id: string; amenities?: string[] }[]);

vi.mock("@/lib/proppit", () => ({
  crearListing, actualizarListing, eliminarListing, propiedadIncompleta, propiedadAAd, obtenerTiposPropiedad,
  TIPOS_PROPPIT: { Casa: "house", Departamento: "apartment" },
}));

const prop = (over: Record<string, unknown> = {}) => ({
  id: "p1", type: "Casa", publicar_proppit: true, is_published: true, status: "Disponible", proppit_listing_id: null, images: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  propiedadIncompleta.mockReturnValue(null);
  propiedadAAd.mockImplementation((p: any, _fotos?: any, _amenidadesPermitidas?: Set<string>) => ({ referenceId: p.id }));
  obtenerTiposPropiedad.mockResolvedValue([]);
});

describe("sincronizarProppit", () => {
  it("crea un listing nuevo y guarda el id que Proppit devuelve", async () => {
    crearListing.mockResolvedValue({ id: "proppit-123" });
    const db = createFakeDb({ properties: [prop()] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res).toMatchObject({ creados: 1, actualizados: 0, eliminados: 0 });
    expect(crearListing).toHaveBeenCalledWith({ referenceId: "p1" });
    const update = db.writes.find(w => w.op === "update");
    expect(update?.payload).toMatchObject({ proppit_listing_id: "proppit-123" });
  });

  it("actualiza una propiedad que ya tenía proppit_listing_id, sin volver a crearla", async () => {
    const db = createFakeDb({ properties: [prop({ proppit_listing_id: "ya-existe" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res).toMatchObject({ creados: 0, actualizados: 1 });
    expect(actualizarListing).toHaveBeenCalledWith("ya-existe", { referenceId: "p1" });
    expect(crearListing).not.toHaveBeenCalled();
  });

  it("retira (DELETE) una propiedad que ya estaba en Proppit pero dejó de calificar", async () => {
    const db = createFakeDb({ properties: [prop({ publicar_proppit: false, proppit_listing_id: "vieja" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res).toMatchObject({ eliminados: 1 });
    expect(eliminarListing).toHaveBeenCalledWith("vieja");
    const update = db.writes.find(w => w.op === "update");
    expect(update?.payload).toMatchObject({ proppit_listing_id: null });
  });

  it("una propiedad vendida con listing activo también se retira", async () => {
    const db = createFakeDb({ properties: [prop({ status: "Vendida", proppit_listing_id: "vieja" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");
    await sincronizarProppit(db as any);
    expect(eliminarListing).toHaveBeenCalledWith("vieja");
    expect(actualizarListing).not.toHaveBeenCalled();
  });

  it("omite una propiedad incompleta sin llamar a la API", async () => {
    propiedadIncompleta.mockReturnValue("sin m² de construcción");
    const db = createFakeDb({ properties: [prop()] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res.omitidos).toEqual([{ id: "p1", motivo: "sin m² de construcción" }]);
    expect(crearListing).not.toHaveBeenCalled();
  });

  it("si la que se volvió incompleta ya estaba publicada, avisa que sigue viva con datos viejos", async () => {
    propiedadIncompleta.mockReturnValue("sin precio");
    const db = createFakeDb({ properties: [prop({ proppit_listing_id: "ya-existe" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res.omitidos).toEqual([{ id: "p1", motivo: "sin precio (sigue publicada en Proppit con datos viejos)" }]);
    expect(actualizarListing).not.toHaveBeenCalled();
    expect(eliminarListing).not.toHaveBeenCalled();
  });

  it("pagina más de 1000 propiedades en vez de truncar en la primera página", async () => {
    crearListing.mockResolvedValue({ id: "ok" });
    const muchas = Array.from({ length: 1200 }, (_, i) => prop({ id: `p${i}` }));
    const db = createFakeDb({ properties: muchas });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res.creados).toBe(1200);
  });

  it("un error en una propiedad no detiene a las demás", async () => {
    crearListing
      .mockRejectedValueOnce(Object.assign(new Error("falló"), { body: { error: "Could not geolocate ad" } }))
      .mockResolvedValueOnce({ id: "ok-2" });
    const db = createFakeDb({ properties: [prop({ id: "p1" }), prop({ id: "p2" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res.errores).toEqual([{ id: "p1", mensaje: "Could not geolocate ad" }]);
    expect(res.creados).toBe(1);
  });

  it("pasa a propiedadAAd la lista real de amenidades permitidas para el tipo de la propiedad", async () => {
    crearListing.mockResolvedValue({ id: "x" });
    obtenerTiposPropiedad.mockResolvedValue([{ id: "house", amenities: ["gym", "swimming pool"] }, { id: "apartment", amenities: ["gym"] }]);
    const db = createFakeDb({ properties: [prop({ type: "Casa" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    await sincronizarProppit(db as any);

    const permitidas = propiedadAAd.mock.calls[0][2] as Set<string>;
    expect([...permitidas].sort()).toEqual(["gym", "swimming pool"]);
  });

  it("si no se puede traer /property-types, sigue sincronizando sin amenidades", async () => {
    crearListing.mockResolvedValue({ id: "x" });
    obtenerTiposPropiedad.mockRejectedValue(new Error("sin credenciales"));
    const db = createFakeDb({ properties: [prop()] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res.creados).toBe(1);
    expect(propiedadAAd.mock.calls[0][2]).toBeUndefined();
  });

  it("corta el lote cuando se acaba el presupuesto de tiempo y dice desde qué id seguir", async () => {
    crearListing.mockResolvedValue({ id: "ok" });
    const db = createFakeDb({ properties: [prop({ id: "p1" }), prop({ id: "p2" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any, { presupuestoMs: -1 });

    expect(res.siguiente).toBe("p1");
    expect(res.creados).toBe(0);
    expect(crearListing).not.toHaveBeenCalled();
  });

  it("desde retoma en el id indicado, sin repetir lo ya procesado", async () => {
    crearListing.mockResolvedValue({ id: "ok" });
    const db = createFakeDb({ properties: [prop({ id: "p1" }), prop({ id: "p2" })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any, { desde: "p2" });

    expect(res.creados).toBe(1);
    expect(crearListing).toHaveBeenCalledTimes(1);
    expect(crearListing).toHaveBeenCalledWith({ referenceId: "p2" });
    expect(res.siguiente).toBeNull();
  });

  it("si falla el guardado en la BD tras crear en Proppit, se reporta como error aunque Proppit sí lo haya creado", async () => {
    crearListing.mockResolvedValue({ id: "proppit-999" });
    const dbConFallo = createFakeDb({ properties: [prop()] });
    const fromOriginal = dbConFallo.from;
    dbConFallo.from = ((tabla: string) => {
      const q = fromOriginal(tabla);
      if (tabla === "properties") {
        const updateOriginal = q.update;
        q.update = (payload: unknown) => {
          const r = updateOriginal(payload);
          r.then = (ok: (v: unknown) => unknown) => Promise.resolve({ data: null, error: { message: "RLS denegó el update" } }).then(ok);
          return r;
        };
      }
      return q;
    }) as any;

    const { sincronizarProppit } = await import("@/lib/proppit-sync");
    const res = await sincronizarProppit(dbConFallo as any);

    expect(res.creados).toBe(1); // Proppit sí lo creó
    expect(res.errores).toEqual([{ id: "p1", mensaje: expect.stringContaining("no se pudo guardar en la base de datos") }]);
  });

  it("no toca propiedades que nunca se marcaron para Proppit", async () => {
    const db = createFakeDb({ properties: [prop({ publicar_proppit: false, proppit_listing_id: null })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res).toMatchObject({ creados: 0, actualizados: 0, eliminados: 0 });
    expect(crearListing).not.toHaveBeenCalled();
    expect(eliminarListing).not.toHaveBeenCalled();
  });
});
