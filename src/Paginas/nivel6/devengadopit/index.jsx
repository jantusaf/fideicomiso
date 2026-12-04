import BarraLAteral from '../../../components/nivel6/menuizq6'
import DevengadoPit from '../../../components/resumenes/devengadopit'
import CssBaseline from '@mui/material/CssBaseline';

// Devengado mensual del PIT (nivel 6). El acceso por nivel lo controla la ruta (RutaProtegida).
export default function DevengadoPitNiv6() {
  return (
    <div>
      <CssBaseline />
      <BarraLAteral>
        <DevengadoPit />
      </BarraLAteral>
    </div>
  );
}
