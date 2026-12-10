import { useMemo, useState } from "react";
import { ESTADOS_PIT, SITUACIONES_PIT, estadoPit } from "./pitLotesUtil";
import { tituloLote, hectareas } from "./pitMapaUtil";
import "./MapaPITPro.css";

// Piezas de la interfaz "pro" del visor de nivel 8: panel, barra superior con buscador, indicadores,
// leyenda y los pins. Los estilos están en MapaPITPro.css (acotados a .pit-pro).

/* ------------------------------------------------------------------ iconos */
const Icono = ({ children, ...props }) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" {...props}>{children}</svg>
);
const IconoLupa = () => <Icono><circle cx="11" cy="11" r="7" /><line x1="21" y1="21" x2="16.65" y2="16.65" /></Icono>;
const IconoDescarga = () => <Icono><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></Icono>;
const IconoCentrar = () => <Icono><circle cx="12" cy="12" r="3" /><path d="M12 2v3M12 19v3M2 12h3M19 12h3" /><circle cx="12" cy="12" r="8" /></Icono>;
const IconoPantalla = () => <Icono><path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" /></Icono>;
const IconoMapa = () => <Icono><polygon points="1 6 1 22 8 18 16 22 23 18 23 2 16 6 8 2 1 6" /><line x1="8" y1="2" x2="8" y2="18" /><line x1="16" y1="6" x2="16" y2="22" /></Icono>;
const IconoSatelite = () => <Icono><circle cx="12" cy="12" r="9" /><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" /></Icono>;

/* ------------------------------------------------------------------ panel */
function Capa({ etiqueta, color, activa, onClick }) {
    return (
        <button type="button" className={`pit-capa${activa ? " activa" : ""}`} onClick={onClick} aria-pressed={activa}>
            <span className="pit-capa__muestra" style={{ borderColor: color, background: activa ? `${color}55` : "transparent" }} />
            <span className="pit-capa__txt">{etiqueta}</span>
            <span className="pit-switch" />
        </button>
    );
}

export function PitPanelCapas({ logo, tipoMapa, onTipoMapa, capas, onDescargar, onPresentar, usuario, onSalir }) {
    return (
        <aside className="pit-panel">
            <div className="pit-panel__marca">
                <div className="pit-panel__logo"><img src={logo} alt="Santa Catalina Fideicomiso" /></div>
                <div className="pit-panel__sub">Mapa de lotes</div>
            </div>

            <div className="pit-panel__cuerpo">
                <div className="pit-seccion">
                    <div className="pit-seccion__titulo">Mapa base</div>
                    <div className="pit-base">
                        <button type="button" className={tipoMapa === "satelite" ? "activo" : ""} onClick={() => onTipoMapa("satelite")}><IconoSatelite />Satélite</button>
                        <button type="button" className={tipoMapa === "normal" ? "activo" : ""} onClick={() => onTipoMapa("normal")}><IconoMapa />Calles</button>
                    </div>
                </div>

                <div className="pit-seccion">
                    <div className="pit-seccion__titulo">Capas</div>
                    {capas.map((c) => <Capa key={c.id} etiqueta={c.etiqueta} color={c.color} activa={c.activa} onClick={c.alternar} />)}
                </div>

                <div className="pit-seccion">
                    <div className="pit-seccion__titulo">Acciones</div>
                    <button type="button" className="pit-accion pit-accion--principal" onClick={onDescargar}><IconoDescarga />Descargar planilla Excel</button>
                    <button type="button" className="pit-accion" onClick={onPresentar}><IconoPantalla />Modo presentación</button>
                </div>
            </div>

            <div className="pit-panel__pie">
                <div className="pit-usuario">
                    <div className="pit-usuario__av">{String(usuario || "?").trim().charAt(0).toUpperCase()}</div>
                    <div>
                        <div className="pit-usuario__n">{usuario || "Usuario"}</div>
                        <div className="pit-usuario__r">Visor del Parque Industrial</div>
                    </div>
                </div>
                <button type="button" className="pit-salir" onClick={onSalir}>Cerrar sesión</button>
            </div>
        </aside>
    );
}

/* ---------------------------------------------------------- barra superior */
export function PitBarraSuperior({ filas, vista, onVista, onElegir, onCentrar, onDescargar, onPresentar }) {
    const [q, setQ] = useState("");
    const [abierta, setAbierta] = useState(false);
    const [indice, setIndice] = useState(0);

    const resultados = useMemo(() => {
        const t = q.trim().toLowerCase();
        if (!t) return [];
        return filas
            .filter((f) => [f.lote, f.mz, f.empresa, f.situacion, f.id, `lote ${f.lote}`, `manzana ${f.mz}`].some((v) => String(v ?? "").toLowerCase().includes(t)))
            .slice(0, 8);
    }, [filas, q]);

    const elegir = (fila) => {
        setQ("");
        setAbierta(false);
        onElegir(fila);
    };

    const alTeclear = (e) => {
        if (e.key === "ArrowDown") { e.preventDefault(); setIndice((i) => Math.min(i + 1, resultados.length - 1)); }
        else if (e.key === "ArrowUp") { e.preventDefault(); setIndice((i) => Math.max(i - 1, 0)); }
        else if (e.key === "Enter" && resultados[indice]) { e.preventDefault(); elegir(resultados[indice]); }
        else if (e.key === "Escape") { setQ(""); setAbierta(false); }
    };

    return (
        <header className="pit-top">
            <div className="pit-top__titulo">
                <div className="pit-top__sup">Fideicomiso Santa Catalina</div>
                <div className="pit-top__t">Parque Industrial Tecnológico</div>
            </div>

            <div className="pit-buscar">
                <div className="pit-buscar__campo">
                    <IconoLupa />
                    <input
                        value={q}
                        placeholder="Buscar lote, manzana o empresa…"
                        onChange={(e) => { setQ(e.target.value); setAbierta(true); setIndice(0); }}
                        onFocus={() => setAbierta(true)}
                        onBlur={() => setTimeout(() => setAbierta(false), 150)}
                        onKeyDown={alTeclear}
                        aria-label="Buscar lote"
                    />
                </div>
                {abierta && q.trim() && (
                    <div className="pit-buscar__lista">
                        {resultados.length === 0 && <div className="pit-buscar__vacio">Ningún lote coincide con "{q}".</div>}
                        {resultados.map((f, i) => {
                            const e = estadoPit(f.estadoClave);
                            return (
                                <button key={f.id} type="button" className={`pit-buscar__item${i === indice ? " sel" : ""}`} onMouseDown={() => elegir(f)} onMouseEnter={() => setIndice(i)}>
                                    <span className="pit-pastilla" style={{ background: e?.color }} />
                                    <span>
                                        <b>{tituloLote(f)}</b>
                                        <small>{e?.etiqueta}{f.empresa ? ` · ${f.empresa}` : ""}{f.situacion ? ` · ${f.situacion}` : ""}</small>
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                )}
            </div>

            <div className="pit-top__acciones">
                <div className="pit-vista" role="tablist" aria-label="Vista">
                    <button type="button" className={vista === "mapa" ? "activo" : ""} onClick={() => onVista("mapa")}>Mapa</button>
                    <button type="button" className={vista === "tabla" ? "activo" : ""} onClick={() => onVista("tabla")}>Tabla</button>
                </div>
                <button type="button" className="pit-icono" onClick={onCentrar} title="Centrar en el Parque Industrial" aria-label="Centrar en el Parque Industrial"><IconoCentrar /></button>
                <button type="button" className="pit-icono" onClick={onDescargar} title="Descargar planilla Excel" aria-label="Descargar planilla Excel"><IconoDescarga /></button>
                <button type="button" className="pit-icono" onClick={onPresentar} title="Modo presentación (pantalla completa)" aria-label="Modo presentación"><IconoPantalla /></button>
            </div>
        </header>
    );
}

/* -------------------------------------------------------------- indicadores */
function Dona({ resumen }) {
    const R = 30;
    const C = 2 * Math.PI * R;
    // Cada arco arranca donde termina el anterior.
    const arcos = ESTADOS_PIT.reduce((acc, e) => {
        const n = resumen.porEstado[e.valor] || 0;
        const largo = resumen.total ? (n / resumen.total) * C : 0;
        const desde = acc.length ? acc[acc.length - 1].desde + acc[acc.length - 1].largo : 0;
        return [...acc, { e, largo, desde }];
    }, []);
    return (
        <svg className="pit-dona" viewBox="0 0 80 80" role="img" aria-label="Distribución de lotes por estado">
            <circle cx="40" cy="40" r={R} fill="none" stroke="rgba(255,255,255,0.1)" strokeWidth="11" />
            {arcos.map(({ e, largo, desde }) => (
                <circle
                    key={e.valor} cx="40" cy="40" r={R} fill="none" stroke={e.color} strokeWidth="11"
                    strokeDasharray={`${Math.max(largo - 1.5, 0)} ${C}`} strokeDashoffset={-desde} transform="rotate(-90 40 40)"
                />
            ))}
            <text x="40" y="45" textAnchor="middle" fontSize="17" fontWeight="800" fill="#fff">{resumen.total}</text>
        </svg>
    );
}

export function PitIndicadores({ resumen, capasActivas, onAlternarEstado }) {
    const pct = (n) => (resumen.total ? `${Math.round((n / resumen.total) * 100)}%` : "0%");
    return (
        <div className="pit-kpis">
            <div className="pit-kpi pit-kpi--dona" style={{ "--k": "#14b8a6" }}>
                <Dona resumen={resumen} />
                <div>
                    <div className="pit-kpi__tit">Total de lotes</div>
                    <div className="pit-kpi__num">{resumen.total}</div>
                    <div className="pit-kpi__det">{resumen.conEmpresa} con empresa</div>
                </div>
            </div>
            {ESTADOS_PIT.map((e) => {
                const activo = !!capasActivas[e.capa];
                return (
                    <button key={e.valor} type="button" className={`pit-kpi${activo ? "" : " apagado"}`} style={{ "--k": e.color }} onClick={() => onAlternarEstado(e.capa)} title={activo ? "Ocultar en el mapa" : "Mostrar en el mapa"}>
                        <div className="pit-kpi__tit"><span className="pit-kpi__punto" />{e.etiqueta}</div>
                        <div className="pit-kpi__num">{resumen.porEstado[e.valor] || 0}</div>
                        <div className="pit-kpi__det">{pct(resumen.porEstado[e.valor] || 0)} · {hectareas(resumen.supPorEstado[e.valor] || 0)}</div>
                    </button>
                );
            })}
        </div>
    );
}

/* ----------------------------------------------------------------- leyenda */
export function PitLeyenda({ resumen, capasActivas, onAlternarEstado }) {
    return (
        <div className="pit-leyenda">
            <h4>Estado del lote</h4>
            {ESTADOS_PIT.map((e) => (
                <button key={e.valor} type="button" className={`pit-leyenda__fila${capasActivas[e.capa] ? "" : " apagada"}`} onClick={() => onAlternarEstado(e.capa)}>
                    <span className="pit-pastilla" style={{ background: e.color }} />
                    {e.etiqueta}
                    <b>{resumen.porEstado[e.valor] || 0}</b>
                </button>
            ))}
            <div className="pit-leyenda__sep" />
            <h4>Situación (punto en el pin)</h4>
            {SITUACIONES_PIT.map((s) => (
                <div key={s.valor} className="pit-leyenda__fila">
                    <span className="pit-pastilla pit-pastilla--sit" style={{ background: s.texto }} />
                    {s.valor}
                    <b>{resumen.porSituacion[s.valor] || 0}</b>
                </div>
            ))}
        </div>
    );
}

export function PitCargando() {
    return <div className="pit-cargando">Cargando lotes…</div>;
}
