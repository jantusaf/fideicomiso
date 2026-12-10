import { useNavigate, useLocation } from "react-router-dom";
import { useState, useEffect, useMemo } from "react";
import { ThemeProvider, createTheme } from "@mui/material/styles";
import logo from '../../Assets/marcas.png';
import ModoOscuroContext, { PALETA_CLARA, PALETA_OSCURA } from "../../context/ModoOscuroContext";

import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import SummarizeIcon from '@mui/icons-material/Summarize';
import AccountBalanceIcon from '@mui/icons-material/AccountBalance';
import BarChartIcon from '@mui/icons-material/BarChart';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloseIcon from '@mui/icons-material/Close';
import LogoutIcon from '@mui/icons-material/Logout';
import MenuIcon from '@mui/icons-material/Menu';
import DarkModeIcon from '@mui/icons-material/DarkMode';
import LightModeIcon from '@mui/icons-material/LightMode';

import '../movimientos2/menuizq7.css';
import './nivel6Formal.css';

const MODO_OSCURO_STORAGE_KEY = "nivel6_modo_oscuro";

const SIDEBAR_WIDTH = 224; // Ancho fijo del menú (ya no es redimensionable)

const menuItems = [
  {
    text: 'Movimientos',
    icon: <CloudUploadIcon fontSize="small" />,
    path: '/nivel6/carga',
    accent: '#148d8d',
    accentSoft: 'rgba(20, 141, 141, 0.22)',
  },
  {
    text: 'Flujo de Fondos',
    icon: <CompareArrowsIcon fontSize="small" />,
    accent: '#9b8bd4',
    accentSoft: 'rgba(155, 139, 212, 0.22)',
    children: [
      { text: 'Real', path: '/nivel6/comparativo', accent: '#9b8bd4', accentSoft: 'rgba(155, 139, 212, 0.22)' },
      { text: 'Proyectado', path: '/nivel6/flujoproyectado', accent: '#c98a3e', accentSoft: 'rgba(201, 138, 62, 0.22)' },
      { text: 'Diferencia', path: '/nivel6/flujodiferencia', accent: '#5c8dd6', accentSoft: 'rgba(92, 141, 214, 0.22)' },
    ],
  },
  {
    text: 'PIT',
    icon: <AccountBalanceIcon fontSize="small" />,
    accent: '#148d8d',
    accentSoft: 'rgba(20, 141, 141, 0.22)',
    children: [
      { text: 'Flujo de fondos', path: '/nivel6/flujopit', accent: '#148d8d', accentSoft: 'rgba(20, 141, 141, 0.22)' },
      { text: 'Devengado mensual', path: '/nivel6/devengadopit', accent: '#148d8d', accentSoft: 'rgba(20, 141, 141, 0.22)' },
      { text: 'Cuotas PIT', path: '/nivel6/cuotaspit', accent: '#148d8d', accentSoft: 'rgba(20, 141, 141, 0.22)' },
      { text: 'Deudores', path: '/nivel6/flujodeudores', accent: '#d9534f', accentSoft: 'rgba(217, 83, 79, 0.22)' },
    ],
  },
  {
    text: 'General/Mensual',
    icon: <SummarizeIcon fontSize="small" />,
    path: '/nivel6/resumen1',
    accent: '#4fc3f7',
    accentSoft: 'rgba(79, 195, 247, 0.18)',
  },
  {
    text: 'Analisis General',
    icon: <BarChartIcon fontSize="small" />,
    path: '/nivel6/resumen3',
    accent: '#2aaad1',
    accentSoft: 'rgba(42, 170, 209, 0.22)',
  },
 

];

export default function MenuIzq2({ children }) {
  const navigate = useNavigate();
  const location = useLocation();

  const [user, setUser] = useState();
  const drawerWidth = SIDEBAR_WIDTH;
  const [menuVisible, setMenuVisible] = useState(true);
  // Grupos desplegables: se abren al apoyar el mouse (vista previa) o con click (queda fijo);
  // un nuevo click lo cierra aunque el mouse siga encima, hasta que el mouse salga del grupo.
  const [grupoFijo, setGrupoFijo] = useState({});
  const [grupoHover, setGrupoHover] = useState(null);
  const [grupoCerrado, setGrupoCerrado] = useState(null);

  // Modo oscuro/claro de la sección nivel6. Por defecto arranca en claro;
  // se recuerda en localStorage para que no se resetee al navegar entre páginas
  // (cada página monta su propio MenuIzq2, así que el estado no persiste solo).
  const [oscuro, setOscuro] = useState(
    () => window.localStorage.getItem(MODO_OSCURO_STORAGE_KEY) === "true"
  );

  useEffect(() => {
    window.localStorage.setItem(MODO_OSCURO_STORAGE_KEY, String(oscuro));
  }, [oscuro]);

  const toggleOscuro = () => setOscuro((prev) => !prev);

  const colores = oscuro ? PALETA_OSCURA : PALETA_CLARA;

  // Tema MUI (respeta el tono azul marino del sidebar) para todos los componentes
  // MUI que se rendericen dentro de la sección nivel6 (Select, Dialog, Modal, Chip,
  // Button, etc.), ya que por defecto usan el theme claro de MUI.
  const theme = useMemo(
    () =>
      createTheme({
        palette: {
          mode: oscuro ? "dark" : "light",
          background: {
            default: colores.BG_PAGE,
            paper: colores.BG_CARD,
          },
          primary: {
            main: colores.COLOR_TEAL,
          },
          text: oscuro
            ? { primary: "#eaf3f7", secondary: "rgba(234,243,247,0.62)" }
            : { primary: colores.COLOR_NAVY, secondary: colores.TEXT_MUTED },
        },
      }),
    [oscuro, colores]
  );

  useEffect(() => {
    const loggedUserJSON = window.localStorage.getItem('loggedNoteAppUser')
    const useer = JSON.parse(loggedUserJSON)
    setUser(useer)
  }, [])

  useEffect(() => {
    menuItems.forEach((item) => {
      if (item.children && item.children.some((c) => c.path === location.pathname)) {
        setGrupoFijo((prev) => ({ ...prev, [item.text]: true }));
      }
    });
  }, [location.pathname]);

  const handleClick = (path) => {
    navigate(path);
  };

  const hanleLogout = () => {
    window.localStorage.removeItem('loggedNoteAppUser')
    window.location.href = '/login';
  }

  const toggleMenu = () => {
    setMenuVisible(!menuVisible);
  };

  const iniciales = (user?.nombre || "U")
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("")
    .toUpperCase();

  return (
    <div className={`mi-shell${oscuro ? " mi-shell--dark" : ""}`}>
      {menuVisible && (
        <aside
          className="mi-sidebar mi-sidebar--n6"
          style={{ width: drawerWidth }}
        >
          <div className="mi-sidebar-brand">
            <img src={logo} alt="Santa Catalina Fideicomiso" className="mi-brand-logo" />
            <button className="mi-sidebar-close" onClick={toggleMenu} title="Ocultar menú">
              <CloseIcon fontSize="small" />
            </button>
          </div>

          <div className="mi-sidebar-divider" />

          {user && (
            <nav className="mi-sidebar-nav">
              {menuItems.map((item) => {
                if (item.children) {
                  const hijoActivo = item.children.some((c) => location.pathname === c.path);
                  const abierto = !!grupoFijo[item.text] || (grupoHover === item.text && grupoCerrado !== item.text);
                  return (
                    <div
                      key={item.text}
                      className="mi-nav-group"
                      onMouseEnter={() => setGrupoHover(item.text)}
                      onMouseLeave={() => {
                        setGrupoHover(null);
                        setGrupoCerrado(null);
                      }}
                    >
                      <div
                        className={`mi-nav-item${hijoActivo ? " active" : ""}`}
                        style={{ "--accent": item.accent, "--accent-soft": item.accentSoft }}
                        onClick={() => {
                          if (abierto) {
                            setGrupoFijo((prev) => ({ ...prev, [item.text]: false }));
                            setGrupoCerrado(item.text);
                          } else {
                            setGrupoFijo((prev) => ({ ...prev, [item.text]: true }));
                            setGrupoCerrado(null);
                          }
                        }}
                      >
                        <span className="mi-nav-icon">{item.icon}</span>
                        <span className="mi-nav-title">{item.text}</span>
                        <ExpandMoreIcon className={`mi-nav-arrow mi-nav-arrow--group${abierto ? " open" : ""}`} />
                      </div>
                      <div className={`mi-nav-sub${abierto ? " open" : ""}`}>
                        {item.children.map((hijo) => (
                          <div
                            key={hijo.path}
                            className={`mi-nav-subitem${location.pathname === hijo.path ? " active" : ""}`}
                            style={{ "--accent": hijo.accent, "--accent-soft": hijo.accentSoft }}
                            onClick={() => handleClick(hijo.path)}
                          >
                            <span className="mi-nav-dot" />
                            {hijo.text}
                          </div>
                        ))}
                      </div>
                    </div>
                  );
                }
                const active = location.pathname === item.path;
                return (
                  <div
                    key={item.text}
                    className={`mi-nav-item${active ? " active" : ""}`}
                    style={{ "--accent": item.accent, "--accent-soft": item.accentSoft }}
                    onClick={() => handleClick(item.path)}
                  >
                    <span className="mi-nav-icon">{item.icon}</span>
                    <span className="mi-nav-title">{item.text}</span>
                    <ChevronRightIcon className="mi-nav-arrow" />
                  </div>
                );
              })}
            </nav>
          )}

          <div className="mi-sidebar-footer">
            <div className="mi-user-row">
              <div className="mi-user-avatar">{iniciales}</div>
              <div className="mi-user-info">
                <p className="mi-user-name">{user?.nombre || "Usuario"}</p>
                <p className="mi-user-role">Nivel {user?.nivel ?? "-"}</p>
              </div>
            </div>
            <button className="mi-modo-toggle-btn" onClick={toggleOscuro}>
              {oscuro ? <LightModeIcon sx={{ fontSize: 16 }} /> : <DarkModeIcon sx={{ fontSize: 16 }} />}
              {oscuro ? "Modo claro" : "Modo oscuro"}
            </button>

            <button className="mi-logout-btn" onClick={hanleLogout}>
              <LogoutIcon sx={{ fontSize: 16 }} />
              Cerrar sesión
            </button>
          </div>
        </aside>
      )}

      <main className="mi-main" style={{ marginLeft: menuVisible ? drawerWidth : 0 }}>
        {!menuVisible && (
          <button className="mi-show-menu-btn" onClick={toggleMenu}>
            <MenuIcon sx={{ fontSize: 18 }} />
            Mostrar menú
          </button>
        )}

        <ThemeProvider theme={theme}>
          <ModoOscuroContext.Provider value={{ oscuro, toggleOscuro, colores }}>
            {children}
          </ModoOscuroContext.Provider>
        </ThemeProvider>
      </main>
    </div>
  );
}
