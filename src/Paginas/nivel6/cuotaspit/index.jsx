import BarraLAteral from '../../../components/nivel6/menuizq6'
import CuotasPit from '../../../components/resumenes/cuotaspit'
import CssBaseline from '@mui/material/CssBaseline';

// Cuotas PIT (nivel 6). El acceso por nivel lo controla la ruta (RutaProtegida).
export default function CuotasPitNiv6() {
  return (
    <div>
      <CssBaseline />
      <BarraLAteral>
        <CuotasPit />
      </BarraLAteral>
    </div>
  );
}
