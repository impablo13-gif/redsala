# Evolución de la plataforma: auditoría y decisiones (21-11-2026)

Responde a los dos encargos pegados: «Evolución estratégica» (personalización, independencia de la RFEF, IA, descubrimiento proactivo) y «Centro documental inteligente + buscador federativo». Este documento es la auditoría de partida y lo que hay que decidir **antes** de construir. No se ha implementado nada de estos dos encargos todavía.

Etiquetas: **[Comprobado]** visto en el código; **[Deducido]**; **[No comprobado]**.

## 1. Punto de partida real
- App React + Vite en el navegador, base PGlite (Postgres en WASM) en IndexedDB. **No hay servidor, ni cuentas reales, ni proveedor de IA** [Comprobado]. Supabase real está aplazado hasta revisar los datos de menores.
- 232 pruebas de base de datos, 14 unitarias, 69 de pantalla [Comprobado, 21-11-2026].
- **Importación documental: ya existe una primera versión** [Comprobado en `Documentos.jsx`, `lectura.js`, `sql/22`]. Lee de verdad TXT, MD, CSV, TSV, JSON, HTML, RTF (aprox.), DOCX, XLSX, PPTX, ODT, ODS y PDF con texto (pdf.js). Calcula huella SHA-256 (evita duplicados), clasifica con reglas (no IA), pasa por revisión humana antes de aprobar, bloquea datos de salud, guarda el original y tiene `version`/`reemplaza`. **No lee** PDF escaneado ni imágenes (sin OCR), DOC/XLS/PPT antiguos, ZIP ni carpetas completas; no hay estado de vigencia, entidad emisora ni búsqueda semántica.
- **IA: no existe ninguna.** La «clasificación» es por reglas y palabras clave.
- Marca: **RedSala**, sin siglas RFEF [Comprobado en `marca.js`, `docs/00`]. Solo 1 mención de «RFEF» en `app/src`.
- Dependencia de la RFEF que sí queda [Comprobado]: ~211 menciones en los SQL, casi todas en datos semilla (`03_semilla_estructura_contenidos_rfef.sql`: 125; `12_semilla_catalogo_mdj.sql`: 79). Es contenido metodológico y estructura de selecciones U-15…U-23, no identidad visual.
- **Una sola organización**: no hay tabla de organización ni `organizacion_id` [Comprobado]. Selecciones, categorías y roles están fijados en esquema y semillas.

## 2. Choques entre el encargo y lo ya decidido (hay que resolverlos, no esquivarlos)
1. **Datos de salud.** El encargo plantea un perfil médico/fisio/psicólogo con IA. La regla vigente (decidida por el usuario) es **no almacenar datos de salud en ningún punto**. Propuesta: mantenerla; permitir «personal sanitario» solo con documentos administrativos sin contenido clínico, o no incluirlo.
2. **IA y datos de menores con coste 0 €.** Enviar fichas de menores a un proveedor externo exige base jurídica, contrato de encargo y revisión del DPD (pendiente). Opciones realistas sin pago: IA **local** en el navegador/equipo (modelos pequeños: poca calidad en español) o IA **solo sobre documentación sin datos personales**. No se puede prometer uso gratuito ilimitado de un proveedor comercial.
3. **Fuera la RFEF vs. el uso real.** La plataforma nació para las selecciones nacionales. «Independiente hoy, adaptable mañana» es compatible: la RFEF pasa a ser una **organización configurada**. Pero eso exige el paso 4.
4. **Multi-organización.** Es un cambio estructural: añadir `organizacion_id` a prácticamente todas las tablas y reescribir las políticas de seguridad por fila (RLS) y las funciones de permisos. Riesgo alto de romper el aislamiento ya probado. Se puede hacer en pasos, pero no es «una función más».
5. **Monitorización de uso para sugerencias.** Ya existe la medición agregada sin identidad (migración 35). Aprender de «lo que hace cada usuario» exigiría guardar actividad por persona: choca con lo decidido y con la transparencia debida. Propuesta: sugerencias por **reglas sobre los datos** (cosas pendientes, sin observar, sin motivo), no por perfilado de personas.

## 3. Lo que sí es viable ya, con 0 € y sin servidor
| Pieza | Viabilidad | Nota |
|---|---|---|
| Configuración de la organización (nombre, colores, logo, terminología, módulos activos) | Alta | Tabla de configuración + variables de tema. Una organización |
| Panel de inicio por rol y accesos favoritos | Alta | Guardado por usuario |
| Campos personalizados con tipo fijo (texto, lista, fecha, sí/no) | Media | Tabla de definiciones + valores; sin romper claves |
| Importación: ZIP y carpetas, nueva importación sin duplicar | Alta | JSZip ya está; la huella evita duplicados |
| Estado de vigencia, entidad emisora, fechas y ámbito en documentos | Alta | Columnas + revisión humana |
| Búsqueda en documentación propia (texto completo) | Alta | Índices de texto de Postgres/PGlite |
| Comparar dos documentos propios, lado a lado con citas | Media | Diferencias de texto, sin «interpretar» |
| Sugerencias por reglas sobre datos (pendientes, caducados, sin observar) | Alta | Ya hay base: puntos ciegos, calidad de la red |
| OCR | Media | tesseract.js (libre) en el navegador; lento y con errores; hay que decir la fiabilidad |
| Directorio de fuentes federativas con enlaces **verificados** | Media | Hay que verificar cada web; no se inventan URLs |

## 4. Lo que NO se puede hacer hoy y por qué
- **Búsqueda en vivo en las webs de las federaciones**: un navegador no puede leer otras webs (bloqueo CORS) y no hay servidor. Haría falta un servicio propio (p. ej. función en Supabase o tarea programada), con cuenta, mantenimiento y respeto de las condiciones de cada web. Las webs cambian, algunas piden JavaScript o bloquean robots.
- **Seguimiento periódico de novedades y alertas**: necesita ese mismo servicio programado.
- **Comparar normativas «con interpretación»** entre federaciones: sin un modelo de IA fiable no es honesto; sí se puede ofrecer extracto y cita lado a lado para que lo valore una persona.
- **Asistente de IA que actúa** (crear informes, borradores de convocatoria): necesita proveedor de IA y capa de herramientas con permisos; no existe.

## 5. Propuesta de orden (incremental, cada paso probado antes del siguiente)
1. **Centro documental v2 (propio)**: ZIP/carpetas, entidad emisora, fechas, ámbito, vigencia, búsqueda de texto completo, comparador de versiones, cola de revisión. *Mayor valor, viable ya.*
2. **Directorio de fuentes federativas** con enlace oficial **verificado** y fecha de comprobación; el usuario puede añadir una URL y subir el PDF que descargue (queda como «documento de fuente externa» con su enlace y fecha de consulta, nunca mezclado con documentación interna).
3. **Configuración de organización** (identidad, módulos, terminología, panel por rol) sobre una organización.
4. **Sugerencias por reglas** y «Centro de posibilidades» conectado a datos reales.
5. **Capa de IA desmontable** (proveedor configurable, desactivable, sin datos personales por defecto), solo cuando el usuario decida proveedor y base jurídica.
6. **Multi-organización**: solo si hay una segunda organización real; es la pieza de mayor riesgo.
7. **Búsqueda federativa en vivo**: requiere servicio externo; después de Supabase.

## 6. Decisiones del usuario (21-11-2026)
Primero el centro documental v2 propio; IA solo sobre documentos sin datos personales (capa desmontable, aún no construida); una organización configurable, sin multi-organización por ahora; se mantiene la regla de no almacenar datos de salud. **Paso 1 hecho: ver `docs/03`, apartado 19.**

## 7. No verificado
- Direcciones web oficiales de las 19 federaciones: **no se ha comprobado ninguna**; no hay lista fiable en el proyecto. Se verificarán una a una antes de incluirlas.
- Condiciones de uso y política de acceso automatizado de cada web.
- Calidad real del OCR y de modelos locales en español con documentos federativos.
