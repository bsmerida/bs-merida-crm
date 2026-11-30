// Borrar una propiedad: si tiene un anuncio activo en Proppit, debe
// retirarse primero; si eso falla, la propiedad no se borra.
import { beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { createFakeDb, createFakeSessionClient, type FakeDb } from "./helpers/fake-supabase";

const ADMIN = "00000000-0000-4000-8000-000000000001";
const ASESOR = "00000000-0000-4000-8000-00000000000a";
const PROP = "11111111-1111-4111-8111-111111111111";
const CON_LISTING = "22222222-2222-4222-8222-222222222222";

let db: FakeDb;
let currentUser: string | null = null;

const eliminarListing = vi.fn();
vi.mock("@/lib/proppit", () => ({ eliminarListing }));
vi.mock("@/lib/supabase/server", () => ({
  createClient: () => createFakeSessionClient(db, currentUser),
  createAdminClient: () => db,
}));

const { DELETE } = await import("@/app/api/properties/[id]/route");
const borrar = (id: string) => DELETE(new NextRequest(`http://x/api/properties/${id}`, { method: "DELETE" }), { params: { id } });

beforeEach(() => {
  currentUser = ADMIN;
  eliminarListing.mockReset();
  db = createFakeDb({
    profiles: [{ id: ADMIN, role: "admin", active: true }, { id: ASESOR, role: "asesor", active: true }],
    properties: [
      { id: PROP, proppit_listing_id: null },
      { id: CON_LISTING, proppit_listing_id: "proppit-xyz" },
    ],
  });
});

describe("DELETE /api/properties/[id]", () => {
  it("borra directo cuando no tiene anuncio en Proppit", async () => {
    const res = await borrar(PROP);
    expect(res.status).toBe(200);
    expect(eliminarListing).not.toHaveBeenCalled();
    expect(db.writes).toContainEqual(expect.objectContaining({ table: "properties", op: "delete" }));
  });

  it("retira el anuncio de Proppit antes de borrar", async () => {
    eliminarListing.mockResolvedValue(null);
    const res = await borrar(CON_LISTING);
    expect(res.status).toBe(200);
    expect(eliminarListing).toHaveBeenCalledWith("proppit-xyz");
    expect(db.writes).toContainEqual(expect.objectContaining({ table: "properties", op: "delete" }));
  });

  it("si no se puede retirar de Proppit, NO borra la propiedad", async () => {
    eliminarListing.mockRejectedValue(new Error("Proppit no responde"));
    const res = await borrar(CON_LISTING);
    expect(res.status).toBe(502);
    expect(db.writes.find(w => w.table === "properties" && w.op === "delete")).toBeUndefined();
  });

  it("un asesor (no admin) no puede borrar", async () => {
    currentUser = ASESOR;
    const res = await borrar(PROP);
    expect(res.status).toBe(403);
    expect(db.writes).toHaveLength(0);
  });

  it("una propiedad que no existe da 404", async () => {
    const res = await borrar("33333333-3333-4333-8333-333333333333");
    expect(res.status).toBe(404);
  });

  it("rechaza un id que no es uuid, sin tocar la base", async () => {
    const res = await borrar("no-es-uuid");
    expect(res.status).toBe(400);
    expect(db.writes).toHaveLength(0);
  });
});
