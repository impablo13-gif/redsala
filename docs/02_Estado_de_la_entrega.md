# RedSala · estado de la entrega (04-11-2026)

Todo lo marcado «probado» se ha ejecutado de verdad; todo es **local y con datos sintéticos** (PGlite en el navegador, no Supabase real).

## Cómo arrancarlo
```bash
cd RedSala/db-tests && npm ci && npm test      # 255 pruebas de base de datos
cd RedSala/app && npm install && npm test && npm run test:ui   # 54 unitarias + 116 de pantallas (2 se saltan: canvas)
cd RedSala/app && npm run build && npx vite preview --port 8780
```
Abrir `http://localhost:8780/` (app) y `http://localhost:8780/marca.html` (tablero de marca). Se regenera el SQL consolidado con `node sql/generar_aplicar_todo.mjs`.

## Hecho y probado
| Pieza | Qué hay | Pruebas |
|---|---|---|
| Carpeta nueva independiente | `RedSala/` con SQL, pruebas y datos copiados de Plataforma y renombrados (ids `u15…u21`, marca RedSala) | 140 heredadas siguen pasando |
| Identidad | Nombre, paleta, marca provisional, tablero (`docs/00`, `app/marca.html`) | Revisión visual |
| Base nacional (SQL, migración 21) | Territorio (federación, comunidad, provincia, municipio), nacionalidad, id federativo, nivel, competición, posiciones alternativas; scouting por jugador; observaciones (historial inmutable); filtros guardados privados | 6 |
| Documentos (SQL, migración 22) | Original + texto + huella SHA-256; revisión humana; duplicados; versiones; visibilidad; un texto con términos de salud no se aprueba salvo **confirmación expresa** de quien revisa de que son términos de un reglamento y no datos de una persona (se muestran los fragmentos y la confirmación queda en los metadatos y la auditoría) | 6 |
| Base nacional (pantalla) | Búsqueda rápida, 16 filtros avanzados combinables, filtros guardados, 6 vistas (tabla, compacta, tarjetas, por posición, por categoría, territorial), columnas configurables, orden, selección múltiple, comparación (2–4), CSV con aviso, expediente con 5 pestañas (resumen, deportiva, scouting, observaciones, historial), «sigo», límite de edad | Navegador: filtros, vistas, guardar/aplicar filtro, comparar, scouting, observación, salud rechazada, analista rechazado |
| Centro de documentos (pantalla) | Lectura completa en el navegador de **PDF con texto** (pdf.js; todas las páginas), TXT, MD, CSV, TSV, JSON, HTML, RTF (aprox.), DOCX, PPTX; clasificación **por reglas**; detección de categorías y de jugadores por nombre completo; vista previa; aprobar / rechazar / descartar; duplicados; versiones; búsqueda por contenido; descarga del original | Navegador: TXT, duplicado, salud, versión 2, búsqueda, **PDF reales de 4 y 53 páginas (108.655 caracteres leídos en ~1 s)**, aprobación con confirmación expresa de un reglamento que menciona «dotación médica»; Node: DOCX, PPTX y tres PDF |
| Informes del expediente (SQL 23 + pantalla) | 12 tipos; borrador privado del autor; cierre inmutable; corrección = versión nueva (v1, v2…) que conserva la anterior; autor, fecha, contexto, categoría, temporada, fuente, evidencias, observaciones y conclusiones; descarga en Markdown; sin salud | 6 + navegador: v1 cerrado → v2 → v3, analista solo ve cerrados y no crea, salud rechazada |
| Biblioteca de conocimiento (SQL 24 + pantalla «Metodología») | 40 conceptos de la taxonomía base (borrador propio) por 8 niveles, con filtros, ficha completa, prerrequisitos («requiere»), qué habilita, relacionados y **ruta de aprendizaje** calculada; el grupo de metodología crea, edita, relaciona y decide con acta; ciclos prohibidos | 5 + navegador: filtro por nivel, ruta de 26 conceptos, validación con acta, ciclo rechazado, alta de concepto, analista en solo lectura |
| Selecciones y convocatorias (SQL 25 + pantalla «Selecciones») | Espacio por selección (panel, convocatorias, calendario, cuerpo técnico, jugadores); eventos; convocatorias de tipo preselección / lista ampliada / definitiva con ciclo borrador → publicada → cerrada; jugadores con pertenencia vigente, estados (convocado, confirmado, suplente, reserva, baja…); en una lista publicada no se elimina a nadie (baja); derivar la lista siguiente; historial de cambios inmutable; justificaciones sin salud; historial de convocatorias del jugador entre categorías (pestaña del expediente); la cerrada no se modifica | 7 + navegador: lista publicada, alta y cambio de estado registrados, derivar, publicar y cerrar, analista rechazado, U-15 no ve U-18, coordinación ve todo, evento nuevo, historial en el expediente |
| Concentraciones (SQL 26 + pantalla) | Expediente por concentración: datos y logística (ubicación, instalaciones, alojamiento, transporte, material), convocatoria vinculada de la misma selección y sus convocados, programa diario (sesión, partido, reunión, comida, traslado…) con registro de lo realizado, incidencias que se resuelven con nota (no se editan ni borran), documentos aprobados vinculados y balance final; estados planificada → en curso → finalizada o cancelada (finalizar exige conclusiones; después no se añaden actividades ni cambian las fechas); sin datos de salud (ni restricciones alimentarias con motivo médico) | 8 + navegador: programa de 3 días, actividad añadida y marcada realizada, salud rechazada, incidencia resuelta, finalizar sin y con conclusiones, formulario bloqueado al finalizar, analista solo lectura, U-15 no ve las de U-18, documento aprobado vinculado |
| Campeonatos (SQL 27 + pantalla) | Expediente por campeonato (organizador, ámbito, país, sede, formato, normativa **resumida con su fuente**, observaciones y balance; solo se muestra lo registrado, no se inventa nada institucional); **límite de edad de la competición** (año mínimo de nacimiento con origen confirmado/supuesto y fuente, que fijan administración y coordinación; alimenta el marcador «fuera de edad» de la base nacional); fases con orden y fechas dentro del campeonato; clasificación transcrita con puntos calculados y comprobación PJ = G + E + P; partidos (reutiliza las tablas partido y rival) con resultado; convocatorias de la misma selección y documentos aprobados vinculados; incidencias que se resuelven; finalizar exige balance | 7 + navegador: lista con límite de edad, clasificación (fila incoherente rechazada, fila válida ordenada por puntos), resultado de un partido y partido nuevo con rival nuevo, límite 2010 confirmado (sin fuente rechazado) que marca a 4 jugadores U-18 como fuera de edad, el seleccionador no ve el formulario del límite, salud rechazada, finalizar sin y con balance, fases bloqueadas al finalizar, analista solo lectura, U-15 no ve U-18 |
| Seguridad | RLS en todas las tablas, privilegios de columna, auditoría, sin texto de salud, lectura de identidad solo por funciones con registro | Heredada + nuevas |

## Pendiente (no implementado)
- **IA**: no hay. La clasificación documental es por palabras clave.
- **Formatos sin lectura**: PDF escaneados (sin texto seleccionable; se detectan y se avisa, no hay OCR), DOC/XLS/PPT antiguos, imágenes, audio, vídeo. En los PDF las tablas pueden perder su estructura. Un documento de más de 400.000 caracteres no se puede aprobar (hay que dividirlo). XLSX y ODS/ODT tienen código pero **no se han probado**.
- **Incorporación estructurada**: al aprobar un documento queda clasificado y buscable, pero no se convierte aún en ficha de ABP, sesión, modelo de juego, informe vinculado al jugador, etc.
- **Autenticación real, panel de administración de usuarios/roles, Supabase.**
- **Informes**: sin exportación a PDF/Excel (solo Markdown), sin plantillas ni adjuntos de vídeo; informes colectivos, de partido, de rival y de campeonato aún no. **Editor interno de documentos** y **búsqueda global** pendientes.
- **Metodología**: faltan los apartados 1-21 del prompt como documentos propios (modelo de juego por selección, ABP con editor visual, metodología de entrenamiento), vínculos de cada concepto con tareas, vídeos y partidos, y la taxonomía está lejos de cubrir todo el juego (40 conceptos).
- **Convocatorias**: no validan aún los límites de lista de la normativa de cada campeonato (20, 12-14…; hay SQL heredado sin conectar), no hay envío de convocatorias a los jugadores ni a los clubes (sería una cesión de datos de menores), ni exportación a PDF. El calendario es una lista (sin vista mensual) y el alta de profesionales del cuerpo técnico espera al panel de administración.
- **Concentraciones**: no hay vista de calendario por día, ni control de asistencia por jugador, ni gestión de material con cantidades, ni presupuesto; los datos de contacto de familias y las necesidades médicas o alimentarias con motivo de salud no se almacenan por decisión (se gestionan fuera de la plataforma).
- **Campeonatos**: la clasificación se transcribe a mano (no hay conexión con ninguna federación ni con la UEFA); no hay cuadro de eliminatorias gráfico, ni estadísticas por jugador de cada partido (módulo de partidos pendiente), ni validación de la lista de campeonato frente a la normativa (límites de lista, cupos de clubes: SQL heredado sin conectar), ni mapa de calendario internacional. **Los límites de edad de cada campeonato los registra el usuario con su fuente; solo el U-19 Futsal 2026/27 de la UEFA (nacidos desde 2008) está verificado en fuente oficial (ver auditoria/07_Fuentes_limite_edad_categorias.md en la carpeta Plataforma).**
- **Módulos** de campeonatos, partidos/análisis de vídeo, rivales, preparación física, porteros y metodología (hay SQL heredado; falta interfaz nueva). Pizarras 2D/3D y Atalaya no se han copiado todavía.
- **Seguimiento territorial** con mapa; solo hay agrupación por comunidad.
- **Móvil/tablet**: el diseño es adaptable, pero no se ha probado en esos tamaños.
- **Límites de edad**: supuesto 2027 − N hasta que se registre cada competición (con fuente).
- **Marca**: «RedSala» sin comprobar en EUIPO/OEPM ni dominio.

## Decisiones tomadas
Producto nuevo en carpeta aparte; sin datos de salud; categorías U-15, U-17, U-18, U-19, U-21, U-23; porteros se mantienen; IA no se simula.

## Interfaz completa (actualización 05-11-2026)

Armazón inspirado en FíoGal: barra lateral por grupos, cabecera con «Selección activa» y «Ver como», secciones con título + subtítulo + tarjetas, menú móvil.

| Grupo | Secciones |
|---|---|
| Federación | Resumen federativo (solo admin/coordinación), Calendario general, Base nacional, Biblioteca de tareas |
| Mi selección | Hoy, Calendario, Plantilla y jugadores (con **dorsal** por temporada, único), Convocatorias, Sesiones, Concentraciones, Cuerpo técnico |
| Competición | Campeonatos, Partidos y estadísticas (incluye **Estadísticas Partido**: importa el .json y lo vincula por dorsal), Rivales y scouting, Plan de partido, Informes |
| Juego | Metodología, Modelo de juego, Balón parado (ABP) |
| Herramientas | Cuatro enlaces que abren otra herramienta en otra pestaña (direcciones en `app/src/enlaces.js`): Pizarras (:8766), Creador de tareas y sesiones (:8770, prompt para IA externa), **Toma de Datos**, **Análisis de Vídeo** (Atalaya, :8766); los locales requieren su servicio arrancado, Centro de documentos, Importar calendario (.ics) |
| Cuenta | Perfil y permisos |

Verificado: compila; las 18 secciones nuevas renderizan sin errores de consola como seleccionador U-18; dorsal se guarda y el duplicado se rechaza; sin desbordamiento horizontal a 375 px; suite de BD 187/187.
No verificado aún: flujos completos de cada formulario nuevo (editor de tareas, importar estadísticas con un .json real, cierre del plan de partido); los enlaces externos dependen de servicios fuera de este proyecto (Pizarras/Atalaya en localhost:8766).
Sin Supabase real ni inicio de sesión (decisión del usuario: primero la interfaz).

## Mejoras de campo (14-12-2026)
- Nuevas: modo pista, hoja de sesión en PDF y duplicar sesión (`Campo.jsx`); anotar tocando al jugador (`Busqueda.jsx`); alta por Excel/CSV, importación de Toma de Datos, del entreno al partido, revisar decisiones y observación a ciegas (`Mas.jsx`, `sql/47_mejoras_campo.sql`); notas de voz con Whisper local (`NotasAudio.jsx`, `public/modelos`, ~109 MB, se regenera con `npm run modelo`). Base local `redsala-v34`.
- Pruebas: 273 de base de datos, 61 de la app y 140 de pantallas (8 saltadas). Flujos probados en navegador a escritorio; anchura a 375 px.
- Sin probar: teléfono real (pitido, vibración, pantalla encendida, micrófono), impresión en papel, un Excel o JSON reales, galego, voz real. Las pantallas nuevas no tienen pruebas automáticas. No ejecutado en Supabase.
- Toma de Datos: entran goles, asistencias, faltas y tarjetas por dorsal; no minutos ni quintetos. Sigue siendo importación de archivo tras el partido, no en directo.
- Copia previa: `_respaldo_antes_9_mejoras/`.
