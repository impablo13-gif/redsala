# Inventario de `db.js` para el port a Supabase · 11-12-2026

Generado leyendo `app/src/db.js` (solo lectura). **264 funciones con SQL** de 291 exportadas (las otras 27 son constantes y utilidades; `abrirBD` y `como` son infraestructura y se sustituyen). Los bloques son por dominio; la clase indica el esfuerzo.

**Límites del método:** la clasificación sale de patrones de texto (tablas tras `from/join/into/update`, llamadas `select f(...)`). Una «tabla» puede ser en realidad una vista o una función SQL. Es una estimación para planificar, no una verificación: cada función se comprueba al portarla.

## Clases de esfuerzo
- **A · RPC directo:** el cliente llama a una función SQL que ya existe (`supabase.rpc`). Casi gratis; hay que comprobar que la función respeta RLS (`security invoker`) y que el sweep 99 le deja el permiso.
- **B · Escritura simple:** un insert/update/delete sobre 1–2 tablas. PostgREST lo cubre; RLS ya protege.
- **C · Lectura simple:** un select sobre una tabla o vista.
- **D · Media:** mezcla; revisar.
- **E · Compleja:** cruza 3+ tablas o es larga. Mejor una **vista o función SQL nueva** (se prueba con las pruebas de `db-tests`) que ensamblar en el navegador.

## Resumen
| Bloque | A | B | C | D | E | Total |
|---|---|---|---|---|---|---|
| 02 · Base de jugadores, scouting y seguimiento | 0 | 6 | 5 | 1 | 3 | 15 |
| 03 · Selecciones, convocatorias y agenda | 3 | 14 | 3 | 4 | 10 | 34 |
| 04 · Concentraciones | 1 | 7 | 3 | 0 | 3 | 14 |
| 05 · Competición: campeonatos, partidos, rivales, estadísticas, porteros y vídeo | 2 | 28 | 7 | 2 | 6 | 45 |
| 06 · Metodología: modelo de juego, MDJ, ABP, tareas y sesiones | 6 | 23 | 0 | 3 | 6 | 38 |
| 07 · Documentos, informes y conocimiento | 8 | 15 | 4 | 5 | 2 | 34 |
| 08 · Dirección, traspaso, uso y fuentes | 10 | 13 | 8 | 4 | 5 | 40 |
| 09 · Capa de IA y personalización | 9 | 4 | 7 | 0 | 0 | 20 |
| 10 · Salud, microciclos y RPE | 8 | 3 | 11 | 0 | 0 | 22 |
| **Total** | **47** | **113** | **48** | **19** | **35** | **262** |

## 02 · Base de jugadores, scouting y seguimiento
- **B** (6): `guardarScouting`, `anadirObservacion`, `registrarEstado`, `alternarSigo`, `guardarFiltro`, `borrarFiltro`
- **C** (5): `listarFiltros`, `jugadoresNombres`, `observacionesDeJugador`, `hechosGuardados`, `parametrosProcesos`
- **D** (1): `comparativaSeleccion`
- **E** (3): `cargarBase`, `detalle`, `actividadScouting`

## 03 · Selecciones, convocatorias y agenda
- **A** (3): `publicarConvocatoria`, `cerrarConvocatoria`, `derivarConvocatoria`
- **B** (14): `crearEvento`, `crearConvocatoria`, `anadirConvocado`, `estadoConvocado`, `quitarConvocado`, `notaConvocado`, `crearAgenda`, `resolverAgenda`, `crearAcuerdo`, `estadoAcuerdo`, `guardarMotivo`, `crearNotaPrivada`, `cambiarNotaPrivada`, `borrarNotaPrivada`
- **C** (3): `historialConvocatorias`, `porEncima`, `notasPrivadas`
- **D** (4): `miembrosSeleccion`, `listarAcuerdos`, `motivosConvocatoria`, `puntosCiegos`
- **E** (10): `panelSeleccion`, `detalleConvocatoria`, `resumenNacional`, `panelHoy`, `calendarioGeneral`, `hojaDecision`, `seguimientoDesde`, `listarAgenda`, `resumenSemana`, `calidadRed`

## 04 · Concentraciones
- **A** (1): `estadoConcentracion`
- **B** (7): `crearConcentracion`, `actualizarConcentracion`, `crearActividad`, `registrarActividad`, `borrarActividad`, `crearIncidencia`, `resolverIncidencia`
- **C** (3): `minutosConcentracion`, `repartoVentanas`, `ultimaVentanaFinalizada`
- **E** (3): `listarConcentraciones`, `detalleConcentracion`, `arranqueConcentracion`

## 05 · Competición: campeonatos, partidos, rivales, estadísticas, porteros y vídeo
- **A** (2): `estadoCampeonato`, `cerrarFeedback`
- **B** (28): `crearCampeonato`, `actualizarCampeonato`, `crearFase`, `borrarFase`, `guardarClasificacion`, `borrarClasificacion`, `crearPartidoCampeonato`, `resultadoPartido`, `crearIncidenciaCamp`, `resolverIncidenciaCamp`, `vincularConvocatoriaCamp`, `desvincularConvocatoriaCamp`, `fijarLimiteCampeonato`, `crearPartido`, `estadisticasPartido`, `guardarEstadisticasJugador`, `asignarDorsal`, `crearRival`, `crearFichaRival`, `crearQuinteto`, `borrarQuinteto`, `guardarEquipoPortero`, `crearTrabajoPortero`, `borrarTrabajoPortero`, `crearClip`, `borrarClip`, `crearFeedback`, `borrarFeedback`
- **C** (7): `dorsalesSeleccion`, `fichasRival`, `leerQuintetos`, `resumenQuintetos`, `leerEquipoPortero`, `contenidosPortero`, `leerTrabajoPortero`
- **D** (2): `estadisticasJugador`, `listarFeedback`
- **E** (6): `listarCampeonatos`, `detalleCampeonato`, `listarPartidos`, `listarRivales`, `listarClips`, `torneoDatos`

## 06 · Metodología: modelo de juego, MDJ, ABP, tareas y sesiones
- **A** (6): `cerrarPlan`, `decidirAbp`, `validarMdj`, `publicarModelo`, `nuevaVersionModelo`, `derivarModelo`
- **B** (23): `enlazarSesionActividad`, `crearTarea`, `actualizarTarea`, `borrarTarea`, `crearSesion`, `anadirTareaSesion`, `quitarTareaSesion`, `registroSesion`, `guardarPlan`, `proponerAbp`, `decidirMdjSeleccion`, `proponerOpcionMdj`, `importarEventos`, `crearModelo`, `actualizarModelo`, `borrarModelo`, `crearElemento`, `actualizarElemento`, `borrarElemento`, `vincularTareaModelo`, `desvincularTareaModelo`, `guardarRegistroTarea`, `planificarElemento`
- **D** (3): `listarAbp`, `cargarMdj`, `listarModelos`
- **E** (6): `listarTareas`, `listarSesiones`, `detalleSesion`, `listarPlanes`, `detalleModelo`, `registroSesionDetalle`

## 07 · Documentos, informes y conocimiento
- **A** (8): `revisarDocumento`, `ficharDocumento`, `fragmentosSensibles`, `esSensible`, `descargarOriginal`, `cerrarInforme`, `decidirConcepto`, `cerrarInformeColectivo`
- **B** (15): `subirDocumento`, `crearInforme`, `actualizarInforme`, `borrarInforme`, `crearConcepto`, `actualizarConcepto`, `crearRelacion`, `borrarRelacion`, `vincularDocumento`, `desvincularDocumento`, `vincularDocumentoCamp`, `desvincularDocumentoCamp`, `conceptosSesion`, `crearInformeColectivo`, `guardarConceptosReales`
- **C** (4): `listarDocumentos`, `buscarDocumentos`, `conceptosLista`, `trabajoRealConceptos`
- **D** (5): `listarInformes`, `cargarConocimiento`, `decisionesConcepto`, `informesColectivos`, `leerInformeColectivo`
- **E** (2): `informesSeleccion`, `buscarGlobal`

## 08 · Dirección, traspaso, uso y fuentes
- **A** (10): `asignarEtapa`, `quitarEtapa`, `rolesDireccion`, `pasarJugador`, `proponerTareaRecomendada`, `decidirTareaRecomendada`, `decidirExpectativa`, `entregarTraspaso`, `registrarUso`, `hechosTraspaso`
- **B** (13): `crearExpectativa`, `actualizarExpectativa`, `borrarExpectativa`, `crearRecursoFormacion`, `borrarRecursoFormacion`, `marcarVisto`, `desmarcarVisto`, `guardarMinutosPrevistos`, `crearTraspaso`, `anadirNotaTraspaso`, `borrarNotaTraspaso`, `borrarTraspaso`, `registrarComprobacion`
- **C** (8): `cumplimientoSelecciones`, `implantacionModelo`, `avanceExpectativas`, `traspasoNotas`, `jugadoresParaTraspaso`, `resumenUso`, `estadoTraspasos`, `listarFuentes`
- **D** (4): `cargarEtapas`, `propuestasPromocion`, `registroAccesos`, `listarExpectativas`
- **E** (5): `permisosUsuario`, `conflictosCalendario`, `tareasRecomendadas`, `listarFormacion`, `traspasos`

## 09 · Capa de IA y personalización
- **A** (9): `guardarConfigOrganizacion`, `guardarConfigGemini`, `guardarConfigIA`, `cerrarOperacionIA`, `marcarAptoIA`, `crearCampo`, `cambiarCampo`, `iniciarClasificacionIA`, `guardarParametrosProcesos`
- **B** (4): `guardarPreferencias`, `sugerencias`, `restaurarSugerencia`, `guardarValorCampo`
- **C** (7): `configOrganizacion`, `preferencias`, `configIA`, `contextoIA`, `resumenIA`, `listarCampos`, `valoresCampos`

## 10 · Salud, microciclos y RPE
- **A** (8): `registrarAutorizacionSalud`, `revocarAutorizacionSalud`, `registrarLesion`, `seguimientoLesion`, `disponibilidadJugador`, `duplicarMicrociclo`, `registrarRpe`, `guardarUmbralesRpe`
- **B** (3): `crearMicrociclo`, `fijarDiaMicrociclo`, `crearSesionMicrociclo`
- **C** (11): `zonasAnatomicas`, `leerAutorizacionesSalud`, `leerLesiones`, `leerSeguimientoLesion`, `listarMicrociclos`, `diasMicrociclo`, `sesionesMicrociclo`, `resumenMicrociclo`, `rpeSesion`, `umbralesRpe`, `contextoIASalud`

## Orden de port propuesto
1. **Infraestructura:** cliente Supabase, sesión real (Auth) en lugar de `como(uid)`, y un adaptador `como()` que mantenga la firma para no tocar pantallas.
2. **Bloque 02** (base de jugadores): es el núcleo y ya está muy cubierto por funciones SQL.
3. **Bloque 03** (selecciones y convocatorias) y **04** (concentraciones).
4. **Bloques 05–07**, por pantalla.
5. **Bloques 08–09** y, al final, **10** (salud y RPE), que requiere cerrar antes la parte legal.
Cada bloque se da por terminado cuando sus pruebas de permisos pasan contra Supabase de pruebas y las pantallas siguen verdes con PGlite.
