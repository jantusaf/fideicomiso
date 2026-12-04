import { useEffect, useMemo, useState } from "react";
import * as XLSX from "xlsx";
import { saveAs } from "file-saver";
import servicioDevengado from "../../services/devengadoPit";
import { useTemaColores } from "../../context/ModoOscuroContext";
import { crearEstilos, CabeceraSeccion } from "./flujoproyectado";

import RequestQuoteIcon from "@mui/icons-material/RequestQuote";
import CalendarMonthIcon from "@mui/icons-material/CalendarMonth";
import PeopleAltIcon from "@mui/icons-material/PeopleAlt";
import FileDownloadIcon from "@mui/icons-material/FileDownload";
import InfoOutlinedIcon from "@mui/icons-material/InfoOutlined";
import ChevronLeftIcon from "@mui/icons-material/ChevronLeft";
import ChevronRightIcon from "@mui/icons-material/ChevronRight";

const MESES = ["Enero", "Febrero", "Marzo", "Abril", "Mayo", "Junio", "Julio", "Agosto", "Septiembre", "Octubre", "Noviembre", "Diciembre"];
const CORTOS = ["Ene", "Feb", "Mar", "Abr", "May", "Jun", "Jul", "Ago", "Sep", "Oct", "Nov", "Dic"];

const moneda = (n) => "$ " + (Number(n) || 0).toLocaleString("es-AR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Hasta qué mes se muestra por defecto: el último mes CERRADO (el mes en curso todavía no terminó de devengarse).
const hastaPorDefecto = (anio, mesActual) => {
  if (!mesActual) return 12;
  if (anio < mesActual.anio) return 12;
  if (anio > mesActual.anio) return 12;
  return mesActual.mes > 1 ? mesActual.mes - 1 : 1;
};

export default function DevengadoPit() {
  const c = useTemaColores();
  const s = crearEstilos(c);

  const [anio, setAnio] = useState(new Date().getFullYear());
  const [datos, setDatos] = useState(null);
  const [errorCarga, setErrorCarga] = useState(null); // { anio, mensaje }
  const [desde, setDesde] = useState(1);
  const [hasta, setHasta] = useState(null); // null = el último mes cerrado
  const [soloHabilitados, setSoloHabilitados] = useState(false);
  const [busqueda, setBusqueda] = useState("");
  const [verClientes, setVerClientes] = useState(true);

  useEffect(() => {
    let cancelado = false;
    servicioDevengado
      .traer(anio)
      .then((data) => {
        if (cancelado) return;
        if (!data || !Array.isArray(data.meses)) setErrorCarga({ anio, mensaje: "No se pudo cargar el devengado del PIT." });
        else setDatos(data);
      })
      .catch((err) => {
        console.error(err);
        if (!cancelado) setErrorCarga({ anio, mensaje: "No se pudo cargar el devengado del PIT." });
      });
    return () => {
      cancelado = true;
    };
  }, [anio]);

  // Se está cargando mientras los datos que hay no sean los del año pedido (y no haya fallado ese año).
  const error = errorCarga && errorCarga.anio === anio ? errorCarga.mensaje : null;
  const cargando = !error && (!datos || datos.anio !== anio);

  const cambiarAnio = (delta) => {
    setAnio((a) => a + delta);
    setDesde(1);
    setHasta(null);
  };

  const hastaEfectivo = Math.max(desde, hasta ?? hastaPorDefecto(anio, datos?.mesActual));

  const mesesRango = useMemo(() => {
    if (!datos) return [];
    return datos.meses
      .filter((m) => m.mes >= desde && m.mes <= hastaEfectivo)
      .map((m) => ({
        mes: m.mes,
        cuotas: soloHabilitados ? m.cuotasHabilitados : m.cuotas,
        devengado: soloHabilitados ? m.devengadoHabilitados : m.devengado,
        iccPendiente: m.iccPendiente,
        enCurso: datos.mesActual.anio === anio && datos.mesActual.mes === m.mes,
        futuro: datos.mesActual.anio * 12 + datos.mesActual.mes < anio * 12 + m.mes,
      }));
  }, [datos, desde, hastaEfectivo, soloHabilitados, anio]);

  const total = useMemo(() => mesesRango.reduce((acc, m) => acc + m.devengado, 0), [mesesRango]);
  const totalCuotas = useMemo(() => mesesRango.reduce((acc, m) => acc + m.cuotas, 0), [mesesRango]);
  const mesesConDatos = mesesRango.filter((m) => m.cuotas > 0).length;

  const clientes = useMemo(() => {
    if (!datos) return [];
    const q = busqueda.trim().toLowerCase();
    return datos.clientes
      .filter((cl) => !soloHabilitados || cl.habilitado)
      .map((cl) => ({
        ...cl,
        totalRango: mesesRango.reduce((acc, m) => acc + (cl.meses[m.mes] || 0), 0),
      }))
      .filter((cl) => cl.totalRango > 0)
      .filter((cl) => !q || `${cl.nombre} ${cl.cuil_cuit}`.toLowerCase().includes(q))
      .sort((a, b) => b.totalRango - a.totalRango);
  }, [datos, mesesRango, soloHabilitados, busqueda]);

  const totalClientes = clientes.reduce((acc, cl) => acc + cl.totalRango, 0);
  const hayEstimados = mesesRango.some((m) => m.iccPendiente > 0 && !m.futuro);

  const descargarExcel = () => {
    const nombrePeriodo = `${CORTOS[desde - 1]}-${CORTOS[hastaEfectivo - 1]} ${anio}`;
    const alcance = soloHabilitados ? "solo clientes habilitados" : "todos los clientes del PIT";

    const filasMes = [
      [`Devengado mensual — Parque Industrial Tecnológico (${nombrePeriodo})`],
      [`Alcance: ${alcance}. Cuotas vigentes, devengadas en su mes de vencimiento.`],
      [],
      ["Mes", "Cuotas", "Devengado"],
      ...mesesRango.map((m) => [MESES[m.mes - 1], m.cuotas, m.devengado]),
      ["TOTAL", totalCuotas, total],
    ];
    const hojaMes = XLSX.utils.aoa_to_sheet(filasMes);
    hojaMes["!cols"] = [{ wch: 16 }, { wch: 10 }, { wch: 20 }];
    // formato de moneda en la columna de montos (la fila de encabezados es la 4)
    for (let r = 4; r < filasMes.length; r += 1) {
      const celda = hojaMes[XLSX.utils.encode_cell({ r, c: 2 })];
      if (celda) celda.z = "#,##0.00";
    }

    const filasCli = [
      ["Cliente", "CUIT", "Habilitado", ...mesesRango.map((m) => MESES[m.mes - 1]), "Total"],
      ...clientes.map((cl) => [
        (cl.nombre || "").trim(),
        cl.cuil_cuit,
        cl.habilitado ? "Sí" : "No",
        ...mesesRango.map((m) => cl.meses[m.mes] || 0),
        cl.totalRango,
      ]),
      ["TOTAL", "", "", ...mesesRango.map((m) => clientes.reduce((acc, cl) => acc + (cl.meses[m.mes] || 0), 0)), totalClientes],
    ];
    const hojaCli = XLSX.utils.aoa_to_sheet(filasCli);
    hojaCli["!cols"] = [{ wch: 34 }, { wch: 16 }, { wch: 11 }, ...mesesRango.map(() => ({ wch: 15 })), { wch: 17 }];
    for (let r = 1; r < filasCli.length; r += 1) {
      for (let col = 3; col < filasCli[0].length; col += 1) {
        const celda = hojaCli[XLSX.utils.encode_cell({ r, c: col })];
        if (celda) celda.z = "#,##0.00";
      }
    }

    const libro = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(libro, hojaMes, "Devengado mensual");
    XLSX.utils.book_append_sheet(libro, hojaCli, "Por cliente");
    const salida = XLSX.write(libro, { bookType: "xlsx", type: "array" });
    saveAs(new Blob([salida], { type: "application/octet-stream" }), `Devengado_PIT_${CORTOS[desde - 1]}-${CORTOS[hastaEfectivo - 1]}_${anio}.xlsx`);
  };

  const estiloSelect = {
    padding: "6px 8px", fontSize: 13, borderRadius: 8, border: `1px solid ${c.BORDER_INPUT}`,
    background: c.BG_INPUT, color: c.TEXT_FUERTE, fontFamily: "inherit", cursor: "pointer",
  };
  const botonAnio = {
    display: "flex", alignItems: "center", justifyContent: "center", width: 26, height: 26, borderRadius: 8,
    border: "none", background: "transparent", color: c.COLOR_NAVY, cursor: "pointer",
  };
  const tarjeta = (titulo, valor, detalle, color) => (
    <div style={{ ...s.section, marginBottom: 0, padding: "14px 18px", flex: "1 1 240px" }}>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: c.TEXT_MUTED }}>{titulo}</div>
      <div style={{ fontSize: 22, fontWeight: 800, color: c.TEXT_FUERTE, margin: "4px 0 6px" }}>{valor}</div>
      <div style={{ fontSize: 12, color: c.TEXT_MUTED }}>{detalle}</div>
      <div style={{ height: 3, borderRadius: 3, background: color, marginTop: 10, opacity: 0.7 }} />
    </div>
  );
  const etiqueta = (texto, color) => (
    <span style={{ marginLeft: 8, padding: "1px 8px", borderRadius: 999, fontSize: 10.5, fontWeight: 700, background: `${color}22`, color }}>{texto}</span>
  );
  const td = { ...s.td, fontSize: 12.5, padding: "7px 10px" };
  const th = { ...s.th, fontSize: 11.5, padding: "8px 10px" };

  const rangoTexto = `${MESES[desde - 1]} a ${MESES[hastaEfectivo - 1]} ${anio}`;

  return (
    <div style={s.page}>
      <div style={s.pageHeader}>
        <div style={s.pageIcon}><RequestQuoteIcon /></div>
        <div>
          <h2 style={s.pageTitle}>Devengado mensual PIT</h2>
          <div style={s.pageSubtitle}>Cuotas devengadas de los clientes del Parque, mes por mes · {rangoTexto}</div>
        </div>
        <div style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, background: c.BG_CARD, border: `1px solid ${c.BORDER}`, borderRadius: 10, padding: "6px 10px", boxShadow: c.SHADOW_CARD }}>
          <button style={botonAnio} onClick={() => cambiarAnio(-1)} title="Año anterior"><ChevronLeftIcon fontSize="small" /></button>
          <span style={{ fontSize: 15, fontWeight: 700, color: c.TEXT_FUERTE, minWidth: 46, textAlign: "center" }}>{anio}</span>
          <button style={botonAnio} onClick={() => cambiarAnio(1)} title="Año siguiente"><ChevronRightIcon fontSize="small" /></button>
        </div>
      </div>

      {cargando ? (
        <div style={s.section}><div style={{ padding: 28, textAlign: "center", color: c.TEXT_MUTED }}>Cargando…</div></div>
      ) : error ? (
        <div style={s.section}><div style={{ padding: 28, textAlign: "center", color: c.COLOR_RED }}>{error}</div></div>
      ) : (
        <>
          {/* Controles */}
          <div style={{ display: "flex", gap: 12, flexWrap: "wrap", alignItems: "center", marginBottom: 16, fontSize: 13, color: c.TEXT_FUERTE }}>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              Desde
              <select style={estiloSelect} value={desde} onChange={(e) => setDesde(Number(e.target.value))}>
                {MESES.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6 }}>
              Hasta
              <select style={estiloSelect} value={hastaEfectivo} onChange={(e) => setHasta(Number(e.target.value))}>
                {MESES.map((m, i) => <option key={m} value={i + 1} disabled={i + 1 < desde}>{m}</option>)}
              </select>
            </label>
            <label style={{ display: "flex", alignItems: "center", gap: 6, cursor: "pointer" }}>
              <input type="checkbox" checked={soloHabilitados} onChange={(e) => setSoloHabilitados(e.target.checked)} />
              Solo clientes habilitados
            </label>
            <button
              type="button"
              onClick={descargarExcel}
              style={{ marginLeft: "auto", display: "flex", alignItems: "center", gap: 6, padding: "8px 14px", borderRadius: 10, border: "none", background: c.COLOR_TEAL, color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}
            >
              <FileDownloadIcon fontSize="small" /> Descargar Excel
            </button>
          </div>

          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 22 }}>
            {tarjeta("Total devengado", moneda(total), rangoTexto, c.COLOR_TEAL)}
            {tarjeta("Promedio mensual", moneda(mesesConDatos > 0 ? total / mesesConDatos : 0), `${mesesConDatos} mes(es) con cuotas`, c.COLOR_GREEN)}
            {tarjeta("Cuotas devengadas", totalCuotas.toLocaleString("es-AR"), `${clientes.length} cliente(s) con cuotas en el período`, c.COLOR_NAVY)}
          </div>

          {/* Mes por mes */}
          <div style={s.section}>
            <CabeceraSeccion
              s={s}
              icono={<CalendarMonthIcon />}
              color={c.COLOR_TEAL}
              titulo="Total devengado mes por mes"
              subtitulo={soloHabilitados ? "Solo clientes habilitados" : "Todos los clientes del PIT, como en el Flujo de fondos"}
            />
            <div style={s.sectionBody}>
              <div style={s.tablaWrap}>
                <table style={s.tabla}>
                  <thead>
                    <tr>
                      <th style={{ ...th, textAlign: "left" }}>Mes</th>
                      <th style={th}>Cuotas</th>
                      <th style={th}>Devengado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {mesesRango.map((m) => (
                      <tr key={m.mes}>
                        <td style={{ ...td, textAlign: "left", fontWeight: 600 }}>
                          {MESES[m.mes - 1]}
                          {m.enCurso && etiqueta("mes en curso", c.COLOR_AMBER)}
                          {m.futuro && etiqueta("todavía no se devenga", c.TEXT_MUTED)}
                          {!m.futuro && m.iccPendiente > 0 && etiqueta("ICC pendiente: monto estimado", c.COLOR_AMBER)}
                        </td>
                        <td style={td}>{m.cuotas || "—"}</td>
                        <td style={{ ...td, fontWeight: 600 }}>{m.devengado ? moneda(m.devengado) : "—"}</td>
                      </tr>
                    ))}
                    <tr style={s.filaTotal}>
                      <td style={{ ...td, textAlign: "left", ...s.filaTotal }}>TOTAL</td>
                      <td style={{ ...td, ...s.filaTotal }}>{totalCuotas.toLocaleString("es-AR")}</td>
                      <td style={{ ...td, ...s.filaTotal, color: c.COLOR_TEAL }}>{moneda(total)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
              {hayEstimados && (
                <div style={{ display: "flex", gap: 8, alignItems: "flex-start", marginTop: 12, fontSize: 12.5, color: c.TEXT_MUTED }}>
                  <InfoOutlinedIcon style={{ fontSize: 17, color: c.COLOR_AMBER }} />
                  <span>Hay meses con el ICC todavía sin cargar: sus cuotas se cuentan con el monto base (sin ajuste), así que son una estimación.</span>
                </div>
              )}
            </div>
          </div>

          {/* Por cliente */}
          <div style={s.section}>
            <CabeceraSeccion
              s={s}
              icono={<PeopleAltIcon />}
              color={c.COLOR_NAVY}
              titulo="Detalle por cliente"
              subtitulo="Para verificar el total: la suma de los clientes da el total de arriba"
            />
            <div style={s.sectionBody}>
              <div style={{ display: "flex", gap: 10, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
                <input
                  value={busqueda}
                  onChange={(e) => setBusqueda(e.target.value)}
                  placeholder="Buscar cliente o CUIT…"
                  style={{ ...estiloSelect, minWidth: 220, cursor: "text" }}
                />
                <button type="button" onClick={() => setVerClientes((v) => !v)} style={{ background: "none", border: "none", color: c.COLOR_TEAL, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                  {verClientes ? "Ocultar detalle" : "Mostrar detalle"}
                </button>
              </div>
              {verClientes && (
                <div style={s.tablaWrap}>
                  <table style={s.tabla}>
                    <thead>
                      <tr>
                        <th style={{ ...th, ...s.thConcepto, minWidth: 220 }}>Cliente</th>
                        {mesesRango.map((m) => <th key={m.mes} style={th}>{CORTOS[m.mes - 1]}</th>)}
                        <th style={th}>Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {clientes.map((cl) => (
                        <tr key={cl.cuil_cuit}>
                          <td style={{ ...td, ...s.tdConcepto, minWidth: 220 }}>
                            {(cl.nombre || "").trim() || cl.cuil_cuit}
                            {!cl.habilitado && etiqueta("no habilitado", c.COLOR_RED_SUAVE)}
                            <div style={{ fontSize: 11, color: c.TEXT_MUTED, fontWeight: 400 }}>{cl.cuil_cuit}</div>
                          </td>
                          {mesesRango.map((m) => <td key={m.mes} style={td}>{cl.meses[m.mes] ? moneda(cl.meses[m.mes]) : "—"}</td>)}
                          <td style={{ ...td, fontWeight: 800 }}>{moneda(cl.totalRango)}</td>
                        </tr>
                      ))}
                      {clientes.length === 0 && (
                        <tr><td colSpan={mesesRango.length + 2} style={{ ...td, textAlign: "center", color: c.TEXT_MUTED, padding: 20 }}>Ningún cliente coincide.</td></tr>
                      )}
                      <tr style={s.filaTotal}>
                        <td style={{ ...td, ...s.tdConcepto, ...s.filaTotal }}>TOTAL</td>
                        {mesesRango.map((m) => (
                          <td key={m.mes} style={{ ...td, ...s.filaTotal }}>{moneda(clientes.reduce((acc, cl) => acc + (cl.meses[m.mes] || 0), 0))}</td>
                        ))}
                        <td style={{ ...td, ...s.filaTotal, color: c.COLOR_NAVY }}>{moneda(totalClientes)}</td>
                      </tr>
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
