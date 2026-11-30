import { beforeEach, describe, expect, it, vi } from "vitest";
import { createFakeDb } from "./helpers/fake-supabase";

const crearListing = vi.fn();
const actualizarListing = vi.fn();
const eliminarListing = vi.fn();
const propiedadIncompleta = vi.fn(() => null as string | null);
const propiedadAAd = vi.fn((p: any) => ({ referenceId: p.id }));

vi.mock("@/lib/proppit", () => ({ crearListing, actualizarListing, eliminarListing, propiedadIncompleta, propiedadAAd }));

const prop = (over: Record<string, unknown> = {}) => ({
  id: "p1", publicar_proppit: true, is_published: true, status: "Disponible", proppit_listing_id: null, images: [],
  ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  propiedadIncompleta.mockReturnValue(null);
  propiedadAAd.mockImplementation((p: any) => ({ referenceId: p.id }));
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

  it("no toca propiedades que nunca se marcaron para Proppit", async () => {
    const db = createFakeDb({ properties: [prop({ publicar_proppit: false, proppit_listing_id: null })] });
    const { sincronizarProppit } = await import("@/lib/proppit-sync");

    const res = await sincronizarProppit(db as any);

    expect(res).toMatchObject({ creados: 0, actualizados: 0, eliminados: 0 });
    expect(crearListing).not.toHaveBeenCalled();
    expect(eliminarListing).not.toHaveBeenCalled();
  });
});
