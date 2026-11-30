// Borra una propiedad. Antes PropertyForm.tsx la borraba directo desde el
// navegador (supabase.from("properties").delete()); si la propiedad tenía
// un anuncio activo en Proppit, ese anuncio se quedaba huérfano para
// siempre en cuanto se borraba la fila (proppit_listing_id se va con ella,
// y PROPPIT_USER/PASSWORD son secretos de servidor, nunca del navegador).
// Ahora, si hay un anuncio activo, se retira primero; si eso falla, no se
// borra la propiedad — mejor pedir reintentar que dejar un anuncio vivo
// en Proppit sin nada que lo pueda retirar después.
import { NextRequest, NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/server";
import { requireAuth } from "@/lib/auth";
import { eliminarListing } from "@/lib/proppit";
import { isUuid } from "@/lib/security";

export async function DELETE(_req: NextRequest, { params }: { params: { id: string } }) {
  if (!isUuid(params.id)) return NextResponse.json({ error: "Id inválido" }, { status: 400 });
  const { error: authError } = await requireAuth({ admin: true });
  if (authError) return authError;

  const db = createAdminClient();
  const { data: prop } = await db.from("properties").select("id, proppit_listing_id").eq("id", params.id).maybeSingle();
  if (!prop) return NextResponse.json({ error: "No encontrada" }, { status: 404 });

  if (prop.proppit_listing_id) {
    try {
      await eliminarListing(prop.proppit_listing_id);
    } catch (e: any) {
      console.error("[properties/delete] no se pudo retirar de Proppit:", e.message);
      return NextResponse.json({
        error: "No se pudo retirar el anuncio de Proppit, así que no se eliminó la propiedad. Inténtalo de nuevo.",
      }, { status: 502 });
    }
  }

  const { error } = await db.from("properties").delete().eq("id", params.id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ ok: true });
}
