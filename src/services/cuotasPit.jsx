import axios from "axios"

const baseUrl = `${import.meta.env.VITE_API_URL}/cuotaspit/`;

// El token se lee en cada llamada para tomar siempre la sesión vigente.
const leerToken = () => {
    try {
        return JSON.parse(window.localStorage.getItem('loggedNoteAppUser') || 'null')?.token || '';
    } catch {
        return '';
    }
};

const config = () => ({ headers: { Authorization: `Bearer ${leerToken()}` } });

// Cuadro de cuotas del PIT de un año: clientes, cuotas mes a mes e índices.
const traer = async (anio) => {
    const { data } = await axios.get(baseUrl + anio, config());
    if (data === 'error login') {
        window.localStorage.removeItem('loggedNoteAppUser');
        window.location.reload();
    }
    return data;
};

export default { traer };
