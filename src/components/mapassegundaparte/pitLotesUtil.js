// Constantes compartidas del mapa PIT: estados de los lotes y casillas de infraestructura.

// `capa` es la casilla del panel lateral que muestra/oculta ese estado.
export const ESTADOS_PIT = [
    { valor: "DISPONIBLE",    etiqueta: "Disponible",    capa: "pitdisponible",   color: "#22c55e", borde: "#15803d" },
    { valor: "NO DISPONIBLE", etiqueta: "No disponible", capa: "pitnodisponible", color: "#ef4444", borde: "#b91c1c" },
    { valor: "RESERVADO",     etiqueta: "Reservado",     capa: "pitreservado",    color: "#eab308", borde: "#a16207" },
];

export const estadoPit = (valor) => ESTADOS_PIT.find((e) => e.valor === valor) || null;

// Situación del lote: un dato más (NO cambia el color del pin, que depende solo del estado).
// Colores propios y suaves, distintos de los del estado, para no confundirlos.
export const SITUACIONES_PIT = [
    { valor: "Con boleto", fondo: "#e8f1fb", texto: "#1565c0" },
    { valor: "Con obra", fondo: "#f3e8fd", texto: "#7b1fa2" },
    { valor: "Operando", fondo: "#e0f5f3", texto: "#00796b" },
    { valor: "Caducado", fondo: "#eceff1", texto: "#546e7a" },
];

export const situacionPit = (valor) => SITUACIONES_PIT.find((s) => s.valor === valor) || null;

export const GRUPOS_FLAGS = [
    {
        titulo: "Acceso",
        campos: [
            { campo: "acceso_sin", etiqueta: "Sin acceso" },
            { campo: "acceso_tierra", etiqueta: "Acceso de tierra" },
            { campo: "acceso_ripio", etiqueta: "Acceso de ripio" },
            { campo: "acceso_pavimento", etiqueta: "Acceso pavimentado" },
        ],
    },
    {
        titulo: "Servicios",
        campos: [
            { campo: "agua", etiqueta: "Agua" },
            { campo: "cloacas", etiqueta: "Cloacas" },
            { campo: "sumidero", etiqueta: "Sumidero y entubado" },
            { campo: "cuneta_tierra", etiqueta: "Cuneta de tierra" },
            { campo: "energia_mt_bt", etiqueta: "Energía MT y BT" },
            { campo: "energia_alum_publ", etiqueta: "Alumbrado público" },
            { campo: "fibra_optica", etiqueta: "Fibra óptica" },
        ],
    },
    {
        titulo: "Otros",
        campos: [{ campo: "pasto_alto", etiqueta: "Pasto alto" }],
    },
];

// Superficie escrita como texto -> número de m². Entiende "1.186,35", "5000", "6.000" y "15641.46M2".
export const superficieNumerica = (texto) => {
    if (!texto) return 0;
    const t = String(texto).replace(/m\s*2|m²/gi, "").replace(/[^0-9.,]/g, "");
    if (!t) return 0;
    if (t.includes(",")) return parseFloat(t.replace(/\./g, "").replace(",", ".")) || 0;
    if (/^\d{1,3}(\.\d{3})+$/.test(t)) return parseFloat(t.replace(/\./g, "")) || 0;
    return parseFloat(t) || 0;
};

const TEXTOS_PIT = ["manzana", "lote", "medidas", "superficie", "empresa", "observaciones"];
const FLAGS_PIT = GRUPOS_FLAGS.flatMap((g) => g.campos.map((c) => c.campo));

// Paquete completo que se manda al back al guardar un lote (lo usan el formulario y la tabla). Se envían todos
// los campos: el back solo registra en el historial los que realmente cambiaron.
export const armarCambiosPit = (valores) => {
    const cambios = { estado: valores.estado, empresa_tipo: valores.empresa_tipo || "", situacion: valores.situacion || "" };
    TEXTOS_PIT.forEach((c) => { cambios[c] = valores[c] ?? ""; });
    FLAGS_PIT.forEach((c) => { cambios[c] = Number(valores[c]) === 1; });
    return cambios;
};

// Etiquetas de las casillas marcadas, para mostrar un resumen en la ficha del lote.
export const resumenFlags = (info, titulo) => {
    const grupo = GRUPOS_FLAGS.find((g) => g.titulo === titulo);
    if (!grupo || !info) return [];
    return grupo.campos.filter(({ campo }) => Number(info[campo]) === 1).map(({ etiqueta }) => etiqueta);
};
