// Registro de secciones: define la barra lateral (grupos y orden), los iconos y el componente de cada ruta.
// ambito: 'nacional' = solo se muestra a administración y coordinación (la base de datos lo hace cumplir igualmente).
import { Sun, CalendarDays, Users, UserSearch, ClipboardCheck, HeartPulse, Trophy, BarChart3, ShieldHalf, Video, FileBarChart, NotebookPen, Presentation, Compass, Flag, FolderOpen, Network } from 'lucide-react'
import BaseNacional from './BaseNacional.jsx'
import Selecciones from './Selecciones.jsx'
import Concentraciones from './Concentraciones.jsx'
import Campeonatos from './Campeonatos.jsx'
import Metodologia from './Metodologia.jsx'
import Documentos from './Documentos.jsx'
import { Resumen, Hoy, CalendarioGeneral, Perfil } from './Paneles.jsx'
import { ENLACES } from './enlaces.js'
import Pizarras from './Pizarras.jsx'
import Creador from './Creador.jsx'
import { ResumenQuintetos, Clips } from './Staff.jsx'
import { Ventanas, DesdeUltimaVez, Agenda, Puestos, Acuerdos, Semana, Torneo, RedSeguimiento } from './Continuidad.jsx'
import { Cumplimiento, Conflictos, Promociones, Registro, Implantacion, Recomendadas, Expectativas, Formacion } from './Direccion.jsx'
import { Tareas, Sesiones } from './Entrenamiento.jsx'
import { Partidos, Rivales, PlanPartido, Informes } from './Competicion.jsx'
import { Abp } from './Juego.jsx'
import ModeloConstructor from './ModeloConstructor.jsx'
import { ImportarCalendario } from './Herramientas.jsx'
import DashScouting from './DashScouting.jsx'
import { Traspaso, Uso, EstadoTraspasos } from './Traspaso.jsx'
import Fuentes from './Fuentes.jsx'
import { Organizacion, Posibilidades } from './Posibilidades.jsx'
import { Salud } from './Salud.jsx'
import { Microciclos } from './Microciclos.jsx'
import { PanelRol } from './PanelRol.jsx'
import { Entreno } from './Entreno.jsx'

import { AltaJugadores, ImportarToma, Traslado, Decisiones, Ciegas } from './Mas.jsx'

import { NotasAudio } from './NotasAudio.jsx'

const tab = (t, titulo, subtitulo) => (p) => <Selecciones {...p} tab={t} titulo={titulo} subtitulo={subtitulo} />

export const RUTAS = {
  resumen: { titulo: 'Resumen federativo', icono: '▦', comp: Resumen, ambito: 'nacional' },
  calgen: { titulo: 'Calendario general', icono: '◷', comp: CalendarioGeneral },
  dash: { titulo: 'Dashboard de scouting', icono: '◔', comp: DashScouting },
  base: { titulo: 'Base nacional', icono: '☺', comp: BaseNacional },
  bib: { titulo: 'Biblioteca de tareas', icono: '▤', comp: Tareas },
  hoy: { titulo: 'Hoy', icono: '★', comp: Hoy },
  cal: { titulo: 'Calendario', icono: '◷', comp: tab('cal', 'Calendario de la selección', 'Entrenamientos, concentraciones, partidos y reuniones de la selección activa.') },
  jug: { titulo: 'Plantilla y jugadores', icono: '☺', comp: tab('jug', 'Plantilla y jugadores', 'Jugadores de la selección activa y su dorsal. El expediente completo está en la Base nacional.') },
  conv: { titulo: 'Convocatorias', icono: '✉', comp: tab('conv', 'Convocatorias', 'Preselecciones, listas ampliadas y definitivas de la selección activa.') },
  ses: { titulo: 'Sesiones', icono: '✎', comp: Sesiones },
  conc: { titulo: 'Concentraciones', icono: '⌂', comp: Concentraciones },
  equipo: { titulo: 'Cuerpo técnico', icono: '⚑', comp: tab('equipo', 'Cuerpo técnico', 'Profesionales de la selección activa y sus permisos.') },
  camp: { titulo: 'Campeonatos', icono: '♛', comp: Campeonatos },
  part: { titulo: 'Partidos y estadísticas', icono: '⚽', comp: Partidos },
  semana: { titulo: 'Resumen semanal', icono: '◔', comp: Semana },
  ventanas: { titulo: 'Contenidos por ventana', icono: '▦', comp: Ventanas },
  desde: { titulo: 'Desde la última vez', icono: '↺', comp: DesdeUltimaVez },
  agenda: { titulo: 'Agenda de observación', icono: '◉', comp: Agenda },
  puestos: { titulo: 'Cobertura por puestos', icono: '▥', comp: Puestos },
  acuerdos: { titulo: 'Acuerdos del cuerpo técnico', icono: '☑', comp: Acuerdos },
  torneo: { titulo: 'Preparar el torneo', icono: '⚑', comp: Torneo },
  red: { titulo: 'Revisión de la red', icono: '⌬', comp: RedSeguimiento },
  quint: { titulo: 'Quintetos', icono: '⑤', comp: ResumenQuintetos },
  clips: { titulo: 'Clips de vídeo', icono: '▶', comp: Clips },
  riv: { titulo: 'Rivales y scouting', icono: '⌖', comp: Rivales },
  plan: { titulo: 'Plan de partido', icono: '⚑', comp: PlanPartido },
  inf: { titulo: 'Informes', icono: '▣', comp: Informes },
  meto: { titulo: 'Metodología', icono: '◈', comp: Metodologia },
  mdj: { titulo: 'Modelo de juego', icono: '◆', comp: ModeloConstructor },
  abp: { titulo: 'Balón parado (ABP)', icono: '✦', comp: Abp },
  entreno: { titulo: 'Entrenamiento de hoy', icono: '▶', comp: Entreno },
  panel: { titulo: 'Mi panel', icono: '◧', comp: PanelRol },
  micro: { titulo: 'Microciclos y carga', icono: '▦', comp: Microciclos },
  salud: { titulo: 'Salud y lesiones', icono: '✚', comp: Salud },
  posib: { titulo: 'Centro de posibilidades', icono: '✦', comp: Posibilidades },
  organiza: { titulo: 'Organización', icono: '⚙', comp: Organizacion, ambito: 'nacional' },
  fuentes: { titulo: 'Fuentes oficiales', icono: '⌖', comp: Fuentes },
  docs: { titulo: 'Centro de documentos', icono: '▤', comp: Documentos },
  importar: { titulo: 'Importar calendario', icono: '⇪', comp: ImportarCalendario },
  pizarras: { titulo: 'Pizarras (2D, porteros, 3D)', icono: '◫', comp: Pizarras },
  creador: { titulo: 'Creador de tareas y sesiones', icono: '✧', comp: Creador },
  toma: { titulo: 'Toma de Datos', icono: '✎', externa: ENLACES.toma },
  video: { titulo: 'Análisis de Vídeo', icono: '▶', externa: ENLACES.video },
  cumpl: { titulo: 'Cumplimiento por selección', icono: '✔', comp: Cumplimiento, ambito: 'nacional' },
  confl: { titulo: 'Conflictos del calendario', icono: '⚠', comp: Conflictos, ambito: 'nacional' },
  promo: { titulo: 'Promociones entre categorías', icono: '⇧', comp: Promociones, ambito: 'nacional' },
  regis: { titulo: 'Registro de accesos', icono: '☰', comp: Registro, ambito: 'nacional' },
  impl: { titulo: 'Implantación del modelo', icono: '◎', comp: Implantacion, ambito: 'nacional' },
  recom: { titulo: 'Tareas recomendadas', icono: '★', comp: Recomendadas },
  expet: { titulo: 'Expectativas por etapa', icono: '▲', comp: Expectativas },
  forma: { titulo: 'Formación del cuerpo técnico', icono: '✎', comp: Formacion },
  traspaso: { titulo: 'Traspaso de cargo', icono: '⇄', comp: Traspaso },
  entregas: { titulo: 'Entrega de traspasos', icono: '⇄', comp: EstadoTraspasos, ambito: 'nacional' },
  uso: { titulo: 'Uso de RedSala', icono: '▤', comp: Uso, ambito: 'nacional' },
  altas: { titulo: 'Alta de jugadores (Excel/CSV)', icono: '⇪', comp: AltaJugadores },
  tomaimp: { titulo: 'Importar de Toma de Datos', icono: '⇪', comp: ImportarToma },
  traslado: { titulo: 'Del entreno al partido', icono: '⇄', comp: Traslado },
  decisiones: { titulo: 'Revisar mis decisiones', icono: '☑', comp: Decisiones },
  ciegas: { titulo: 'Observación a ciegas', icono: '◉', comp: Ciegas },
  voz: { titulo: 'Notas de voz', icono: '●', comp: NotasAudio },
  perfil: { titulo: 'Perfil y permisos', icono: '⚿', comp: Perfil },
}

// Menú corto: grupo → entradas [etiqueta, icono, secciones]. La primera sección de cada entrada es la propia entrada;
// las demás salen como pestañas. Cada ruta está en una sola entrada (perfil va al pie del lateral).
export const PIE = 'perfil'
export const NAV = [
  ['Operaciones', [
    ['Hoy', Sun, ['hoy', 'entreno', 'panel', 'semana', 'desde', 'voz', 'posib']],
    ['Calendario', CalendarDays, ['cal', 'calgen', 'importar']],
  ]],
  ['Equipo', [
    ['Plantilla', Users, ['jug', 'base', 'altas', 'puestos']],
    ['Seguimiento', UserSearch, ['agenda', 'red', 'ciegas', 'dash', 'decisiones']],
    ['Convocatorias', ClipboardCheck, ['conv', 'conc']],
    ['Carga y salud', HeartPulse, ['micro', 'salud']],
  ]],
  ['Competición', [
    ['Campeonatos', Trophy, ['camp', 'torneo']],
    ['Partidos', BarChart3, ['part', 'quint', 'traslado', 'tomaimp', 'toma']],
    ['Rivales', ShieldHalf, ['riv', 'plan']],
    ['Vídeo', Video, ['clips', 'video']],
    ['Informes', FileBarChart, ['inf']],
  ]],
  ['Metodología', [
    ['Sesiones', NotebookPen, ['ses', 'creador', 'bib', 'recom']],
    ['Pizarras', Presentation, ['pizarras', 'abp']],
    ['Modelo', Compass, ['meto', 'mdj', 'ventanas', 'expet']],
  ]],
  ['Gestión', [
    ['Cuerpo técnico', Flag, ['equipo', 'acuerdos', 'forma', 'traspaso']],
    ['Documentos', FolderOpen, ['docs', 'fuentes']],
    ['Coordinación', Network, ['resumen', 'cumpl', 'confl', 'promo', 'impl', 'regis', 'entregas', 'uso', 'organiza']],
  ]],
]
