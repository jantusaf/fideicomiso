import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from "recharts";
import servicioCuotas from "../../services/cuotasPit";
import { useTemaColores } from "../../context/ModoOscuroContext";
import { crearEstilos, CabeceraSeccion } from "./flujoproyectado";

import ViewListIcon from "@mui/icons-material/ViewList";
import InsightsIcon from "@mui/icons-material/Insights";
import TableChartIcon from "@mui/icons-material/TableChart";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import SearchIcon from "@mui/icons-material/Search";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

const CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];
const MESES = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];

// Colores con significado fijo (se leen igual en modo claro y oscuro).
const VERDE = "#3f7a66";
const ROJO = "#a04646";
const AMBAR = "#a3813d";
const ROSA = "#a0527a";
const CELESTE = "#4a7ba0";

const moneda = (n) => "$ " + (Number(n) || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
const entero = (n) => Number(n || 0).toLocaleString("es-AR", { maximumFractionDigits: 0 });
const porcentaje = (parte, total) => (total > 0 ? Math.round((parte / total) * 100) : 0);
const fechaLarga = (iso) => (iso ? iso.split("-").reverse().join("/") : "—");
// Millones con coma: 35208901 -> "35,2 M"
const millones = (n) => `${(n / 1e6).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} M`;

const ESTADOS_CLIENTE = {
  ACTIVO: { etiqueta: "Activo", color: VERDE },
  NUEVO: { etiqueta: "Nuevo", color: ROSA },
  TERMINADO: { etiqueta: "Terminó", color: CELESTE },
};

// Totales de un cliente en el año.
const totalesCliente = (cli) => {
  const t = { devengado: 0, cobrado: 0, impago: 0, pendiente: 0, cuotasImpagas: 0 };
  for (const m of MESES) {
    const q = cli.meses[m];
    if (!q) continue;
    t.devengado += q.monto;
    if (q.estado === "PAGADA") t.cobrado += q.monto;
    else if (q.estado === "IMPAGA") { t.impago += q.monto; t.cuotasImpagas += 1; }
    else t.pendiente += q.monto;
  }
  return t;
};

export default function CuotasPit() {
  const c = useTemaColores();
  const base = crearEstilos(c);
  // Versión formal: letra fina, títulos sobrios y encabezados de tabla discretos (mismo criterio que el nivel 2).
  const s = {
    ...base,
    pageIcon: { ...base.pageIcon, background: "rgba(100,116,139,0.12)", color: c.TEXT_MUTED },
    pageTitle: { ...base.pageTitle, fontSize: 19, fontWeight: 500, letterSpacing: 0.2 },
    pageSubtitle: { ...base.pageSubtitle, fontWeight: 400 },
    section: { ...base.section, borderRadius: 10, boxShadow: "0 1px 3px rgba(15,34,48,0.06)", borderTop: `2px solid ${c.COLOR_NAVY}` },
    sectionTitle: { ...base.sectionTitle, fontSize: 15, fontWeight: 500 },
    sectionSubtitle: { ...base.sectionSubtitle, fontWeight: 400 },
    sectionIcon: { ...base.sectionIcon, borderRadius: 9, width: 34, height: 34 },
    th: { ...base.th, fontWeight: 500, textTransform: "uppercase", letterSpacing: 0.4, fontSize: 10.5, color: c.TEXT_MUTED, background: c.BG_CARD, borderBottom: `1px solid ${c.BORDER_INPUT}` },
    td: { ...base.td, fontWeight: 400 },
  };

  const [anio, setAnio] = useState(new Date().getFullYear());
  const [datos, setDatos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null);
  const [filtro, setFiltro] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [orden, setOrden] = useState("excel");

  useEffect(() => {
    let cancelado = false;
    servicioCuotas
      .traer(anio)
      .then((data) => {
        if (cancelado) return;
        if (!data || !Array.isArray(data.clientes)) setErrorCarga({ anio, mensaje: "No se pudieron cargar las cuotas del PIT." });
        else setDatos(data);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelado) setErrorCarga({ anio, mensaje: "No se pudieron cargar las cuotas del PIT." });
      });
    return () => { cancelado = true; };
  }, [anio]);

  const cargando = (!datos || datos.anio !== anio) && errorCarga?.anio !== anio;
  const error = errorCarga?.anio === anio ? errorCarga.mensaje : null;
  const clientes = useMemo(() => (datos && datos.anio === anio ? datos.clientes : []), [datos, anio]);

  // Filas con sus totales ya calculados.
  const filas = useMemo(() => clientes.map((cli) => ({ ...cli, t: totalesCliente(cli) })), [clientes]);

  // Indicadores del resumen general.
  const resumen = useMemo(() => {
    const r = { devengado: 0, cobrado: 0, impago: 0, pendiente: 0, cuotasImpagas: 0, cuotasPagadas: 0, cuotasTotal: 0, conDeuda: 0, porEstado: { ACTIVO: 0, NUEVO: 0, TERMINADO: 0 } };
    const porMes = MESES.map((m) => ({ mes: CORTOS[m - 1], Cobrado: 0, Impago: 0, Pendiente: 0 }));
    for (const f of filas) {
      r.devengado += f.t.devengado; r.cobrado += f.t.cobrado; r.impago += f.t.impago; r.pendiente += f.t.pendiente;
      r.cuotasImpagas += f.t.cuotasImpagas;
      if (f.t.impago > 0) r.conDeuda += 1;
      r.porEstado[f.estado] = (r.porEstado[f.estado] || 0) + 1;
      for (const m of MESES) {
        const q = f.meses[m];
        if (!q) continue;
        r.cuotasTotal += 1;
        if (q.estado === "PAGADA") { porMes[m - 1].Cobrado += q.monto; r.cuotasPagadas += 1; }
        else if (q.estado === "IMPAGA") porMes[m - 1].Impago += q.monto;
        else porMes[m - 1].Pendiente += q.monto;
      }
    }
    const mayoresDeudas = [...filas].filter((f) => f.t.impago > 0).sort((a, b) => b.t.impago - a.t.impago).slice(0, 6);
    return { ...r, porMes, mayoresDeudas };
  }, [filas]);

  const totalesMes = useMemo(() => MESES.map((m) => filas.reduce((a, f) => a + (f.meses[m]?.monto || 0), 0)), [filas]);

  const conteoFiltro = useMemo(() => ({
    todos: filas.length,
    activos: filas.filter((f) => f.estado === "ACTIVO").length,
    deuda: filas.filter((f) => f.t.impago > 0).length,
    nuevos: filas.filter((f) => f.estado === "NUEVO").length,
    terminados: filas.filter((f) => f.estado === "TERMINADO").length,
  }), [filas]);

  const visibles = useMemo(() => {
    const t = busqueda.trim().toLowerCase();
    let lista = filas.filter((f) => {
      if (filtro === "activos" && f.estado !== "ACTIVO") return false;
      if (filtro === "deuda" && !(f.t.impago > 0)) return false;
      if (filtro === "nuevos" && f.estado !== "NUEVO") return false;
      if (filtro === "terminados" && f.estado !== "TERMINADO") return false;
      return !t || f.cliente.toLowerCase().includes(t);
    });
    if (orden === "deuda") lista = [...lista].sort((a, b) => b.t.impago - a.t.impago);
    if (orden === "nombre") lista = [...lista].sort((a, b) => a.cliente.localeCompare(b.cliente, "es"));
    if (orden === "monto") lista = [...lista].sort((a, b) => b.t.devengado - a.t.devengado);
    return lista;
  }, [filas, filtro, busqueda, orden]);

  const exportarExcel = () => {
    const encabezado = ["Cliente", "Estado", ...CORTOS, "Total del año", "Cobrado", "Impago", "Pendiente", "Cuotas pagadas", "Cuotas del plan", "Nota"];
    const filasXlsx = visibles.map((f) => [
      f.cliente, ESTADOS_CLIENTE[f.estado]?.etiqueta || f.estado,
      ...MESES.map((m) => (f.meses[m] ? f.meses[m].monto : "")),
      f.t.devengado, f.t.cobrado, f.t.impago, f.t.pendiente, f.cuotasPagadas, f.cuotasTotal, f.nota || "",
    ]);
    const detalle = [];
    for (const f of visibles) {
      for (const m of MESES) {
        const q = f.meses[m];
        if (q) detalle.push([f.cliente, CORTOS[m - 1], q.monto, q.estado === "PAGADA" ? "Pagada" : q.estado === "IMPAGA" ? "Impaga" : "Pendiente", q.fechaPago ? fechaLarga(q.fechaPago) : ""]);
      }
    }
    const hojaResumen = [
      ["Cuotas PIT", anio], [],
      ["Devengado del año", resumen.devengado], ["Cobrado", resumen.cobrado], ["Impago", resumen.impago], ["Pendiente", resumen.pendiente],
      ["% cobrado", porcentaje(resumen.cobrado, resumen.devengado) / 100],
      ["Clientes con impagos", resumen.conDeuda], ["Cuotas impagas", resumen.cuotasImpagas],
      ["Último pago registrado", fechaLarga(datos?.ultimoPago)],
    ];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([encabezado, ...filasXlsx]), "Cuadro");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([["Cliente", "Mes", "Monto", "Estado", "Fecha de pago"], ...detalle]), "Detalle");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(hojaResumen), "Resumen");
    const out = XLSX.write(wb, { bookType: "xlsx", type: "array" });
    saveAs(new Blob([out], { type: "application/octet-stream" }), `Cuotas PIT ${anio}.xlsx`);
  };

  const cambiarAnio = (d) => setAnio((a) => a + d);
  const botonAnio = { display: "flex", alignItems: "center", border: "none", background: "transparent", color: c.COLOR_NAVY, cursor: "pointer" };

  const tarjeta = (titulo, valor, detalle, color, extra) => (
    <div style={{ ...s.section, marginBottom: 0, padding: "14px 18px", flex: "1 1 220px" }}>
      <div style={{ fontSize: 11, fontWeight: 500, color: c.TEXT_MUTED, letterSpacing: 0.6 }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 500, color: color || c.TEXT_FUERTE, margin: "6px 0 4px", fontVariantNumeric: "tabular-nums" }}>{valor}</div>
      <div style={{ fontSize: 12, fontWeight: 400, color: c.TEXT_MUTED }}>{detalle}</div>
      {extra}
    </div>
  );

  const chip = (clave, texto) => {
    const activo = filtro === clave;
    return (
      <button key={clave} onClick={() => setFiltro(clave)} style={{
        padding: "5px 12px", borderRadius: 6, cursor: "pointer", fontSize: 12.5, fontWeight: 400,
        border: `1px solid ${activo ? (c.MODO === "dark" ? c.COLOR_NAVY : "#1a303e") : c.BORDER_INPUT}`, background: activo ? (c.MODO === "dark" ? c.COLOR_NAVY : "#1a303e") : "transparent",
        color: activo ? (c.MODO === "dark" ? "#06202f" : "#fff") : c.TEXT_FUERTE,
      }}>
        {texto} <span style={{ opacity: 0.7, fontWeight: 400 }}>{conteoFiltro[clave]}</span>
      </button>
    );
  };

  const etiquetaEstado = (estado) => {
    if (estado === "ACTIVO") return null;
    const e = ESTADOS_CLIENTE[estado];
    return <span style={{ marginLeft: 8, padding: "1px 7px", borderRadius: 4, fontSize: 10, fontWeight: 500, letterSpacing: 0.3, background: `${e.color}1f`, color: e.color }}>{e.etiqueta.toUpperCase()}</span>;
  };

  const tdCelda = { padding: "6px 5px", textAlign: "right", fontSize: 11.5, fontWeight: 400, whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums", borderRight: `1px solid ${c.BORDER}` };
  const thBase = { ...s.th, padding: "8px 5px" };

  const leyenda = (color, texto) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 12, color: c.TEXT_FUERTE }}>
      <span style={{ width: 14, height: 14, borderRadius: 3, background: `${color}2e`, border: `1px solid ${color}66` }} />{texto}
    </span>
  );

  const pctCobrado = porcentaje(resumen.cobrado, resumen.devengado);

  return (
    <div style={s.page}>
      <div style={s.pageHeader}>
        <div style={s.pageIcon}><ViewListIcon /></div>
        <div>
          <h2 style={s.pageTitle}>Cuotas PIT</h2>
          <div style={s.pageSubtitle}>Cuadro de cuotas del Parque Industrial por cliente y mes · Último pago registrado: {fechaLarga(datos?.ultimoPago)}</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 10 }}>
          <button onClick={exportarExcel} disabled={cargando || !clientes.length} style={{
            display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 6, border: "none", cursor: "pointer",
            background: c.MODO === "dark" ? c.COLOR_NAVY : "#1a303e", color: c.MODO === "dark" ? "#06202f" : "#fff", fontWeight: 400, fontSize: 13,
          }}><FileDownloadIcon fontSize="small" /> Descargar Excel</button>
          <div style={{ display: "flex", alignItems: "center", gap: 6, background: c.BG_CARD, border: `1px solid ${c.BORDER}`, borderRadius: 6, padding: "6px 10px" }}>
            <button style={botonAnio} onClick={() => cambiarAnio(-1)} title="Año anterior"><ChevronLeftIcon fontSize="small" /></button>
            <span style={{ fontSize: 14, fontWeight: 500, color: c.TEXT_FUERTE, minWidth: 46, textAlign: "center" }}>{anio}</span>
            <button style={botonAnio} onClick={() => cambiarAnio(1)} title="Año siguiente"><ChevronRightIcon fontSize="small" /></button>
          </div>
        </div>
      </div>

      {cargando ? (
        <div style={s.section}><div style={{ padding: 28, textAlign: "center", color: c.TEXT_MUTED }}>Cargando…</div></div>
      ) : error ? (
        <div style={s.section}><div style={{ padding: 28, textAlign: "center", color: c.COLOR_RED }}>{error}</div></div>
      ) : clientes.length === 0 ? (
        <div style={s.section}><div style={{ padding: 28, textAlign: "center", color: c.TEXT_MUTED }}>
          No hay cuotas cargadas para {anio}. {datos?.sinDatos ? "Falta cargar el cuadro en la base de datos." : ""}
        </div></div>
      ) : (
        <>
          {/* ---------- RESUMEN GENERAL ---------- */}
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
            {tarjeta("CLIENTES", entero(clientes.length), (
              <span>
                {resumen.porEstado.ACTIVO} activos · {resumen.porEstado.NUEVO} nuevos · {resumen.porEstado.TERMINADO} terminaron
              </span>
            ))}
            {tarjeta(`CUOTAS ${anio} (A COBRAR)`, moneda(resumen.devengado), `${entero(resumen.cuotasTotal)} cuotas en el año`)}
            {tarjeta("COBRADO", moneda(resumen.cobrado), `${pctCobrado}% de lo que corresponde cobrar`, null, (
              <div style={{ height: 4, borderRadius: 4, background: c.BORDER_INPUT, marginTop: 10, overflow: "hidden" }}>
                <div style={{ width: `${pctCobrado}%`, height: "100%", background: VERDE }} />
              </div>
            ))}
            {tarjeta("IMPAGO", moneda(resumen.impago), `${resumen.cuotasImpagas} cuotas · ${resumen.conDeuda} de ${clientes.length} clientes (${porcentaje(resumen.conDeuda, clientes.length)}%)`)}
            {tarjeta("PENDIENTE", moneda(resumen.pendiente), "Cuotas sin fecha de pago ni marca de impago")}
          </div>

          <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 22 }}>
            <div style={{ ...s.section, marginBottom: 0, flex: "2 1 560px" }}>
              <CabeceraSeccion s={s} icono={<InsightsIcon />} color={c.COLOR_NAVY} titulo="Mes por mes" subtitulo="Cuánto se cobró, cuánto está impago y cuánto falta cobrar de cada mes" />
              <div style={{ ...s.sectionBody, height: 290 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={resumen.porMes} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke={c.GRID_STROKE} vertical={false} />
                    <XAxis dataKey="mes" tick={{ fill: c.TEXT_MUTED, fontSize: 12 }} axisLine={false} tickLine={false} />
                    <YAxis tickFormatter={(v) => millones(v)} tick={{ fill: c.TEXT_MUTED, fontSize: 12 }} axisLine={false} tickLine={false} width={64} />
                    <Tooltip formatter={(v) => moneda(v)} contentStyle={{ borderRadius: 6, fontSize: 12.5, border: `1px solid ${c.BORDER_INPUT}`, background: c.BG_CARD, color: c.TOOLTIP_TEXT }} cursor={{ fill: "rgba(100,116,139,0.1)" }} />
                    <Legend iconType="square" iconSize={10} wrapperStyle={{ fontSize: 12 }} />
                    <Bar dataKey="Cobrado" stackId="a" fill={VERDE} />
                    <Bar dataKey="Impago" stackId="a" fill={ROJO} />
                    <Bar dataKey="Pendiente" stackId="a" fill={AMBAR} radius={[2, 2, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div style={{ ...s.section, marginBottom: 0, flex: "1 1 320px" }}>
              <CabeceraSeccion s={s} icono={<InsightsIcon />} color={c.COLOR_NAVY} titulo="Mayores deudas" subtitulo="Clientes con más monto impago" />
              <div style={s.sectionBody}>
                {resumen.mayoresDeudas.length === 0 && <div style={{ color: c.TEXT_MUTED, fontSize: 13 }}>No hay cuotas impagas.</div>}
                {resumen.mayoresDeudas.map((f) => (
                  <div key={f.cliente} style={{ marginBottom: 13 }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: 10, fontSize: 12.5, color: c.TEXT_FUERTE, marginBottom: 4 }}>
                      <span style={{ fontWeight: 400, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f.cliente}</span>
                      <span style={{ fontWeight: 500, color: ROJO, fontVariantNumeric: "tabular-nums", whiteSpace: "nowrap" }}>{millones(f.t.impago)}</span>
                    </div>
                    <div style={{ height: 4, borderRadius: 4, background: c.BORDER_INPUT, overflow: "hidden" }}>
                      <div style={{ width: `${(f.t.impago / resumen.mayoresDeudas[0].t.impago) * 100}%`, height: "100%", background: ROJO }} />
                    </div>
                    <div style={{ fontSize: 11.5, color: c.TEXT_MUTED, marginTop: 3 }}>{f.t.cuotasImpagas} cuota(s) impaga(s)</div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          {/* ---------- CUADRO POR CLIENTE ---------- */}
          <div style={s.section}>
            <CabeceraSeccion s={s} icono={<TableChartIcon />} color={c.COLOR_NAVY} titulo={`Cuadro de cuotas ${anio}`} subtitulo="Cada casillero es la cuota del mes: el color indica si está paga, impaga o pendiente" />
            <div style={s.sectionBody}>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
                {chip("todos", "Todos")}{chip("activos", "Activos")}{chip("deuda", "Con impagos")}{chip("nuevos", "Nuevos")}{chip("terminados", "Terminaron")}
                <div style={{ marginLeft: "auto", display: "flex", gap: 10, alignItems: "center" }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 10px", borderRadius: 6, border: `1px solid ${c.BORDER_INPUT}`, background: c.BG_INPUT }}>
                    <SearchIcon fontSize="small" style={{ color: c.TEXT_MUTED }} />
                    <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} placeholder="Buscar cliente…" style={{ border: "none", outline: "none", background: "transparent", color: c.TEXT_FUERTE, fontSize: 13, width: 160 }} />
                  </div>
                  <select value={orden} onChange={(e) => setOrden(e.target.value)} style={{ padding: "6px 10px", borderRadius: 6, border: `1px solid ${c.BORDER_INPUT}`, background: c.BG_INPUT, color: c.TEXT_FUERTE, fontSize: 13 }}>
                    <option value="excel">Orden del Excel</option>
                    <option value="deuda">Mayor deuda primero</option>
                    <option value="monto">Mayor cuota del año</option>
                    <option value="nombre">Nombre (A–Z)</option>
                  </select>
                </div>
              </div>

              <div style={{ display: "flex", gap: 18, flexWrap: "wrap", marginBottom: 12 }}>
                {leyenda(VERDE, "Pagada")}{leyenda(ROJO, "Impaga")}{leyenda(AMBAR, "Pendiente")}
                <span style={{ fontSize: 12.5, color: c.TEXT_MUTED }}>Pasá el mouse por una cuota para ver la fecha de pago</span>
              </div>

              <div style={{ ...s.tablaWrap, maxHeight: "68vh", overflow: "auto" }}>
                <table style={{ ...s.tabla, fontSize: 12 }}>
                  <thead>
                    <tr>
                      <th style={{ ...thBase, textAlign: "left", position: "sticky", left: 0, top: 0, zIndex: 3, minWidth: 200 }}>Cliente</th>
                      {MESES.map((m) => (
                        <th key={m} style={{ ...thBase, position: "sticky", top: 0, zIndex: 2, minWidth: 70 }}>
                          {CORTOS[m - 1]}
                          {datos.indices?.[m] ? <div style={{ fontSize: 10, fontWeight: 400, textTransform: "none", letterSpacing: 0, color: c.TEXT_MUTED }}>+{((datos.indices[m] - 1) * 100).toLocaleString("es-AR", { maximumFractionDigits: 1 })}%</div> : null}
                        </th>
                      ))}
                      <th style={{ ...thBase, position: "sticky", top: 0, zIndex: 2, minWidth: 84 }}>Total año</th>
                      <th style={{ ...thBase, position: "sticky", top: 0, zIndex: 2, minWidth: 80 }}>Impago</th>
                      <th style={{ ...thBase, position: "sticky", top: 0, zIndex: 2, minWidth: 96, textAlign: "center" }}>Plan de cuotas</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibles.map((f) => {
                      const fondoCliente = f.estado === "NUEVO" ? `${ROSA}14` : f.estado === "TERMINADO" ? `${CELESTE}18` : c.BG_CARD;
                      return (
                        <tr key={f.cliente}>
                          <td style={{ ...s.td, textAlign: "left", position: "sticky", left: 0, zIndex: 1, background: c.BG_CARD, boxShadow: `inset 0 0 0 100px ${fondoCliente}`, fontWeight: 400, whiteSpace: "nowrap", fontSize: 12 }} title={f.nota || undefined}>
                            {f.cliente}{etiquetaEstado(f.estado)}
                            {f.nota ? <div style={{ fontSize: 10.5, fontWeight: 400, color: c.TEXT_MUTED, whiteSpace: "normal" }}>{f.nota}</div> : null}
                          </td>
                          {MESES.map((m) => <CeldaMes key={m} q={f.meses[m]} tdCelda={tdCelda} c={c} />)}
                          <td style={{ ...tdCelda, fontWeight: 500, color: c.TEXT_FUERTE }}>{f.t.devengado ? entero(f.t.devengado) : "–"}</td>
                          <td style={{ ...tdCelda, fontWeight: 500, color: f.t.impago ? ROJO : c.TEXT_MUTED }}>{f.t.impago ? entero(f.t.impago) : "–"}</td>
                          <td style={{ ...tdCelda, textAlign: "center" }}>
                            {f.cuotasTotal ? (
                              <>
                                <div style={{ fontSize: 11.5, fontWeight: 400, color: c.TEXT_FUERTE }}>{f.cuotasPagadas} de {f.cuotasTotal}</div>
                                <div style={{ height: 3, borderRadius: 3, background: c.BORDER_INPUT, marginTop: 4, overflow: "hidden" }}>
                                  <div style={{ width: `${porcentaje(f.cuotasPagadas, f.cuotasTotal)}%`, height: "100%", background: f.estado === "TERMINADO" ? CELESTE : VERDE }} />
                                </div>
                              </>
                            ) : <span style={{ color: c.TEXT_MUTED }}>–</span>}
                          </td>
                        </tr>
                      );
                    })}
                    {visibles.length === 0 && (
                      <tr><td colSpan={16} style={{ padding: 22, textAlign: "center", color: c.TEXT_MUTED }}>Ningún cliente coincide con el filtro.</td></tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td style={{ ...s.td, textAlign: "left", position: "sticky", left: 0, bottom: 0, zIndex: 2, background: c.BG_INPUT, fontWeight: 500, textTransform: "uppercase", fontSize: 10.5, letterSpacing: 0.4 }}>Total del mes</td>
                      {totalesMes.map((t, i) => <td key={i} style={{ ...tdCelda, position: "sticky", bottom: 0, zIndex: 1, background: c.BG_INPUT, fontWeight: 500, color: c.TEXT_FUERTE }}>{t ? entero(t) : "–"}</td>)}
                      <td style={{ ...tdCelda, position: "sticky", bottom: 0, zIndex: 1, background: c.BG_INPUT, fontWeight: 500 }}>{entero(resumen.devengado)}</td>
                      <td style={{ ...tdCelda, position: "sticky", bottom: 0, zIndex: 1, background: c.BG_INPUT, fontWeight: 500, color: ROJO }}>{entero(resumen.impago)}</td>
                      <td style={{ ...tdCelda, position: "sticky", bottom: 0, zIndex: 1, background: c.BG_INPUT }} />
                    </tr>
                  </tfoot>
                </table>
              </div>
              <div style={{ marginTop: 10, fontSize: 12, color: c.TEXT_MUTED }}>
                Los totales del resumen se calculan sumando las cuotas de cada cliente. “Pendiente” es una cuota sin fecha de pago y sin marca de impago.
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

// Casillero de una cuota. El color indica el estado a simple vista.
function CeldaMes({ q, tdCelda, c }) {
  if (!q) return <td style={{ ...tdCelda, color: c.TEXT_MUTED, opacity: 0.45 }}>–</td>;
  const color = q.estado === "PAGADA" ? VERDE : q.estado === "IMPAGA" ? ROJO : AMBAR;
  const titulo = q.estado === "PAGADA" ? `Pagada el ${fechaLarga(q.fechaPago)}` : q.estado === "IMPAGA" ? "Impaga" : "Pendiente de pago";
  return (
    <td title={titulo} style={{ ...tdCelda, background: `${color}${q.estado === "PENDIENTE" ? "12" : q.estado === "IMPAGA" ? "1f" : "14"}`, color: q.estado === "IMPAGA" ? ROJO : c.TEXT_FUERTE }}>
      {entero(q.monto)}
    </td>
  );
}
