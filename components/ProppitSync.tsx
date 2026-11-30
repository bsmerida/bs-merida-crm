"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Resultado = {
  creados: number; actualizados: number; eliminados: number;
  omitidos: { id: string; motivo: string }[];
  errores: { id: string; mensaje: string }[];
};

// Proppit no se sincroniza por feed XML como los demás portales: aquí
// nosotros les mandamos cada anuncio por su API. Si el inventario marcado
// no alcanza a procesarse en una sola llamada (límite de 300s de Vercel),
// /api/proppit/sync corta a media lista y dice desde dónde seguir
// (`siguiente`) — este botón sigue llamando hasta que no quede nada.
export function ProppitSync({ configurado }: { configurado: boolean }) {
  const [syncing, setSyncing] = useState(false);
  const [lote, setLote] = useState(0);
  const [resultado, setResultado] = useState<Resultado | null>(null);
  const [error, setError] = useState("");
  const router = useRouter();

  const sync = async () => {
    if (!confirm("Esto va a crear, actualizar o retirar anuncios en Proppit según lo marcado en cada propiedad. ¿Continuar?")) return;
    setSyncing(true);
    setError("");
    const acumulado: Resultado = { creados: 0, actualizados: 0, eliminados: 0, omitidos: [], errores: [] };
    setResultado(acumulado);

    try {
      let desde: string | undefined;
      let loteActual = 0;
      while (true) {
        loteActual++;
        setLote(loteActual);
        const res = await fetch("/api/proppit/sync", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ desde }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Error desconocido");

        acumulado.creados += data.creados;
        acumulado.actualizados += data.actualizados;
        acumulado.eliminados += data.eliminados;
        acumulado.omitidos.push(...data.omitidos);
        acumulado.errores.push(...data.errores);
        setResultado({ ...acumulado });

        if (data.siguiente == null) break;
        desde = data.siguiente;
      }
      setTimeout(() => router.refresh(), 1500);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setSyncing(false);
    }
  };

  return (
    <div className="bg-white rounded-[28px] shadow-float p-8">
      <div className="flex items-center gap-4">
        <div className="w-14 h-14 rounded-2xl bg-cream text-gold flex items-center justify-center text-2xl">📡</div>
        <div className="flex-1">
          <h3 className="font-semibold text-navy">Sincronización con Proppit (API)</h3>
          <p className="text-sm text-[#6b7385]">Crea, actualiza y retira anuncios directo por su API — no por el feed XML de abajo</p>
        </div>
      </div>

      <button
        onClick={sync}
        disabled={syncing || !configurado}
        className="w-full mt-6 bg-navy hover:bg-navy-mid disabled:opacity-50 text-white font-medium py-3 rounded-full"
      >
        {syncing ? `Sincronizando... (lote ${lote})` : "Sincronizar ahora"}
      </button>

      {!configurado && (
        <div className="mt-4 text-xs text-[#6b7385] text-center">
          Falta configurar PROPPIT_USER, PROPPIT_PASSWORD y PROPPIT_PUBLISHER_ID.
        </div>
      )}

      {error && (
        <div className="mt-5 p-4 bg-red-50 border border-red-200 rounded-xl">
          <div className="font-semibold text-navy">⚠️ Error en la sincronización</div>
          <div className="text-sm text-red-700 mt-1 break-words">{error}</div>
        </div>
      )}

      {resultado && !syncing && (
        <div className="mt-5 p-4 bg-emerald-50 border border-emerald-200 rounded-xl">
          <div className="font-semibold text-navy">✓ Sincronización completada</div>
          <div className="grid grid-cols-3 gap-3 mt-3 text-sm">
            <div><span className="text-[#6b7385]">Creados:</span> <strong className="text-navy">{resultado.creados}</strong></div>
            <div><span className="text-[#6b7385]">Actualizados:</span> <strong className="text-navy">{resultado.actualizados}</strong></div>
            <div><span className="text-[#6b7385]">Retirados:</span> <strong className="text-navy">{resultado.eliminados}</strong></div>
          </div>
          {resultado.omitidos.length > 0 && (
            <div className="text-xs text-[#6b7385] mt-3">
              {resultado.omitidos.length} omitidas (incompletas): {resultado.omitidos.slice(0, 5).map(o => o.motivo).join("; ")}
              {resultado.omitidos.length > 5 ? "…" : ""}
            </div>
          )}
          {resultado.errores.length > 0 && (
            <div className="text-xs text-red-700 mt-2">
              {resultado.errores.length} con error: {resultado.errores.slice(0, 5).map(e => e.mensaje).join("; ")}
              {resultado.errores.length > 5 ? "…" : ""}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
