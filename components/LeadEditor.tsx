"use client";
import { useState, useEffect, useRef, useCallback } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { ESTADOS_LEAD } from "@/lib/utils";
import { fechaYmdLarga, meridaParts } from "@/lib/time";
import { Select } from "@/components/Select";

const TIPOS_ACTIVIDAD = ["llamada", "whatsapp", "email", "visita", "nota"];
const TIPOS_INMUEBLE = ["Casa", "Departamento", "Terreno", "Local", "Oficina", "Bodega"];

const STATUS_COLORS: Record<string, string> = {
  "Nuevo":            "bg-blue-50 text-blue-700",
  "Contactado":       "bg-indigo-50 text-indigo-700",
  "Calificado":       "bg-violet-50 text-violet-700",
  "Visita agendada":  "bg-amber-50 text-amber-700",
  "Visita realizada": "bg-orange-50 text-orange-700",
  "Oferta":           "bg-pink-50 text-pink-700",
  "Negociación":      "bg-rose-50 text-rose-700",
  "Cerrado ganado":   "bg-emerald-50 text-emerald-700",
  "Cerrado perdido":  "bg-red-50 text-red-600",
};

export function LeadEditor({
  lead,
  agentes,
  activities,
  isNew = false,
}: {
  lead: any;
  agentes: any[];
  activities: any[];
  isNew?: boolean;
}) {
  const router = useRouter();
  const supabase = createClient();

  const hoyYmd = meridaParts(new Date()).ymd;
  const [form, setForm] = useState({
    name:         lead.name || "",
    phone:        lead.phone || "",
    email:        lead.email || "",
    status:       lead.status || "Nuevo",
    // Fecha real en que llegó el cliente — distinta de "created_at" (cuándo
    // se guardó en el sistema). Para capturar histórico en lote sin que
    // todo se vea como si hubiera llegado hoy.
    lead_date:    lead.lead_date || lead.created_at?.slice(0, 10) || hoyYmd,
    agent_id:     lead.agent_id || "",
    interest:     lead.interest || "",
    budget_text:  lead.budget_text || "",
    budget_min:   lead.budget_min?.toString() || "",
    budget_max:   lead.budget_max?.toString() || "",
    search_operation: lead.search_operation || "",
    search_types:     (lead.search_types as string[]) || [],
    notes:        lead.notes || "",
    age:          lead.age?.toString() || "",
    gender:       lead.gender || "",
    client_city:  lead.client_city || "",
    client_state: lead.client_state || "",
    source:       lead.source || "Manual",
  });

  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState<string | null>(null);
  const [actType, setActType] = useState("nota");
  const [actDesc, setActDesc] = useState("");
  const [acts, setActs] = useState(activities);

  // Zonas con geolocalización
  type Zone = { name: string; city: string; label: string; lat: number; lng: number; count?: number };
  const initPrefs = lead.preferences || {};
  const [selectedZones, setSelectedZones] = useState<Zone[]>(initPrefs.zones || []);
  const [radiusKm, setRadiusKm] = useState<number>(initPrefs.radius_km || 3);
  const [allZones, setAllZones] = useState<Zone[]>([]);
  const [zoneQuery, setZoneQuery] = useState("");
  const [zoneSugg, setZoneSugg] = useState<Zone[]>([]);
  const [showZoneSugg, setShowZoneSugg] = useState(false);
  const zoneRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    fetch("/api/zones").then(r => r.json()).then((z: Zone[]) => setAllZones(z)).catch(() => {});
  }, []);

  useEffect(() => {
    if (!zoneQuery.trim()) { setZoneSugg([]); return; }
    const q = zoneQuery.toLowerCase();
    setZoneSugg(allZones.filter(z => z.label.toLowerCase().includes(q)).slice(0, 8));
    setShowZoneSugg(true);
  }, [zoneQuery, allZones]);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (zoneRef.current && !zoneRef.current.contains(e.target as Node)) setShowZoneSugg(false);
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const addZone = useCallback((z: Zone) => {
    setSelectedZones(prev => prev.find(z2 => z2.label === z.label) ? prev : [...prev, z]);
    setZoneQuery(""); setShowZoneSugg(false);
  }, []);
  const removeZone = (label: string) => setSelectedZones(prev => prev.filter(z => z.label !== label));
  const toggleType = (t: string) => setForm(f => ({
    ...f,
    search_types: f.search_types.includes(t) ? f.search_types.filter((x: string) => x !== t) : [...f.search_types, t],
  }));

  const set = (field: string, value: string) => setForm(f => ({ ...f, [field]: value }));

  const save = async () => {
    if (!form.name.trim()) { alert("El nombre es obligatorio."); return; }
    setSaving(true);

    const payload: any = {
      name:         form.name,
      phone:        form.phone || null,
      email:        form.email || null,
      status:       form.status,
      lead_date:    form.lead_date || null,
      agent_id:     form.agent_id || null,
      interest:     form.interest || null,
      budget_text:  form.budget_text || null,
      budget_min:   form.budget_min ? Number(form.budget_min) : null,
      budget_max:   form.budget_max ? Number(form.budget_max) : null,
      source:       form.source || "Manual",
      search_operation: form.search_operation || null,
      search_types:     form.search_types.length ? form.search_types : null,
      preferences: {
        ...(lead.preferences || {}),
        zones: selectedZones,
        radius_km: radiusKm,
        operation: form.search_operation || "",
        types: form.search_types,
      },
      notes:        form.notes || null,
      age:          form.age ? Number(form.age) : null,
      gender:       form.gender || null,
      client_city:  form.client_city || null,
      client_state: form.client_state || null,
      last_contact_at: new Date().toISOString(),
    };

    if (isNew) {
      payload.source = "Manual";
      payload.consent_privacy = true;
      payload.consent_at = new Date().toISOString();
      const { data: newLead, error } = await supabase.from("leads").insert(payload).select().single();
      setSaving(false);
      if (error) { alert("Error: " + error.message); return; }
      router.push(`/admin/leads/${newLead.id}`);
      router.refresh();
    } else {
      const { error } = await supabase.from("leads").update(payload).eq("id", lead.id);
      setSaving(false);
      if (!error) { setSavedAt(new Date().toLocaleTimeString("es-MX")); router.refresh(); }
      else alert("Error: " + error.message);
    }
  };

  const addActivity = async () => {
    if (!actDesc.trim() || isNew) return;
    const { data, error } = await supabase.from("activities").insert({
      lead_id: lead.id, type: actType, description: actDesc,
    }).select("*, user:profiles(full_name)").single();
    if (!error && data) {
      setActs([data, ...acts]);
      setActDesc("");
      await supabase.from("leads").update({ last_contact_at: new Date().toISOString() }).eq("id", lead.id);
      router.refresh();
    }
  };

  const inp = "w-full bg-stone border border-transparent rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:bg-white focus:border-navy/30";

  return (
    <div className="space-y-5">
      {/* Barra superior */}
      <div className="flex items-start justify-between flex-wrap gap-3">
        <div>
          <h1 className="font-serif text-navy text-4xl md:text-[52px] md:tracking-[-0.52px]">
            {isNew ? <>Nuevo cliente<em className="italic font-serif text-gold">.</em></> : (form.name || "Cliente")}
          </h1>
          {!isNew ? (
            <div className="flex items-center gap-2 mt-2 flex-wrap">
              <span className={`text-xs px-2 py-1 rounded-full ${STATUS_COLORS[form.status] || "bg-stone text-[#6b7385]"}`}>
                {form.status}
              </span>
              <span className="text-xs text-[#6b7385]">Origen: {lead.source || "—"}</span>
              {lead.utm_data && (
                <span className="text-xs text-gold bg-cream px-2 py-0.5 rounded-full">
                  📊 {lead.utm_data.utm_source || lead.utm_data.ref || "UTM"}
                </span>
              )}
            </div>
          ) : (
            <p className="text-[#6b7385] text-[15px] mt-1">Registra a un cliente y asígnalo a un asesor</p>
          )}
        </div>
        <div className="flex items-center gap-2">
          {savedAt && <span className="text-xs text-emerald-600">✓ Guardado a las {savedAt}</span>}
          <button onClick={save} disabled={saving}
            className="bg-navy hover:bg-navy-mid disabled:opacity-50 text-white text-sm font-medium px-5 py-2.5 rounded-full">
            {saving ? "Guardando..." : isNew ? "Crear cliente" : "Guardar cambios"}
          </button>
        </div>
      </div>

    <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
      {/* Columna principal */}
      <div className="lg:col-span-2 space-y-6">

        {/* Info principal */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <h3 className="font-serif text-navy text-[28px] mb-4">Datos del registro</h3>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div><label className="text-xs text-[#6b7385]">Nombre *</label><div className="mt-1.5"><input value={form.name} onChange={e => set("name", e.target.value)} placeholder="Nombre completo" className={inp} /></div></div>
            <div><label className="text-xs text-[#6b7385]">Estado</label><div className="mt-1.5">
              <Select value={form.status} onChange={v => set("status", v)}
                options={ESTADOS_LEAD.map(s => ({value:s,label:s}))} className={`${inp} text-left`} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Teléfono / WhatsApp</label><div className="mt-1.5"><input value={form.phone} onChange={e => set("phone", e.target.value)} placeholder="Ej. 9991234567" className={inp} /></div></div>
            <div><label className="text-xs text-[#6b7385]">Correo</label><div className="mt-1.5"><input value={form.email} onChange={e => set("email", e.target.value)} placeholder="correo@ejemplo.com" className={inp} /></div></div>
            <div><label className="text-xs text-[#6b7385]">Asesor asignado</label><div className="mt-1.5">
              <Select value={form.agent_id} onChange={v => set("agent_id", v)}
                options={[{value:"",label:"Sin asignar"}, ...agentes.map(a => ({value:a.id,label:a.full_name}))]}
                className={`${inp} text-left`} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Origen</label><div className="mt-1.5">
              <Select value={form.source} onChange={v => set("source", v)}
                className={`${inp} text-left`}
                options={[
                  { value: "Manual", label: "Manual" },
                  { value: "Referido", label: "Referido" },
                  { value: "Facebook", label: "Facebook", group: "Redes sociales" },
                  { value: "Instagram", label: "Instagram", group: "Redes sociales" },
                  { value: "TikTok", label: "TikTok", group: "Redes sociales" },
                  { value: "WhatsApp directo", label: "WhatsApp directo", group: "Redes sociales" },
                  { value: "Google", label: "Google", group: "Redes sociales" },
                  { value: "Tokko", label: "Tokko", group: "Portales activos" },
                  { value: "EasyBroker", label: "EasyBroker", group: "Portales activos" },
                  { value: "Inmuebles24", label: "Inmuebles24", group: "Portales activos" },
                  { value: "Lamudi by Proppit", label: "Lamudi by Proppit", group: "Portales activos" },
                  { value: "Mercado Libre", label: "Mercado Libre", group: "Portales activos" },
                  { value: "Propiedades.com", label: "Propiedades.com", group: "Portales activos" },
                  { value: "TuPortalOnline", label: "TuPortalOnline", group: "Portales activos" },
                  { value: "InmoExperts", label: "InmoExperts", group: "Portales activos" },
                  { value: "Properstar", label: "Properstar", group: "Portales activos" },
                  { value: "Pincali", label: "Pincali", group: "Portales activos" },
                  { value: "Clasco", label: "Clasco", group: "Portales activos" },
                  { value: "Chatbot IA", label: "Chatbot IA — Sofía", group: "Sitio propio" },
                  { value: "Formulario web", label: "Formulario web", group: "Sitio propio" },
                  { value: "Otro", label: "Otro" },
                ]} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Presupuesto (texto)</label><div className="mt-1.5"><input value={form.budget_text} onChange={e => set("budget_text", e.target.value)} placeholder="Ej. 3-5M" className={inp} /></div></div>
            <div><label className="text-xs text-[#6b7385]">Fecha de llegada <span className="text-[#6b7385]">(para capturar histórico)</span></label><div className="mt-1.5"><input type="date" value={form.lead_date} onChange={e => set("lead_date", e.target.value)} className={inp} /></div></div>
          </div>

          <div className="grid grid-cols-2 gap-4 mt-4">
            <div><label className="text-xs text-[#6b7385]">Presupuesto mínimo (MXN)</label><div className="mt-1.5"><input type="number" value={form.budget_min} onChange={e => set("budget_min", e.target.value)} placeholder="Ej. 2000000" className={inp} /></div></div>
            <div><label className="text-xs text-[#6b7385]">Presupuesto máximo (MXN)</label><div className="mt-1.5"><input type="number" value={form.budget_max} onChange={e => set("budget_max", e.target.value)} placeholder="Ej. 5000000" className={inp} /></div></div>
          </div>

          <div className="mt-4">
            <label className="text-xs text-[#6b7385]">Operación buscada</label>
            <div className="flex gap-2 mt-1.5">
              {["Comprar", "Rentar"].map(op => (
                <button key={op} type="button" onClick={() => set("search_operation", form.search_operation === op ? "" : op)}
                  className={`flex-1 py-2 rounded-xl text-sm font-medium border transition ${form.search_operation === op ? "bg-navy text-white border-navy" : "bg-stone border-transparent text-navy hover:border-navy/30"}`}>
                  {op === "Comprar" ? "Comprar" : "Rentar"}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4">
            <label className="text-xs text-[#6b7385]">Tipo de inmueble <span className="text-[#6b7385]">(puede ser varios)</span></label>
            <div className="flex flex-wrap gap-1.5 mt-1.5">
              {TIPOS_INMUEBLE.map(t => (
                <button key={t} type="button" onClick={() => toggleType(t)}
                  className={`px-3 py-1.5 rounded-full text-xs font-medium border transition ${form.search_types.includes(t) ? "bg-navy text-white border-navy" : "bg-stone border-transparent text-navy hover:border-navy/30"}`}>
                  {t}
                </button>
              ))}
            </div>
          </div>

          <div className="mt-4 space-y-2">
            <label className="text-xs text-[#6b7385]">Zonas de interés <span className="text-[#6b7385]">(con geolocalización)</span></label>
            {selectedZones.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {selectedZones.map(z => (
                  <div key={z.label} className="flex items-center gap-1 bg-cream border border-gold/30 text-navy text-xs px-2.5 py-1.5 rounded-full">
                    📍 {z.label}
                    <button type="button" onClick={() => removeZone(z.label)} className="hover:text-red-500 ml-0.5">×</button>
                  </div>
                ))}
              </div>
            )}
            <div ref={zoneRef} className="relative">
              <input value={zoneQuery} onChange={e => setZoneQuery(e.target.value)}
                onFocus={() => zoneQuery && setShowZoneSugg(true)}
                placeholder="Buscar zona o colonia del inventario..."
                className={inp} />
              {showZoneSugg && zoneSugg.length > 0 && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-white border border-stone rounded-xl shadow-lg z-20 overflow-hidden">
                  {zoneSugg.map(z => (
                    <button key={z.label} type="button" onClick={() => addZone(z)}
                      className="w-full text-left px-4 py-2.5 text-sm hover:bg-stone flex items-center gap-2">
                      <span className="text-gold">📍</span>
                      <span className="text-navy">{z.label}</span>
                      <span className="text-[#6b7385] text-xs ml-auto">{z.count} prop.</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
            {selectedZones.length > 0 && (
              <div className="flex items-center gap-2 text-xs text-[#6b7385]">
                <span>Radio:</span>
                {[1, 2, 3, 5, 8].map(km => (
                  <button key={km} type="button" onClick={() => setRadiusKm(km)}
                    className={`px-2.5 py-1 rounded-full transition ${radiusKm === km ? "bg-navy text-white" : "bg-stone text-navy hover:bg-stone-dk"}`}>
                    {km}km
                  </button>
                ))}
              </div>
            )}
          </div>

        </div>

        {/* Interés */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <h3 className="font-serif text-navy text-[28px] mb-4">Interés</h3>
          <textarea rows={2} value={form.interest} onChange={e => set("interest", e.target.value)} placeholder="Ej. Casa en Cholul, 3 recámaras, presupuesto 3M" className={`${inp} resize-none`} />
        </div>

        {/* Notas internas */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <h3 className="font-serif text-navy text-[28px] mb-4">Notas internas</h3>
          <textarea rows={3} value={form.notes} onChange={e => set("notes", e.target.value)} placeholder="Solo visible para el equipo" className={`${inp} resize-none`} />
        </div>

        {/* Perfil */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <div className="flex items-center gap-2 mb-4">
            <h3 className="font-serif text-navy text-[28px]">Perfil del cliente</h3>
            <span className="text-[10px] text-[#6b7385] bg-stone px-2 py-0.5 rounded-full">Opcional · para estadísticas</span>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <div><label className="text-xs text-[#6b7385]">Edad</label><div className="mt-1.5">
              <input type="number" min="18" max="99" value={form.age} onChange={e => set("age", e.target.value)} placeholder="Ej. 34" className={inp} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Género</label><div className="mt-1.5">
              <Select value={form.gender} onChange={v => set("gender", v)}
                options={[{value:"",label:"— Sin especificar"},{value:"Hombre",label:"Hombre"},{value:"Mujer",label:"Mujer"},{value:"Otro",label:"Otro"}]}
                className={`${inp} text-left`} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Ciudad</label><div className="mt-1.5">
              <input value={form.client_city} onChange={e => set("client_city", e.target.value)} placeholder="Ej. Monterrey" className={inp} />
            </div></div>
            <div><label className="text-xs text-[#6b7385]">Estado</label><div className="mt-1.5">
              <input value={form.client_state} onChange={e => set("client_state", e.target.value)} placeholder="Ej. Nuevo León" className={inp} />
            </div></div>
          </div>
        </div>

        {/* Bitácora */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <h3 className="font-serif text-navy text-[28px] mb-4">Bitácora de actividades</h3>
          {!isNew && (
            <div className="flex gap-2 mb-4 flex-wrap">
              <Select value={actType} onChange={setActType}
                options={TIPOS_ACTIVIDAD.map(t => ({value:t,label:t}))}
                className="bg-stone rounded-xl px-3.5 py-2.5 text-sm text-left focus:outline-none"/>
              <input value={actDesc} onChange={e => setActDesc(e.target.value)}
                onKeyDown={e => e.key === "Enter" && addActivity()}
                placeholder="¿Qué pasó? Ej. Llamé, agendamos visita el viernes"
                className="flex-1 bg-stone rounded-xl px-4 py-2 text-sm focus:outline-none focus:bg-white min-w-[200px]" />
              <button onClick={addActivity} className="bg-navy hover:bg-navy-mid text-white text-sm px-4 py-2 rounded-xl">Agregar</button>
            </div>
          )}
          {acts.length === 0 ? (
            <div className="text-sm text-[#6b7385] text-center py-6">
              {isNew ? "Podrás agregar actividades después de crear el cliente." : "Sin actividades. Agrega la primera arriba."}
            </div>
          ) : (
            <div className="space-y-3">
              {acts.map((a: any) => (
                <div key={a.id} className="flex gap-3 pb-3 border-b border-stone last:border-0">
                  <div className="flex-shrink-0 w-8 h-8 rounded-full bg-cream text-navy flex items-center justify-center text-[11px] font-semibold uppercase">
                    {a.type.slice(0, 2)}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="text-sm text-navy">{a.description}</div>
                    <div className="text-xs text-[#6b7385] mt-0.5">
                      {a.user?.full_name || "Sistema"} · {new Date(a.created_at).toLocaleString("es-MX")}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Sidebar */}
      <div className="space-y-6">
        {/* Cambio rápido de estado */}
        <div className="bg-white rounded-[28px] shadow-float p-6">
          <h3 className="font-serif text-navy text-[28px] mb-4">Cambio rápido de estado</h3>
          <div className="space-y-1.5">
            {ESTADOS_LEAD.map(s => (
              <button key={s}
                onClick={() => { set("status", s); if (!isNew) setTimeout(save, 100); }}
                className={`w-full text-left text-sm px-3 py-2.5 rounded-xl transition flex items-center gap-2 ${
                  form.status === s
                    ? `${STATUS_COLORS[s] || "bg-cream text-navy"} font-medium`
                    : "text-[#6b7385] hover:bg-stone hover:text-navy"
                }`}>
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${form.status === s ? "bg-current opacity-60" : "bg-stone"}`}></span>
                {s}
              </button>
            ))}
          </div>
        </div>

        {/* Info del registro */}
        {!isNew && (
          <div className="bg-white rounded-[28px] shadow-float p-6 space-y-3">
            <h3 className="font-serif text-navy text-[28px] mb-1">Resumen del registro</h3>
            <div className="text-xs text-[#6b7385] space-y-2">
              <div className="flex justify-between"><span>Origen</span><span className="text-navy font-medium">{lead.source || "—"}</span></div>
              <div className="flex justify-between"><span>Fecha de llegada</span><span className="text-navy font-medium">{form.lead_date ? fechaYmdLarga(form.lead_date) : "—"}</span></div>
              <div className="flex justify-between"><span>Registrado en el sistema</span><span className="text-navy">{new Date(lead.created_at).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" })}</span></div>
              <div className="flex justify-between"><span>Último contacto</span><span className="text-navy">{lead.last_contact_at ? new Date(lead.last_contact_at).toLocaleDateString("es-MX") : "—"}</span></div>
              {lead.utm_data && Object.keys(lead.utm_data).length > 0 && (
                <div className="pt-2 border-t border-stone">
                  <div className="font-medium text-navy mb-1">Campaña de origen</div>
                  {Object.entries(lead.utm_data).map(([k, v]) => (
                    <div key={k} className="flex justify-between">
                      <span>{k.replace("utm_", "")}</span>
                      <span className="text-navy">{String(v)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
    </div>
  );
}
