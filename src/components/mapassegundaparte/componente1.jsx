import React, { useState, useEffect, useCallback, useMemo } from "react";
import { MapContainer, TileLayer, GeoJSON, Marker, useMap } from "react-leaflet";
import { useMapEvents } from "react-leaflet";

import "leaflet/dist/leaflet.css";
import "./MapaConCapas.css";
import "./PanelClasico.css";
import parcasLogo from "../../Assets/marcas.png";
import L from "leaflet";
import serviciolotes from "../../services/lotes";
import { centerOfMass, pointOnFeature, booleanPointInPolygon, union, featureCollection } from "@turf/turf";
import TablaReferencias from "./tablaReferencias";
import TablaReferencias2 from "./TablaReferencias2";
import TablaReferenciasMensuras from "./TablaReferenciasMensuras";
import { useAuth } from "../../auth/AuthContext";
import servicioPitLotes from "../../services/pitLotes";
import EditorLotePIT from "./EditorLotePIT";
import FichaLotePIT from "./FichaLotePIT";
import { exportarPlanillaPIT } from "./exportarPlanillaPIT";
import { ESTADOS_PIT, estadoPit, resumenFlags, armarCambiosPit } from "./pitLotesUtil";
import TablaLotesPIT from "./TablaLotesPIT";
import { PitPanelCapas, PitBarraSuperior, PitIndicadores, PitLeyenda, PitCargando } from "./PitPro";
import { iconoPinPro, tamanoPinPorZoom, tooltipPro, resumenPit } from "./pitMapaUtil";

// Datos de un pin leidos de su ficha de texto (origen: los .geojson). Se usan mientras el pin
// no tenga datos propios en la base, y como respaldo de los campos que la carga inicial no pudo leer.
const parsearDescripcionPit = (desc) => {
    const get = (label) => {
        // Solo la misma linea y desde su inicio: con \s* un rotulo vacio ("Empresa") tomaba el renglon
        // siguiente, y sin el ancla "Lote" tambien coincidia dentro de "Estado lote".
        const m = desc.match(new RegExp("^[ \\t]*" + label + "[=:\\t ]*([^\\n]*)", "im"));
        return m && m[1].trim() ? m[1].trim() : null;
    };
    // "Empresa con Boleto" sin nombre: la etiqueta "Empresa" sola coincide con esa linea y devolveria "con Boleto".
    const empresa = (get("Empresa con Boleto") || get("Empresa con Usufructo") || get("Empresa") || "")
        .replace(/^con\s+(boleto|usufructo)\s*/i, "")
        .trim();
    return {
        mz: get("Mz") || get("Manzana") || get("MZ"),
        lote: get("Lote"),
        sup: get("Superficie m2"),
        medidas: get("medidas") || get("MEDIDAS") || get("Medidas"),
        estado: get("Estado lote"),
        empresa: empresa || null,
    };
};

// Datos que muestran el tooltip y la ficha de un pin. `info` = fila de la base (o undefined si el pin
// todavia no fue guardado nunca: en ese caso se usa la ficha de texto del archivo).
const construirDatosPin = (info, feature, estadoGrupo) => {
    const desc = feature.properties.description || "";
    const texto = parsearDescripcionPit(desc);
    if (!info) {
        return { ...texto, estado: estadoPit(estadoGrupo)?.etiqueta || texto.estado, empresaTipo: null, situacion: null, acceso: [], servicios: [], observaciones: null, desc, info: null, estadoClave: estadoGrupo };
    }
    // Si el pin ya fue editado, un campo vacio es intencional: no se rellena con la ficha de texto.
    const editado = !!info.actualizado_en;
    const val = (campo, clave) => info[campo] ?? (editado ? null : texto[clave]);
    return {
        mz: val("manzana", "mz"),
        lote: val("lote", "lote"),
        sup: val("superficie", "sup"),
        medidas: val("medidas", "medidas"),
        estado: estadoPit(info.estado)?.etiqueta || info.estado,
        empresa: val("empresa", "empresa"),
        empresaTipo: info.empresa_tipo,
        situacion: info.situacion || null,
        acceso: resumenFlags(info, "Acceso"),
        servicios: resumenFlags(info, "Servicios"),
        observaciones: info.observaciones,
        desc,
        info,
        estadoClave: info.estado,
    };
};

// Nivel 8 = visor PIT: solo puede ver las capas del Parque Industrial Tecnologico.
// Los archivos que no estan en esta lista no se descargan (se devuelve una capa vacia).
const NIVEL_VISOR_PIT = 8;
const ARCHIVOS_PIT = ["usosuelopit", "lotespit", "pitdisponible", "pitnodisponible", "pitreservado", "pitactualizado", "plc-c", "plc-f"];
const crearFetchGeo = (soloPIT) => (url, ...resto) => {
    if (!soloPIT) return fetch(url, ...resto);
    const nombre = String(url).replace(/^\//, "").replace(/\.geojson$/, "");
    if (ARCHIVOS_PIT.includes(nombre)) return fetch(url, ...resto);
    return Promise.resolve({ json: () => Promise.resolve({ type: "FeatureCollection", features: [] }) });
};

const MapaConCapas = () => {
    const { logout, nivel, user } = useAuth();
    const soloPIT = Number(nivel) === NIVEL_VISOR_PIT;
    const puedeEditarPIT = Number(nivel) === NIVEL_VISOR_PIT; // el visor PIT (nivel 8) es quien edita los lotes
    const fetchGeo = crearFetchGeo(soloPIT);
    //  Helper: inyecta properties.id si no existe (para area1..4 y cualquier capa que venga sin id)
    const normalizarGeojsonConIds = (data, nombreCapa) => {
        if (!data?.features) return data;

        return {
            ...data,
            features: data.features.map((f, idx) => {
                const yaTieneId =
                    f?.properties?.id ??
                    f?.properties?.ID ??
                    f?.properties?.Id ??
                    f?.properties?.id_mapa ??
                    f?.id ??
                    null;

                // ✅ SI NO VIENE ID, GENERO NUMÉRICO SIEMPRE
                const idGenerado = idx + 1;

                // ✅ fuerza a número cuando se pueda
                const idFinal = yaTieneId ?? idGenerado;
                const idNumerico = Number.isNaN(Number(idFinal)) ? idFinal : Number(idFinal);

                return {
                    ...f,
                    properties: {
                        ...f.properties,
                        id: idNumerico,
                    },
                };
            }),
        };
    };



    const [zoomActual, setZoomActual] = useState(14);

    const ZoomWatcher = () => {
        useMapEvents({
            zoomend: (e) => setZoomActual(e.target.getZoom()),
        });
        return null;
    };

    const [capasActivas, setCapasActivas] = useState({
        Manzanas: false,
        "Plan Especial": false,
        Barrios: false,
        "Planificación Sección Sur": soloPIT,
        "Zonificación Sta Catalina": false,
        "ZRU Predios La Caja": false,

        area1: false,
        area2: false,
        zonaesperanza: false,
        area4: false,
        area5: false,
        area6: false,
        invicoresidencial: false,
        invico2: false,
        parc1: false,
        parc2: false,
        parc3: false,
        ic3: false,
        ic4: false,
        ic42: false,
        arenera: false,
        restante: false,
        Mensura30922U: false,
        mensura31548Unuevo: false,
        "zona-arroyo": false,
        "ic4gral": false,
        ib5: false,
        ib2: false,
        ib3: false,
        "unidad-ejecutora1": false,
        "unidad-ejecutora2": false,
        "unidad-ejecutora3": false,
        "unidad-ejecutora2y3": false,
        zona_municipal: false,
        rutas1: false,
        calleYRutas: false,
        IB: false,
        otras: false,
        fraccionIC: false,
        fraccionIG: false,
        fraccionIG2: false,
        invicomontana: false,
        nuevazona: false,
        fraccionIE: false,
        ejercitoarg: false,
        area2contorno: false,
        area4contorno: false,
        usosuelopit: soloPIT,
        lotespit: soloPIT,
        pitdisponible: soloPIT,
        pitnodisponible: soloPIT,
        pitreservado: soloPIT,
        clubesHipico: false,
        hipico1: false,
        hipico2: false,
        hipico3: false,
        hipico4: false,
    });

    const [subCapasActivas, setSubCapasActivas] = useState({
        planespecial1: false,
        planespecial2: false,
        planespecial3: false,
        planespecial4: false,
        planespecial5: false,
    });

const zonasConfig = [
  { key: "ic3", label: "IC3" },
  { key: "ic4", label: "IC4" },
  { key: "ic42", label: "IC4.2" },
  { key: "area5", label: "IB4" },
  { key: "ib5", label: "IB5" },
  { key: "ib2", label: "IB2" },
  { key: "ib3", label: "IB3" },
  { key: "unidad-ejecutora1", label: "Unidad Ejecutora 1" },
  { key: "unidad-ejecutora2", label: "Unidad Ejecutora 2" },
  { key: "unidad-ejecutora3", label: "Unidad Ejecutora 3" },
    { key: "unidad-ejecutora2y3", label: "Unidad Ejecutora 2 y 3" },

  { key: "area6", label: "IB6" },
  { key: "invicoresidencial", label: "Invico - Residencial" },
    { key: "invico2", label: "Invico - Otros" },
    { key: "invicomontana", label: "INVICO - Barrio Dr Montaña" },
    { key: "parc1", label: "Parcela 1" },
    { key: "parc2", label: "Parcela 2" },
    { key: "parc3", label: "Parcela 3" },
  { key: "area1", label: "Zona Hípico" },
  { key: "area2", label: "Zona Clubes/Gremio B/Traza" },
  { key: "area4", label: "Zona Clubes/Gremio S/Traza" },
  { key: "mensura31548Unuevo", label: "Mensura 31548-U" },
  { key: "Mensura30922U", label: "Mensura 30922-U" },
  { key: "zonaesperanza", label: "Zona Esperanza" },
  { key: "fraccionIE", label: "Fracción IE" },
];
const clavesZonas = [
  "ic3", "ic4", "ic42",
  "unidad-ejecutora1", "unidad-ejecutora2", "unidad-ejecutora3", "unidad-ejecutora2y3",
  "ib2", "ib3", "area5", "ib5", "area6",
  "invicoresidencial", "invico2", "invicomontana", "parc1", "parc2", "parc3", "area1", "area2", "zonaesperanza", "area4",
  "mensura31548Unuevo", "Mensura30922U", "fraccionIE", "clubesHipico", "zona-arroyo", "zona_municipal", "ic4gral", "arenera",
];
const todasLasZonasActivas = [...clavesZonas, "fraccionIC", "IB", "otras", "fraccionIG", "fraccionIG2", "ZRU Predios La Caja"].every((key) => !!capasActivas[key]);
const zonasActivasCount = clavesZonas.filter((k) => !!capasActivas[k]).length;
const planEspecialCount = Object.values(subCapasActivas).filter(Boolean).length;
const otrosCount = ["calleYRutas", "Manzanas", "Zonificación Sta Catalina"].filter((k) => !!capasActivas[k]).length;

const toggleTodasLasZonas = () => {
  const nuevoEstado = !todasLasZonasActivas;
  setCapasActivas((prev) => ({
    ...prev,
    fraccionIC: nuevoEstado,
    IB: nuevoEstado,
    otras: nuevoEstado,
    fraccionIG: nuevoEstado,
    fraccionIG2: nuevoEstado,
    "ZRU Predios La Caja": nuevoEstado,
    nuevazona: nuevoEstado,
    ejercitoarg: nuevoEstado,
    hipico1: nuevoEstado,
    hipico2: nuevoEstado,
    hipico3: nuevoEstado,
    hipico4: nuevoEstado,
    ...clavesZonas.reduce((acc, key) => {
      acc[key] = nuevoEstado;
      return acc;
    }, {}),
  }));
};

    const opcionesSubclasificacion = [
        "C1-Corredor de densidad 1",
        "C2-Corredor de densidad 2",
        "C3-Corredor comercial, logistico y productivo",
        "AI1-Area inferior - Densidad media baja",
        "AI2-Area inferior - Densidad baja",
        "AI3-Area inferior de densidad media baja",
        "AIE-Area inferior Especial - Densidad alta",
        "AM1-Area Mixta 1 - Densidad alta",
        "AM1-Area Mixta 2 - Densidad alta",
        "AR-Area Residencial de baja densidad",
        "ARP-Area Residencial y agroproductiva complementaria",
        "CC-Corredor Comercial mixto",
        "EDR-Equipamiento Deportivo Recreativo",
        "EP-Equipamiento Publico",
        "EVP-Espacio Verde Publico",
        // PLAN ESPECIAL - ETAPA 1
        "UG1-Distrito Administrativo",
        "UG2-Areas Residenciales y Mixtas/Conjuntos Habitacionales PROCREAR, INVICO y Lotes con Serivicios de oferta municipal",
        "UG3-Areas Residenciales, Mixtas y Paseo de borde del B° PIRAYUI",
        "UG4-Areas Recreativas, Residenciales y Mixtas - Reordenamiento Urbano y Parque de Bosque Nativo",
        // PLAN ESPECIAL - ETAPA 2
        "UG1-Areas Residenciales y Mixtas/Conjuntos Habitacionales del Estado",
        "UG2-Areas Residenciales y Mixtas - Parque Metropolitano",
        "UG3-Areas Mixtas y Equipamientos generales - Zona de borde costero del Rio Parana",
        "UG4-Areas de actividades productivas y logisticas, vinculadas a residencias de baja densidad",
        // PLAN ESPECIAL - ETAPA 3
        "UG1-Areas Residenciales, Mixtas y Paseo de borde del Arroyo PIRAYUI",
        "UG2-Area Residencial Suburbana y de Actividades Agro productivas y Recreativas",
        "UG3-Areas de Clubes y Equipamientos Generales",
        "UG4-Reordenamiento Urbano de Asentamientos",
        // PLAN ESPECIAL - ETAPA 4
        "UG1-Area Residencial Suburbana y de Usos Recreativos, Sociales y Deportivos",
        "UG2-Area Residencial Suburbana de baja densidad y Paseo Publico",
        // PLAN ESPECIAL - ETAPA 5
        "UG1-Reordenamiento Urbano y lotes con servicios en zona de interes social; y Parque Lineal Ex Via FF.CC Urquiza",
        "UG2-Areas Residenciales y Mixtas, Equipamientos Generales y Parque Lineal Ex Via FF.CC Urquiza",
        // PLANIFICACION SECCION SUR
        "PIT-Parque Industrial Tecnologico - FASE 1",
        "PIT-Parque Industrial Tecnologico - FASE 2",
        "PIT-Parque Industrial Tecnologico - FASE 3",
        "PLC-Planta de Liquidos Cloacales",
        "PLC-Zona Fuelle",
        // NUEVAS REFERENCIAS
        "I",
        "II",
        "III",
        "IV",
        "V",
        "VI",
        "VII",
        "VIII",
        "IX",
        "X",
        "XI",
        "XII",
        "XIII",
        "XIV",
        "IA",
        "IB",

        "Reserva Municipal I",
        "Reserva Municipal II",
        "Reserva Municipal 1",
        "Reserva Municipal 2",
        "Reserva Municipal 3",
        "Reserva Municipal 4",
        "Reserva Municipal",

    ];



    const coloresPorSubclasificacion = {
        "C1-Corredor de densidad 1": "#ffbc8e",
        "C2-Corredor de densidad 2": "#efc700",
        "C3-Corredor comercial, logistico y productivo": "#fca24c",
        "AI1-Area inferior - Densidad media baja": "#6d4692",
        "AI2-Area inferior - Densidad baja": "#bda7d3",
        "AI3-Area inferior de densidad media baja": "#d64ebd",
        "AIE-Area inferior Especial - Densidad alta": "#40a7e9",
        "AM1-Area Mixta 1 - Densidad alta": "#c14e4e",
        "AM1-Area Mixta 2 - Densidad alta": "#f0abab",
        "AR-Area Residencial de baja densidad": "#debf6f",
        "ARP-Area Residencial y agroproductiva complementaria": "#e4eeb1",
        "CC-Corredor Comercial mixto": "#9bcfed",
        "EDR-Equipamiento Deportivo Recreativo": "#bfd1f0",
        "EP-Equipamiento Publico": "#9c9c9c",
        "EVP-Espacio Verde Publico": "#afd9b7",
    };

    // Parámetros urbanísticos por zona (Ord. 7580/24 y planes de sector)
    const normativaZonas = {
        "C1-Corredor de densidad 1": {
            nombre: "Corredor de Densidad 1",
            supMinParcela: "450 m²", frenteMin: "15 m",
            fos: "0.70", fotMax: "6.5",
            altura: "10 plantas / 31 m (frente ≥12 m) · 8 plantas / 25 m (frente <12 m)",
            basamento: "3 plantas / 10 m",
        },
        "C2-Corredor de densidad 2": {
            nombre: "Corredor de Densidad 2",
            supMinParcela: "450 m²", frenteMin: "15 m",
            fos: "0.70", fotMax: "4",
            altura: "6 plantas / 19 m",
            basamento: "3 plantas / 10 m",
        },
        "C3-Corredor comercial, logistico y productivo": {
            nombre: "Corredor Comercial, Logístico y Productivo",
            supMinParcela: "1.500 m²", frenteMin: "20 m",
            fos: "0.70", fotMax: "2",
            altura: "PB + 2 pisos",
            basamento: "—",
        },
        "CC-Corredor Comercial mixto": {
            nombre: "Corredor Comercial Mixto",
            supMinParcela: "450 m²", frenteMin: "15 m",
            fos: "0.70", fotMax: "6",
            altura: "EM: 6 pl / 19 m · SPL: 8 pl / 24 m · PL: 10 pl / 31 m",
            basamento: "3 plantas / 10 m",
        },
        "AI1-Area inferior - Densidad media baja": {
            nombre: "Área Interior 1 – Densidad Media Baja",
            supMinParcela: "300 m²", frenteMin: "12 m",
            fos: "0.70", fotMax: "2.8",
            altura: "4 plantas / 13 m",
            basamento: "—",
        },
        "AI2-Area inferior - Densidad baja": {
            nombre: "Área Interior 2 – Densidad Baja",
            supMinParcela: "300 m²", frenteMin: "12 m",
            fos: "0.65", fotMax: "2",
            altura: "3 plantas / 10 m",
            basamento: "—",
        },
        "AI3-Area inferior de densidad media baja": {
            nombre: "Área Interior 3 – Densidad Media Baja",
            supMinParcela: "450 m²", frenteMin: "15 m",
            fos: "0.60", fotMax: "1.8",
            altura: "3 plantas / 10 m",
            basamento: "—",
        },
        "AIE-Area inferior Especial - Densidad alta": {
            nombre: "Área Interior Especial – Densidad Alta",
            supMinParcela: "1.800 m²", frenteMin: "30 m",
            fos: "0.60", fotMax: "6",
            altura: "12 plantas / 37 m",
            basamento: "3 plantas / 10 m",
        },
        "AM1-Area Mixta 1 - Densidad alta": {
            nombre: "Área Mixta 1 – Densidad Alta",
            supMinParcela: "600 m²", frenteMin: "20 m",
            fos: "0.70", fotMax: "6",
            altura: "mín. 6 pl · máx. 12 plantas / 37 m",
            basamento: "3 plantas / 10 m",
        },
        "AM1-Area Mixta 2 - Densidad alta": {
            nombre: "Área Mixta 2 – Densidad Alta",
            supMinParcela: "500 m²", frenteMin: "20 m",
            fos: "0.70", fotMax: "4",
            altura: "mín. 3 pl · máx. 10 plantas / 31 m",
            basamento: "3 plantas / 10 m",
        },
        "AR-Area Residencial de baja densidad": {
            nombre: "Área Residencial de Baja Densidad",
            supMinParcela: "1.000 m²", frenteMin: "20 m",
            fos: "0.40", fotMax: "0.8",
            altura: "PB + 2 pisos (1 vivienda/parcela)",
            basamento: "—",
        },
        "ARP-Area Residencial y agroproductiva complementaria": {
            nombre: "Área Residencial y Agroproductiva Complementaria",
            supMinParcela: "2.000 m²", frenteMin: "25 m",
            fos: "0.40", fotMax: "0.4",
            altura: "PB + 2 pisos (1 vivienda/parcela)",
            basamento: "—",
        },
        "EDR-Equipamiento Deportivo Recreativo": {
            nombre: "Equipamiento Deportivo Recreativo",
            supMinParcela: "5.000 m²", frenteMin: "50 m",
            fos: "0.35", fotMax: "0.7",
            altura: "PB + 2 pisos",
            basamento: "—",
        },
        "EP-Equipamiento Publico": {
            nombre: "Equipamiento Público",
            supMinParcela: "—", frenteMin: "—",
            fos: "—", fotMax: "—",
            altura: "Según plan de sector",
            basamento: "—",
        },
        "EVP-Espacio Verde Publico": {
            nombre: "Espacio Verde Público",
            supMinParcela: "—", frenteMin: "—",
            fos: "—", fotMax: "—",
            altura: "No aplica",
            basamento: "—",
        },
    };

    const coloresPorSubclasificacionPE = {
        // PLAN ESPECIAL - ETAPA 1
        "UG1-Distrito Administrativo": "#b2a792",
        "UG2-Areas Residenciales y Mixtas/Conjuntos Habitacionales PROCREAR, INVICO y Lotes con Serivicios de oferta municipal":
            "#dccfb6",
        "UG3-Areas Residenciales, Mixtas y Paseo de borde del B° PIRAYUI": "#e8e1d2",
        "UG4-Areas Recreativas, Residenciales y Mixtas - Reordenamiento Urbano y Parque de Bosque Nativo": "#f5eee0",
        // PLAN ESPECIAL - ETAPA 2
        "UG1-Areas Residenciales y Mixtas/Conjuntos Habitacionales del Estado": "#c89132",
        "UG2-Areas Residenciales y Mixtas - Parque Metropolitano": "#e3a53a",
        "UG3-Areas Mixtas y Equipamientos generales - Zona de borde costero del Rio Parana": "#eeba5f",
        "UG4-Areas de actividades productivas y logisticas, vinculadas a residencias de baja densidad": "#eccb78",
        // PLAN ESPECIAL - ETAPA 3
        "UG1-Areas Residenciales, Mixtas y Paseo de borde del Arroyo PIRAYUI": "#8d3774",
        "UG2-Area Residencial Suburbana y de Actividades Agro productivas y Recreativas": "#b55d9b",
        "UG3-Areas de Clubes y Equipamientos Generales": "#ca7cb3",
        "UG4-Reordenamiento Urbano de Asentamientos": "#e0a3ce",
        // PLAN ESPECIAL - ETAPA 4
        "UG1-Area Residencial Suburbana y de Usos Recreativos, Sociales y Deportivos": "#ee7562",
        "UG2-Area Residencial Suburbana de baja densidad y Paseo Publico": "#f6b2a7",
        // PLAN ESPECIAL - ETAPA 5
        "UG1-Reordenamiento Urbano y lotes con servicios en zona de interes social; y Parque Lineal Ex Via FF.CC Urquiza": "#8a8a8a",
        "UG2-Areas Residenciales y Mixtas, Equipamientos Generales y Parque Lineal Ex Via FF.CC Urquiza": "#c2c1c1",
        // PLANIFICACION SECCION SUR
        "PIT-Parque Industrial Tecnologico - FASE 1": "#d0d0d0",
        "PIT-Parque Industrial Tecnologico - FASE 2": "#d0d0d0",
        "PIT-Parque Industrial Tecnologico - FASE 3": "#d0d0d0",
        "PLC-Planta de Liquidos Cloacales": "#c85b01",
        "PLC-Zona Fuelle": "#f1a465",
        "Reserva Municipal": "#e08c3a",
        "Reserva Municipal I": "#e08c3a",
        "Reserva Municipal II": "#e08c3a",
        "Reserva Municipal 1": "#e08c3a",
        "Reserva Municipal 2": "#e08c3a",
        "Reserva Municipal 3": "#e08c3a",
        "Reserva Municipal 4": "#e08c3a",
        "": "red",
        null: "red",
        undefined: "red",
    };
    // Unificar ambos objetos de colores en uno solo
    Object.assign(coloresPorSubclasificacion, coloresPorSubclasificacionPE);

    const [verPublicoPrivado, setVerPublicoPrivado] = useState(false);
    const [geojsonData, setGeojsonData] = useState({});
    const [modalDetalleAbierto, setModalDetalleAbierto] = useState(false);
    const [modalAbierto, setModalAbierto] = useState(false);
    const [texto, setTexto] = useState("");
    const [idSeleccionado, setIdSeleccionado] = useState(null);
    const [nombreCapaSeleccionada, setNombreCapaSeleccionada] = useState("");
    const [centroSeleccionado, setCentroSeleccionado] = useState(null);
    const [poligonosGuardados, setPoligonosGuardados] = useState([]);
    const poligonosRef = React.useRef([]);
    useEffect(() => { poligonosRef.current = poligonosGuardados; }, [poligonosGuardados]);
    const idsDesdeBase = (poligonosGuardados || []).map((p) => p.id_mapa);
    const [mapa, setMapa] = useState(null);
    const [subclasificacion, setSubclasificacion] = useState("");
    const [descripcion, setDescripcion] = useState("");
    const [verReferencias, setVerReferencias] = useState(false);
    const [verReferenciasTabla, setVerReferenciasTabla] = useState(false);
    const [verReferenciasTabla2, setVerReferenciasTabla2] = useState(false);
    const [verReferenciasMensuras, setVerReferenciasMensuras] = useState(false);
    const [mostrarEtiquetas, setMostrarEtiquetas] = useState(false);
    const mostrarEtiquetasRef = React.useRef(false);
    useEffect(() => { mostrarEtiquetasRef.current = mostrarEtiquetas; }, [mostrarEtiquetas]);
    const [datosZonaSeleccionada, setDatosZonaSeleccionada] = useState(null);
    const [judicializado, setJudicializado] = useState("");
    const [adrema, setAdrema] = useState("");
    const [privado, setPrivado] = useState("");
    const [superficie, setSuperficie] = useState("");
    const [tipoMapa, setTipoMapa] = useState("satelite");
    const [modalPIT, setModalPIT] = useState(null); // { mz, lote, sup, medidas, estado, empresa, acceso, servicios, descripcionRaw, color }
    const [panelColapsado, setPanelColapsado] = useState(false);
    const [geoJsonKey, setGeoJsonKey] = useState(0);
    const [mensura, setMensura] = useState("");
    const [vendido, setVendido] = useState(false);
    const esVendido = (v) => v === true || v === "true" || v === 1 || v === "1";
    const [subCapasSur, setSubCapasSur] = useState({
        PIT: soloPIT,
        "PLC-C": soloPIT,
        "PLC-F": soloPIT
    });

    // Datos editados de los lotes del PIT (clave = id del pin). Si un pin no esta aca, se ve como siempre.
    const [pitInfo, setPitInfo] = useState({});
    const [pitVersion, setPitVersion] = useState(0); // fuerza a redibujar los pins al guardar un cambio
    // Los pins se dibujan recien cuando llegaron (o fallaron) los datos editados: asi no se ve un instante
    // el color del archivo y despues el cambio. Si la API no responde, se dibuja igual a los 8 segundos.
    const [pitListo, setPitListo] = useState(false);
    const [editorAbierto, setEditorAbierto] = useState(false);
    const [editorFoco, setEditorFoco] = useState(null); // campo que recibe el cursor al abrir el formulario (ej: "empresa")
    const [vista, setVista] = useState("mapa"); // "mapa" o "tabla" (la tabla se monta sobre el area del mapa)

    // Nombres de empresa ya cargados, para elegirlos de una lista al editar (evita variantes del mismo nombre).
    const empresasSugeridas = useMemo(
        () => [...new Set(Object.values(pitInfo).map((f) => f.empresa).filter(Boolean))].sort((a, b) => a.localeCompare(b)),
        [pitInfo]
    );

    useEffect(() => {
        const plazo = setTimeout(() => setPitListo(true), 8000); // red de seguridad si la API no contesta
        servicioPitLotes
            .lista()
            .then((filas) => {
                setPitInfo(Object.fromEntries(filas.map((f) => [f.id_mapa, f])));
                // La capa de pins no se actualiza sola cuando cambian sus datos: hay que cambiarle la key.
                setPitVersion((v) => v + 1);
            })
            .catch(console.error)
            .finally(() => {
                clearTimeout(plazo);
                setPitListo(true);
            });
        return () => clearTimeout(plazo);
    }, []);

    // Pins agrupados por su estado ACTUAL: el de la base si fue editado, y si no el del archivo de origen.
    const pinsPorEstado = useMemo(() => {
        const grupos = Object.fromEntries(ESTADOS_PIT.map((e) => [e.valor, []]));
        for (const { capa, valor } of ESTADOS_PIT) {
            for (const f of geojsonData[capa]?.features || []) {
                const estado = pitInfo[f.properties?.id]?.estado;
                (grupos[estado] || grupos[valor]).push(f);
            }
        }
        return Object.fromEntries(
            Object.entries(grupos).map(([k, features]) => [k, { type: "FeatureCollection", features }])
        );
    }, [geojsonData, pitInfo]);

    // Datos que muestran el tooltip y la ficha de un pin (con lo que hay hoy en la base).
    const datosPin = (feature, estadoGrupo) => construirDatosPin(pitInfo[feature.properties.id], feature, estadoGrupo);

    // Un registro por lote con los datos actuales (los mismos que muestra la ficha). Lo usan la tabla y la planilla Excel.
    const filasPit = useMemo(() => {
        const filas = [];
        for (const { capa, valor } of ESTADOS_PIT) {
            for (const feature of geojsonData[capa]?.features || []) {
                const info = pitInfo[feature.properties?.id];
                const datos = construirDatosPin(info, feature, info?.estado || valor);
                filas.push({ id: feature.properties?.id, ...datos, color: estadoPit(datos.estadoClave)?.color, feature });
            }
        }
        return filas;
    }, [geojsonData, pitInfo]);

    // Planilla Excel con todos los lotes y sus datos actuales.
    const descargarPlanilla = () => exportarPlanillaPIT(filasPit);

    // ---- Visor "pro" de nivel 8: indicadores, buscador, encuadre y modo presentación ----
    const [presentacion, setPresentacion] = useState(false);
    const resumen = useMemo(() => resumenPit(filasPit), [filasPit]);
    const encuadradoRef = React.useRef(false);

    const alternarEstadoPit = (capa) => setCapasActivas((prev) => ({ ...prev, [capa]: !prev[capa] }));

    const alternarSubSur = (clave) => {
        if (!capasActivas["Planificación Sección Sur"]) setCapasActivas((prev) => ({ ...prev, "Planificación Sección Sur": true }));
        setSubCapasSur((prev) => ({ ...prev, [clave]: !prev[clave] }));
    };

    // Encuadra el mapa en todos los lotes del Parque (deja lugar para la barra superior, los indicadores y la leyenda).
    const centrarEnPit = () => {
        if (!mapa || filasPit.length === 0) return;
        const puntos = filasPit
            .map((f) => f.feature?.geometry?.coordinates)
            .filter((c) => Array.isArray(c))
            .map(([lng, lat]) => [lat, lng]);
        if (puntos.length === 0) return;
        mapa.fitBounds(L.latLngBounds(puntos), { paddingTopLeft: [60, 200], paddingBottomRight: [60, 70], maxZoom: 18 });
    };

    // Vuela hasta un lote elegido en el buscador y abre su ficha.
    const elegirLotePit = (fila) => {
        setVista("mapa");
        const coords = fila.feature?.geometry?.coordinates;
        if (mapa && Array.isArray(coords)) {
            mapa.flyTo([coords[1], coords[0]], 19, { duration: 1.1 });
            setTimeout(() => setModalPIT({ ...fila }), 900);
        } else {
            setModalPIT({ ...fila });
        }
    };

    const alternarPresentacion = () => {
        const entrar = !presentacion;
        setPresentacion(entrar);
        try {
            if (entrar) document.documentElement.requestFullscreen?.();
            else if (document.fullscreenElement) document.exitFullscreen?.();
        } catch {
            /* la pantalla completa puede estar bloqueada: el modo presentación funciona igual */
        }
        setTimeout(() => { mapa?.invalidateSize(); centrarEnPit(); }, 350);
    };

    // Al abrir, el mapa se encuadra en el PIT (una sola vez, cuando ya están los lotes).
    useEffect(() => {
        if (!soloPIT || !mapa || !pitListo || filasPit.length === 0 || encuadradoRef.current) return;
        encuadradoRef.current = true;
        centrarEnPit();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [mapa, pitListo, filasPit]);

    // El tamaño de los pins acompaña al zoom.
    useEffect(() => {
        if (!soloPIT || !mapa) return undefined;
        const ajustar = () => mapa.getContainer().style.setProperty("--pit-pin", `${tamanoPinPorZoom(mapa.getZoom())}px`);
        ajustar();
        mapa.on("zoomend", ajustar);
        return () => mapa.off("zoomend", ajustar);
    }, [mapa, soloPIT]);

    // Si se sale de la pantalla completa con Esc, termina el modo presentación.
    useEffect(() => {
        if (!soloPIT) return undefined;
        const alCambiar = () => { if (!document.fullscreenElement) setPresentacion(false); };
        document.addEventListener("fullscreenchange", alCambiar);
        return () => document.removeEventListener("fullscreenchange", alCambiar);
    }, [soloPIT]);

    const capasPanelPit = [
        { id: "lotes", etiqueta: "Trazado de lotes", color: "#fde68a", activa: !!capasActivas.lotespit, alternar: () => toggleCapaPrincipal("lotespit") },
        { id: "uso", etiqueta: "Uso de suelo", color: "#8860b8", activa: !!capasActivas.usosuelopit, alternar: () => toggleCapaPrincipal("usosuelopit") },
        { id: "fases", etiqueta: "Fases PIT", color: "#38bdf8", activa: !!capasActivas["Planificación Sección Sur"] && !!subCapasSur.PIT, alternar: () => alternarSubSur("PIT") },
        { id: "plcc", etiqueta: "PLC C", color: "#f59e0b", activa: !!capasActivas["Planificación Sección Sur"] && !!subCapasSur["PLC-C"], alternar: () => alternarSubSur("PLC-C") },
        { id: "plcf", etiqueta: "PLC F", color: "#f472b6", activa: !!capasActivas["Planificación Sección Sur"] && !!subCapasSur["PLC-F"], alternar: () => alternarSubSur("PLC-F") },
    ];

    // Guarda un lote desde la tabla (estado y/o situacion). Manda el paquete completo del lote, igual que el formulario,
    // para que los datos que solo estaban en la ficha de texto queden guardados en la base la primera vez.
    const guardarFilaPit = async (fila, parche, redibujar = true) => {
        const nueva = await servicioPitLotes.guardar(fila.id, armarCambiosPit({ ...valoresEditor(fila), ...parche }));
        setPitInfo((prev) => ({ ...prev, [nueva.id_mapa]: nueva }));
        if (redibujar) setPitVersion((v) => v + 1);
        return nueva;
    };

    // Cambio en bloque: de a un lote, en orden. Si alguno falla, sigue con el resto y lo informa.
    const cambiarVariosPit = async (filas, parche, alAvanzar) => {
        let ok = 0;
        const errores = [];
        for (let i = 0; i < filas.length; i += 1) {
            try {
                await guardarFilaPit(filas[i], parche, false);
                ok += 1;
            } catch {
                errores.push(filas[i].id);
            }
            alAvanzar(i + 1);
        }
        setPitVersion((v) => v + 1);
        return { ok, errores };
    };

    const valoresEditor = (m) => ({
        ...(m.info || {}),
        estado: m.estadoClave,
        manzana: m.mz ?? "",
        lote: m.lote ?? "",
        medidas: m.medidas ?? "",
        superficie: m.sup ?? "",
        empresa: m.empresa ?? "",
        empresa_tipo: m.empresaTipo ?? "",
        situacion: m.situacion ?? "",
        observaciones: m.observaciones ?? "",
    });

    const alGuardarLote = (fila) => {
        setPitInfo((prev) => ({ ...prev, [fila.id_mapa]: fila }));
        setPitVersion((v) => v + 1);
        setEditorAbierto(false);
        // La ficha queda abierta y se actualiza con lo recien guardado (el pin del mapa cambia de color solo).
        setModalPIT((m) => (m
            ? { ...construirDatosPin(fila, m.feature, fila.estado), id: m.id, feature: m.feature, color: estadoPit(fila.estado)?.color || m.color }
            : m));
    };
    const esAreaEspecial = ["area1", "area2", "zonaesperanza", "area4", "area5", "area6", "ic3", "ic4", "ic42", "mensura31548Unuevo", "verdumzalazar", "ib5","ib2","ib3", "unidad-ejecutora1", "unidad-ejecutora2", "unidad-ejecutora3","unidad-ejecutora2y3", "zona_municipal", "invicoresidencial", "invico2", "invicomontana", "parc1", "parc2", "parc3", "Mensura30922U", "nuevazona", "ejercitoarg", "hipico1", "hipico2", "hipico3", "hipico4", "zona-arroyo", "ic4gral", "arenera"].includes(nombreCapaSeleccionada
    );
    // Carga inicial de datos guardados desde backend



 useEffect(() => {
  fetchGeo("/juicios-poligonos.geojson")
    .then((r) => r.json())
    .then((data) => {
      const normalizado = normalizarGeojsonConIds(data, "judicializados");
      setGeojsonData((prev) => ({
        ...prev,
        judicializados: normalizado,
      }));
    })
    .catch(console.error);
}, []);
    useEffect(() => {
        if (soloPIT) return;
        serviciolotes
            .poligonosguardados()
            .then((data) => {
                console.log("Polígonos guardados:", data);
                setPoligonosGuardados(data);
            })
            .catch(console.error);
    }, []);

    // Carga de geojson
    useEffect(() => {
        // Manzanas
        fetchGeo("/manazanasmates.geojson")
            .then((r) => r.json())
            .then((data) => {
                // manzanas normalmente ya trae id; igual no molesta normalizar
                const normalizado = normalizarGeojsonConIds(data, "Manzanas");
                setGeojsonData((prev) => ({ ...prev, Manzanas: normalizado }));
            })
            .catch(console.error);

        // Planes especiales
        const planesEspeciales = ["planespecial1", "planespecial2", "planespecial3", "planespecial4", "planespecial5"];
        planesEspeciales.forEach((plan) => {
            fetchGeo(`/${plan}.geojson`)
                .then((r) => r.json())
                .then((data) => {
                    const normalizado = normalizarGeojsonConIds(data, plan);
                    setGeojsonData((prev) => ({ ...prev, [plan]: normalizado }));
                })
                .catch((error) => console.error(`Error cargando ${plan}:`, error));
        });
     
        // Barrios / Calles
        fetchGeo("/calles.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "Barrios");
                setGeojsonData((prev) => ({ ...prev, Barrios: normalizado }));
            })
            .catch(console.error);

        //  Areas nuevas (NO traen properties.id: lo inyectamos)
        fetchGeo("/area1.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "area1");
                setGeojsonData((prev) => ({ ...prev, area1: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/hipico_zonificacion.geojson")
            .then((r) => r.json())
            .then((data) => {
                setGeojsonData((prev) => ({ ...prev, hipico_zonificacion: data }));
            })
            .catch(console.error);

        fetchGeo("/area2.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "area2");
                setGeojsonData((prev) => ({ ...prev, area2: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/zonaesperanza.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "zonaesperanza");
                setGeojsonData((prev) => ({ ...prev, zonaesperanza: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/nueva%20zona.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "nuevazona");
                setGeojsonData((prev) => ({ ...prev, nuevazona: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/ejercitoarg.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ejercitoarg");
                setGeojsonData((prev) => ({ ...prev, ejercitoarg: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/usosuelopit.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "usosuelopit");
                setGeojsonData((prev) => ({ ...prev, usosuelopit: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/lotespit.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "lotespit");
                setGeojsonData((prev) => ({ ...prev, lotespit: normalizado }));
            })
            .catch(console.error);
        ["pitdisponible", "pitnodisponible", "pitreservado"].forEach((nombre) => {
            fetchGeo(`/${nombre}.geojson`)
                .then((r) => r.json())
                .then((data) => {
                    const normalizado = normalizarGeojsonConIds(data, nombre);
                    setGeojsonData((prev) => ({ ...prev, [nombre]: normalizado }));
                })
                .catch(console.error);
        });
        ["hipico1", "hipico2", "hipico3", "hipico4"].forEach((nombre) => {
            fetchGeo(`/${nombre}.geojson`)
                .then((r) => r.json())
                .then((data) => {
                    const normalizado = normalizarGeojsonConIds(data, nombre);
                    setGeojsonData((prev) => ({ ...prev, [nombre]: normalizado }));
                })
                .catch(console.error);
        });

        fetchGeo("/area4.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "area4");
                setGeojsonData((prev) => ({ ...prev, area4: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/area5.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "area5");
                setGeojsonData((prev) => ({ ...prev, area5: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/area6.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "area6");
                setGeojsonData((prev) => ({ ...prev, area6: normalizado }));
            })
            .catch(console.error);
        // Otras capas
        fetchGeo("/ic3.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ic3");
                setGeojsonData((prev) => ({ ...prev, ic3: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/ic4.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ic4");
                setGeojsonData((prev) => ({ ...prev, ic4: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/ic42.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ic42");
                setGeojsonData((prev) => ({ ...prev, ic42: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/arenera.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "arenera");
                setGeojsonData((prev) => ({ ...prev, arenera: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/mensura31548Unuevo.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "mensura31548Unuevo");
                setGeojsonData((prev) => ({ ...prev, mensura31548Unuevo: normalizado }));
            })
            .catch(console.error);
        fetchGeo("/verdumzalazar.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "verdumzalazar");
                setGeojsonData((prev) => ({ ...prev, verdumzalazar: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/ib5.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ib5");
                setGeojsonData((prev) => ({ ...prev, ib5: normalizado }));
            })
            .catch(console.error);
   fetchGeo("/ib2.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ib2");
                setGeojsonData((prev) => ({ ...prev, ib2: normalizado }));
            })
            .catch(console.error);
            fetchGeo("/ib3.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ib3");
                setGeojsonData((prev) => ({ ...prev, ib3: normalizado }));
            })
                fetchGeo("/unidad-ejecutora1.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "unidad-ejecutora1");
                setGeojsonData((prev) => ({ ...prev, "unidad-ejecutora1": normalizado }));
            })
                fetchGeo("/unidad-ejecutora2.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "unidad-ejecutora2");
                setGeojsonData((prev) => ({ ...prev, "unidad-ejecutora2": normalizado }));
            })
                fetchGeo("/unidad-ejecutora3.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "unidad-ejecutora3");
                setGeojsonData((prev) => ({ ...prev, "unidad-ejecutora3": normalizado }));
            })
                  fetchGeo("/unidad2y3.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "unidad-ejecutora2y3");
                setGeojsonData((prev) => ({ ...prev, "unidad-ejecutora2y3": normalizado }));
            })
            .catch(console.error);
               fetchGeo("/zona_municipal.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "zona_municipal");
                setGeojsonData((prev) => ({ ...prev, zona_municipal: normalizado }));
            })
            .catch(console.error);
                       fetchGeo("/invico2.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "invico2");
                setGeojsonData((prev) => ({ ...prev, invico2: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/invicomontaña.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "invicomontana");
                setGeojsonData((prev) => ({ ...prev, invicomontana: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/parc1.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "parc1");
                setGeojsonData((prev) => ({ ...prev, parc1: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/parc2.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "parc2");
                setGeojsonData((prev) => ({ ...prev, parc2: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/parc3.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "parc3");
                setGeojsonData((prev) => ({ ...prev, parc3: normalizado }));
            })
            .catch(console.error);

        fetchGeo("/invicoresidencial.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "invicoresidencial");
                setGeojsonData((prev) => ({ ...prev, invicoresidencial: normalizado }));
            })
            .catch(console.error);


        fetchGeo("/Mensura30922U.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "Mensura30922U");
                setGeojsonData((prev) => ({ ...prev, "Mensura30922U": normalizado }));
            })
            .catch(console.error);

        fetchGeo("/zona-arroyo.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "zona-arroyo");
                setGeojsonData((prev) => ({ ...prev, "zona-arroyo": normalizado }));
            })
            .catch(console.error);

        fetchGeo("/ic4gral.geojson")
            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "ic4gral");
                setGeojsonData((prev) => ({ ...prev, "ic4gral": normalizado }));
            })
            .catch(console.error);
        fetchGeo("/rutas1.geojson")

            .then((r) => r.json())
            .then((data) => {
                const normalizado = normalizarGeojsonConIds(data, "rutas1");
                setGeojsonData((prev) => ({ ...prev, rutas1: normalizado }));
            })
            .catch(console.error);
        const nuevasCapas = [
            { nombre: "Zonificación Sta Catalina", archivo: "zonificacion_stacatalina.geojson" },
            { nombre: "ZRU Predios La Caja", archivo: "zru_prediosdelacaja.geojson" },
        ];

        const capasSeccionSur = [
            { nombre: "PIT", archivo: "pitactualizado.geojson" },
            { nombre: "PLC-C", archivo: "plc-c.geojson" },
            { nombre: "PLC-F", archivo: "plc-f.geojson" },
        ];

        capasSeccionSur.forEach((capa) => {
            fetchGeo(`/${capa.archivo}`)
                .then((r) => r.json())
                .then((data) => {
                    const normalizado = normalizarGeojsonConIds(data, capa.nombre);
                    setGeojsonData((prev) => ({ ...prev, [capa.nombre]: normalizado }));
                })
                .catch((error) => console.error(`Error cargando ${capa.nombre}:`, error));
        });

        nuevasCapas.forEach((capa) => {
            fetchGeo(`/${capa.archivo}`)
                .then((r) => r.json())
                .then((data) => {
                    const normalizado = normalizarGeojsonConIds(data, capa.nombre);
                    setGeojsonData((prev) => ({ ...prev, [capa.nombre]: normalizado }));
                })
                .catch((error) => console.error(`Error cargando ${capa.nombre}:`, error));
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    // Click en polígono → abre detalle (si no hay datos, muestra “sin información”)
    // helper (pegalo arriba de handleFeatureClick, dentro del componente)

    // match recomendado: id_mapa + capa
    const buscarPoligonoDB = (arr, id, capa) => {
        return (arr || []).find(
            (p) => String(p.id_mapa) === String(id) && String(p.capa || "") === String(capa || "")
        ) || null;
    };




    const handleFeatureClick = (e) => {
        const feature = e.target.feature;
        const layer = e.target;
        const center = layer.getBounds().getCenter();

        const nombreCapa =
            Object.entries(geojsonData).find(([_, data]) =>
                data?.features?.includes(feature)
            )?.[0] || "Desconocido";

        if (nombreCapa === "Barrios") return;

        const id =
            feature?.properties?.id ??
            feature?.properties?.ID ??
            feature?.properties?.Id ??
            feature?.properties?.id_mapa ??
            feature?.id ??
            null;

        if (id == null) return;

        const datosBase = buscarPoligonoDB(poligonosGuardados, id, nombreCapa);

        setIdSeleccionado(id);
        setCentroSeleccionado(center);
        setNombreCapaSeleccionada(nombreCapa);

        setDatosZonaSeleccionada(datosBase);

        setTexto(datosBase?.dato1 ?? "");
        setSubclasificacion(datosBase?.subclasificacion ?? "");
        setDescripcion(datosBase?.descripcion ?? "");
        setPrivado(datosBase?.privado ?? "");
        setAdrema(datosBase?.adrema ?? "");
        setSuperficie(datosBase?.superficie ?? "");
        setJudicializado(datosBase?.judicializado ?? "");
        setMensura(datosBase?.mensura ?? "");
        setVendido(esVendido(datosBase?.vendido));
        setModalDetalleAbierto(true);
        setModalAbierto(false);
    };


    const InstanciaDelMapa = ({ setMapa }) => {
        const map = useMap();
        useEffect(() => {
            setMapa(map);
        }, [map, setMapa]);
        return null;
    };

    const onEachFeature = (feature, layer) => {
        layer.on({ click: handleFeatureClick });
    };

    const sinInteraccion = ["Barrios", "rutas1", "area1", "area2", "hipico1", "hipico2", "hipico3", "hipico4", "usosuelopit", "lotespit"];
    const crearOnEachFeature = (nombreCapa) => (feature, layer) => {
        if (sinInteraccion.includes(nombreCapa)) {
            layer.options.interactive = false;
            return;
        }
        layer.on({ click: handleFeatureClick });
        if (["Barrios", "rutas1", "area1", "area2", "hipico1", "hipico2", "hipico3", "hipico4", "usosuelopit"].includes(nombreCapa)) return;
        layer.bindTooltip(() => {
            if (mostrarEtiquetasRef.current) return "";
            const id =
                feature?.properties?.id ??
                feature?.properties?.ID ??
                feature?.properties?.Id ??
                feature?.id ??
                null;
            if (id == null) return "";
            const poligono = buscarPoligonoDB(poligonosRef.current, id, nombreCapa);
            return poligono?.dato1 || "";
        }, { permanent: false, direction: "top", className: "sc-tooltipHover", sticky: true });
    };
    const MapResizer = () => {
        const map = useMap();

        useEffect(() => {
            const handleResize = () => {
                setTimeout(() => {
                    map.invalidateSize();
                }, 150);
            };

            handleResize();
            window.addEventListener("resize", handleResize);

            return () => {
                window.removeEventListener("resize", handleResize);
            };
        }, [map]);

        return null;
    };


    const toggleCapaPrincipal = (nombre) => {
        const nuevoEstado = !capasActivas[nombre];

        setCapasActivas((prev) => {
            const updates = { ...prev, [nombre]: nuevoEstado };

            if (nombre === "fraccionIC") {
                updates.ic3 = nuevoEstado;
                updates.ic4 = nuevoEstado;
                updates.ic42 = nuevoEstado;
                updates["unidad-ejecutora1"] = nuevoEstado;
                updates["unidad-ejecutora2"] = nuevoEstado;
                updates["unidad-ejecutora3"] = nuevoEstado;
                updates["unidad-ejecutora2y3"] = nuevoEstado;
                updates.mensura31548Unuevo = nuevoEstado;
            }
            if (nombre === "ic4") {
                updates.ic42 = nuevoEstado;
                updates.mensura31548Unuevo = nuevoEstado;
                updates.arenera = nuevoEstado;
                if (nuevoEstado) {
                    updates["unidad-ejecutora1"] = true;
                    updates["unidad-ejecutora2"] = true;
                    updates["unidad-ejecutora3"] = true;
                    updates["unidad-ejecutora2y3"] = true;
                }
            }
            if (nombre === "mensura31548Unuevo" && nuevoEstado) {
                updates.invico2 = true;
            }
            if (nombre === "unidad-ejecutora2" || nombre === "unidad-ejecutora3") {
                const ue2 = nombre === "unidad-ejecutora2" ? nuevoEstado : !!prev["unidad-ejecutora2"];
                const ue3 = nombre === "unidad-ejecutora3" ? nuevoEstado : !!prev["unidad-ejecutora3"];
                updates["unidad-ejecutora2y3"] = ue2 && ue3;
            }
            if (nombre === "IB") {
                updates.ib2 = nuevoEstado;
                updates.ib3 = nuevoEstado;
                updates.area5 = nuevoEstado;
                updates.ib5 = nuevoEstado;
                updates.area6 = nuevoEstado;
            }
            if (nombre === "fraccionIG") {
                updates.invicomontana = nuevoEstado;
                updates.parc1 = nuevoEstado;
                updates.parc2 = nuevoEstado;
                updates.parc3 = nuevoEstado;
            }
            if (nombre === "fraccionIG2") {
                updates.zona_municipal = nuevoEstado;
            }
            if (nombre === "otras") {
                updates.invicoresidencial = nuevoEstado;
                updates.zonaesperanza = nuevoEstado;
                updates["zona-arroyo"] = nuevoEstado;
                updates["ZRU Predios La Caja"] = nuevoEstado;
                updates["Planificación Sección Sur"] = nuevoEstado;
            }
            if (nombre === "calleYRutas") {
                updates.Barrios = nuevoEstado;
                updates.rutas1 = nuevoEstado;
            }
            if (nombre === "fraccionIE") {
                updates.nuevazona = nuevoEstado;
                updates.ejercitoarg = nuevoEstado;
            }
            if (nombre === "clubesHipico") {
                updates.hipico1 = nuevoEstado;
                updates.hipico2 = nuevoEstado;
                updates.hipico3 = nuevoEstado;
                updates.hipico4 = nuevoEstado;
                updates.area1 = nuevoEstado;
            }

            return updates;
        });

        if (nombre === "Plan Especial") {
            const nuevoEstadoSubcapas = {};
            Object.keys(subCapasActivas).forEach((key) => {
                nuevoEstadoSubcapas[key] = nuevoEstado;
            });
            setSubCapasActivas(nuevoEstadoSubcapas);
        }

        if (nombre === "Planificación Sección Sur") {
            const nuevoEstadoSubcapasSur = {};
            Object.keys(subCapasSur).forEach((key) => {
                nuevoEstadoSubcapasSur[key] = nuevoEstado;
            });
            setSubCapasSur(nuevoEstadoSubcapasSur);
        }
    };

    const toggleSubCapa = (nombre) => {
        setSubCapasActivas((prev) => ({ ...prev, [nombre]: !prev[nombre] }));

        if (Object.values(subCapasActivas).every((val) => val)) {
            setCapasActivas((prev) => ({ ...prev, "Plan Especial": true }));
        }
    };

    const getCentroideAproximado = (geometry) => {
        try {
            const centroVisual = centerOfMass(geometry);
            const [lng, lat] = centroVisual.geometry.coordinates;

            const estaDentro = booleanPointInPolygon(centroVisual, geometry);
            if (estaDentro) return { lat, lng };

            const puntoSeguro = pointOnFeature(geometry).geometry.coordinates;
            return { lat: puntoSeguro[1], lng: puntoSeguro[0] };
        } catch (err) {
            console.error("Error calculando centroide:", err);
            return null;
        }
    };

    const EtiquetasPoligonos = ({
        geojsonData,
        poligonosGuardados,
        capasActivas,
        subCapasActivas,
        subCapasSur,
        mostrarEtiquetas,
        zoomActual,
    }) => {
        if (!mostrarEtiquetas) return null;
        const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

        // Letra chica con el mapa lejos y cada vez más grande al acercarse.
        const esSatelite = tipoMapa === "satelite";
        const fontSize = clamp(6 + (zoomActual - 15) * 1.3, 6, 12);
        const paddingY = clamp(1 + (zoomActual - 15) * 0.6, 1, 6);
        const paddingX = clamp(2 + (zoomActual - 15) * 0.6, 2, 8);
        const maxWidth = clamp(50 + (zoomActual - 15) * 14, 50, 110);

        return (
            <>
                {Object.entries(geojsonData).map(([nombreCapa, geojson]) => {
                    const esSubcapa = nombreCapa.startsWith("planespecial");
                    const esSubcapaSur = ["PIT", "PLC-C", "PLC-F"].includes(nombreCapa);

                    const estaActiva = esSubcapa
                        ? subCapasActivas[nombreCapa]
                        : esSubcapaSur
                            ? subCapasSur[nombreCapa]
                            : capasActivas[nombreCapa];

                    if (!estaActiva) return null;

                    return geojson?.features?.map((feature) => {
                        const id = feature.properties?.id;
                        const poligonoDB = buscarPoligonoDB(poligonosGuardados, id, nombreCapa);


                        if (!poligonoDB || !feature.geometry) return null;

                        try {
                            const center = getCentroideAproximado(feature.geometry);
                            if (!center) return null;

                            return (
                                <Marker
                                    key={`etiqueta-${nombreCapa}-${id}`}
                                    position={center}
                                    icon={L.divIcon({
                                        className: "sc-labelIcon",
                                        html: `
    <div class="sc-labelBubble${esSatelite ? " sc-labelBubble--sat" : ""}" style="
      font-size:${fontSize}px;
      padding:${paddingY}px ${paddingX}px;
      max-width:${maxWidth}px;
    ">
      ${poligonoDB.dato1}
    </div>
  `,
                                        iconSize: [0, 0],
                                        iconAnchor: [0, 0],
                                    })}


                                />
                            );
                        } catch (error) {
                            console.error("Error al calcular centro:", error);
                            return null;
                        }
                    });
                })}
            </>
        );
    };


    const getStylePoligono = (feature, nombreCapa) => {
        const id = feature.properties?.id;

        const poligono = buscarPoligonoDB(poligonosGuardados, id, nombreCapa);

        let fillColor = "white";
        let fillOpacity = 0.2;

        if (!poligono) {
            return {
                fillColor,
                weight: 1,
                opacity: 0.5,
                color: "black",
                fillOpacity,
            };
        }

        const sub = poligono.subclasificacion;
        fillColor = coloresPorSubclasificacion[sub] || "gray";
        fillOpacity = 0.8;

        const isGray = fillColor === "gray";
        return {
            fillColor,
            weight: isGray ? 0 : 1,
            opacity: isGray ? 0 : 0.5,
            color: isGray ? "transparent" : "black",
            fillOpacity,
        };
    };

    const getStyleAreaEspecial = (feature, nombreCapa) => {
        const id = feature?.properties?.id;

        const poligono = buscarPoligonoDB(poligonosGuardados, id, nombreCapa);

        const pesoBorde = ["ic3", "ic4", "ic42", "mensura31548Unuevo", "verdumzalazar", "invicoresidencial","invico2", "restante"].includes(nombreCapa) ? 3 : 2;

        // SIN datos en base
        if (!poligono) {
            return {
                fillColor: "grey",
                fillOpacity: 0.15,
                color: "transparent",
                weight: 0,
                opacity: 0,
            };
        }

        // MODO PÚBLICO / PRIVADO
        if (verPublicoPrivado) {
            let colorBase = "#9e9e9e";

            if (poligono.privado === "privado") colorBase = "#c0392b";
            if (poligono.privado === "publico") colorBase = "#27ae60";

            return {
                fillColor: colorBase,
                fillOpacity: 0.35,
                color: colorBase, // borde también rojo/verde
                weight: pesoBorde,
                opacity: 1,
            };
        }

        // MODO NORMAL
        return {
            fillColor: "grey",
            fillOpacity: 0.15,
            color: "transparent",
            weight: 0,
            opacity: 0,
        };
    };
useEffect(() => {
    if (!mapa) return;

    if (!mapa.getPane("judicializadosPane")) {
        const pane = mapa.createPane("judicializadosPane");
        pane.style.zIndex = 1000;
    }
}, [mapa]);
    return (
        <div className={`mapa-contenedor${soloPIT ? " pit-pro" : ""}${presentacion ? " pit-presentacion" : ""}`}>
            {/* Modal info lote PIT */}
            {modalPIT && (
                <FichaLotePIT
                    datos={modalPIT}
                    puedeEditar={puedeEditarPIT}
                    onEditar={(campo) => { setEditorFoco(campo || null); setEditorAbierto(true); }}
                    onCerrar={() => setModalPIT(null)}
                />
            )}

            {editorAbierto && modalPIT && (

                <EditorLotePIT

                    lote={{ id: modalPIT.id, valores: valoresEditor(modalPIT) }}

                    onCerrar={() => setEditorAbierto(false)}

                    onGuardado={alGuardarLote} enfocar={editorFoco} empresasSugeridas={empresasSugeridas}

                />

            )}


            {soloPIT && (


                <PitPanelCapas


                    logo={parcasLogo}


                    tipoMapa={tipoMapa}


                    onTipoMapa={setTipoMapa}


                    capas={capasPanelPit}


                    onDescargar={descargarPlanilla}


                    onPresentar={alternarPresentacion}


                    usuario={user?.cuil_cuit}


                    onSalir={() => logout()}


             />


            )}



            <div className={`panel-lateral${panelColapsado ? " panel-colapsado" : ""}`}>

                {/* LOGO */}

                <div className="logo-container" style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                    <img src={parcasLogo} alt="Logo PARCAS" className="logo-parcas" />
                </div>


                {/* VISUALIZACION */}

                <div className="grupo-capas">

                    <div className="grupo-titulo">VISUALIZACIÓN</div>
                    <div className="capa-item">
                        <div className="tipo-mapa-label">Tipo de vista</div>
                        <div className="tipo-mapa-toggle">
                            <button
                                className={`tipo-mapa-btn${tipoMapa === "normal" ? " activo" : ""}`}
                                onClick={() => setTipoMapa("normal")}
                            >
                                <span className="tipo-mapa-icon">🗺️</span>
                                <span className="tipo-mapa-nombre">Mapa</span>
                                <span className="tipo-mapa-desc">Calles y rutas</span>
                            </button>
                            <button
                                className={`tipo-mapa-btn${tipoMapa === "satelite" ? " activo" : ""}`}
                                onClick={() => setTipoMapa("satelite")}
                            >
                                <span className="tipo-mapa-icon">🛰️</span>
                                <span className="tipo-mapa-nombre">Satélite</span>
                                <span className="tipo-mapa-desc">Vista aérea</span>
                            </button>
                        </div>
                    </div>
<div className="capa-item">
                        <button
                            type="button"
                            onClick={descargarPlanilla}
                            disabled={!pitListo}
                            title="Descarga un Excel con todos los lotes y sus datos"
                            className="pc-planilla"
                        >
                            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                                <polyline points="7 10 12 15 17 10" />
                                <line x1="12" y1="15" x2="12" y2="3" />
                            </svg>
                            Descargar planilla (Excel)
                        </button>
                    </div>
                    <div className="capa-item">
                        <div className="pc-segmento">
                            {[["mapa", "Mapa"], ["tabla", "Tabla"]].map(([clave, etiqueta]) => (
                                <button
                                    key={clave}
                                    type="button"
                                    onClick={() => setVista(clave)}
                                    className={vista === clave ? "activo" : ""}
                                >{etiqueta}</button>
                            ))}
                        </div>
                    </div>
                    {!soloPIT && (<>                    <div className="capa-item">
    <label>
        <input
            type="checkbox"
            checked={!!capasActivas.judicializados}
            onChange={() => toggleCapaPrincipal("judicializados")}
        />
        <strong>Juicios en Trámite</strong>
    </label>
</div>
                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={verReferenciasTabla || verReferenciasTabla2}
                                onChange={() => {
                                    const nuevoEstado = !(verReferenciasTabla || verReferenciasTabla2);
                                    setVerReferenciasTabla(nuevoEstado);
                                    setVerReferenciasTabla2(nuevoEstado);
                                }}
                            />
                            <strong>Ver tabla de referencias</strong>
                        </label>
                    </div>
                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={verReferenciasMensuras}
                                onChange={() => setVerReferenciasMensuras((v) => !v)}
                            />
                            <strong>Ver referencias de mensuras</strong>
                        </label>
                    </div>
                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={mostrarEtiquetas}
                                onChange={() => setMostrarEtiquetas(p => !p)}
                            />
                            <strong>Mostrar leyenda</strong>
                        </label>
                    </div>
                    </>)}

                </div>


                <h3 className="panel-titulo"></h3>


                {/* ZONAS */}

               <div className="grupo-capas">
  <div className="grupo-titulo">ZONAS <span className={`grupo-badge${zonasActivasCount === 0 ? " cero" : ""}`}>{zonasActivasCount}</span></div>

  {/* ── MENSURAS ── */}
  {!soloPIT && (<>
  <div className="capa-item">
    <label><strong>MENSURAS</strong></label>
    <div className="subcapas">
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["ic4gral"]}
            onChange={() => toggleCapaPrincipal("ic4gral")}
          />
          M 31548 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["clubesHipico"]}
            onChange={() => toggleCapaPrincipal("clubesHipico")}
          />
          M 29640 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["Mensura30922U"]}
            onChange={() => {
              const v = !capasActivas["Mensura30922U"];
              setCapasActivas(prev => ({ ...prev, "Mensura30922U": v, area4: v }));
            }}
          />
          M 30922 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["zona_municipal"]}
            onChange={() => toggleCapaPrincipal("zona_municipal")}
          />
          M 28791 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["area4"]}
            onChange={() => toggleCapaPrincipal("area4")}
          />
          M 31710 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["ic42"]}
            onChange={() => toggleCapaPrincipal("ic42")}
          />
          M 33041 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["unidad-ejecutora1"]}
            onChange={() => toggleCapaPrincipal("unidad-ejecutora1")}
          />
          M 32861 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["Planificación Sección Sur"] && !!subCapasSur.PIT && !!subCapasSur["PLC-C"] && !!subCapasSur["PLC-F"]}
            onChange={() => {
              const v = !(capasActivas["Planificación Sección Sur"] && subCapasSur.PIT && subCapasSur["PLC-C"] && subCapasSur["PLC-F"]);
              setCapasActivas(prev => ({ ...prev, "Planificación Sección Sur": v }));
              setSubCapasSur(prev => ({ ...prev, PIT: v, "PLC-C": v, "PLC-F": v }));
            }}
          />
          M 30161 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["area5"]}
            onChange={() => toggleCapaPrincipal("area5")}
          />
          M 27338 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["ib5"]}
            onChange={() => toggleCapaPrincipal("ib5")}
          />
          M 27339 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["area6"]}
            onChange={() => toggleCapaPrincipal("area6")}
          />
          M 29591 U
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["arenera"]}
            onChange={() => toggleCapaPrincipal("arenera")}
          />
          M 29503 U
        </label>
      </div>
    </div>
  </div>

  </>)}
  {/* ── PARQUE INDUSTRIAL TECNOLÓGICO ── */}
  {(() => {
    const pitPlanActivo = !!capasActivas["Planificación Sección Sur"];
    const todoPIT = pitPlanActivo && subCapasSur.PIT && subCapasSur["PLC-C"] && subCapasSur["PLC-F"]
      && !!capasActivas.pitdisponible && !!capasActivas.pitnodisponible && !!capasActivas.pitreservado
      && !!capasActivas.usosuelopit && !!capasActivas.lotespit;
    const toggleTodoPIT = () => {
      const v = !todoPIT;
      setCapasActivas(prev => ({ ...prev, "Planificación Sección Sur": v, pitdisponible: v, pitnodisponible: v, pitreservado: v, usosuelopit: v, lotespit: v }));
      setSubCapasSur(prev => ({ ...prev, PIT: v, "PLC-C": v, "PLC-F": v }));
    };
    const togglePlanSur = () => {
      const v = !(pitPlanActivo && subCapasSur.PIT && subCapasSur["PLC-C"] && subCapasSur["PLC-F"]);
      setCapasActivas(prev => ({ ...prev, "Planificación Sección Sur": v }));
      setSubCapasSur(prev => ({ ...prev, PIT: v, "PLC-C": v, "PLC-F": v }));
    };
    const toggleLotes = () => {
      const v = !(capasActivas.pitdisponible && capasActivas.pitnodisponible && capasActivas.pitreservado && capasActivas.lotespit);
      setCapasActivas(prev => ({ ...prev, pitdisponible: v, pitnodisponible: v, pitreservado: v, lotespit: v }));
    };
    const lotesActivos = capasActivas.pitdisponible && capasActivas.pitnodisponible && capasActivas.pitreservado && capasActivas.lotespit;
    return (
      <div className="capa-item" style={{borderLeft:"3px solid #1E88E5", paddingLeft:8, marginBottom:6}}>
        <label>
          <input type="checkbox" checked={todoPIT} onChange={toggleTodoPIT}/>
          <strong style={{textTransform:"uppercase", letterSpacing:"0.04em"}}>Parque Industrial Tecnológico</strong>
        </label>
        <div className="subcapas">
          {/* Planificación Sección Sur */}
          <div>
            <label>
              <input type="checkbox"
                checked={pitPlanActivo && subCapasSur.PIT && subCapasSur["PLC-C"] && subCapasSur["PLC-F"]}
                onChange={togglePlanSur}/>
              <strong>Planificación Sección Sur</strong>
            </label>
            <div className="subcapas">
              {[
                { key: "PIT",   label: "Fases PIT" },
                { key: "PLC-C", label: "PLC C" },
                { key: "PLC-F", label: "PLC F" },
              ].map(({ key, label }) => (
                <div key={key}>
                  <label>
                    <input type="checkbox"
                      checked={!!subCapasSur[key]}
                      onChange={() => {
                        if (!capasActivas["Planificación Sección Sur"])
                          setCapasActivas(prev => ({ ...prev, "Planificación Sección Sur": true }));
                        setSubCapasSur(prev => ({ ...prev, [key]: !prev[key] }));
                      }}/>
                    {label}
                  </label>
                </div>
              ))}
            </div>
          </div>
          {/* Lotes */}
          <div>
            <label>
              <input type="checkbox" checked={!!lotesActivos} onChange={toggleLotes}/>
              <strong>Lotes</strong>
            </label>
            <div className="subcapas">
              <div><label>
                <input type="checkbox" checked={!!capasActivas.lotespit}
                  onChange={() => toggleCapaPrincipal("lotespit")}/>
                Trazado lotes
              </label></div>
              <div><label>
                <input type="checkbox" checked={!!capasActivas.pitdisponible}
                  onChange={() => toggleCapaPrincipal("pitdisponible")}/>
                <span style={{color:"#16a34a", fontWeight:700}}>● </span>Disponible
              </label></div>
              <div><label>
                <input type="checkbox" checked={!!capasActivas.pitnodisponible}
                  onChange={() => toggleCapaPrincipal("pitnodisponible")}/>
                <span style={{color:"#dc2626", fontWeight:700}}>● </span>No disponible
              </label></div>
              <div><label>
                <input type="checkbox" checked={!!capasActivas.pitreservado}
                  onChange={() => toggleCapaPrincipal("pitreservado")}/>
                <span style={{color:"#ca8a04", fontWeight:700}}>● </span>Reservado
              </label></div>
            </div>
          </div>
          {/* Uso de suelo */}
          <div>
            <label>
              <input type="checkbox" checked={!!capasActivas.usosuelopit}
                onChange={() => toggleCapaPrincipal("usosuelopit")}/>
              <strong>Uso de Suelo</strong>
            </label>
            <div className="subcapas">
              <div><label>
                <input type="checkbox" checked={!!capasActivas.usosuelopit}
                  onChange={() => toggleCapaPrincipal("usosuelopit")}/>
                Fase 1
              </label></div>
            </div>
          </div>
        </div>
      </div>
    );
  })()}
  {!soloPIT && (<>
  <div className="capa-item capa-item-todas-zonas">
    <label>
      <input
        type="checkbox"
        checked={todasLasZonasActivas}
        onChange={toggleTodasLasZonas}
      />
      <strong>Todas</strong>
    </label>
  </div>

  {/* Fracción IC */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.fraccionIC}
        onChange={() => toggleCapaPrincipal("fraccionIC")}
      />
      <strong>Fracción IC</strong>
    </label>
    <div className="subcapas">
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas.ic3}
            onChange={() => toggleCapaPrincipal("ic3")}
          />
          <strong>IC3</strong>
        </label>
      </div>
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas.ic4}
            onChange={() => toggleCapaPrincipal("ic4")}
          />
          <strong>IC4</strong>
        </label>
        <div className="subcapas">
          {[
            { key: "unidad-ejecutora1", label: "Unidad Ejecutora 1" },
            { key: "unidad-ejecutora2", label: "Unidad Ejecutora 2" },
            { key: "unidad-ejecutora3", label: "Unidad Ejecutora 3" },
            { key: "arenera", label: "Zona Arenera" },
          ].map(({ key, label }) => (
            <div key={key}>
              <label>
                <input
                  type="checkbox"
                  checked={!!capasActivas[key]}
                  onChange={() => toggleCapaPrincipal(key)}
                />
                {label}
              </label>
            </div>
          ))}
        </div>
      </div>
    </div>
  </div>

  {/* Fracción IB */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.IB}
        onChange={() => toggleCapaPrincipal("IB")}
      />
      <strong>Fracción IB</strong>
    </label>
    <div className="subcapas">
      {[
        { key: "ib2", label: "IB2" },
        { key: "ib3", label: "IB3" },
        { key: "area5", label: "IB4" },
        { key: "ib5", label: "IB5" },
        { key: "area6", label: "IB6" },
      ].map(({ key, label }) => (
        <div key={key}>
          <label>
            <input
              type="checkbox"
              checked={!!capasActivas[key]}
              onChange={() => toggleCapaPrincipal(key)}
            />
            {label}
          </label>
        </div>
      ))}
    </div>
  </div>

  {/* Fracción IG */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.fraccionIG}
        onChange={() => toggleCapaPrincipal("fraccionIG")}
      />
      <strong>Fracción IG</strong>
    </label>
    <div className="subcapas">
      {[
        { key: "invicomontana", label: "INVICO - B° Dr Montaña" },
        { key: "parc1", label: "Parcela 1" },
        { key: "parc2", label: "Parcela 2" },
        { key: "parc3", label: "Parcela 3" },
      ].map(({ key, label }) => (
        <div key={key}>
          <label>
            <input
              type="checkbox"
              checked={!!capasActivas[key]}
              onChange={() => toggleCapaPrincipal(key)}
            />
            {label}
          </label>
        </div>
      ))}
    </div>
  </div>

  {/* Fracción IE */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.fraccionIE}
        onChange={() => toggleCapaPrincipal("fraccionIE")}
      />
      <strong>Fracción IE</strong>
    </label>
  </div>

  {/* Fracción IG (solo Zona Municipal) */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.fraccionIG2}
        onChange={() => toggleCapaPrincipal("fraccionIG2")}
      />
      <strong>Fracción IG</strong>
    </label>
    <div className="subcapas">
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas.zona_municipal}
            onChange={() => toggleCapaPrincipal("zona_municipal")}
          />
          Zona Municipal
        </label>
      </div>
    </div>
  </div>

  {/* ── CLUBES ── */}
  {(() => {
    const todosClubes = !!capasActivas.clubesHipico && !!capasActivas.area2 && !!capasActivas.area4;
    const toggleTodosClubes = () => {
      const v = !todosClubes;
      setCapasActivas(prev => ({
        ...prev,
        clubesHipico: v,
        area1: v,
        area2: v,
        area4: v,
        hipico1: v,
        hipico2: v,
        hipico3: v,
        hipico4: v,
      }));
    };
    return (
      <div className="capa-item" style={{borderLeft:"3px solid #9ca3af", paddingLeft:8, marginTop:4}}>
        <label>
          <input type="checkbox" checked={todosClubes} onChange={toggleTodosClubes}/>
          <strong style={{textTransform:"uppercase", letterSpacing:"0.04em"}}>Clubes</strong>
        </label>
        <div className="subcapas">
          <div><label>
            <input type="checkbox" checked={!!capasActivas.clubesHipico}
              onChange={() => toggleCapaPrincipal("clubesHipico")}/>
            Hípico
          </label></div>
          <div><label>
            <input type="checkbox" checked={!!capasActivas.area2}
              onChange={() => toggleCapaPrincipal("area2")}/>
            Zona Clubes B/Traza
          </label></div>
          <div><label>
            <input type="checkbox" checked={!!capasActivas.area4}
              onChange={() => toggleCapaPrincipal("area4")}/>
            Zona Clubes S/Traza
          </label></div>
        </div>
      </div>
    );
  })()}

  {/* Otras con subcapas */}
  <div className="capa-item">
    <label>
      <input
        type="checkbox"
        checked={!!capasActivas.otras}
        onChange={() => toggleCapaPrincipal("otras")}
      />
      <strong>Otras</strong>
    </label>
    <div className="subcapas">
      {[
        { key: "invicoresidencial", label: "Invico - Residencial" },
        { key: "invico2", label: "Invico 2" },
        { key: "zona-arroyo", label: "Zona Arroyo" },
        { key: "zonaesperanza", label: "Zona Esperanza" },
      ].map(({ key, label }) => (
        <div key={key}>
          <label>
            <input
              type="checkbox"
              checked={!!capasActivas[key]}
              onChange={() => toggleCapaPrincipal(key)}
            />
            {label}
          </label>
        </div>
      ))}
      <div>
        <label>
          <input
            type="checkbox"
            checked={!!capasActivas["ZRU Predios La Caja"]}
            onChange={() => toggleCapaPrincipal("ZRU Predios La Caja")}
          />
          ZRU
        </label>
      </div>
    </div>
  </div>

</>)}
</div>


                {!soloPIT && (<>
                {/* PLAN ESPECIAL */}

                <div className="grupo-capas">

                    <div className="grupo-titulo">PLAN ESPECIAL <span className={`grupo-badge${planEspecialCount === 0 ? " cero" : ""}`}>{planEspecialCount}</span></div>

                    <div className="capa-item">

                        <label>

                            <input
                                type="checkbox"
                                checked={!!capasActivas["Plan Especial"]}
                                onChange={() => toggleCapaPrincipal("Plan Especial")}
                            />

                            <strong>Plan Especial</strong>

                        </label>

                        {capasActivas["Plan Especial"] && (

                            <div className="subcapas">

                                {[1, 2, 3, 4, 5].map(num => (

                                    <div key={`planespecial${num}`}>

                                        <label>

                                            <input
                                                type="checkbox"
                                                checked={!!subCapasActivas[`planespecial${num}`]}
                                                onChange={() => toggleSubCapa(`planespecial${num}`)}
                                            />

                                            Plan Especial {num}

                                        </label>

                                    </div>

                                ))}

                            </div>

                        )}

                    </div>

                </div>


                {/* OTROS */}

                <div className="grupo-capas">

                    <div className="grupo-titulo">OTROS <span className={`grupo-badge${otrosCount === 0 ? " cero" : ""}`}>{otrosCount}</span></div>


                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={!!capasActivas.calleYRutas}
                                onChange={() => toggleCapaPrincipal("calleYRutas")}
                            />
                            <strong>Calle y Rutas</strong>
                        </label>
                        <div className="subcapas">
                            <div>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={!!capasActivas.Barrios}
                                        onChange={() => toggleCapaPrincipal("Barrios")}
                                    />
                                    Calles
                                </label>
                            </div>
                            <div>
                                <label>
                                    <input
                                        type="checkbox"
                                        checked={!!capasActivas.rutas1}
                                        onChange={() => toggleCapaPrincipal("rutas1")}
                                    />
                                    Rutas + Traza Segundo Puente Chaco-Ctes
                                </label>
                            </div>
                        </div>
                    </div>

                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={!!capasActivas.Manzanas}
                                onChange={() => toggleCapaPrincipal("Manzanas")}
                            />
                            Manzanas
                        </label>
                    </div>

                    <div className="capa-item">
                        <label>
                            <input
                                type="checkbox"
                                checked={!!capasActivas["Zonificación Sta Catalina"]}
                                onChange={() => toggleCapaPrincipal("Zonificación Sta Catalina")}
                            />
                            Zonificación
                        </label>
                    </div>


                </div>


                </>)}
                <hr />


                {/* REFERENCIAS */}
                {!soloPIT && (<>

                <div className="capa-item">

                    <label>

                        <input
                            type="checkbox"
                            checked={verReferencias}
                            onChange={() => setVerReferencias(p => !p)}
                        />

                        Ver referencias en mapa

                    </label>

                </div>

                </>)}
                {/* Pie del panel: usuario y cierre de sesión */}
                <div className="pc-pie">
                    <div className="pc-pie__usuario">{user?.cuil_cuit || "Usuario"}</div>
                    <button type="button" className="pc-salir" onClick={() => logout()} title="Cerrar sesión">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                        Cerrar sesión
                    </button>
                </div>
                {/* Toggle solo mobile: barra al pie del panel */}
                <button
                    className="panel-toggle-mobile"
                    onClick={() => setPanelColapsado((p) => !p)}
                >
                    {panelColapsado ? "▼ Ver opciones" : "▲ Ver mapa completo"}
                </button>

            </div>

            {(verReferenciasTabla || verReferenciasTabla2 || verReferenciasMensuras || capasActivas["Zonificación Sta Catalina"]) && (
                <div className="tabla-referencias-flotante tabla-referencias-doble">
                    {(verReferenciasTabla || capasActivas["Zonificación Sta Catalina"]) && <TablaReferencias />}
                    {verReferenciasTabla2 && <TablaReferencias2 />}
                    {verReferenciasMensuras && <TablaReferenciasMensuras />}
                </div>
            )}

            {/* Toggle desktop: borde derecho del panel */}
            <button
                className="panel-toggle-btn panel-toggle-desktop"
                style={{ left: panelColapsado ? 0 : 270 }}
                onClick={() => setPanelColapsado((p) => !p)}
                title={panelColapsado ? "Mostrar panel" : "Ocultar panel"}
            >
                {panelColapsado ? "›" : "‹"}
            </button>

            <div className="mapa-area">
                {soloPIT && (
                    <>
                        <PitBarraSuperior
                            filas={filasPit}
                            vista={vista}
                            onVista={setVista}
                            onElegir={elegirLotePit}
                            onCentrar={() => { setVista("mapa"); centrarEnPit(); }}
                            onDescargar={descargarPlanilla}
                            onPresentar={alternarPresentacion}
                        />
                        {!pitListo && <PitCargando />}
                        {vista === "mapa" && pitListo && (
                            <>
                                <PitIndicadores resumen={resumen} capasActivas={capasActivas} onAlternarEstado={alternarEstadoPit} />
                                <PitLeyenda resumen={resumen} capasActivas={capasActivas} onAlternarEstado={alternarEstadoPit} />
                            </>
                        )}
                    </>
                )}
                {vista === "tabla" && (
                    <TablaLotesPIT
                        filas={filasPit}
                        puedeEditar={puedeEditarPIT}
                        cargando={!pitListo}
                        onVerFicha={(fila) => setModalPIT({ ...fila })}
                        onCambiar={guardarFilaPit}
                        onCambiarVarios={cambiarVariosPit}
                        onExportar={descargarPlanilla}
                        onVolverAlMapa={() => setVista("mapa")}
                        margenSuperior={soloPIT ? 84 : 0}
                    />
                )}
                <MapContainer
                    center={[-27.5298, -58.8044]}
                    zoom={14}
                    className="mapa-leaflet"
                >
                    <ZoomWatcher />
                    <MapResizer />

                    <InstanciaDelMapa setMapa={setMapa} />

                    <TileLayer
                        attribution="Map data"
                        url={
                            tipoMapa === "normal"
                                ? "https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
                                : "https://mt1.google.com/vt/lyrs=s&x={x}&y={y}&z={z}"

                        }
                    />



                    {/* Manzanas */}
                    {capasActivas.Manzanas && geojsonData.Manzanas && (
                        <GeoJSON
                            key={`Manzanas-${geoJsonKey}`}
                            data={geojsonData.Manzanas}
                            style={(feature) => {
                                const id = feature?.properties?.id;

                                // ✅ Excepción especial SIEMPRE primero
                                if (String(id) === "5347") {
                                    return {
                                        fillColor: "yellow",
                                        color: "red",
                                        weight: 3,
                                        opacity: 1,
                                        fillOpacity: 1,
                                    };
                                }

                                // 🔄 Resto de polígonos usan la función general
                                return getStylePoligono(feature, "Manzanas");
                            }}
                            onEachFeature={crearOnEachFeature("Manzanas")}
                        />
                    )}

                    {/* Plan Especial */}
                    {Object.entries(subCapasActivas).map(
                        ([nombre, activa]) =>
                            activa &&
                            geojsonData[nombre] && (
                                <GeoJSON
                                    key={`${nombre}-${geoJsonKey}`}
                                    data={geojsonData[nombre]}
                                    style={(feature) => {
                                        const id = feature.properties?.id;
                                        const poligono = poligonosGuardados.find(
                                            (p) => String(p.id_mapa) === String(id)
                                        );

                                        const color = poligono
                                            ? coloresPorSubclasificacion[poligono.subclasificacion] || "gray"
                                            : "white";

                                        if (verPublicoPrivado) {
                                            return {
                                                fillColor: "transparent",
                                                fillOpacity: 0,
                                                color,
                                                weight: 3,
                                                opacity: 1,
                                            };
                                        }

                                        const isGray = color === "gray";
                                        return {
                                            fillColor: color,
                                            fillOpacity: 0.65,
                                            color: isGray ? "transparent" : "black",
                                            weight: isGray ? 0 : 1,
                                            opacity: isGray ? 0 : 0.5,
                                        };
                                    }}
                                    onEachFeature={crearOnEachFeature(nombre)}
                                />
                            )
                    )}

                    {/* Barrios / Calles */}
                    {capasActivas.Barrios && geojsonData.Barrios && (
                        <GeoJSON
                            key={`Barrios-${geoJsonKey}`}
                            data={geojsonData.Barrios}
                            style={() => ({
                                fillColor: "none",
                                weight: 1,
                                opacity: 1,
                                color: "white",
                                fillOpacity: 0,
                            })}
                            onEachFeature={onEachFeature}
                        />
                    )}

                    {/* Zonificación Sta Catalina */}
                    {capasActivas["Zonificación Sta Catalina"] && geojsonData["Zonificación Sta Catalina"] && (
                        <GeoJSON
                            key={`Zonificación Sta Catalina-${geoJsonKey}`}
                            data={geojsonData["Zonificación Sta Catalina"]}
                            style={(feature) => {
                                const id = feature.properties?.id;

                                const poligono = poligonosGuardados.find(
                                    (p) => String(p.id_mapa) === String(id)
                                );

                                let fillColor = "gray";
                                let fillOpacity = 0.8;

                                if (poligono) {
                                    const sub = poligono.subclasificacion;
                                    fillColor = coloresPorSubclasificacion[sub] || "gray";
                                    fillOpacity = 0.95;
                                }

                                const isGray = fillColor === "gray";
                                return {
                                    fillColor,
                                    color: isGray ? "transparent" : "black",
                                    weight: isGray ? 0 : 1,
                                    opacity: isGray ? 0 : 1,
                                    fillOpacity,
                                };
                            }}
                            onEachFeature={(feature, layer) => {
                                layer.on({ click: handleFeatureClick });
                                layer.bindTooltip(() => {
                                    if (mostrarEtiquetasRef.current) return "";
                                    const id = feature?.properties?.id ?? null;
                                    if (id == null) return "";
                                    const poligono = buscarPoligonoDB(poligonosRef.current, id, "Zonificación Sta Catalina");
                                    const sub = poligono?.subclasificacion;
                                    const norma = sub ? normativaZonas[sub] : null;
                                    const nombre = poligono?.dato1 || "";
                                    if (!norma && !nombre) return "";
                                    return `<div style="font-family:inherit;min-width:160px;max-width:220px;">
                                        ${nombre ? `<div style="font-weight:700;font-size:12px;color:#1e3a5f;margin-bottom:6px;border-bottom:1px solid #dbeafe;padding-bottom:4px;">${nombre}</div>` : ""}
                                        ${sub ? `<div style="font-size:10px;color:#475569;margin-bottom:6px;font-style:italic;">${sub}</div>` : ""}
                                        ${norma ? `
                                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;">
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">FOT máx.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.fotMax}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">FOS máx.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.fos}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">Sup. mín.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.supMinParcela}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">Altura</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.altura}</span></div>
                                        </div>` : ""}
                                    </div>`;
                                }, { permanent: false, direction: "top", className: "sc-tooltipNorma", sticky: true });
                            }}
                        />
                    )}

                    {/* Zona Hípico superpuesta en Zonificación — nuevo geojson combinado */}
                    {capasActivas["Zonificación Sta Catalina"] && geojsonData.hipico_zonificacion && (
                        <GeoJSON
                            key={`hipico-zonificacion-${geoJsonKey}`}
                            data={geojsonData.hipico_zonificacion}
                            style={(feature) => {
                                const id = feature?.properties?.id;
                                // handleFeatureClick detecta nombreCapa como "hipico_zonificacion" (la key en geojsonData)
                                const poligono = buscarPoligonoDB(poligonosGuardados, id, "hipico_zonificacion");
                                // Sin subclasificacion: gris claro transparente
                                if (!poligono || !poligono.subclasificacion) {
                                    return { fillColor: "#d9d9d9", fillOpacity: 0.35, color: "#aaaaaa", weight: 1, opacity: 0.6 };
                                }
                                const fillColor = coloresPorSubclasificacion[poligono.subclasificacion] || "#d9d9d9";
                                return {
                                    fillColor,
                                    fillOpacity: 0.95,
                                    color: "black",
                                    weight: 1,
                                    opacity: 1,
                                };
                            }}
                            onEachFeature={(feature, layer) => {
                                layer.on({ click: handleFeatureClick });
                                layer.bindTooltip(() => {
                                    const id = feature?.properties?.id ?? null;
                                    const poligono = buscarPoligonoDB(poligonosRef.current, id, "hipico_zonificacion");
                                    const sub = poligono?.subclasificacion;
                                    const norma = sub ? normativaZonas[sub] : null;
                                    const nombre = poligono?.dato1 || sub || "";
                                    if (!norma && !nombre) return "";
                                    return `<div style="font-family:inherit;min-width:160px;max-width:220px;">
                                        ${nombre ? `<div style="font-weight:700;font-size:12px;color:#1e3a5f;margin-bottom:6px;border-bottom:1px solid #dbeafe;padding-bottom:4px;">${nombre}</div>` : ""}
                                        ${sub ? `<div style="font-size:10px;color:#475569;margin-bottom:6px;font-style:italic;">${sub}</div>` : ""}
                                        ${norma ? `
                                        <div style="display:grid;grid-template-columns:1fr 1fr;gap:4px 10px;">
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">FOT máx.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.fotMax}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">FOS máx.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.fos}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">Sup. mín.</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.supMinParcela}</span></div>
                                            <div><span style="font-size:9px;color:#94a3b8;display:block;text-transform:uppercase;letter-spacing:.4px">Altura</span><span style="font-size:12px;font-weight:600;color:#1e293b;">${norma.altura}</span></div>
                                        </div>` : ""}
                                    </div>`;
                                }, { permanent: false, direction: "top", className: "sc-tooltipNorma", sticky: true });
                            }}
                        />
                    )}

                    {/* ZRU Predios La Caja */}
                    {capasActivas["ZRU Predios La Caja"] && geojsonData["ZRU Predios La Caja"] && (
                        <GeoJSON
                            key={`ZRU Predios La Caja-${geoJsonKey}`}
                            data={geojsonData["ZRU Predios La Caja"]}
                            style={{
                                fillColor: "transparent",
                                fillOpacity: 0,
                                color: "#ff0000",
                                weight: 3.5,
                                opacity: 1,
                                dashArray: "6 5",
                            }}
                            onEachFeature={crearOnEachFeature("ZRU Predios La Caja")}
                        />
                    )}

                    {/* Contornos por capa */}
                    {["area2", "area4"].map((capa) => {
                        if (!capasActivas[`${capa}contorno`] || !geojsonData[capa]) return null;
                        return (
                            <GeoJSON
                                key={`${capa}contorno-${geoJsonKey}`}
                                data={geojsonData[capa]}
                                style={(feature) => {
                                    const id = feature?.properties?.id;
                                    const poligono = buscarPoligonoDB(poligonosGuardados, id, capa);
                                    let color = "#ff1a1a";
                                    if (poligono?.privado === "publico") color = "#00ff66";
                                    else if (poligono?.privado === "reserva municipal") color = "#F227F5";
                                    else if (poligono?.privado === "equipamiento publico") color = "#00aaff";
                                    return { fillColor: "transparent", fillOpacity: 0, color, weight: 3, opacity: 1 };
                                }}
                                onEachFeature={crearOnEachFeature(capa)}
                            />
                        );
                    })}

                    {/* Sección Sur (subcapas) */}
                    {Object.entries(subCapasSur).map(
                        ([nombre, activa]) =>
                            activa &&
                            geojsonData[nombre] && (
                                <GeoJSON
                                    key={`${nombre}-${geoJsonKey}`}
                                    data={geojsonData[nombre]}
                                    style={() => ({
                                        fillColor: "#b0b0b0",
                                        fillOpacity: 0.25,
                                        color: "#2E27F5",
                                        weight: 3.5,
                                        opacity: 1,
                                        dashArray: "6 5",
                                    })}
                                    onEachFeature={crearOnEachFeature(nombre)}
                                />
                            )
                    )}

                    {/* PIT FASE 1 - Usos de suelo */}
                    {capasActivas.usosuelopit && geojsonData.usosuelopit && (
                        <GeoJSON
                            key={`usosuelopit-${geoJsonKey}`}
                            data={geojsonData.usosuelopit}
                            style={(feature) => {
                                const uso  = (feature?.properties?.uso         || "").toUpperCase();
                                const desc = (feature?.properties?.description || "").toUpperCase();
                                const layer = (feature?.properties?.layer      || "").toUpperCase();
                                const hayLog = uso.includes("LOG") || desc.includes("LOG");
                                let color;
                                if (layer.includes("EQUIPAMIENTO")) {
                                    color = "#aaaaaa";
                                } else if (uso.includes("INDUSTRIAL")) {
                                    color = "#8860b8";
                                } else if (uso.includes("COMERCIAL")) {
                                    color = "#d4b800";
                                } else if (hayLog) {
                                    color = "#4a7bd4";
                                } else if (uso.includes("TECNOL")) {
                                    color = "#d4504a";
                                } else {
                                    color = "#999999";
                                }
                                return {
                                    fillColor: color,
                                    fillOpacity: soloPIT ? 0.14 : 0.28,
                                    color: color,
                                    weight: soloPIT ? 1.8 : 3,
                                    opacity: soloPIT ? 0.9 : 1,
                                    dashArray: soloPIT ? "3 6" : "6 5",
                                };
                            }}
                            onEachFeature={crearOnEachFeature("usosuelopit")}
                        />
                    )}

                    {/* Lotes PIT - líneas de división */}
                    {capasActivas.lotespit && geojsonData.lotespit && (
                        <GeoJSON
                            key={`lotespit-${geoJsonKey}`}
                            data={geojsonData.lotespit}
                            style={() => ({
                                color: soloPIT ? "#fff4cc" : "#ff6600",
                                weight: soloPIT ? 1.1 : 1.5,
                                opacity: soloPIT ? 0.8 : 0.85,
                            })}
                        />
                    )}

                    {/* PIT Puntos por estado: disponible (verde), no disponible (rojo), reservado (amarillo).
                        El estado sale de la base si el lote fue editado; si no, del archivo de origen. */}
                    {ESTADOS_PIT.map(({ valor, capa, color, borde }) =>
                        pitListo && capasActivas[capa] && pinsPorEstado[valor].features.length > 0 ? (
                            <GeoJSON
                                key={`${capa}-${geoJsonKey}-${pitVersion}`}
                                data={pinsPorEstado[valor]}
                                pointToLayer={(feature, latlng) => {
                                    if (soloPIT) {
                                        const datosIcono = datosPin(feature, valor);
                                        return L.marker(latlng, { icon: iconoPinPro(valor, datosIcono.situacion) });
                                    }
                                    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 36" width="11" height="16">
                                        <path d="M12 0C7.16 0 3 4.16 3 9c0 6.75 9 21 9 21s9-14.25 9-21c0-4.84-4.16-9-9-9z" fill="${color}" stroke="${borde}" stroke-width="1.5"/>
                                        <circle cx="12" cy="9" r="4" fill="white" opacity="0.85"/>
                                    </svg>`;
                                    const icon = L.divIcon({
                                        html: svg,
                                        className: "",
                                        iconSize: [11, 16],
                                        iconAnchor: [5, 16],
                                        tooltipAnchor: [0, -17],
                                    });
                                    return L.marker(latlng, { icon });
                                }}
                                onEachFeature={(feature, layer) => {
                                    const datos = datosPin(feature, valor);
                                    // Tooltip hover
                                    const tooltip = [
                                        datos.mz      ? `<b>Manzana:</b> ${datos.mz}`   : null,
                                        datos.lote    ? `<b>Lote:</b> ${datos.lote}`     : null,
                                        datos.sup     ? `<b>Sup.:</b> ${datos.sup} m²`   : null,
                                        datos.estado  ? `<b>Estado:</b> ${datos.estado}` : null,
                                        datos.situacion ? `<b>Situación:</b> ${datos.situacion}` : null,
                                        datos.empresa ? `<b>Empresa:</b> ${datos.empresa}`: null,
                                    ].filter(Boolean).join("<br/>");
                                    if (tooltip) {
                                        layer.bindTooltip(soloPIT ? tooltipPro(datos) : tooltip, {
                                            permanent: false,
                                            direction: "top",
                                            className: soloPIT ? "pit-tooltip" : "sc-tooltipHover",
                                            offset: soloPIT ? [0, -16] : [0, 0],
                                            sticky: true,
                                        });
                                    }
                                    // Click → modal
                                    layer.on("click", () => {
                                        setModalPIT({ ...datos, id: feature.properties.id, color, feature });
                                    });
                                }}
                            />
                        ) : null
                    )}


                    {["area1", "area2", "zonaesperanza", "area4", "area5", "area6", "rutas1", "ic3", "ic4", "ic42", "mensura31548Unuevo", "verdumzalazar", "invicoresidencial", "invico2", "invicomontana", "parc1", "parc2", "parc3", "nuevazona", "ejercitoarg", "ib5", "ib2", "ib3","unidad-ejecutora1","unidad-ejecutora2","unidad-ejecutora3","unidad-ejecutora2y3","zona_municipal", "Mensura30922U", "hipico1", "hipico2", "hipico3", "hipico4", "zona-arroyo", "ic4gral", "arenera"].map(
                        (nombre) => {
                            // verdumzalazar se muestra cuando mensura31548Unuevo está activa
                            if (nombre === "verdumzalazar") {
                                if (!capasActivas.mensura31548Unuevo || !geojsonData.verdumzalazar) return null;
                            } else if (!capasActivas[nombre] || !geojsonData[nombre]) return null;

                            // ic4 no se pinta como capa propia; ic42 y las UE cubren sus sub-áreas
                            if (nombre === "ic4") return null;

                            if (nombre === "unidad-ejecutora2y3") {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={{
                                            fillColor: "transparent",
                                            fillOpacity: 0,
                                            color: "#ff0000",
                                            weight: 3.5,
                                            opacity: 1,
                                            dashArray: "6 5",
                                        }}
                                        onEachFeature={(feature, layer) => {
                                            layer.options.interactive = false;
                                        }}
                                    />
                                );
                            }
                            if (nombre === "invico2") {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={(feature) => {
                                            const DASH = { fillColor: "transparent", fillOpacity: 0, dashArray: "6 5", weight: 3.5, opacity: 1 };
                                            const id = feature?.properties?.id;
                                            const poligono = buscarPoligonoDB(poligonosGuardados, id, nombre);
                                            if (!poligono) return { ...DASH, color: "#ff0000" };
                                            if (poligono.privado === "reserva municipal") return { ...DASH, color: "#F227F5" };
                                            if (poligono.privado === "equipamiento publico") return { ...DASH, color: "#00eeff" };
                                            if (poligono.privado === "privado") return { ...DASH, color: "#ff0000" };
                                            if (poligono.privado === "publico") return { ...DASH, color: "#00ff00" };
                                            return { ...DASH, color: "#aaaaaa" };
                                        }}
                                        onEachFeature={crearOnEachFeature(nombre)}
                                    />
                                );
                            }

                            // Hípico: sin relleno, líneas punteadas vibrantes
                            if (["area1", "area2", "area4", "hipico1", "hipico2", "hipico3", "hipico4"].includes(nombre)) {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={(feature) => {
                                            const id = feature?.properties?.id;
                                            const poligono = buscarPoligonoDB(poligonosGuardados, id, nombre);
                                            let color = "#ff0000";
                                            if (poligono?.privado === "publico") color = "#00ff00";
                                            else if (poligono?.privado === "reserva municipal") color = "#F227F5";
                                            else if (poligono?.privado === "equipamiento publico") color = "#00eeff";
                                            return {
                                                fillColor: "transparent",
                                                fillOpacity: 0,
                                                color,
                                                weight: 3.5,
                                                opacity: 1,
                                                dashArray: "6 5",
                                            };
                                        }}
                                        onEachFeature={crearOnEachFeature(nombre)}
                                    />
                                );
                            }

                            // IC4 General y Zona Arenera — azul punteado
                            if (nombre === "ic4gral" || nombre === "arenera") {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={{ fillColor: "transparent", fillOpacity: 0, color: "#1565C0", weight: 3.5, opacity: 1, dashArray: "6 5" }}
                                        onEachFeature={crearOnEachFeature(nombre)}
                                    />
                                );
                            }

                            // IC3 e INVICO RESIDENCIAL
                            if (nombre === "ic3" || nombre === "invicoresidencial") {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={{ fillColor: "transparent", fillOpacity: 0, color: "#ff0000", weight: 3.5, opacity: 1, dashArray: "6 5" }}
                                        onEachFeature={crearOnEachFeature(nombre)}
                                    />
                                );
                            }

                            // 🔴 CASO ESPECIAL rutas
                            if (nombre === "rutas1") {
                                return (
                                    <GeoJSON
                                        key={`${nombre}-${geoJsonKey}`}
                                        data={geojsonData[nombre]}
                                        style={{ fillColor: "transparent", fillOpacity: 0, color: "#ff0000", weight: 3.5, opacity: 1, dashArray: "6 5" }}
                                        onEachFeature={crearOnEachFeature(nombre)}
                                    />
                                );
                            }

                            return (
                                <GeoJSON
                                    key={`${nombre}-${geoJsonKey}`}
                                    data={geojsonData[nombre]}
                                    style={(feature) => {
                                        const DASH = { fillColor: "transparent", fillOpacity: 0, dashArray: "6 5", weight: 3.5, opacity: 1 };

                                        if (nombre === "zona_municipal") {
                                            return { ...DASH, color: "#00ff00" };
                                        }

                                        if (nombre === "invico2" || nombre === "unidad-ejecutora2y3") {
                                            return { fillColor: "transparent", fillOpacity: 0, color: "transparent", weight: 0, opacity: 0, interactive: false };
                                        }

                                        const id = feature?.properties?.id;
                                        const poligono = buscarPoligonoDB(poligonosGuardados, id, nombre);

                                        if (["unidad-ejecutora1", "unidad-ejecutora2", "unidad-ejecutora3"].includes(nombre)) {
                                            // privado tiene prioridad sobre subclasificacion
                                            if (poligono?.privado === "reserva municipal") return { ...DASH, color: "#F227F5" };
                                            if (poligono?.privado === "equipamiento publico") return { ...DASH, color: "#00eeff" };
                                            if (poligono?.privado === "privado") return { ...DASH, color: "#ff0000" };
                                            if (poligono?.privado === "publico") return { ...DASH, color: "#00ff00" };
                                            if (nombre === "unidad-ejecutora1") {
                                                const fillColor = poligono ? (coloresPorSubclasificacion[poligono.subclasificacion] || "#d9d9d9") : "#d9d9d9";
                                                const hasSub = poligono?.subclasificacion;
                                                return { fillColor, fillOpacity: hasSub ? 0.95 : 0.35, color: "#555555", weight: 0.5, opacity: 0.7 };
                                            }
                                            return { fillColor: "transparent", fillOpacity: 0, color: "#00ff00", weight: 1.5, opacity: 0.8 };
                                        }

                                        if (!poligono) return { ...DASH, color: "#ff0000" };
                                        if (poligono.privado === "reserva municipal") return { ...DASH, color: "#F227F5" };
                                        if (poligono.privado === "equipamiento publico") return { ...DASH, color: "#00eeff" };
                                        if (poligono.privado === "privado") return { ...DASH, color: "#ff0000" };
                                        if (poligono.privado === "publico") return { ...DASH, color: "#00ff00" };

                                        return { ...DASH, color: "#aaaaaa" };
                                    }}
                                    onEachFeature={crearOnEachFeature(nombre)}
                                />
                            );
                        }
                    )}
                    {/* Pines de "vendido" sobre UE1 */}
                    {capasActivas["unidad-ejecutora1"] && geojsonData["unidad-ejecutora1"] && zoomActual >= 17 &&
                        geojsonData["unidad-ejecutora1"].features.map((feature) => {
                            const id = feature?.properties?.id;
                            const poligono = buscarPoligonoDB(poligonosGuardados, id, "unidad-ejecutora1");
                            if (!poligono || !esVendido(poligono.vendido)) return null;
                            const center = getCentroideAproximado(feature.geometry);
                            if (!center) return null;
                            return (
                                <Marker
                                    key={`vendido-ue1-${id}-${geoJsonKey}`}
                                    position={center}
                                    interactive={false}
                                    icon={L.divIcon({
                                        className: "",
                                        html: `<div style="font-size:18px;line-height:1;filter:drop-shadow(0 1px 2px rgba(0,0,0,0.6))">📌</div>`,
                                        iconSize: [20, 20],
                                        iconAnchor: [10, 20],
                                    })}
                                />
                            );
                        })
                    }

                    {/* Labels de dato1 — solo capas de zonas. Si dos se pisarían en pantalla, se muestra una sola. Se ocultan cuando "Mostrar leyenda" está activo. */}
                    {zoomActual >= 16 && mapa && !mostrarEtiquetas && (() => {
                        const CAPAS_ETIQUETA = [
                            "ic3", "ic42", "ib2", "ib3", "area5", "ib5", "area6",
                            "invicoresidencial", "invicomontana", "parc1", "parc2", "parc3",
                            "area1", "area2", "zonaesperanza", "area4",
                            "mensura31548Unuevo", "verdumzalazar", "Mensura30922U", "zona-arroyo",
                            "nuevazona", "ejercitoarg",
                            "hipico1", "hipico2", "hipico3", "hipico4",
                            "unidad-ejecutora1", "unidad-ejecutora2", "unidad-ejecutora3",
                        ];
                        // Letra algo más chica con el mapa lejos y un poco mayor al acercarse.
                        const tamano = Math.max(9, Math.min(12, 9 + (zoomActual - 16) * 1));
                        const candidatos = [];
                        for (const capa of CAPAS_ETIQUETA) {
                            if (capa === "verdumzalazar") {
                                if (!capasActivas.mensura31548Unuevo) continue;
                            } else if (!capasActivas[capa] && !capasActivas.clubesHipico) continue;
                            if (!geojsonData[capa]) continue;
                            for (const feature of geojsonData[capa].features) {
                                const id = feature?.properties?.id;
                                const dato = buscarPoligonoDB(poligonosGuardados, id, capa)?.dato1;
                                if (!dato) continue;
                                let center;
                                try { center = getCentroideAproximado(feature.geometry); } catch { continue; }
                                if (!center) continue;
                                candidatos.push({ capa, id, dato, center });
                            }
                        }
                        // Se van aceptando de a una; la que choca con otra ya aceptada queda oculta (aparece al acercar el zoom).
                        const ocupadas = [];
                        const visibles = candidatos.filter((c) => {
                            const pt = mapa.project([c.center.lat, c.center.lng], zoomActual);
                            const ancho = String(c.dato).length * tamano * 0.62 + 14;
                            const alto = tamano + 10;
                            const caja = { x1: pt.x - ancho / 2, x2: pt.x + ancho / 2, y1: pt.y - alto / 2, y2: pt.y + alto / 2 };
                            const choca = ocupadas.some((o) => caja.x1 < o.x2 && caja.x2 > o.x1 && caja.y1 < o.y2 && caja.y2 > o.y1);
                            if (!choca) ocupadas.push(caja);
                            return !choca;
                        });
                        return visibles.map(({ capa, id, dato, center }) => (
                            <Marker
                                key={`label-${capa}-${id}-${geoJsonKey}`}
                                position={center}
                                interactive={false}
                                icon={L.divIcon({
                                    className: "",
                                    html: `<div style="
                                        transform: translate(-50%, -50%);
                                        background: rgba(0,0,0,0.72);
                                        color: #fff;
                                        font-size: ${tamano}px;
                                        font-weight: 600;
                                        padding: 2px 6px;
                                        border-radius: 4px;
                                        white-space: nowrap;
                                        display: inline-block;
                                        pointer-events: none;
                                        box-shadow: 0 1px 4px rgba(0,0,0,0.5);
                                    ">${dato}</div>`,
                                    iconSize: [0, 0],
                                    iconAnchor: [0, 0],
                                })}
                            />
                        ));
                    })()}

                   {capasActivas.judicializados &&
    geojsonData.judicializados && (
        <GeoJSON
            key={`judicializados-${geoJsonKey}`}
            pane="judicializadosPane"
            data={geojsonData.judicializados}
            style={{
                fillOpacity: 0,
                fillColor: "transparent",
                color: "#ffff00",
                weight: 6,
                opacity: 1,
            }}
        />
)}
                {zoomActual >= 15 && (
                    <EtiquetasPoligonos
                        geojsonData={geojsonData}
                        poligonosGuardados={poligonosGuardados}
                        capasActivas={capasActivas}
                        subCapasActivas={subCapasActivas}
                        subCapasSur={subCapasSur}
                        mostrarEtiquetas={mostrarEtiquetas}
                        zoomActual={zoomActual}
                    />
                )}
                </MapContainer>
            </div>


            {modalDetalleAbierto && (
                <div className="sc-modalOverlay" onClick={() => setModalDetalleAbierto(false)}>
                    <div className="sc-modalCard" onClick={(e) => e.stopPropagation()}>
                        <div className="sc-modalHeader">
                            <div>
                                <div className="sc-modalTitle">Detalle de zona</div>
                            </div>

                            <button
                                className="sc-iconBtn"
                                onClick={() => setModalDetalleAbierto(false)}
                                aria-label="Cerrar"
                                title="Cerrar"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="sc-modalBody">
                            {datosZonaSeleccionada?.judicializado === "Si" && (
                                <div className="judicializado-warning">
                                    <span className="judicializado-warning-icon">⚠</span>
                                    Este polígono tiene un juicio en trámite
                                </div>
                            )}
                            {datosZonaSeleccionada ? (
                                <div className="sc-grid2">
                                    <div className="sc-infoItem">
                                        <div className="sc-infoLabel">Dato</div>
                                        <div className="sc-infoValue">{datosZonaSeleccionada.dato1 || "-"}</div>
                                    </div>

                                    <div className="sc-infoItem">
                                        <div className="sc-infoLabel">Subclasificación</div>
                                        <div className="sc-infoValue">{datosZonaSeleccionada.subclasificacion || "-"}</div>
                                    </div>

                                    {/* Normativa urbanística — solo para capa Zonificación */}
                                    {nombreCapaSeleccionada === "Zonificación Sta Catalina" && (() => {
                                        const sub = datosZonaSeleccionada.subclasificacion;
                                        const norma = normativaZonas[sub];
                                        if (!norma) return null;
                                        return (
                                            <div className="sc-span2" style={{ width: "100%", marginTop: 8 }}>
                                                <div style={{
                                                    background: "#f0f7ff",
                                                    border: "1px solid #bfdbfe",
                                                    borderRadius: 10,
                                                    padding: "10px 14px",
                                                }}>
                                                    <div style={{ fontWeight: 700, fontSize: 11, color: "#1e40af", letterSpacing: 0.8, marginBottom: 10, textTransform: "uppercase" }}>
                                                        📐 Parámetros urbanísticos
                                                    </div>
                                                    <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr 1fr", gap: "8px 16px" }}>
                                                        {[
                                                            { label: "Sup. mín. parcela", value: norma.supMinParcela },
                                                            { label: "Frente mínimo", value: norma.frenteMin },
                                                            { label: "FOS máx.", value: norma.fos },
                                                            { label: "FOT máx.", value: norma.fotMax },
                                                            { label: "Altura máx.", value: norma.altura },
                                                            norma.basamento !== "—" && { label: "Basamento", value: norma.basamento },
                                                        ].filter(Boolean).map(({ label, value }) => (
                                                            <div key={label}>
                                                                <div style={{ fontSize: 10, color: "#64748b", fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.5 }}>{label}</div>
                                                                <div style={{ fontSize: 13, color: "#1e293b", fontWeight: 500, marginTop: 2 }}>{value}</div>
                                                            </div>
                                                        ))}
                                                    </div>
                                                </div>
                                            </div>
                                        );
                                    })()}

                                    <div className="sc-infoItem sc-span2">
                                        <div className="sc-infoLabel">Descripción</div>
                                        <div className="sc-infoValue">{datosZonaSeleccionada.descripcion || "-"}</div>
                                    </div>
                                    <div className="sc-infoItem">
                                        <div className="sc-infoLabel">Estado</div>
                                        <div className="sc-infoValue">
                                            {datosZonaSeleccionada.privado === "publico" && (
                                                <span className="disponibilidad-pill pill-verde">● Disponible</span>
                                            )}
                                            {datosZonaSeleccionada.privado === "privado" && (
                                                <span className="disponibilidad-pill pill-rojo">● No disponible</span>
                                            )}
                                            {datosZonaSeleccionada.privado === "reserva municipal" && (
                                                <span className="disponibilidad-pill pill-naranja">● Reserva municipal</span>
                                            )}
                                            {datosZonaSeleccionada.privado === "equipamiento publico" && (
                                                <span className="disponibilidad-pill pill-amarillo">● Equipamiento público</span>
                                            )}
                                            {!datosZonaSeleccionada.privado && (
                                                <span className="disponibilidad-pill pill-gris">— Sin definir</span>
                                            )}
                                        </div>
                                    </div>
                                    {nombreCapaSeleccionada === "unidad-ejecutora1" && (
                                        <div className="sc-infoItem">
                                            <div className="sc-infoLabel">Vendido</div>
                                            <div className="sc-infoValue">
                                                {esVendido(datosZonaSeleccionada.vendido)
                                                    ? <span className="disponibilidad-pill pill-rojo">📌 Vendido</span>
                                                    : <span className="disponibilidad-pill pill-gris">— No vendido</span>
                                                }
                                            </div>
                                        </div>
                                    )}
                                    {esAreaEspecial && (
                                        <>
                                            {/* Fila 1: Nombre + CUIL/CUIT (en sc-grid2 = 2 cols) */}


                                            {/* Fila 2: 3 columnas dentro de una fila que ocupa 2 columnas del grid principal */}
                                            <div className="sc-span2" style={{ width: "100%" }}>
                                                <div
                                                    style={{
                                                        display: "grid",
                                                        gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
                                                        gap: 12,
                                                    }}
                                                >
                                                    <div className="sc-infoItem" style={{ margin: 0 }}>
                                                        <div className="sc-infoLabel">Superficie</div>
                                                        <div className="sc-infoValue">{datosZonaSeleccionada.superficie || "-"}</div>
                                                    </div>

                                                    <div className="sc-infoItem" style={{ margin: 0 }}>
                                                        <div className="sc-infoLabel">Mensura</div>
                                                        <div className="sc-infoValue">{datosZonaSeleccionada.mensura || "-"}</div>
                                                    </div>

                                                    <div className="sc-infoItem" style={{ margin: 0 }}>
                                                        <div className="sc-infoLabel">Adrema</div>
                                                        <div className="sc-infoValue">{datosZonaSeleccionada.adrema || "-"}</div>
                                                    </div>
                                                </div>
                                            </div>
                                        </>
                                    )}
                                </div>
                            ) : (
                                <div className="sc-emptyState">
                                    <div className="sc-emptyTitle">Sin información cargada</div>
                                    <div className="sc-emptyText">Todavía no hay datos guardados para esta zona.</div>
                                </div>
                            )}
                        </div>

                        <div className="sc-modalFooter">
                            <button className="sc-btn sc-btnGhost" onClick={() => setModalDetalleAbierto(false)}>
                                Cerrar
                            </button>

                            <button
                                className="sc-btn sc-btnPrimary"
                                onClick={() => {
                                    setModalDetalleAbierto(false);
                                    setModalAbierto(true);
                                }}
                            >
                                Agregar / Editar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {modalAbierto && (
                <div className="sc-modalOverlay" onClick={() => setModalAbierto(false)}>
                    <div className="sc-modalCard" onClick={(e) => e.stopPropagation()}>
                        <div className="sc-modalHeader">
                            <div>
                                <div className="sc-modalTitle">Agregar / Editar información</div>
                                <div className="sc-modalSubtitle">
                                    <span className="sc-badge">ID {idSeleccionado}</span>
                                    <span className="sc-dot">•</span>
                                    <span className="sc-muted">{nombreCapaSeleccionada || "Capa"}</span>
                                </div>
                            </div>

                            <button className="sc-iconBtn" onClick={() => setModalAbierto(false)} aria-label="Cerrar" title="Cerrar">
                                ✕
                            </button>
                        </div>

                        <div className="sc-modalBody">
                            <div className="sc-formGrid">
                                <div className="sc-field">
                                    <label className="sc-label">Dato</label>
                                    <input
                                        className="sc-input"
                                        type="text"
                                        value={texto}
                                        onChange={(e) => setTexto(e.target.value)}
                                        placeholder="Ej: Hípico"
                                    />
                                </div>

                                <div className="sc-field">
                                    <label className="sc-label">Subclasificación</label>
                                    <select className="sc-select" value={subclasificacion} onChange={(e) => setSubclasificacion(e.target.value)}>
                                        <option value="">Selecciona una opción</option>
                                        {opcionesSubclasificacion.map((opcion, index) => (
                                            <option key={index} value={opcion}>
                                                {opcion}
                                            </option>
                                        ))}
                                    </select>
                                </div>
                                <div className="sc-field">
                                    <label className="sc-label">Disponible/No disponible</label>
                                    <select
                                        className="sc-select"
                                        value={privado}
                                        onChange={(e) => setPrivado(e.target.value)}
                                    >
                                        <option value="">Selecciona una opción</option>

                                        <option value="publico">
                                            Disponible
                                        </option>

                                        <option value="privado">
                                            No disponible
                                        </option>

                                        <option value="reserva municipal">
                                            Reserva municipal
                                        </option>

                                        <option value="equipamiento publico">
                                            Equipamiento público
                                        </option>

                                    </select>
                                </div>
                                <div className="sc-field">
                                    <label className="sc-label">Judicializado</label>
                                    <select className="sc-select" value={judicializado} onChange={(e) => setJudicializado(e.target.value)}>
                                        <option value="">Selecciona una opción</option>

                                        <option value={"No"}>
                                            No
                                        </option>
                                        <option value={"Si"}>
                                            Si
                                        </option>
                                    </select>
                                </div>
                                <div className="sc-field sc-span2">
                                    <label className="sc-label">Descripción</label>
                                    <input
                                        className="sc-input"
                                        type="text"
                                        value={descripcion}
                                        onChange={(e) => setDescripcion(e.target.value)}
                                        placeholder="Breve descripción…"
                                    />
                                </div>
                            </div>
                            {/* ✅ REORDENADO SOLO FRONTEND (layout) */}

                            {/* Fila 2: Superficie + Mensura + Adrema (3 columnas) */}
                            <div
                                className="sc-formGrid"
                                style={{ gridTemplateColumns: "repeat(3, 1fr)" }}
                            >
                                <div className="sc-field">
                                    <label className="sc-label">Superficie</label>
                                    <input
                                        className="sc-input"
                                        value={superficie}
                                        onChange={(e) => setSuperficie(e.target.value)}
                                    />
                                </div>

                                <div className="sc-field">
                                    <label className="sc-label">Mensura</label>
                                    <input
                                        className="sc-input"
                                        value={mensura}
                                        onChange={(e) => setMensura(e.target.value)}
                                    />
                                </div>

                                <div className="sc-field">
                                    <label className="sc-label">Adrema</label>
                                    <input
                                        className="sc-input"
                                        value={adrema}
                                        onChange={(e) => setAdrema(e.target.value)}
                                    />
                                </div>
                            </div>
                            {nombreCapaSeleccionada === "unidad-ejecutora1" && (
                                <div className="sc-field sc-span2" style={{ marginTop: 8 }}>
                                    <label style={{ display: "flex", alignItems: "center", gap: 8, cursor: "pointer", fontWeight: 600, fontSize: 13 }}>
                                        <input
                                            type="checkbox"
                                            checked={vendido}
                                            onChange={(e) => setVendido(e.target.checked)}
                                            style={{ width: 16, height: 16, accentColor: "#e05c5c", cursor: "pointer" }}
                                        />
                                        <span>📌 Vendido</span>
                                        <span style={{ fontWeight: 400, color: "#888", fontSize: 12 }}>(marca el lote con un pin en el mapa)</span>
                                    </label>
                                </div>
                            )}

                            <div className="sc-hint">
                                Se guardará asociado a <b>{nombreCapaSeleccionada}</b> con ID <b>{idSeleccionado}</b>.
                            </div>
                        </div>

                        <div className="sc-modalFooter">
                            <button
                                className="sc-btn sc-btnGhost"
                                onClick={() => {
                                    setModalAbierto(false);
                                    setModalDetalleAbierto(true);
                                }}
                            >
                                Volver
                            </button>

                            <button
                                className="sc-btn sc-btnPrimary"
                                onClick={async () => {
                                    try {
                                        console.log("Guardando:", {
                                            id_mapa: idSeleccionado,
                                            dato1: texto,
                                            descripcion,
                                            subclasificacion,
                                            capa: nombreCapaSeleccionada,
                                        });
                                        await serviciolotes.guardarpoligono({
                                            id_mapa: String(idSeleccionado),
                                            dato1: texto,
                                            descripcion,
                                            subclasificacion,
                                            capa: nombreCapaSeleccionada,
                                            privado,
                                            adrema,
                                            superficie,
                                            judicializado,
                                            mensura,
                                            vendido,
                                        });

                                        const poligonoActualizado = {
                                            id_mapa: String(idSeleccionado),
                                            dato1: texto,
                                            descripcion,
                                            subclasificacion,
                                            capa: nombreCapaSeleccionada,
                                            privado,
                                            adrema,
                                            superficie,
                                            judicializado,
                                            mensura,
                                            vendido,
                                        };
                                        setPoligonosGuardados((prev) => {
                                            const idx = prev.findIndex(
                                                (p) => String(p.id_mapa) === String(idSeleccionado) && p.capa === nombreCapaSeleccionada
                                            );
                                            if (idx >= 0) {
                                                const copia = [...prev];
                                                copia[idx] = poligonoActualizado;
                                                return copia;
                                            }
                                            return [...prev, poligonoActualizado];
                                        });
                                        setGeoJsonKey((k) => k + 1);
                                        setDatosZonaSeleccionada(poligonoActualizado);

                                        setModalAbierto(false);
                                        setModalDetalleAbierto(true);
                                    } catch (err) {
                                        console.error("Error guardando polígono:", err);
                                        alert("No se pudo guardar. Revisá la consola (Network/Console) para ver el error.");
                                    }
                                }}

                            >
                                Guardar cambios
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

export default MapaConCapas;
