// Uso único, a mano, cuando ya tengamos PROPPIT_USER/PROPPIT_PASSWORD:
//   node --env-file=.env.local scripts/proppit-publisher.mjs
// Crea el publisher (agencia) en Proppit con external ID = PROPPIT_PUBLISHER_ID.
// Después hay que avisarle a soporte de Proppit ese ID + el correo de la
// cuenta en Proppit para que lo vinculen (paso 4 del correo de Sandy).
// Aparte (no importa lib/proppit.ts): los scripts de esta carpeta corren con
// Node plano, sin paso de build, así que se repite aquí el login + POST en
// vez de importar un módulo de app/lib pensado para Next.js.
const BASE = "https://real-time.proppit.com/api/v2";

const user = process.env.PROPPIT_USER;
const password = process.env.PROPPIT_PASSWORD;
const id = process.env.PROPPIT_PUBLISHER_ID;
if (!user || !password) throw new Error("Faltan PROPPIT_USER/PROPPIT_PASSWORD en .env.local");
if (!id) throw new Error("Falta PROPPIT_PUBLISHER_ID en .env.local");

const tokenRes = await fetch(`${BASE}/token`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ user, password }),
});
if (!tokenRes.ok) throw new Error(`Login falló: ${tokenRes.status} ${await tokenRes.text()}`);
const { token } = await tokenRes.json();

const datos = {
  id,
  name: process.env.NEXT_PUBLIC_BUSINESS_NAME || "Duclaud Bienes Raíces",
  email: process.env.NEXT_PUBLIC_BUSINESS_EMAIL || "",
  phone: process.env.NEXT_PUBLIC_BUSINESS_PHONE || "",
};

const res = await fetch(`${BASE}/proppit/MX/publishers`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
  body: JSON.stringify(datos),
});
const texto = await res.text();
// Un error de un proxy intermedio puede traer HTML en vez de JSON.
let body = null;
try { body = texto ? JSON.parse(texto) : null; } catch { /* se usa el texto crudo abajo */ }
if (!res.ok) throw new Error(`Proppit respondió ${res.status}: ${body ? JSON.stringify(body) : texto.slice(0, 300)}`);

console.log("Publisher creado en Proppit:", body);
console.log(`\nAhora avisa a soporte de Proppit: external ID = "${id}" + el correo/nombre de tu cuenta en Proppit, para que los vinculen.`);
