import L from "leaflet";
import { ESTADOS_PIT, SITUACIONES_PIT, estadoPit, situacionPit, superficieNumerica } from "./pitLotesUtil";

// Funciones puras del visor "pro" de nivel 8 (pins, tooltips y resumen de lotes). Los componentes están en PitPro.jsx.

export const esc = (t) => String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const conUnidad = (sup) => (/m\s*2|m²/i.test(sup) ? sup : `${sup} m²`);
export const tituloLote = (d) => `${d.mz ? `Manzana ${d.mz} · ` : ""}${d.lote ? `Lote ${d.lote}` : "Lote PIT"}`;
export const hectareas = (m2) => `${(m2 / 10000).toLocaleString("es-AR", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} ha`;

/* ------------------------------------------------------------------- pins */
const PIN = {
    DISPONIBLE: { c: "#22c55e", claro: "#86efac", oscuro: "#15803d", letra: "D" },
    "NO DISPONIBLE": { c: "#ef4444", claro: "#fca5a5", oscuro: "#b91c1c", letra: "N" },
    RESERVADO: { c: "#eab308", claro: "#fde047", oscuro: "#a16207", letra: "R" },
};

// Pin circular con la inicial del estado (D / N / R, para quien no distingue verde de rojo) y, si el lote
// tiene situación cargada, un punto de color en la esquina. Su tamaño sale de --pit-pin (cambia con el zoom).
export const iconoPinPro = (estado, situacion) => {
    const p = PIN[estado] || PIN.DISPONIBLE;
    const sit = situacionPit(situacion);
    return L.divIcon({
        className: "pit-pin-wrap",
        iconSize: [0, 0],
        html: `<div class="pit-pin" style="--c:${p.c};--c-claro:${p.claro};--c-oscuro:${p.oscuro}">${p.letra}${sit ? `<span class="pit-pin__sit" style="--s:${sit.texto}"></span>` : ""}</div>`,
    });
};

// Tamaño del pin según el zoom del mapa.
export const tamanoPinPorZoom = (zoom) => Math.max(14, Math.min(30, 10 + (zoom - 13) * 3));

export const tooltipPro = (d) => {
    const e = estadoPit(d.estadoClave);
    const sit = situacionPit(d.situacion);
    return `<div class="pit-tip">
        <div class="pit-tip__t">${esc(tituloLote(d))}</div>
        <div class="pit-tip__s"><span class="pit-tip__p" style="background:${e?.color || "#999"}"></span>${esc(e?.etiqueta || d.estado || "")}${d.sup ? ` · ${esc(conUnidad(d.sup))}` : ""}</div>
        ${d.empresa ? `<div class="pit-tip__e">${esc(d.empresa)}</div>` : ""}
        ${sit ? `<span class="pit-tip__sit" style="background:${sit.fondo};color:${sit.texto}">${esc(sit.valor)}</span>` : ""}
    </div>`;
};

/* ---------------------------------------------------------------- resumen */
export const resumenPit = (filas) => {
    const r = {
        total: filas.length,
        porEstado: Object.fromEntries(ESTADOS_PIT.map((e) => [e.valor, 0])),
        supPorEstado: Object.fromEntries(ESTADOS_PIT.map((e) => [e.valor, 0])),
        conEmpresa: 0,
        porSituacion: Object.fromEntries(SITUACIONES_PIT.map((s) => [s.valor, 0])),
    };
    for (const f of filas) {
        r.porEstado[f.estadoClave] = (r.porEstado[f.estadoClave] || 0) + 1;
        r.supPorEstado[f.estadoClave] = (r.supPorEstado[f.estadoClave] || 0) + superficieNumerica(f.sup);
        if (f.empresa) r.conEmpresa += 1;
        if (f.situacion) r.porSituacion[f.situacion] = (r.porSituacion[f.situacion] || 0) + 1;
    }
    return r;
};

