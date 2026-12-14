# RedSala — Auditoría inicial y plan de mejora (05-11-2026)

Estado: **diagnóstico completado, sin tocar código para esta auditoría**. Todo lo que figura como evidencia se ha medido o leído hoy; lo que no se ha medido está marcado.

## 1. Qué existe (descubierto, no supuesto)

| Capa | Realidad |
|---|---|
| Frontend | React 19 + Vite 8, 3.2 k líneas en `app/src` (el mayor: `db.js` 675, `BaseNacional.jsx` 281, `Competicion.jsx` 257). Navegación por hash, barra lateral + cabecera. |
| Datos | PostgreSQL **real** (PGlite) dentro del navegador, IndexedDB `redsala-v7`; mismo esquema que `sql/` (29 migraciones, RLS, auditoría, funciones SECURITY DEFINER). Sin servidor ni login real. |
| Dependencias | pglite, jszip, pdfjs-dist, react, react-dom (+ vite, plugin-react). Todas gratuitas. `npm audit` (producción): **0 vulnerabilidades**. |
| Pruebas | 33 ficheros en `db-tests`, **187 pruebas, 187 pasan** (permisos, RLS, privacidad, auditoría, copias, normativa…). **No hay pruebas de interfaz**: la UI se ha probado a mano. |
| Secciones | 18 con pantalla propia + 4 enlaces externos (pizarras, creador, Toma de Datos, Atalaya). |
| Scouting ya implementado | Base nacional con búsqueda, filtros combinados guardables, 6 vistas (tabla, compacta, tarjetas, por posición/categoría/territorio), columnas elegibles, comparador, exportación CSV, expediente en 7 pestañas (resumen, deportiva, scouting, observaciones, informes, convocatorias, historial), seguimiento con estado/prioridad/interés/próxima observación. |

## 2. Fortalezas (a conservar)
1. Seguridad y permisos **en la base de datos**, no en la pantalla, con 187 pruebas que lo comprueban.
2. Decisiones de dominio ya cerradas y registradas: sin datos de salud, límite de edad con fuente, trazabilidad de lecturas, porteros incluidos.
3. Expediente de jugador ya organizado en pestañas, con separación entre ficha, scouting y observaciones.
4. Cero costes y cero vulnerabilidades conocidas en dependencias de producción.

## 3. Deficiencias detectadas (priorizadas)

| ID | P | Módulo | Problema | Evidencia | Criterio de aceptación |
|---|---|---|---|---|---|
| A-01 | P1 | Dashboards | **No hay ni un gráfico** en toda la app; el Resumen son contadores y tarjetas. No hay dashboard de scouting, ni distribución por posición/edad/competición, ni evolución en el tiempo. | Búsqueda de `svg/chart/canvas` en `Paneles.jsx` y `BaseNacional.jsx`: sin resultados | Dashboard con distribuciones y actividad reales; cada cifra enlaza a los registros que la forman; muestra n y periodo; distingue «sin datos» de 0 |
| A-02 | P1 | Jugador | Sin **evolución longitudinal** visual (valoraciones y observaciones en el tiempo) ni comparación temporal en el expediente | Pestañas existentes: ninguna de evolución | Línea de evolución por jugador con observador y contexto visibles; sin puntuación global ponderada |
| A-03 | P1 | Accesibilidad | El CSS **no define `:focus-visible` ni `prefers-reduced-motion`** | Lectura de `estilos.css` (101 líneas) | Foco visible en todos los controles; animaciones desactivadas con reduced-motion |
| A-04 | P1 | Accesibilidad | Contraste, teclado y lector de pantalla **sin auditar** | — (no medido) | Revisión WCAG 2.2 AA documentada con resultados |
| A-05 | P1 | Exportación | Solo hay CSV de jugadores. Sin Excel, sin ficha individual en PDF, sin exportar informes | Búsqueda de `Blob/csv/print` | Ficha y listado exportables (CSV UTF-8 con BOM, XLSX, impresión/PDF de ficha) |
| A-06 | P2 | Código | `App.antes_armazon.jsx` (316 líneas) es código muerto; `descargar()` está **duplicada en 4 sitios**; `mensaje()` de errores se repite por fichero | grep de importaciones y definiciones | Un único módulo de utilidades; el fichero muerto eliminado (hay copia en `.bak`/histórico) |
| A-07 | P2 | Pruebas | Sin pruebas automáticas de interfaz | Ausencia en `package.json` | Humo de rutas + flujos clave con Playwright (gratuito, MIT) |
| A-08 | P2 | Rendimiento | La app arrastra **PGlite 8.9 MB wasm (3.0 MB gzip) + 4.9 MB de datos + 1.3 MB del lector PDF**. Carga inicial **no medida** | Salida de `vite build` | Medir en Lighthouse; carga diferida del lector PDF; se resuelve de raíz al pasar a Supabase |
| A-09 | P2 | Diseño | Tokens parciales (`--coral`, `--ciruela` nombres heredados que ya no corresponden al color). Sin escala de espaciado ni de radios; gradiente en cabecera; modo oscuro no revisado con la paleta roja/dorada | Lectura de `estilos.css` | Tokens semánticos (`--marca`, `--acento`…), escala de espaciado, modo oscuro revisado |
| A-10 | P2 | Navegación | Sin migas de pan ni buscador global; 22 entradas en el menú sin búsqueda | `App.jsx` | Migas por pantalla + búsqueda global (jugadores, tareas, rivales) |
| A-11 | P2 | Móvil | Pantallas pensadas en tabla; en móvil no hay vista de «consulta rápida» ni acción rápida de observación | Revisión de `BaseNacional` | Vista móvil de lista + botón «Nueva observación» |
| A-12 | P3 | Microinteracciones | Estados vacíos, confirmaciones y carga desiguales entre pantallas | Observación en pruebas manuales | Componentes comunes de vacío/carga/confirmación |
| A-13 | P0* | Persistencia | Los datos viven **solo en el navegador** (IndexedDB). Válido para prototipo con datos inventados; **inviable para producción** | `docs/01` y arquitectura | Supabase real con auth; hasta entonces no se cargan personas reales |

\* P0 solo para el paso a producción; no es un fallo del prototipo.

**Contraste con el guion de scouting (lo que existe vs lo que falta):** informe técnico/táctico por bloques y escalas definidas —*parcial, hay informes de jugador pero la estructura por bloques y la distinción dato medido / apreciación no está verificada*—; estadísticas por tasa de minutos y tamaño de muestra —*no implementado*—; radar —*no implementado, y solo procede con escalas definidas*—; búsqueda semántica / IA —*no implementado*; importación de estadísticas —*solo desde Estadísticas Partido, con vinculación por dorsal*.

**Fuera de alcance por decisiones previas tuyas:** datos de salud/físicos médicos (excluidos); el «modelo de juego» lo aplica el grupo de trabajo (RedSala fija los fundamentos).

## 4. Estrategia de intervención (incremental, sin migraciones destructivas)

1. **Bloque 1 — Higiene y accesibilidad** (A-03, A-06, A-09): foco visible, reduced-motion, tokens semánticos, utilidades comunes, borrar código muerto. Sin tocar SQL ni datos.
2. **Bloque 2 — Dashboards** (A-01): Resumen, dashboard de scouting, con gráficos SVG propios (barras, distribución, línea) sin dependencias; cada cifra con fuente, periodo, n y enlace a sus registros.
3. **Bloque 3 — Jugador** (A-02, A-05): evolución en el expediente, comparación con muestras equivalentes y exportación de ficha.
4. **Bloque 4 — Navegación y móvil** (A-10, A-11).
5. **Bloque 5 — Calidad** (A-07, A-04, A-08): pruebas de interfaz, auditoría WCAG y medición de rendimiento.
6. **Después — Supabase** (A-13), cuando exista la cuenta.

Cada bloque termina con: compilación, 187 pruebas de BD, comprobación en navegador (escritorio y móvil) y estado «probado / parcial / no probado» por función.

## 5. Decisiones que necesito (afectan al producto)
- **Gráficos**: propongo SVG propio (0 dependencias, controlamos accesibilidad y rigor) en lugar de una librería. Alternativa: Chart.js (MIT), más rápido pero con más peso y menos control.
- **IA en scouting**: no se incorpora nada hasta que haya Supabase y se haya revisado el RGPD con menores; sin servicios de pago.
- **Investigación externa** (skills.sh, SkillsMP, Vercel Agent Skills, referencias de plataformas): **no realizada todavía**.

---

## 6. Ejecución — Bloques 1 y 2 (05-11-2026)

| ID | Resultado | Cómo se comprobó |
|---|---|---|
| A-03 | **Hecho.** `:focus-visible` en todos los controles, `prefers-reduced-motion`, objetivos táctiles de 44 px en pantallas táctiles, enlace «Saltar al contenido» | Probado: el enlace aparece con foco visible al pulsar Tab. Foco en el resto de controles: **parcialmente probado** (solo CSS global, no se recorrió cada pantalla) |
| A-06 | **Hecho.** `util.js` (`descargar`) sustituye 2 copias; `App.antes_armazon.jsx` retirado (copia en el scratchpad de la sesión) | Compila; la exportación CSV y la descarga de informes no se han vuelto a ejecutar: **no probado** |
| A-09 | **Parcial.** Tokens renombrados (`--marca-rojo`, `--acento`) y escala de espaciado/radios/foco añadida. Modo oscuro **no revisado** | — |
| A-01 | **Hecho en el dashboard de scouting** (`#/dash`): 6 indicadores + 9 bloques (actividad por mes, por observador, estado, posición, edad, selección, territorio, prioritarios, últimas observaciones). Gráficos con **Chart.js 4.6.1 (MIT; decisión del usuario)** en `Graficos.jsx`, con tabla alternativa, n, fuente y periodo; el clic en una barra lleva a los registros (probado: Ala = 4 barras → 4 filas). El Resumen federativo no se ha rediseñado | Probado como 6 roles (admin, coordinación, 2 seleccionadores, analista, desactivado): cada uno ve solo lo que su rol permite; el desactivado ve «sin datos». Probado el salto a registros: indicadores y barras llevan a la Base nacional con el filtro aplicado y el nº de filas coincide (3/3, 3/3, 3/3, 1/1) |

Cambios de comportamiento a conocer:
- Nuevo filtro **«Sin ninguna observación»** en la Base nacional (y los filtros pueden llegar ya aplicados desde el dashboard).
- Una distribución territorial con pocas fichas con comunidad **no se pinta** (muestra aviso de muestra insuficiente).
- «Prioridad/interés» se muestran tal como los fijó el observador; no se calcula ninguna puntuación.

Pendiente de los bloques 1-2: ejecutar la suite de BD (no se tocó SQL, solo `db.js` con una consulta de lectura nueva), revisar el modo oscuro, y probar el dashboard en ancho móvil con datos largos.

---

## 7. Constructor del modelo de juego (05-11-2026, a petición del usuario)

Petición: «dar todas las herramientas para crear un modelo». La plataforma no trae ningún modelo: ofrece el constructor; el contenido es del cuerpo técnico y grupo de trabajo. Salud: ni se almacena ni se aplica (bloqueo `texto_sensible` también en el modelo).

**Qué incluye** (`sql/29_modelo_juego.sql`, `app/src/ModeloConstructor.jsx`, ruta `#/mdj`, pestaña «Mi modelo (constructor)»; el catálogo de opciones sigue en la pestaña «Catálogo de opciones»):
- Modelo por selección y temporada con **versiones**: borrador → publicado → archivado. Un solo borrador y un solo publicado a la vez. Lo publicado **no se edita ni se borra**; se crea una versión nueva (copia con jerarquía y vínculos) y al publicarla la anterior queda archivada.
- Identidad y estilo; elementos por **momento del juego** (ataque/defensa posicional, transiciones, balón parado ofensivo/defensivo, portero-jugador, superioridad, inferioridad, transversal): principio, subprincipio, sistema/estructura, rol por puesto (portero, cierre, ala, pívot, universal) e indicador (con cómo se observa y fuente del dato).
- Enlace opcional de cada elemento con una opción del catálogo y **con las tareas que lo entrenan**; **cobertura**: cuántas tareas y sesiones de la selección trabajan cada principio/subprincipio/sistema, y aviso «sin entrenar todavía».
- Publicar (exige identidad y al menos un principio; acta opcional; auditoría), descarga en Markdown e impresión/PDF. Gráfico por momento con Chart.js.
- Permisos: edita quien tiene `mdj:editar` en la selección (seleccionador por defecto); el borrador lo ven quien lo edita y la coordinación; el publicado, todo el personal de la selección en solo lectura; otras selecciones no lo ven.

**Validación**
- Probado: 6 pruebas nuevas de BD (`db-tests/modelo_juego.test.js`): permisos, versiones, coherencia por tipo, publicación inmutable, copia de versión, vínculos y cobertura, borrado en cascada. Suite completa: ver estado final en el apartado 8.
- Probado en navegador (BD nueva `redsala-v8`): crear modelo, alta de principio/subprincipio/rol/indicador, rechazo de texto de salud, enlazar tarea (cobertura 1 tarea · 1 sesión), publicar, lectura como analista (sin botones de edición), otra selección sin acceso, nueva versión con copia, editar y publicar v2 (v1 pasa a archivada), descarga del documento.
- Fallo encontrado y corregido: al crear una versión nueva se mostraba el detalle de la anterior (carrera entre recargas); ahora el id vigente se lee de una referencia.
- **No probado:** impresión/PDF, responsive del constructor, modo oscuro, edición de un elemento existente más allá del título, borrado de elementos/borrador desde la interfaz, enlace con una opción del catálogo.
- La BD del navegador pasó de `redsala-v7` a `v8`: los datos de demostración se regeneran (solo eran de prueba).

## 8. Estado de la suite tras el constructor
**193 pruebas de BD, 193 pasan** (187 anteriores + 6 nuevas del modelo de juego; la prueba de copias se actualizó con las 3 tablas nuevas). `aplicar_todo_en_supabase.sql` regenerado con la migración 29.

---

## 9. Herramientas dentro de RedSala y modelo marco por etapas (05-11-2026, a petición del usuario)

**Pizarras y creador de tareas, dentro** (antes eran enlaces; Atalaya y Toma de Datos siguen siendo enlaces):
- **Pizarras** (`Pizarras.jsx`, carpeta `app/src/pizarras/`): 2D, porteros y 3D, copiadas de FíoGal/Atalaya sin cambiar su lógica. Nuevas dependencias gratuitas: `three` 0.170.0 (MIT) y `lucide-react` 0.462.0 (ISC); `npm audit` sigue en 0. Los documentos de pizarras se guardan **solo en el navegador** (IndexedDB), con Exportar/Importar; no hay nombres de jugadores filtrados automáticamente.
- **Creador de tareas y sesiones** (`Creador.jsx`): parte del elemento del modelo de juego a entrenar (los «sin entrenar» primero), crea la tarea con los campos de siempre, la enlaza con ese elemento, abre la pizarra 2D de esa tarea y la añade a una sesión (existente o nueva). Segunda pestaña: **preparar un prompt para una IA externa** (como el creador de FíoGal; RedSala no envía nada ni guarda el resultado; avisa si el texto menciona salud).
- Probado en navegador: crear tarea → enlazada al modelo (cobertura sube) → añadida a sesión nueva → se abre la pizarra 2D con el documento «Tarea · …»; la pizarra 3D arranca (canvas WebGL). **No probado:** dibujar/animar/exportar dentro de las pizarras, la pizarra de porteros, móvil, guardado y reapertura de documentos, importación/exportación JSON de pizarras.
- Fallo corregido: en el prompt, la oposición seleccionada no coincidía con la del texto.

**Modelo común con complejidad por etapa** (`sql/29_modelo_juego.sql` v0.2, nueva pestaña «Marco nacional (común)»):
- **Marco nacional**: modelo común a todas las selecciones (ámbito `nacional`), con las mismas versiones y publicación; lo edita el **grupo de trabajo del modelo de juego o administración**; lo ve todo el personal una vez publicado.
- Cada elemento del marco indica **desde qué etapa se introduce** (iniciación, desarrollo, tecnificación, perfeccionamiento; vacío = todas).
- Cada selección **deriva su modelo del marco**: se copian los elementos de su etapa o anteriores (jerarquía incluida) y se omiten los de etapas posteriores; queda como borrador adaptable, con trazabilidad (`marco_id`, `origen_id`) y aviso si hay un marco más reciente. También puede crearse desde cero.
- **Etapa de cada selección**: la asigna y valida **administración** (la correspondencia categoría ↔ etapa no viene en los apuntes). Sin etapa asignada, no se puede derivar. Hoy no hay ninguna asignada: es decisión pendiente.
- Alcance honesto: la «complejidad» se rebaja **por contenido** (qué elementos entran en cada etapa) y por adaptación manual del texto; no hay niveles de dificultad por elemento.
- Pruebas: 9 de BD del constructor (3 nuevas del marco) y suite completa **196/196**. En navegador: marco creado por administración con 3 principios (2 con etapa), U-18 asignada a «desarrollo» → derivar copia 2 y omite 1 (el de tecnificación), con chip «Derivado del marco v1».
- **No probado en navegador:** edición del marco por un miembro del grupo (solo por pruebas de BD), aviso de marco más reciente, rol sin etapa asignada (mensaje), móvil. La BD del navegador pasó a `redsala-v9`.

---

## 10. Puntos 1–5 de la lista de mejoras (05-11-2026)

**1. Evolución del jugador, informes y comparador**
- Nueva pestaña **Evolución** en el expediente: actividad de observación por mes (Chart.js), nº de observadores distintos, historial de seguimiento, rendimiento en partidos y, si es portero, su bloque propio. Aviso fijo: los cambios entre observaciones pueden deberse a observadores, competiciones o contextos distintos; no se interpretan como mejora. Sin puntuación global.
- **Informes**: los campos se reetiquetan para separar «datos medidos y hechos comprobables» de la «apreciación del observador (subjetiva)», y un botón inserta apartados guía de **fútbol sala** (técnica, ataque 3-1/4-0 y pívot, defensa, transiciones, balón parado y portero-jugador, contexto). Solo guía: sin escalas ni puntuaciones (decisión pendiente de vuestro grupo).
- **Comparador**: añade partidos, minutos, tasas por 40 min y % de paradas con muestra, y avisa de **muestras no equivalentes** (portero/campo, categorías, posiciones o competiciones distintas).

**2. Estadísticas con rigor**
- `estadistica.js`: tasa por 40 min solo con ≥120 min registrados (`MIN_MUESTRA`), % de paradas solo con ≥10 tiros (`MIN_TIROS`); lo no calculable se muestra «—» o «muestra insuficiente», nunca 0; los partidos sin minutos cuentan en los totales pero no en las tasas. **Supuestos míos, ajustables:** los umbrales 120 min / 10 tiros (criterio de prudencia, no estadístico) y que un partido dura 40 min.
- **Importar CSV/Excel-CSV** de partidos (`csv.js`): `fecha; rival; dorsal; minutos; goles; asistencias; faltas; amarillas; rojas; tiros; paradas; encajados`, vinculando por dorsal; las filas inválidas se ignoran con aviso. Los recuentos de portero se guardan solo si el jugador es portero (lo exige la base de datos).

**3. Exportación**: Excel (.xlsx) de la Base nacional y del expediente del jugador (partidos, portero, observaciones) sin dependencias nuevas (JSZip); textos siempre como texto (sin fórmulas); impresión/PDF de la ficha con hoja de estilo de impresión.

**4. Calidad**
- Accesibilidad: auditoría con script reutilizable (`app/tests/auditoria-ui.js`). Encontrados y corregidos: 13 selectores de filtro, 2 campos de marcador, 1 de «nuevo rival» sin nombre accesible y contraste del texto pequeño de la cabecera (ratio ≈ 4,1 → 5,4). Revisadas ~14 rutas en claro y el panel de scouting en oscuro.
- **Pruebas**: `npm test` en `app/` (10 pruebas: estadística, CSV, xlsx). Suite de BD: ver apartado 11.
- **Rendimiento medido en este equipo** (con caché): contenido del panel visible a ~3,9 s tras recargar (domina el arranque de la base PGlite), 8,7 MB de wasm, ~150 MB de memoria JS. No medido en móvil real ni con red lenta.

**5. Navegación**: buscador global (Ctrl+K; jugadores, tareas, rivales, con los permisos de quien busca), migas de pan, **«＋ Observación»** rápida (probada: elegir jugador, guardar), cabecera móvil compactada (164 px, 3 filas), y el **Resumen federativo** gana un gráfico de jugadores por selección con salto a la plantilla.

**Probado en navegador:** pestaña Evolución con datos reales (observaciones, partidos importados por CSV, aviso de muestra insuficiente con 80 min), importación CSV con dorsal vinculado y no vinculado, buscador y observación rápida, panel en oscuro, móvil 375 px.
**No probado:** abrir el .xlsx en Excel/LibreOffice (solo estructura y lectura con JSZip), impresión a PDF real, bloque de portero en pantalla, tasa por 40 min con datos suficientes en pantalla (solo en pruebas unitarias), el gráfico del Resumen, atajo Ctrl+K, teclado/lector de pantalla reales, edición del buscador en móvil.
**Pendiente:** pruebas de interfaz automáticas en navegador (hoy son scripts manuales + pruebas unitarias), carga diferida de la base de datos local (se resuelve con Supabase).

---

## 11. Estadísticas propias del fútbol sala (05-11-2026)

**Alcance acordado:** tiros, tiros a puerta, pérdidas y recuperaciones por jugador y partido. No se han añadido otras métricas (faltas acumuladas, tiempos muertos, quintetos, fases del gol…) hasta que decidáis qué datos podéis recoger.

- **BD** (`sql/30_estadisticas_futbol_sala.sql`): 4 columnas nuevas en `partido_jugador` (sin negativos; tiros a puerta ≤ tiros). `NULL` = no registrado; `0` = registrado y ninguno. Misma regla de permisos y de lectura registrada que las demás estadísticas (sin lectura directa de columnas). `leer_estadisticas_jugador` se recrea con las columnas nuevas.
- **App:** editor de estadísticas del partido con los 4 campos (vacío = no registrado); importación CSV con `tiros, tiros_puerta, perdidas, recuperaciones` (y para porteros `tiros_recibidos, paradas, encajados`, sin ambigüedad); Evolución y Comparador muestran total, **partidos con dato** y tasa por 40 min. Cada dato cuenta **solo los partidos donde se registró** y su tasa usa solo los minutos de esos partidos; el acierto a puerta exige ≥ 10 tiros en partidos con ambos datos. El Excel del jugador incluye las columnas.
- **Pruebas:** 3 de BD nuevas (guardar/leer con nulos y ceros, coherencia, permisos); 3 de estadística y 1 de CSV nuevas. **Suite de BD 199/199; pruebas de la app 13/13.**
- **Probado en navegador** (BD `redsala-v10`): importación CSV de 4 partidos (uno sin recuentos) → Evolución muestra Tiros 12 en 3 partidos (4/40 min), a puerta 8 (2,67), pérdidas 12, recuperaciones 9 y acierto 66,7 % sobre 12 tiros, igual que las pruebas unitarias; el editor del partido muestra «—» donde no hay dato.
- **No probado:** guardar los 4 campos desde el formulario manual del editor (solo vía CSV), Excel con las columnas nuevas en Excel real, comparador con estas filas en pantalla.

---

## 12. Lo que pediría un seleccionador (05-11-2026)

| # | Mejora | Qué hace | Probado |
|---|---|---|---|
| 1 | **Ayuda a la decisión** (`Decision.jsx`, en cada convocatoria) | Por jugador de la selección: posición, club, seguimiento, nº de observaciones y última, convocatorias previas y partidos/minutos con la selección. Filtro por posición y aviso de bajas con su posición. **Orden alfabético: no puntúa ni clasifica.** Añadir a la lista desde ahí. | Sí, en navegador (3 jugadores no incluidos, aviso de 1 baja) |
| 2 | **Asistente de columnas CSV** | Si el CSV de un club no se reconoce, se empareja cada columna una vez y se recuerda ese formato (en este navegador); la siguiente subida se aplica sola. | Sí (formato «Date;Opponent;Shirt;Min;G»; 2.ª subida sin preguntar) + prueba unitaria |
| 3 | **Hoja del banquillo** (`Hoja.jsx`, en Plan de partido) | Plan + ficha del rival + jugadas de ABP + opciones del modelo en **una página A4**, sin nombres de jugadores; solo sale lo escrito. | Se abre y muestra lo escrito (probado). **No probado:** impresión real a PDF ni que quepa en una página con el plan completo |
| 4 | **Aviso de principios sin entrenar** (en «Hoy») | Si hay modelo y un partido o concentración en ≤ 30 días, avisa de cuántos elementos del modelo no tienen tarea enlazada, con atajo al creador y al modelo. | Sí (3 de 3 sin entrenar, concentración en 14 días) |
| 5 | **Texto para comunicar la convocatoria** | Copia convocados (sin bajas), evento y notas; pide confirmación explícita porque pueden ser menores y **RedSala no controla ni registra adónde se envía**. | Sí (texto copiado, con confirmación) |

**Lo que NO está hecho** (de lo pedido en el punto 1 y 5 de mi lista): validar la lista contra la **normativa de la competición** (los parámetros normativos están vacíos: hay que cargarlos con las bases) y **enviar la convocatoria desde la plataforma** (exige servidor; hoy es solo copiar el texto).

**Corregido por el camino:** los botones principales (`button.p`) llevaban texto blanco sobre el dorado de la nueva paleta (contraste ~1,5:1); ahora son rojo corporativo con texto blanco.
**Pendiente de probar:** el asistente en móvil, y la hoja del banquillo en papel.

---

## 13. Coordinación y dirección metodológica (05-11-2026)

Nueva migración `sql/31_coordinacion_metodologia.sql`, pantalla `app/src/Direccion.jsx`, dos grupos nuevos en el menú. Todo son **hechos** (sí/no, cuántos): sin semáforos con umbrales inventados, sin rankings entre selecciones ni entre técnicos.

| Rol | Sección | Qué hace | Quién |
|---|---|---|---|
| Coordinación | **Cumplimiento por selección** | Por selección: etapa asignada, plantilla, modelo (versión / borrador / del marco), fichas de scouting pendientes, revisiones vencidas, incidencias abiertas, convocatorias publicadas, próxima actividad y lista de lo pendiente. «Al día» = ninguno de esos 5 puntos pendiente; no valora la calidad. Sin datos personales. | Coordinación, administración |
| Coordinación | **Conflictos del calendario** | Eventos de selecciones distintas que se pisan: el mismo jugador convocado (lista publicada, no baja) a ambas, el mismo lugar o el mismo profesional. **Supuesto:** un evento sin hora de fin dura todo ese día. | Coordinación, administración |
| Coordinación | **Promociones entre categorías** | Jugadores fuera del límite de edad de su selección y selecciones de su rama que los admiten; «pasar a…» cierra la pertenencia vigente y abre la nueva (historial intacto, con auditoría). | Coordinación, administración |
| Coordinación | **Registro de accesos** | Interfaz sobre `consultar_accesos` y `anomalias_acceso` (ya existentes): quién leyó datos de menores, volumen por profesional y alerta de volumen inusual (criterio técnico ajustable, no legal). **Cada consulta queda registrada.** | Solo administración o auditoría (la coordinación recibe un aviso claro) |
| Metodología | **Implantación del modelo** | Por selección: estado y versión del modelo, si deriva del marco, elementos entrenables y cuántos tienen alguna tarea enlazada. | Coordinación, administración, grupos de metodología/modelo |
| Metodología | **Tareas recomendadas** | El autor propone una tarea que ya compartió; el grupo de metodología la recomienda o no **con acta**; al recomendarla pasa a ser visible para todas las selecciones. Se agrupan por etapa. | Propone cualquier técnico; decide el grupo/administración |
| Metodología | **Expectativas por etapa** | Las define el grupo (RedSala no trae ninguna): borrador → vigente con acta; opcionalmente enlazadas a un concepto, y entonces se mide cuántas tareas y sesiones de cada selección de esa etapa lo trabajan. | Edita el grupo; ve el personal lo vigente; avance: coordinación y grupo |
| Metodología | **Formación del cuerpo técnico** | Recursos (documento, vídeo, sesión modelo, curso, enlace https) que añade el grupo; cada profesional marca lo visto. Lo visto lo ven él, el grupo y la coordinación (datos del personal, no de menores). | Ve el personal |

**Límites declarados:** «avance real de las cohortes» y «nivel alcanzado por jugador» **no se muestran**: RedSala no tiene evaluación por concepto, y mezclarla con la taxonomía de dimensiones sería inventar un criterio. Se mide lo que existe (tareas y sesiones). La validación de listas contra normativa sigue pendiente de cargar las bases. Las etapas de cada selección siguen sin asignar (decisión vuestra).

**Pruebas:** 7 de BD nuevas (cumplimiento, conflictos con casos de baja y de evento sin fin, promociones y paso con auditoría, implantación, tareas recomendadas, expectativas y su avance, formación y privacidad de lo visto). **Suite de BD 206/206.** En navegador (BD `redsala-v11`): como coordinación, las 8 pantallas cargan (cumplimiento con 6 selecciones, conflictos con 3 de los datos de demostración, registro con aviso de rol); como administración el registro carga; como seleccionador del grupo: crear y hacer vigente una expectativa, añadir un recurso y marcarlo visto, crear una tarea → proponerla → recomendarla con acta (aparece en «Desarrollo»).
**No probado en navegador:** «pasar a…» de una promoción (solo por pruebas de BD; la demo no tiene jugadores fuera de edad), el avance de una expectativa con etapa asignada y tareas enlazadas (solo BD), conflictos de jugador y de profesional (solo BD), registro con accesos reales, móvil y teclado en estas pantallas.


## 14. Lo que pediría un entrenador ayudante en concentración y torneo (05-11-2026)
Migración `sql/32_cuerpo_tecnico_concentracion.sql` + `app/src/Staff.jsx`. Todo texto libre pasa por el bloqueo de salud; los recuentos los introduce el cuerpo técnico (NULL = no registrado, 0 = registrado y ninguno).
**Corrección sobre lo dicho antes:** el programa por días de una concentración (actividades, «realizada», qué se hizo, incidencias, balance, documentos) ya existía (migración 26). Se ha añadido lo que faltaba, no se ha rehecho.
| # | Qué | Dónde |
|---|---|---|
| 1 | La actividad «Sesión» del programa enlaza una sesión (tareas y conceptos planificados); botón «Imprimir plan de la concentración» | Concentraciones → Programa |
| 2 | Registro de la sesión: por tarea hecha / modificada / omitida (+ minutos reales y nota) y conceptos trabajados DE VERDAD; función `trabajo_real_conceptos` (hechos, sin valoración) | Sesiones y Concentraciones |
| 3 | Minutos previstos (los fija el técnico) frente a minutos jugados en la concentración; «—» si no hay dato | Concentraciones → Minutos |
| 4 | Quintetos por partido (5 jugadores distintos presentes en el partido, parte, tiempo, GF/GC) y resumen por quinteto en un periodo; el mismo quinteto se agrupa aunque el orden cambie | Partidos y estadísticas; ruta «Quintetos» |
| 5 | Portero: trabajo por fecha sobre contenidos POR.*; recuentos del equipo con portero-jugador (GF, GC, pérdidas) por partido | Expediente → Portero (solo porteros); Partidos |
| 6 | Clips: enlace https + tramo + jugador/concepto/partido; no se guarda vídeo; exige declarar autorización | Ruta «Clips de vídeo» |
| 7 | Modo pabellón (letra 18 px, controles de 52 px, sin animaciones) y caché de la aplicación para usarla sin conexión | Botón «Pabellón»; `public/sw.js` |
| 8 | Feedback individual: una fortaleza y 1–3 puntos a mejorar; borrador solo del autor, cerrado visible para el cuerpo técnico del jugador; imprimible | Expediente → Feedback |

**Supuestos míos, declarados y ajustables:** (a) los «partidos de la concentración» son los partidos jugados de esa selección con fecha entre inicio y fin; (b) el aviso de «muestra pequeña» de un quinteto es 5 min juntos (editable en pantalla, se recuerda en el navegador); (c) el feedback es solo para el cuerpo técnico.
**Lecturas:** minutos, quintetos y trabajo de portero se leen solo por función, con freno por hora y registro de accesos (ámbito «estadisticas»), como el resto de estadísticas de menores.
**Decisiones pendientes de la entidad:** si el feedback puede entregarse al jugador o a su familia (RedSala no tiene vía de entrega; la impresión queda a criterio del staff); revisión RGPD de la imagen de menores en los clips (hoy solo se guarda una declaración); el catálogo de contenidos de portero (la semilla 18 es una propuesta sin validar y NO se carga por defecto: sin ella, la pestaña lo dice y no permite registrar).
**Probado:** 6 pruebas de BD nuevas (actividad↔sesión, registro, minutos con el mismo upsert que usa la app, quintetos, porteros, clips, feedback). Navegador: registro de sesión (guardar, reabrir, rechazo de salud), actividad enlazada, minutos previstos/jugados, quintetos (alta con orden distinto, resumen agrupado), recuentos con portero-jugador, feedback (borrador → cerrado, rechazo de salud), clips (botón bloqueado sin declaración, enlace con `noopener`), modo pabellón, uso sin conexión (service worker en Chrome: caché poblada, servidor apagado, recarga correcta).
**Un fallo real encontrado al probar en navegador** y corregido: guardar minutos previstos con «insertar o actualizar» fallaba por permisos de columna; ahora el sello de quién y cuándo lo pone un trigger y la prueba de BD usa esa misma sentencia.
**No probado:** el alta de trabajo de portero en el navegador (solo vacío y BD; faltan contenidos POR.* cargados), el service worker en el navegador integrado de la aplicación de escritorio (lo rechaza; se probó en otro Chrome) ni en Safari/móvil, el uso sin conexión con Supabase real (hoy los datos viven en el navegador; con servidor haría falta sincronizar y no está hecho), impresión a PDF de la hoja de feedback y del plan, móvil táctil en pabellón, y lectura con varios usuarios del mismo quinteto.


## 15. Selecciones que se dirigen a distancia: continuidad entre ventanas y red de seguimiento (05-11-2026)
Migración `sql/33_continuidad_entre_ventanas.sql` + `app/src/Continuidad.jsx`. Perspectiva: primer entrenador de una selección que trabaja a distancia casi todo el año y tiene pocas ventanas (concentraciones y algún torneo). Todo son hechos registrados; sin puntuaciones ni recomendaciones automáticas; sin salud.
| # | Qué | Dónde |
|---|---|---|
| 1 | Resumen de arranque: ventana anterior (balance), «qué retomar» de sus sesiones, planificado y no trabajado, convocados, jugadores desde la última vez, acuerdos pendientes | Concentraciones → Arranque |
| 2 | Contenidos por ventana: matriz elemento del modelo × concentración; «planificado» (lo marca el técnico) y «trabajado» (de las sesiones enlazadas y su registro por tarea: hecha o modificada, no omitida); elementos sin ventana | Mi selección → Contenidos por ventana |
| 3 | Seguimiento desde la última vez: observaciones desde una fecha, última vez visto, días sin verlo, cambios de club, próxima prevista, por territorio | Seguimiento → Desde la última vez |
| 4 | Agenda de observación: jugador, responsable del cuerpo técnico, fecha y lugar; lo hecho o cancelado no se modifica | Seguimiento → Agenda de observación |
| 5 | Cobertura por puestos: recuentos por posición principal y alternativa; mínimo deseado lo fija el técnico | Seguimiento → Cobertura por puestos |
| 6 | Tareas y acuerdos del cuerpo técnico con responsable y fecha; lo cerrado no se reabre | Mi selección → Acuerdos |
| 7 | Resumen semanal: ventanas y eventos a 30 días, acuerdos vencidos y próximos, agenda, observaciones de la semana, convocatorias en borrador | Mi selección → Resumen semanal |
| 8 | Preparar el torneo: partidos de un campeonato con ficha de scouting del rival, plan de partido, ABP elegidas y minutos acumulados | Competición → Preparar el torneo |

**Regla de categorías (indicada por el usuario):** la categoría lógica de un jugador la marca su edad (la selección de su rama de menor edad cuyo año mínimo lo admite). Quien por edad es de U-15 y está en la U-18 «juega por encima»: se muestra como hecho (`juega_por_encima`, chips «↑ U-xx», columna en Cobertura por puestos, sección informativa en Revisión de la red, chip en el expediente) y NO se le mueve de selección. No es «fuera de edad» (demasiado mayor).

**Revisión de la red de seguimiento (desde esta perspectiva).** Comprobaciones objetivas en Seguimiento → Revisión de la red (`calidad_red`): sin ficha de scouting, nunca observado, ficha sin responsable, próxima observación vencida, sin territorio, posible duplicado (mismo nombre, apellidos y fecha de nacimiento). Cambios hechos en el modelo de datos:
- **Cambios de club** de cada jugador (historial automático; antes se sobrescribía `club_actual` y se perdía).
- **Fuente de cada observación** (presencial, vídeo, otra): quien dirige a distancia necesita distinguirlas.
- **Agenda de observación** como entidad propia (la «próxima observación» de la ficha era una fecha suelta, sin responsable ni lugar).
- **Recuentos «desde la última vez»** calculados por la base con los permisos de quien consulta.
Sigue sin existir: calendario de los clubes de los jugadores (no hay fuente), corrección de una observación ya registrada (por diseño no se editan) ni reparto automático de visitas entre el cuerpo técnico.

**Supuestos míos, ajustables:** «Avisar si hace más de N días sin verlo» (60 por defecto, editable y recordado en el navegador); mínimo deseado por puesto (sin valor por defecto); contar «desde» el fin de la última ventana finalizada (editable).

**DEFECTO PREEXISTENTE ENCONTRADO Y CORREGIDO (derechos de los titulares).** La función que ejecuta la supresión (`_aplicar_supresiones`, migración 07) y la exportación (`exportar_jugador`, migración 06) no se habían ampliado con las tablas creadas después: borrar a un jugador que tuviera seguimiento, ficha de scouting, observaciones, estadísticas, informes, dorsal, etc. **fallaba por clave ajena** (no se podía atender una solicitud de supresión) y la exportación del titular salía **incompleta**; la seudonimización dejaba textos libres sin vaciar. No se había notado porque los datos de prueba no tenían esas tablas. Ahora ambas cubren todas las tablas con datos de un jugador, con 4 pruebas nuevas, entre ellas una **guarda** que falla si una tabla futura con clave ajena a `jugador` no se incluye. **Pendiente de revisión por la entidad/DPD:** qué se conserva tras seudonimizar (p. ej. estadísticas agregadas sin identidad, el registro de accesos) y la base jurídica de conservar `acceso`/`supresion`.

**Probado:** 11 pruebas de BD nuevas (migración 33: 6; derechos de titulares: 4; más 1 de la regla de categoría) → suite completa 222/222. Navegador: resumen semanal, desde la última vez (con chips «por encima»), agenda (crear y marcar hecha), acuerdos (crear y cerrar, vencido), cobertura por puestos (mínimos, «faltan», «cubierto», persistencia), revisión de la red, preparar el torneo (campeonato demo), arranque de una ventana con ventana anterior finalizada, chip de categoría lógica y fuente de observación.
**No probado en navegador:** la matriz «Contenidos por ventana» con datos (solo estado vacío; el cálculo planificado/trabajado está probado en BD), planificar un elemento con clic, agenda con un responsable distinto del usuario, acuerdos con un responsable que no sea quien los crea, minutos acumulados del torneo con estadísticas reales, móvil y teclado en estas pantallas, impresión. No probado en Supabase real.


## 16. Pruebas automáticas de pantallas (05-11-2026)
`npm run test:ui` en `app/` (Vitest + jsdom + Testing Library, dependencias de desarrollo gratuitas; no descargan navegador). La base es la real (PGlite, mismo esquema, RLS y funciones) **en memoria**: `db.js` usa `memory://` solo cuando el modo es `test`; la versión publicada sigue con IndexedDB (comprobado en el paquete).
- `tests-ui/rutas.test.jsx` — **humo**: abre cada una de las 43 pantallas con su usuario (administración para las nacionales, seleccionador de la U-18 para el resto) y exige que carguen sin avisos de error en pantalla ni errores de consola. 41 pasan; 2 se saltan por usar canvas/WebGL (pizarras 2D/3D y creador), que se siguen comprobando en el navegador.
- `tests-ui/acciones.test.jsx` — **acciones principales** con las mismas funciones que usa la aplicación: minutos previstos (insertar y actualizar), registro de sesión, quintetos, agenda, acuerdos, clips, feedback, contenidos por ventana y lecturas de continuidad; y 5 flujos de pantalla (escribir los minutos y salir del campo, guardar el registro de una sesión, crear un acuerdo, crear una observación en la agenda, rechazo visible de un texto con datos de salud). 11 pruebas.
- **Comprobado que detectan fallos (mutación):** al reintroducir el error original de «minutos previstos» fallan 3 pruebas con el mismo «permission denied for table minutos_previstos»; al romper una consulta del resumen semanal falla su ruta.
- Total: 52 pasan, 2 saltadas (+ 14 unitarias de cálculo y 222 de base de datos).
**No cubren:** aspecto visual, móvil táctil, teclado real, impresión, el service worker, las pizarras, ni la sincronización con Supabase real. Siguen siendo necesarias las comprobaciones en navegador para lo visual.
**Pendiente de tu decisión (no tocado):** si observaciones, fichas de scouting, feedback y agenda deben leerse solo por función con registro y freno de lecturas, como las estadísticas. Hoy se leen con consulta directa.

## 17. Defender lo que se decide (12-11-2026, migración 34)

Origen: el análisis «seleccionador muy crítico» y el prompt maestro (`docs/04_Prompt_maestro_RedSala.md`). Se hicieron las tres piezas de mayor impacto y sin criterios nuevos míos:

1. **Motivo y evidencias de cada convocado** (`convocatoria_motivo`). En borrador, el seleccionador escribe el motivo (sin salud, 3–600 caracteres) y cita hasta 10 observaciones **del propio jugador**. Al publicar, el motivo queda fijado y la base de datos guarda una **instantánea de hechos** (nº de observaciones, última fecha, nº de observadores, fuentes, convocatorias previas, si había motivo). Un jugador añadido a una lista ya publicada recibe también su instantánea, pero no puede tener motivo después. La instantánea no la puede escribir el cliente. Ver: pantalla Convocatorias, «Motivo y evidencias de cada convocado». Convive con la «justificación» corta ya existente (300 caracteres, editable hasta cerrar), que no se ha tocado.
2. **Notas privadas** (`nota_privada`, pestaña «Mis notas» del expediente). Solo las lee y cambia su autor; administración y coordinación no. No llevan auditoría (copiaría el contenido). Excepción deliberada: **el derecho de acceso del titular las incluye** (`exportar_jugador`) y la supresión las borra.
3. **Puntos ciegos** (`puntos_ciegos`, en «Revisión de la red»). Recuentos de plantilla y convocados por trimestre de nacimiento, comunidad y «sin observación previa». Solo cuentan listas publicadas o cerradas de la temporada y no las bajas. **Sin umbrales ni conclusiones**; la pantalla lo dice.

### Defecto previo encontrado
`convocado_reglas` impedía **todo** borrado de convocados en listas publicadas o cerradas, también el de la supresión de un jugador. Deducido de la lectura del código; no existía prueba que lo cubriera. Ahora `_aplicar_supresiones` activa una marca local a la transacción que lo permite solo ahí, y la prueba «borrar un jugador…» incluye una lista publicada con motivo y una nota privada.

### Pruebas
- Base de datos: 226 (222 + 4 nuevas en `db-tests/decision_convocatoria.test.js`; las de `derechos_titulares` se ampliaron). Cubren permisos (analista, otra selección, administración), salud, observaciones ajenas, máximo de 10, inmutabilidad tras publicar, instantánea no falseable, privacidad de las notas, ausencia de copia en auditoría, recuentos y supresión/exportación.
- Pantallas y funciones de `db.js`: 6 pruebas nuevas (58 pasan, 2 se saltan por canvas). Mutación hecha: reintroducir un `set registrado_por = auth.uid()` en el insertar-o-actualizar del motivo hizo fallar 3 pruebas con «permission denied».
- Navegador (solo escritorio): lista publicada con motivo fijado e instantánea; borrador con motivo y observación citada y su publicación; nota privada creada; puntos ciegos con datos de la demostración.

### No probado
- Que otro usuario **no ve** la nota privada: lo comprueba la prueba de base de datos, no se repitió en el navegador.
- Móvil, teclado, impresión; Supabase real.
- Cambio de la fuente de las observaciones tras publicar (la instantánea guarda cifras, no el texto).
- Qué debe retener el motivo tras una seudonimización: hoy se vacía el texto y las citas y se conserva la instantánea (solo cifras). Pendiente de revisión del DPD.

### Sigue pendiente (no empezado)
Contexto de competición junto a los minutos (espera criterio del usuario); decisión sobre lecturas con registro y freno de observaciones, scouting, feedback y agenda.

## 18. Traspaso de cargo y medición de uso (12-11-2026, migración 35)

1. **Traspaso de cargo** (`traspaso`, `traspaso_item`, pantalla «Traspaso de cargo» en Mi selección). Quien sale escribe notas generales de la selección y notas por jugador (sin salud, 1–1000 caracteres) y las **entrega**. Borrador: solo su autor. Entregado: queda fijado y lo ve el personal con permiso de convocar de esa selección, también quien llegue después. **Las notas privadas no pasan solas**: solo lo que el autor copia aquí. Quien deja de ser miembro pierde el acceso, así que hay que entregar antes. Administración y coordinación no lo leen. Una nota sobre un jugador exige que el autor pueda verlo.
2. **Medición de uso** (`uso_diario`, `registrar_uso`, `resumen_uso`, pantalla «Uso de RedSala» en Coordinación). Solo cuenta aperturas por sección y día: **sin usuario, sin jugador, sin contenido**. Pensada para ver qué se usa, no para evaluar a nadie. Límites declarados en la pantalla: no distingue personas distintas de una misma persona repitiendo y el cliente puede inflar el contador.
3. **Derechos del titular**: la exportación incluye las notas de traspaso del jugador; seudonimizar las vacía (`[suprimido]`) y borrar las elimina. Las notas generales (sin jugador) se conservan.

### Pruebas
- Base de datos: 230 (226 + 4 nuevas en `db-tests/traspaso_y_uso.test.js`; `derechos_titulares` ampliada). Cubren permisos (otra selección, analista, físico, administración, coordinación), salud, jugador no visible, entrega sin notas, inmutabilidad tras entregar, acceso de un nuevo seleccionador, pérdida de acceso del saliente, supresión/exportación, ausencia de identidad en `uso_diario`, acceso solo por función y nombre de sección validado.
- Pantallas y `db.js`: 5 pruebas nuevas (65 pasan, 2 se saltan por canvas).
- Navegador (solo escritorio): seleccionador U-18 crea, añade dos notas (una de jugador) y entrega; administración ve «Todavía no hay traspasos» y la tabla de uso con las aperturas de la sesión.

### No probado
- Móvil, teclado, impresión; Supabase real.
- Que el nuevo seleccionador lo vea **en el navegador** (lo comprueba la base de datos, no se repitió en pantalla).
- Cómo se asigna el relevo en la práctica: hoy el alta y baja de miembros es cosa de administración; no hay aviso al saliente de que debe entregar antes.
- Si medir aperturas necesita informar al personal o consultar a la representación de los trabajadores: no se ha consultado; al no guardar identidad se ha diseñado para evitar el problema, pero lo decide la entidad.

### Sigue pendiente (no empezado)
Contexto de competición junto a los minutos (espera criterio del usuario); decisión sobre lecturas con registro y freno de observaciones, scouting, feedback y agenda; avisar al saliente de que entregue; traspaso que incluya hechos automáticos (listas, acuerdos pendientes) si se quiere.

### 18 bis. Aviso al saliente y hechos del traspaso (12-11-2026, migración 36)
- **Hechos automáticos**: al entregar, el traspaso guarda una foto de recuentos de la selección (jugadores en plantilla, convocatorias publicadas/cerradas/en borrador, concentraciones, acuerdos y observaciones de agenda pendientes). Solo cifras, sin nombres ni valoraciones; la columna `hechos` no admite escritura del cliente. En borrador la pantalla muestra los de ahora.
- **Aviso al saliente**: la pantalla avisa a quien no ha entregado ningún traspaso de la selección. No sabe quién se va a ir: avisa a todos los que no han entregado.
- **Entrega de traspasos** (Coordinación): administración y coordinación ven, por persona con permiso de convocar, si hay «entregado», «borrador» o «sin traspaso», nunca el contenido. Sirve para comprobar antes de dar de baja a alguien. No bloquea la baja.
- Pruebas: base de datos 232 (2 nuevas); pantallas 69 pasan y 2 se saltan. **No repetido en el navegador** tras esta ampliación.
- Pendiente: que la baja de un miembro avise o exija la comprobación (hoy es solo consulta).

## 19. Centro documental v2 (21-11-2026, migración 37)

Primer paso del plan de `docs/05_Evolucion_plataforma_auditoria_y_decisiones.md`, elegido por el usuario. **Sin IA y sin servidor**: todo local.

- **Importación**: ZIP (se expande), carpeta completa (conserva la ruta) y mezcla de archivos. Se descartan **con motivo visible**: rutas peligrosas (`..`, absolutas), ZIP anidados, ejecutables y scripts, archivos ocultos o temporales; límites de 200 archivos, 8 MB por archivo y 80 MB por tanda. Nada se ejecuta. La huella SHA-256 sigue evitando duplicados al reimportar.
- **Ficha del documento**: entidad emisora, fecha, temporada, ámbito, confidencialidad (pública/interna/confidencial), ruta original, etiquetas. Todo lo rellena una persona; la aplicación no lo deduce.
- **Vigencia** (sin comprobar, vigente, sustituido, pendiente de revisión, archivado): la cambia una persona (quien lo subió, coordinación o administración) y queda en la auditoría. **No se deduce**: una versión nueva no vuelve «sustituida» a la anterior ni «vigente» a sí misma.
- **Fuente externa**: exige enlace http(s) y fecha de consulta (restricción en la base de datos). En los resultados se distingue «fuente externa consultada el…» de «documentación propia».
- **Confidencial**: no lo ve el personal de la selección vinculada, solo quien lo subió, coordinación y administración (política de fila; probado).
- **Búsqueda de texto completo en español** con fragmentos literales marcados y filtros (vigencia, origen, temporada, entidad, fechas). Respeta los permisos de fila. Sin resultados dice que no hay. **Límite descubierto**: el stemmer español de Postgres no unifica «circular» y «circulares»; se añadió coincidencia por prefijo. No es búsqueda semántica: no entiende sinónimos.
- **Comparador**: diferencias literales línea a línea entre dos documentos o versiones. No interpreta ni dice cuál prevalece.

### Pruebas
- Base de datos 236 (4 nuevas en `documentos_v2.test.js`); unitarias 19 (5 nuevas: ZIP, rutas, límites, carpeta, comparación); pantallas 73 + 2 saltadas (4 nuevas en `documentos.test.jsx`). Mutación: quitar la exigencia de fecha de consulta hizo fallar la prueba de la fuente externa.
- Navegador de escritorio: subida de un TXT y un ejecutable (avisa del descartado), aprobación y búsqueda con fragmento marcado. La base del navegador (`redsala-v20`) se borró al terminar.

### No probado
- ZIP y carpeta reales desde el selector de archivos del navegador (en pruebas se simuló con archivos en memoria).
- Móvil, teclado, impresión; Supabase real.
- Rendimiento con cientos de documentos grandes.
- Búsqueda en documentos escaneados: no hay OCR.

### No hecho de los dos encargos (ver 05)
IA de cualquier tipo, directorio verificado de federaciones, búsqueda y seguimiento en vivo de sus webs (requiere servicio externo), configuración de organización, campos personalizados, panel por rol, sugerencias por reglas, OCR, comparación entre federaciones, multi-organización.

## 20. Directorio de fuentes oficiales (21-11-2026, migración 38)

Segundo paso del plan de `docs/05`. **Solo datos comprobados ese día**; no hay búsqueda en vivo ni seguimiento de novedades.

- **Cómo se comprobó**: la lista y los nombres salen de la web de la RFEF (https://rfef.es, apartado «Federaciones territoriales»: 19 fichas, todas con HTTP 200). Después se abrió la **web propia de cada federación**: 17 con el navegador integrado (ejecuta JavaScript) y 2 (Cataluña y Comunidad Valenciana) con lectura de texto. En todas, el título de la página la identifica. En Andalucía y Extremadura el título es solo la sigla (RFAF, FEX); se confirma por el nombre en la ficha de la RFEF. Las webs que la RFEF publica en http (Cantabria, Castilla y León, Comunidad Valenciana, Melilla) funcionan también en https; se guarda https. Ceuta: la RFEF publica `ffce.es`, que redirige a `rffce.es`; se guarda el destino.
- **Qué guarda**: nombre oficial (según la RFEF), territorio, URL final, título de la página, ficha RFEF, fecha y método de comprobación, y enlaces por tipo (fútbol sala, normativa, circulares, competiciones, licencias, formación, selecciones, disciplina) **solo cuando la propia web los muestra**. Si no se vio, no se rellena: «ninguno localizado» no significa que no exista. Madrid, País Vasco y Navarra tienen pocos o ningún enlace por tipo con la lectura automática.
- **Restricciones**: una fuente «verificada» exige fecha y método (base de datos); los enlaces se validan (tipo permitido, http/https). Lo leen todos los usuarios activos; solo administración actualiza (botón «Comprobada hoy»); cambios en la auditoría.
- **Dónde están los datos**: `sql/semilla_fuentes_federativas.sql` (catálogo de referencia, como las demás semillas; no va en las migraciones para que una restauración de copia no choque). En Supabase real hay que aplicarlo después de las migraciones.
- **Uso**: pantalla «Fuentes oficiales» (Herramientas). El flujo es abrir el documento en su web, descargarlo y subirlo al Centro de documentos como fuente externa (con enlace y fecha de consulta).

### Pruebas
Base de datos 238; unitarias 19; pantallas 77 + 2 saltadas (3 nuevas en `fuentes.test.jsx`). El directorio se vio con las 20 filas en el navegador de escritorio.

### No probado / límites
- **Condiciones de uso y de acceso automatizado** de cada web: no se han revisado. Este directorio solo enlaza; no descarga nada.
- Los enlaces profundos (circulares, normativa) de las webs «pnfg» son identificadores internos de su plataforma y **pueden cambiar**; la fecha de comprobación lo señala.
- No se abrió cada enlace profundo para comprobar su contenido, solo que la web los mostraba.
- No hay seguimiento periódico ni alertas: requieren un servicio externo con cuenta y mantenimiento (después de Supabase).
- Móvil, teclado, impresión; Supabase real.

### Incidencia de prueba (no del código)
En el navegador, la carga se quedó en «Cargando…» durante minutos porque quedaba abierta una pestaña antigua que competía por la misma base local. Al cerrarla funcionó. Conviene tener una sola pestaña de la aplicación abierta.

## 21. Organización configurable, espacio personal y sugerencias por reglas (21-11-2026, migración 39)

Tercer y cuarto paso del plan de `docs/05`. Una sola organización (decisión del usuario); **sin IA**.

- **Organización** (pantalla en Coordinación, solo administración): nombre, lema, color principal y de acento, secciones visibles y nombres de secciones. Se aplica a todos: variables CSS de la cabecera, título de la pestaña, menú, migas. El color principal debe tener **contraste ≥ 4,5:1 con el texto blanco** (WCAG; lo comprueba la pantalla y la base de datos). Perfil, Hoy, Resumen, Centro de posibilidades y Organización no se pueden ocultar. Ocultar una sección no borra datos. Una sola fila, con auditoría.
- **Hallazgo de identidad**: el CSS tenía el rojo `#C8102E` y el amarillo `#FFC400` fijos en la cabecera, aunque `docs/00` describe una identidad «tinta, marfil y coral». Esos colores recuerdan a los de la RFEF. Ahora son los valores **por defecto** y se pueden cambiar desde Organización; **el valor por defecto no se ha cambiado**: es decisión del usuario.
- **Espacio personal**: pantalla de inicio propia y hasta 8 favoritos (botón «☆ Favorito» en cada pantalla; aparecen arriba del menú). Solo los ve su dueño, ni administración.
- **Sugerencias por reglas** (Centro de posibilidades): borradores de convocatoria sin publicar, jugadores sin observar en 60 días (**supuesto ajustable**, no criterio de la federación), acuerdos y observaciones programadas vencidos, documentos propios pendientes, documentos aprobados sin vigencia comprobada, traspaso sin entregar y (administración) fuentes sin comprobar en 90 días. Solo recuentos, **nunca nombres de jugadores**; se calculan con los permisos de quien pregunta. Controles: abrir, posponer 7 días, «no es relevante», «no mostrar este tipo» y volver a mostrar. Están en la base de datos, no se aprenden de la conducta de nadie.
- **Qué puedes hacer según tu rol**: catálogo fijo de peticiones reales que abren la pantalla donde se hacen. **No es un asistente en lenguaje natural.**

### Error corregido durante el desarrollo
La primera versión de `sugerencias_para` no devolvía nada: la condición de exclusión daba NULL cuando no había fila de estado y NULL excluía la fila (lógica de tres valores). Lo detectaron las pruebas; se corrigió con `coalesce`.

### Pruebas
Base de datos 242 (4 nuevas); unitarias 22 (3 nuevas, contraste y tema); pantallas 84 + 2 saltadas (5 nuevas, incluida la aplicación completa con configuración, sección oculta, título cambiado y favorito). Navegador de escritorio: Centro de posibilidades con 3 sugerencias reales y cabecera con los colores por variables (idéntica a la original por defecto). No se probó guardar la configuración ni los favoritos en el navegador, solo en pruebas de pantalla.

### No hecho
- **Asistente de IA y OCR**: ver más abajo; esperan decisión.
- Logotipo propio, tipografía, campos personalizados, procesos configurables, panel de widgets, notificaciones.
- Móvil, teclado, impresión; Supabase real.
- Terminología a nivel de textos internos de cada pantalla (solo se renombran las secciones).

## 22. Capa de IA local y personalización completa (21-11-2026, migraciones 40 y 41)

Cumple el diseño de `docs/06` (solo proveedores **locales**, sobre documentos sin datos personales) y cierra la personalización de `docs/05`.

### Capa de IA (migración 40)
- **Desactivada por defecto.** Administración la activa en Organización: proveedor (ninguno u Ollama local), modelo, dirección **solo del propio equipo** (`http://localhost` o `127.0.0.1`; la base de datos rechaza cualquier otra) y límite diario por usuario. No existe ningún adaptador externo.
- **Documentos aptos**: una persona marca un documento «apto para IA» confirmando de forma expresa que no contiene datos personales. La base rechaza marcarlo si no está aprobado, es confidencial, tiene términos de salud o menciona jugadores por nombre; si pasa a confidencial, se revoca solo.
- **Único camino de datos**: `contexto_ia` devuelve fragmentos de documentos aptos, aprobados y visibles para quien pregunta; registra la operación (identificadores, no texto de preguntas ni respuestas) y aplica el límite. Sin fragmentos, **no se consulta al modelo** y se responde «no hay información suficiente».
- **Respuesta con citas verificadas**: el modelo debe devolver JSON con una cita literal por afirmación; la aplicación comprueba mecánicamente que la cita está en el fragmento. Lo que no se pueda citar sale como «no verificado»; lo confirmado lleva documento, versión, entidad, fecha, vigencia y, si es externo, enlace y fecha de consulta. Aviso permanente de que lo genera una IA.
- **Funciones**: preguntar a los documentos y resumir un documento apto (nivel 1). **No hay nivel 3**: la IA no crea, convoca ni cambia datos.
- **Error corregido**: el resaltado del fragmento dejaba marcas dentro del texto y habría invalidado citas legítimas; ahora el fragmento es texto literal (hay prueba).
- **Limitación conocida**: la búsqueda del contexto usa coincidencia por palabras (con prefijo); no entiende sinónimos ni conjugaciones distintas («inscripción» no encuentra «inscribirse»).

### Personalización (migración 41)
- **Logotipo** (PNG, JPEG o WebP hasta ~150 KB; SVG rechazado por poder llevar scripts) y **tipografía** (4 pilas del sistema, sin descargas). Se ven en la cabecera y la vista previa.
- **Campos personalizados del jugador**: definidos por administración (texto, lista, fecha, número, sí/no; el tipo no cambia; se desactivan, no se borran; máx. 30), rellenados en el expediente (pestaña Resumen) por quien puede editar al jugador y visibles para quien puede verlo. Sin datos de salud. **Entran en la exportación del titular y se eliminan en seudonimizar y borrar** (la prueba de guarda lo exige).

### Pruebas
Base de datos 252; unitarias 27; pantallas 102 + 2 saltadas. El proveedor de IA que usan las pruebas es un **doble de prueba** inyectado; el producto sin proveedor responde «no hay proveedor». Navegador de escritorio: Organización con logotipo, tipografía, campos personalizados e IA visibles para administración.

### No probado
- **Un modelo real**: no se ha probado con Ollama ni con ningún modelo; la **calidad en español con documentos federativos no está medida** (prueba del apartado 7 de `docs/06`, pendiente; los umbrales los fija el usuario).
- Que Ollama acepte las peticiones desde la aplicación (requiere `OLLAMA_ORIGINS` con el origen exacto).
- Subir un logotipo real desde el selector de archivos del navegador (en pruebas se simuló).
- Móvil, teclado, impresión; Supabase real.

### No hecho
- **OCR** (propuesta en `docs/06`, sin construir).
- **Propuestas de clasificación con IA al subir un documento.**
- **Asistente sobre fichas, informes o datos de jugadores**: excluido por decisión (datos de menores).
- **Procesos de trabajo configurables** (estados, flujos): implicaría cambiar las restricciones de varias tablas; no se ha tocado.
- Varias organizaciones; panel de widgets; notificaciones.

## 23. Lo que quedaba «no hecho» (21-11-2026, migración 42)

### Hecho
- **OCR local** (Tesseract.js 7.0.0, Apache-2.0; datos de idioma español `@tesseract.js-data/spa`, MIT). Lee **imágenes** (PNG, JPEG, WebP, BMP) y **PDF escaneados** (hasta 15 páginas, dibujando cada página y pasándola por el OCR). Todo corre en el navegador; el trabajador, el núcleo y el idioma se sirven desde la propia aplicación (`public/ocr`, 14 MB, copiados por `scripts/copiar-ocr.mjs` antes de `dev` y `build`): sin CDN. El texto queda marcado como OCR con su confianza media y un aviso de que **puede contener errores**; pasa por la revisión de una persona como cualquier documento.
  - Comprobado en el navegador de escritorio: una imagen generada con 4 líneas en español (con acentos) se reconoció con confianza 95 % y el texto coincidió con lo esperado, tanto llamando al motor como subiéndola al Centro de documentos. Es una **prueba de humo con texto limpio, no una medida de precisión**.
- **Clasificación con IA al subir** (nivel 2): propone entidad emisora, fecha, temporada, ámbito y tipo. Cada propuesta debe llevar una frase literal del documento; la aplicación comprueba que está en el texto y que el valor es coherente con ella (fecha, temporada, valores permitidos). Lo no comprobable se **descarta** y se muestra. Solo con IA activa y proveedor local; **no se usa** con documentos que mencionan jugadores por su nombre, tienen términos de salud o son confidenciales; el texto no se guarda ni se registra, y cuenta para el límite diario. El resultado rellena el formulario de revisión; no aprueba nada.
- **Parámetros de procesos**: administración fija los días sin observar (7–365) y los días para volver a comprobar una fuente (30–730); las sugerencias los usan. Ya no son supuestos fijos del desarrollador.
- **Panel personal**: cada usuario elige las tarjetas de «Hoy» (sugerencias pendientes y favoritos).
- **Avisos**: contador 🔔 en la cabecera con las sugerencias pendientes (solo dentro de la aplicación).

### No hecho (y por qué)
- **Asistente sobre fichas, informes o datos de jugadores**: excluido por decisión del usuario (datos de menores, pendiente de revisión del DPD). No se ha construido.
- **Varias organizaciones**: decidido que no hasta que exista una segunda real.
- **Flujos de estados configurables** (seguimiento, convocatoria, revisión de documentos): implican cambiar restricciones y reglas de varias tablas ya probadas; solo se han hecho configurables los umbrales.
- **Avisos por correo o notificaciones push**: necesitan un servicio externo; el 🔔 solo funciona con la aplicación abierta.
- **Un modelo de IA real**: sigue sin probarse (calidad en español, ver `docs/06`).

### Pruebas
Base de datos 255 (3 nuevas); unitarias 35 (8 nuevas: verificación de fichas y OCR puro); pantallas 116 + 2 saltadas (14 nuevas: clasificación, panel, OCR en la lectura con motor de prueba). El OCR **real** solo se ha comprobado en el navegador, no en pruebas automáticas.

### No probado / límites
- Precisión del OCR con documentos reales (escaneos torcidos, tablas, manuscritos, baja resolución): no medida. Solo se leen las primeras 15 páginas de un PDF.
- Que ninguna petición salga a Internet desde el trabajador del OCR: el registro de red del navegador solo mostró `localhost`, pero ese registro no lista lo que hace el trabajador por dentro. Falta una comprobación con la red cortada.
- Peso: el OCR añade 14 MB a la aplicación y tarda en cargar la primera vez (datos guardados luego en el navegador).
- Móvil, teclado, impresión; Supabase real.

## 24. Prueba de calidad con modelos locales reales (21-11-2026)

Informe completo en `docs/07_Prueba_de_calidad_IA.md`. Ollama 0.40.16 instalado en el equipo del usuario (winget) con `qwen2.5:3b` y `qwen2.5:7b`.
- Con documentos **ficticios**: el 7b acierta 8/8 preguntas, 4/4 sin respuesta y propone fichas útiles, a 20–50 s por respuesta en CPU; el 3b acierta 5/8 y no sirve para fichas. **Ninguno dio un dato falso como «confirmado»** tras corregir la verificación; los fallos son omisiones.
- La prueba destapó cinco fallos de la capa y se corrigieron (pregunta como afirmación, cifras de la pregunta, ausencias, **trampa de instrucciones que llegó a salir como «confirmada»**, recuperación que dejaba fuera datos). La verificación ahora exige cita-frase (≤ 400 caracteres), solape léxico con lo afirmado y relevancia con la pregunta.
- Límite abierto: en los resúmenes no hay pregunta para comparar; una frase trampa del propio documento podría presentarse como contenido (la persona ve la cita).
- Comprobado en el navegador: el adaptador habla con Ollama (origen `http://localhost:5173` permitido por defecto) y la pantalla del Centro de documentos responde con cita verificada.
- **No hay umbrales de aceptación**; los fija el usuario. La IA sigue **desactivada por defecto**.
- Pruebas automáticas: unitarias 39; la base de datos 255; pantallas 116 + 7 saltadas (la de calidad, que solo corre con `CALIDAD_IA_MODELO`).

## 25. Banco de calidad con carpeta, umbrales y revisión humana (22-11-2026)
- `app/tests-ui/calidad-ia/`: ejecutor (`banco.test.jsx`), módulo de evaluación puro con pruebas (`informe.js`, `tests/calidad-informe.test.mjs`), `umbrales.json` (los propuestos en `docs/08`), banco de ejemplo ficticio y `LEEME.md`. Scripts: `npm run calidad` y `npm run calidad:revisar`.
- **Reglas del veredicto**: un incumplimiento observado cuenta aunque haya pocas preguntas; un cumplimiento con pocas preguntas es «no concluyente»; los falsos «confirmados» solo los fija el juicio humano (fichero `revision-humana.tsv`); sin revisión completa no hay veredicto.
- **Hallazgo**: el 3b dio 15/16 aciertos en este banco frente a 5/8 en la pasada anterior (inestable; ver anexo de `docs/07`). Y una cita real puede respaldar otra cosa distinta de lo preguntado: solo lo ve una persona.
- Pruebas: unitarias 48 (9 nuevas del módulo de evaluación); el banco solo se ejecuta con `CALIDAD_IA_MODELO`.
- **Falta** (lo tiene que aportar el cuerpo técnico): los documentos reales sin datos personales y las ≥ 100 preguntas con respuesta conocida, más una persona que juzgue.

## 26. Plantilla de preguntas para el cuerpo técnico (22-11-2026)
- `app/tests-ui/calidad-ia/plantilla-preguntas.csv` (Excel, UTF-8, separador «;», con ejemplos marcados con #) y `GUIA-cuerpo-tecnico.md` (cinco pasos en lenguaje llano: documentos, documentos trampa, preguntas, comprobación y juicio de las respuestas).
- `npm run calidad:importar` (`scripts/calidad-importar.mjs`) convierte el CSV en `preguntas.json` y **valida**: respuesta esperada presente literalmente en los documentos, marcador de trampa presente en `trampa/`, documentos citados existentes, formatos de fecha y temporada, preguntas repetidas, datos prohibidos inútiles; y dice cuántas preguntas faltan para llegar a los mínimos de `docs/08` (100 en total, 50 con respuesta, 20 sin respuesta, 10 trampa).
- Comprobado: el banco de ejemplo exportado a CSV y convertido de vuelta da exactamente el mismo `preguntas.json`. Pruebas unitarias: 54 (6 nuevas).
- **Sigue pendiente de las personas**: los documentos reales, las preguntas y el juicio humano de las respuestas.
