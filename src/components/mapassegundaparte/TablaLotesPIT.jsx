import { useMemo, useState } from "react";
import { ESTADOS_PIT, SITUACIONES_PIT, estadoPit, situacionPit, superficieNumerica } from "./pitLotesUtil";

const TINTA = "#1a303e";
const GRIS = "#6b7a86";
const BORDE = "#e3e8ec";

const comparar = (a, b) => String(a ?? "").localeCompare(String(b ?? ""), "es", { numeric: true, sensitivity: "base" });

const fechaCorta = (valor) => {
    if (!valor) return "";
    const f = new Date(valor);
    if (Number.isNaN(f.getTime())) return "";
    const dos = (n) => String(n).padStart(2, "0");
    return `${dos(f.getDate())}/${dos(f.getMonth() + 1)}/${String(f.getFullYear()).slice(2)} ${dos(f.getHours())}:${dos(f.getMinutes())}`;
};

const COLUMNAS = [
    { clave: "mz", titulo: "Manzana", valor: (f) => f.mz, ancho: 84 },
    { clave: "lote", titulo: "Lote", valor: (f) => f.lote, ancho: 84 },
    { clave: "estado", titulo: "Estado", valor: (f) => f.estadoClave, ancho: 150 },
    { clave: "situacion", titulo: "Situación", valor: (f) => f.situacion, ancho: 140 },
    { clave: "empresa", titulo: "Empresa", valor: (f) => f.empresa, ancho: 220 },
    { clave: "sup", titulo: "Superficie", valor: (f) => superficieNumerica(f.sup), ancho: 100, numero: true },
    { clave: "medidas", titulo: "Medidas", valor: (f) => f.medidas, ancho: 110 },
    { clave: "mod", titulo: "Modificado", valor: (f) => f.info?.actualizado_en || "", ancho: 118 },
];

const estiloSelect = {
    padding: "5px 6px", fontSize: 12.5, borderRadius: 7, border: `1px solid ${BORDE}`, background: "#fff",
    color: TINTA, fontFamily: "inherit", maxWidth: "100%", cursor: "pointer",
};

function Chip({ activo, color, onClick, children }) {
    return (
        <button type="button" onClick={onClick} style={{
            display: "inline-flex", alignItems: "center", gap: 6, padding: "5px 12px", borderRadius: 999, cursor: "pointer", fontFamily: "inherit",
            fontSize: 12.5, fontWeight: 700, border: `1.5px solid ${activo ? color : BORDE}`, background: activo ? `${color}1f` : "#fff", color: TINTA,
        }}>
            <span style={{ width: 9, height: 9, borderRadius: "50%", background: color }} />
            {children}
        </button>
    );
}

// Vista en tabla de los lotes del PIT: buscar, filtrar, ordenar y (nivel 8) cambiar estado y situación,
// de a uno o de a varios. Usa los mismos datos que el mapa: lo que se cambia acá se ve en los pins.
export default function TablaLotesPIT({ filas, puedeEditar, cargando, onVerFicha, onCambiar, onCambiarVarios, onExportar, onVolverAlMapa, margenSuperior = 0 }) {
    const [busqueda, setBusqueda] = useState("");
    const [fEstado, setFEstado] = useState("");
    const [fSituacion, setFSituacion] = useState("");
    const [fEmpresa, setFEmpresa] = useState("");
    const [orden, setOrden] = useState({ clave: "mz", dir: 1 });
    const [seleccion, setSeleccion] = useState(() => new Set());
    const [guardando, setGuardando] = useState(null);
    const [mensaje, setMensaje] = useState(null);
    const [masivo, setMasivo] = useState({ estado: "", situacion: "" });
    const [progreso, setProgreso] = useState(null);

    const conteo = useMemo(() => {
        const c = Object.fromEntries(ESTADOS_PIT.map((e) => [e.valor, 0]));
        filas.forEach((f) => { c[f.estadoClave] = (c[f.estadoClave] || 0) + 1; });
        return c;
    }, [filas]);

    const visibles = useMemo(() => {
        const q = busqueda.trim().toLowerCase();
        const columna = COLUMNAS.find((c) => c.clave === orden.clave) || COLUMNAS[0];
        return filas
            .filter((f) => !fEstado || f.estadoClave === fEstado)
            .filter((f) => !fSituacion || (fSituacion === "__sin__" ? !f.situacion : f.situacion === fSituacion))
            .filter((f) => !fEmpresa || (fEmpresa === "con" ? !!f.empresa : !f.empresa))
            .filter((f) => !q || [f.mz, f.lote, f.empresa, f.situacion, f.estado, f.medidas, f.sup, f.observaciones, f.id].some((v) => String(v ?? "").toLowerCase().includes(q)))
            .sort((a, b) => {
                const va = columna.valor(a);
                const vb = columna.valor(b);
                const r = columna.numero ? va - vb : comparar(va, vb);
                return (r || comparar(a.mz, b.mz) || comparar(a.lote, b.lote) || comparar(a.id, b.id)) * orden.dir;
            });
    }, [filas, busqueda, fEstado, fSituacion, fEmpresa, orden]);

    const idsVisibles = visibles.map((f) => f.id);
    const todosMarcados = idsVisibles.length > 0 && idsVisibles.every((id) => seleccion.has(id));
    const seleccionadas = filas.filter((f) => seleccion.has(f.id));

    const alternarTodos = () => {
        setSeleccion((prev) => {
            const nueva = new Set(prev);
            if (todosMarcados) idsVisibles.forEach((id) => nueva.delete(id));
            else idsVisibles.forEach((id) => nueva.add(id));
            return nueva;
        });
    };
    const alternarUno = (id) => setSeleccion((prev) => {
        const nueva = new Set(prev);
        if (nueva.has(id)) nueva.delete(id); else nueva.add(id);
        return nueva;
    });

    const ordenarPor = (clave) => setOrden((o) => (o.clave === clave ? { clave, dir: -o.dir } : { clave, dir: 1 }));

    const cambiar = async (fila, parche) => {
        setGuardando(fila.id);
        setMensaje(null);
        try {
            await onCambiar(fila, parche);
        } catch (e) {
            const dato = e?.response?.data;
            setMensaje({ tipo: "error", texto: `No se pudo guardar el lote ${fila.lote || fila.id}: ${(typeof dato === "object" && dato?.error) || "revisá la conexión"}.` });
        }
        setGuardando(null);
    };

    const aplicarMasivo = async () => {
        const parche = {};
        if (masivo.estado) parche.estado = masivo.estado;
        if (masivo.situacion) parche.situacion = masivo.situacion === "__quitar__" ? "" : masivo.situacion;
        if (Object.keys(parche).length === 0) { setMensaje({ tipo: "error", texto: "Elegí un estado o una situación para aplicar." }); return; }
        const detalle = [parche.estado && `estado "${estadoPit(parche.estado)?.etiqueta}"`, "situacion" in parche && (parche.situacion ? `situación "${parche.situacion}"` : "situación vacía")].filter(Boolean).join(" y ");
        if (!window.confirm(`Se va a cambiar ${detalle} en ${seleccionadas.length} lote(s). ¿Continuar?`)) return;
        setGuardando("masivo");
        setMensaje(null);
        setProgreso({ hecho: 0, total: seleccionadas.length });
        const { ok, errores } = await onCambiarVarios(seleccionadas, parche, (hecho) => setProgreso({ hecho, total: seleccionadas.length }));
        setProgreso(null);
        setGuardando(null);
        if (errores.length === 0) {
            setMensaje({ tipo: "ok", texto: `Listo: se actualizaron ${ok} lote(s).` });
            setSeleccion(new Set());
            setMasivo({ estado: "", situacion: "" });
        } else {
            setMensaje({ tipo: "error", texto: `Se actualizaron ${ok} y fallaron ${errores.length}: ${errores.slice(0, 5).join(", ")}${errores.length > 5 ? "…" : ""}. Quedan marcados para reintentar.` });
            setSeleccion(new Set(errores));
        }
    };

    const hayFiltros = busqueda || fEstado || fSituacion || fEmpresa;
    const limpiar = () => { setBusqueda(""); setFEstado(""); setFSituacion(""); setFEmpresa(""); };

    return (
        <div style={{ position: "absolute", top: margenSuperior, left: 0, right: 0, bottom: 0, zIndex: 1100, background: "#f3f6f8", display: "flex", flexDirection: "column", fontFamily: "inherit", color: TINTA }}>
            {/* Encabezado */}
            <div style={{ padding: "14px 18px 8px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
                <div>
                    <div style={{ fontWeight: 800, fontSize: 19 }}>Lotes del Parque Industrial</div>
                    <div style={{ fontSize: 12.5, color: GRIS }}>
                        {cargando ? "Cargando datos…" : `${visibles.length} de ${filas.length} lotes${hayFiltros ? " (con filtros)" : ""}`}
                    </div>
                </div>
                <div style={{ display: "flex", gap: 8 }}>
                    <button type="button" onClick={onExportar} style={{ padding: "8px 14px", borderRadius: 9, border: `1px solid ${TINTA}`, background: "#fff", color: TINTA, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                        Descargar Excel
                    </button>
                    <button type="button" onClick={onVolverAlMapa} style={{ padding: "8px 14px", borderRadius: 9, border: "none", background: TINTA, color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>
                        Ver mapa
                    </button>
                </div>
            </div>

            {/* Resumen por estado (también filtra) */}
            <div style={{ padding: "0 18px 8px", display: "flex", gap: 8, flexWrap: "wrap" }}>
                {ESTADOS_PIT.map((e) => (
                    <Chip key={e.valor} color={e.color} activo={fEstado === e.valor} onClick={() => setFEstado(fEstado === e.valor ? "" : e.valor)}>
                        {e.etiqueta} · {conteo[e.valor] || 0}
                    </Chip>
                ))}
            </div>

            {/* Búsqueda y filtros */}
            <div style={{ padding: "0 18px 10px", display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                <input
                    value={busqueda}
                    onChange={(e) => setBusqueda(e.target.value)}
                    placeholder="Buscar por lote, manzana, empresa…"
                    style={{ ...estiloSelect, flex: "1 1 220px", minWidth: 180, padding: "8px 11px", fontSize: 13.5, cursor: "text" }}
                />
                <select style={estiloSelect} value={fSituacion} onChange={(e) => setFSituacion(e.target.value)}>
                    <option value="">Todas las situaciones</option>
                    {SITUACIONES_PIT.map((s) => <option key={s.valor} value={s.valor}>{s.valor}</option>)}
                    <option value="__sin__">Sin definir</option>
                </select>
                <select style={estiloSelect} value={fEmpresa} onChange={(e) => setFEmpresa(e.target.value)}>
                    <option value="">Con y sin empresa</option>
                    <option value="con">Con empresa</option>
                    <option value="sin">Sin empresa</option>
                </select>
                {hayFiltros && (
                    <button type="button" onClick={limpiar} style={{ background: "none", border: "none", color: "#1E88E5", fontWeight: 700, fontSize: 13, cursor: "pointer" }}>Limpiar filtros</button>
                )}
            </div>

            {/* Cambios en bloque (solo quien edita) */}
            {puedeEditar && seleccionadas.length > 0 && (
                <div style={{ margin: "0 18px 10px", padding: "10px 12px", background: "#fff", border: `1.5px solid ${TINTA}`, borderRadius: 10, display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
                    <b style={{ fontSize: 13 }}>{seleccionadas.length} seleccionado(s)</b>
                    <select style={estiloSelect} value={masivo.estado} onChange={(e) => setMasivo((m) => ({ ...m, estado: e.target.value }))} disabled={guardando === "masivo"}>
                        <option value="">Estado: no cambiar</option>
                        {ESTADOS_PIT.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
                    </select>
                    <select style={estiloSelect} value={masivo.situacion} onChange={(e) => setMasivo((m) => ({ ...m, situacion: e.target.value }))} disabled={guardando === "masivo"}>
                        <option value="">Situación: no cambiar</option>
                        {SITUACIONES_PIT.map((s) => <option key={s.valor} value={s.valor}>{s.valor}</option>)}
                        <option value="__quitar__">Dejar sin definir</option>
                    </select>
                    <button type="button" onClick={aplicarMasivo} disabled={guardando === "masivo"} style={{ padding: "7px 14px", borderRadius: 8, border: "none", background: TINTA, color: "#fff", fontWeight: 700, fontSize: 13, cursor: "pointer", opacity: guardando === "masivo" ? 0.7 : 1 }}>
                        {progreso ? `Aplicando ${progreso.hecho}/${progreso.total}…` : "Aplicar"}
                    </button>
                    <button type="button" onClick={() => setSeleccion(new Set())} disabled={guardando === "masivo"} style={{ background: "none", border: "none", color: GRIS, fontWeight: 700, fontSize: 13, cursor: "pointer" }}>Quitar selección</button>
                </div>
            )}

            {mensaje && (
                <div style={{ margin: "0 18px 10px", padding: "8px 12px", borderRadius: 8, fontSize: 13, background: mensaje.tipo === "ok" ? "#ecf8f0" : "#fdecea", color: mensaje.tipo === "ok" ? "#166534" : "#b3261e" }}>
                    {mensaje.texto}
                </div>
            )}

            {/* Tabla */}
            <div style={{ flex: 1, minHeight: 0, overflow: "auto", margin: "0 18px 16px", background: "#fff", border: `1px solid ${BORDE}`, borderRadius: 12 }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                    <thead>
                        <tr>
                            {puedeEditar && (
                                <th style={{ position: "sticky", top: 0, background: "#f7f9fa", padding: "9px 10px", borderBottom: `1px solid ${BORDE}`, width: 34 }}>
                                    <input type="checkbox" checked={todosMarcados} onChange={alternarTodos} aria-label="Marcar todos los lotes visibles" />
                                </th>
                            )}
                            {COLUMNAS.map((c) => (
                                <th key={c.clave} onClick={() => ordenarPor(c.clave)} style={{
                                    position: "sticky", top: 0, background: "#f7f9fa", padding: "9px 10px", borderBottom: `1px solid ${BORDE}`, textAlign: c.numero ? "right" : "left",
                                    fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4, color: GRIS, cursor: "pointer", whiteSpace: "nowrap", minWidth: c.ancho, userSelect: "none",
                                }}>
                                    {c.titulo}{orden.clave === c.clave ? (orden.dir === 1 ? " ▲" : " ▼") : ""}
                                </th>
                            ))}
                            <th style={{ position: "sticky", top: 0, background: "#f7f9fa", padding: "9px 10px", borderBottom: `1px solid ${BORDE}`, width: 70 }} />
                        </tr>
                    </thead>
                    <tbody>
                        {visibles.map((f, i) => {
                            const est = estadoPit(f.estadoClave);
                            const sit = situacionPit(f.situacion);
                            const ocupada = guardando === f.id || guardando === "masivo";
                            return (
                                <tr key={f.id} style={{ background: seleccion.has(f.id) ? "#eaf3fb" : i % 2 ? "#fbfcfd" : "#fff", opacity: ocupada ? 0.6 : 1 }}>
                                    {puedeEditar && (
                                        <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}` }}>
                                            <input type="checkbox" checked={seleccion.has(f.id)} onChange={() => alternarUno(f.id)} aria-label={`Marcar lote ${f.lote || f.id}`} />
                                        </td>
                                    )}
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}` }}>{f.mz || <span style={{ color: "#c2cad1" }}>—</span>}</td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}`, fontWeight: 700 }}>{f.lote || <span style={{ color: "#c2cad1", fontWeight: 400 }}>s/n</span>}</td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}` }}>
                                        {puedeEditar ? (
                                            <select
                                                value={f.estadoClave}
                                                disabled={ocupada}
                                                onChange={(e) => cambiar(f, { estado: e.target.value })}
                                                style={{ ...estiloSelect, borderColor: est?.color, background: `${est?.color}1f`, fontWeight: 700 }}
                                            >
                                                {ESTADOS_PIT.map((e) => <option key={e.valor} value={e.valor}>{e.etiqueta}</option>)}
                                            </select>
                                        ) : (
                                            <span style={{ display: "inline-flex", alignItems: "center", gap: 7, fontWeight: 600 }}>
                                                <span style={{ width: 9, height: 9, borderRadius: "50%", background: est?.color || "#999" }} />{est?.etiqueta || f.estado}
                                            </span>
                                        )}
                                    </td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}` }}>
                                        {puedeEditar ? (
                                            <select
                                                value={f.situacion || ""}
                                                disabled={ocupada}
                                                onChange={(e) => cambiar(f, { situacion: e.target.value })}
                                                style={{ ...estiloSelect, background: sit?.fondo || "#fff", color: sit?.texto || TINTA, fontWeight: sit ? 700 : 500 }}
                                            >
                                                <option value="">Sin definir</option>
                                                {SITUACIONES_PIT.map((s) => <option key={s.valor} value={s.valor}>{s.valor}</option>)}
                                            </select>
                                        ) : sit ? (
                                            <span style={{ background: sit.fondo, color: sit.texto, borderRadius: 999, padding: "2px 10px", fontSize: 12, fontWeight: 700 }}>{f.situacion}</span>
                                        ) : <span style={{ color: "#b5bec6", fontStyle: "italic" }}>Sin definir</span>}
                                    </td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}` }}>
                                        {f.empresa ? (
                                            <>
                                                {f.empresa}
                                                {f.empresaTipo && <span style={{ marginLeft: 7, background: "#e8f1fb", color: "#1565c0", borderRadius: 999, padding: "1px 8px", fontSize: 11, fontWeight: 700 }}>{f.empresaTipo}</span>}
                                            </>
                                        ) : <span style={{ color: "#c2cad1" }}>—</span>}
                                    </td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}`, textAlign: "right", whiteSpace: "nowrap" }}>{f.sup || <span style={{ color: "#c2cad1" }}>—</span>}</td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}`, whiteSpace: "nowrap" }}>{f.medidas || <span style={{ color: "#c2cad1" }}>—</span>}</td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}`, fontSize: 12, color: GRIS, whiteSpace: "nowrap" }} title={f.info?.actualizado_por ? `Por ${f.info.actualizado_por}` : ""}>
                                        {fechaCorta(f.info?.actualizado_en)}
                                    </td>
                                    <td style={{ padding: "6px 10px", borderBottom: `1px solid ${BORDE}`, textAlign: "right" }}>
                                        <button type="button" onClick={() => onVerFicha(f)} style={{ background: "#eef3f6", border: "none", borderRadius: 8, padding: "5px 11px", fontSize: 12, fontWeight: 700, color: TINTA, cursor: "pointer" }}>
                                            {puedeEditar ? "Editar" : "Ver"}
                                        </button>
                                    </td>
                                </tr>
                            );
                        })}
                        {visibles.length === 0 && (
                            <tr><td colSpan={COLUMNAS.length + 2} style={{ padding: 28, textAlign: "center", color: GRIS }}>
                                {cargando ? "Cargando…" : "Ningún lote coincide con los filtros."}
                            </td></tr>
                        )}
                    </tbody>
                </table>
            </div>
        </div>
    );
}
