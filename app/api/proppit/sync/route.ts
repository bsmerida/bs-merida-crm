import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { requireAuth } from "@/lib/auth";
import { sincronizarProppit } from "@/lib/proppit-sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export async function POST(req: NextRequest) {
  const { error: authError } = await requireAuth({ admin: true });
  if (authError) return authError;

  if (!process.env.PROPPIT_USER || !process.env.PROPPIT_PASSWORD || !process.env.PROPPIT_PUBLISHER_ID) {
    return NextResponse.json({
      error: "Falta configurar PROPPIT_USER, PROPPIT_PASSWORD y PROPPIT_PUBLISHER_ID en las variables de entorno",
    }, { status: 500 });
  }

  // Si el inventario marcado para Proppit no alcanza a procesarse en una
  // sola llamada (límite de 300s de Vercel), `siguiente` dice desde dónde
  // seguir: quien llama repite el POST con ese `desde` hasta que sale null.
  const { desde } = await req.json().catch(() => ({ desde: undefined }));

  const supabase = createClient();
  try {
    return NextResponse.json(await sincronizarProppit(supabase, { desde }));
  } catch (e: any) {
    console.error("[proppit/sync]", e.message);
    return NextResponse.json({ error: "Error al sincronizar con Proppit. Revisa las credenciales y vuelve a intentar." }, { status: 502 });
  }
}
