import { beforeEach, describe, expect, it, vi } from "vitest";

const base = {
  id: "11111111-1111-1111-1111-111111111111",
  title: "Casa en García Ginerés", description: "Una casa bonita",
  type: "Casa", operation: "Venta", price: 3_000_000, currency: "MXN",
  address: "Calle 41 330", zone: "García Ginerés", city: "Mérida", state: "Yucatán",
  lat: 20.97, lng: -89.62, bedrooms: 3, bathrooms: 2.5, m2_construction: 200, m2_land: 300,
  parking: 2, development: null, amenities: ["Aire acondicionado central Lennox", "Alberca", "Gimnasio equipado"],
};

// lib/proppit.ts cachea el token en una variable de módulo: cada test parte
// de un módulo fresco para que esa caché no se cuele entre pruebas.
let proppit: typeof import("@/lib/proppit");

beforeEach(async () => {
  vi.resetModules();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.stubEnv("PROPPIT_PUBLISHER_ID", "duclaud");
  vi.stubEnv("PROPPIT_USER", "u");
  vi.stubEnv("PROPPIT_PASSWORD", "p");
  proppit = await import("@/lib/proppit");
});

describe("propiedadIncompleta", () => {
  it("acepta una propiedad con todo lo que Proppit necesita", () => {
    expect(proppit.propiedadIncompleta(base as any)).toBeNull();
  });

  it("rechaza un tipo sin mapeo a Proppit", () => {
    expect(proppit.propiedadIncompleta({ ...base, type: "Bodega loca" } as any)).toMatch(/tipo/);
  });

  it("rechaza sin precio", () => {
    expect(proppit.propiedadIncompleta({ ...base, price: 0 } as any)).toMatch(/precio/);
  });

  it("un terreno necesita m2_land, no m2_construction", () => {
    expect(proppit.propiedadIncompleta({ ...base, type: "Terreno", m2_land: 0 } as any)).toMatch(/terreno/);
    expect(proppit.propiedadIncompleta({ ...base, type: "Terreno", m2_land: 500, m2_construction: 0 } as any)).toBeNull();
  });

  it("una casa sin m2_construction se omite", () => {
    expect(proppit.propiedadIncompleta({ ...base, m2_construction: 0 } as any)).toMatch(/construcción/);
  });

  it("acepta con coordenadas aunque falte dirección", () => {
    expect(proppit.propiedadIncompleta({ ...base, address: "" } as any)).toBeNull();
  });

  it("sin dirección y sin coordenadas, se omite", () => {
    expect(proppit.propiedadIncompleta({ ...base, address: "", lat: null, lng: null } as any)).toMatch(/dirección/);
  });
});

describe("propiedadAAd", () => {
  it("mapea tipo, operación, precio y ubicación", () => {
    const ad = proppit.propiedadAAd(base as any, []) as any;
    expect(ad.referenceId).toBe(base.id);
    expect(ad.publisher).toEqual({ externalId: "duclaud" });
    expect(ad.property.type).toBe("house");
    expect(ad.property.location.visibility).toBe("accurate");
    expect(ad.property.location.coordinates).toEqual({ lat: 20.97, long: -89.62 });
    expect(ad.property.location.address).toContain("Calle 41 330");
    expect(ad.operations).toEqual([{ type: "sell", price: { value: 3_000_000, currency: "MXN" } }]);
  });

  it("separa bathrooms completos de halfBathrooms", () => {
    const ad = proppit.propiedadAAd(base as any, []) as any; // 2.5 baños
    expect(ad.bathrooms).toBe(2);
    expect(ad.halfBathrooms).toBe(1);
  });

  it("terreno manda totalArea, no floorArea", () => {
    const ad = proppit.propiedadAAd({ ...base, type: "Terreno" } as any, []) as any;
    expect(ad.totalArea).toEqual({ value: 300, unit: "sqm" });
    expect(ad.floorArea).toBeUndefined();
  });

  it("casa manda floorArea y, si hay m2_land, también totalArea", () => {
    const ad = proppit.propiedadAAd(base as any, []) as any;
    expect(ad.floorArea).toEqual({ value: 200, unit: "sqm" });
    expect(ad.totalArea).toEqual({ value: 300, unit: "sqm" });
  });

  it("departamento no manda totalArea aunque haya m2_land", () => {
    const ad = proppit.propiedadAAd({ ...base, type: "Departamento" } as any, []) as any;
    expect(ad.floorArea).toEqual({ value: 200, unit: "sqm" });
    expect(ad.totalArea).toBeUndefined();
  });

  it("sin coordenadas, usa approximate y solo address", () => {
    const ad = proppit.propiedadAAd({ ...base, lat: null, lng: null } as any, []) as any;
    expect(ad.property.location.visibility).toBe("approximate");
    expect(ad.property.location.coordinates).toBeUndefined();
  });

  it("incluye fotos solo cuando hay", () => {
    expect(proppit.propiedadAAd(base as any, []) as any).not.toHaveProperty("multimedia");
    const ad = proppit.propiedadAAd(base as any, [{ url: "https://x/a.jpg" }]) as any;
    expect(ad.multimedia.pictures).toEqual([{ url: "https://x/a.jpg" }]);
  });

  it("sin la lista de amenidades permitidas, no manda ninguna", () => {
    const ad = proppit.propiedadAAd(base as any, []) as any;
    expect(ad).not.toHaveProperty("amenities");
  });

  it("solo manda las amenidades traducidas que están en la lista real de Proppit", () => {
    const permitidas = new Set(["swimming pool", "gym"]); // sin "air conditioning"
    const ad = proppit.propiedadAAd(base as any, [], permitidas) as any;
    expect(ad.amenities.sort()).toEqual(["gym", "swimming pool"]);
  });

  it("si ninguna traducción está permitida, no manda el campo", () => {
    const ad = proppit.propiedadAAd(base as any, [], new Set(["parking"])) as any;
    expect(ad).not.toHaveProperty("amenities");
  });
});

describe("traducirAmenidades", () => {
  it("reconoce términos conocidos dentro de frases largas", () => {
    expect(proppit.traducirAmenidades(["Aire acondicionado central Lennox", "2 albercas"]).sort())
      .toEqual(["air conditioning", "swimming pool"]);
  });

  it("ignora frases de marketing que no coinciden con nada conocido", () => {
    expect(proppit.traducirAmenidades(["48 meses sin intereses", "A 150 m del mar"])).toEqual([]);
  });

  it("no truena con null/undefined", () => {
    expect(proppit.traducirAmenidades(null)).toEqual([]);
    expect(proppit.traducirAmenidades(undefined)).toEqual([]);
  });
});

describe("cliente Proppit", () => {
  const tokenOk = { ok: true, text: async () => "{}", json: async () => ({ token: "tok1", expiration: Math.floor(Date.now() / 1000) + 3600 }) };

  it("pide un token y lo reutiliza mientras no expire", async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(tokenOk).mockResolvedValue({ ok: true, status: 201, text: async () => "{}" });
    vi.stubGlobal("fetch", fetchSpy);

    await proppit.crearListing({ referenceId: "a" });
    await proppit.crearListing({ referenceId: "b" });

    const llamadasAToken = fetchSpy.mock.calls.filter(c => String(c[0]).includes("/token"));
    expect(llamadasAToken).toHaveLength(1);
    expect(fetchSpy.mock.calls[1][0]).toBe("https://real-time.proppit.com/api/proppit/listings");
    expect(fetchSpy.mock.calls[1][1].headers.Authorization).toBe("Bearer tok1");
  });

  it("crearPublisher pega a /proppit/MX/publishers con el body dado", async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(tokenOk)
      .mockResolvedValue({ ok: true, status: 201, text: async () => JSON.stringify({ id: "duclaud", publishingEnabled: false }) });
    vi.stubGlobal("fetch", fetchSpy);

    await proppit.crearPublisher({ id: "duclaud", name: "Duclaud", email: "a@a.com", phone: "999" });
    expect(fetchSpy.mock.calls[1][0]).toBe("https://real-time.proppit.com/api/v2/proppit/MX/publishers");
  });

  it("obtenerTiposPropiedad pega a /proppit/MX/property-types", async () => {
    const fetchSpy = vi.fn().mockResolvedValueOnce(tokenOk)
      .mockResolvedValue({ ok: true, status: 200, text: async () => JSON.stringify([{ id: "house", amenities: ["gym"] }]) });
    vi.stubGlobal("fetch", fetchSpy);

    const tipos = await proppit.obtenerTiposPropiedad();
    expect(fetchSpy.mock.calls[1][0]).toBe("https://real-time.proppit.com/api/v2/proppit/MX/property-types");
    expect(tipos).toEqual([{ id: "house", amenities: ["gym"] }]);
  });

  it("un error de Proppit incluye el status y el cuerpo", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(tokenOk)
      .mockResolvedValue({ ok: false, status: 400, text: async () => JSON.stringify({ error: "Missing required fields: [title]" }) }));

    await expect(proppit.crearListing({ referenceId: "a" })).rejects.toMatchObject({ status: 400, body: { error: "Missing required fields: [title]" } });
  });
});
