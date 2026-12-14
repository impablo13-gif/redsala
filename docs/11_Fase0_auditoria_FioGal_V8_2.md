# Fase 0 · Auditoría de FíoGal (código en `Quinteto/`) · 11-12-2026

Etiquetas: **[Ejecutado]** comprobado hoy · **[Leído]** visto en código/docs hoy · **[No comprobado]**.
No se ha modificado ningún archivo de la aplicación. Solo se crea este documento.

## 1. Qué es hoy
Aplicación web de gestión de selecciones nacionales de fútbol sala. React 19 + Vite 8, ~10.200 líneas JS/JSX en `app/src` (50 ficheros), 43 migraciones SQL numeradas + sweep 99 [Leído]. La base de datos es **PostgreSQL real en WASM (PGlite) dentro del navegador**, persistida en IndexedDB (`idb://redsala-v27`), con RLS, auditoría y permisos escritos en SQL [Leído db.js:11]. **No hay servidor, ni cuentas reales, ni sincronización**: la sesión es emulada con `set_config('request.jwt.claim.sub')` [Leído db.js:60]. Los datos viven en el navegador de cada dispositivo.

Identidad inconsistente: carpeta `Quinteto/`, paquete `redsala-app`, marca «RedSala» en 27 ficheros de `src`, y la memoria del proyecto fija el nombre **FíoGal** (2026-11-02). El prompt V8.2 lo llama FioGal. Hay que fijar un nombre antes del rediseño.

## 2. Verificación ejecutada hoy
| Comprobación | Resultado |
|---|---|
| `npm test` (unitarias) | 58/58 [Ejecutado] |
| `vitest run` (UI, sin calidad-ia) | 120 OK, 2 omitidas [Ejecutado] |
| `db-tests` con `node --test` (RLS, permisos, auditoría, salud, IA, copias) | **262/262** [Ejecutado] |
| `vite build` | OK; aviso `eval` de pglite (terceros) [Ejecutado] |
| Bundle | `main` 2,2 MB, pglite wasm 8,9 MB + data 4,9 MB, pdf.worker 1,3 MB: carga inicial pesada, sobre todo en móvil [Ejecutado] |
| Calidad de IA con modelo real | no ejecutada [No comprobado] |
| E2E en navegador real, móvil real, accesibilidad auditada | no existen [No comprobado] |

## 3. Funcionalidad real (47 rutas en `rutas.jsx`)
- **Funciona y probado (SQL + pantalla):** base nacional de jugadores, filtros guardados, seguimiento, dorsal, límite de edad, selecciones, convocatorias, concentraciones, campeonatos, informes por jugador, modelo de juego/catálogo MDJ, ABP, porteros, tareas y sesiones, creador de tareas, pizarras 2D/3D, centro documental v2 con OCR local, fuentes federativas, traspaso de cargo, registro de accesos y consentimientos, copias y restauración, capa de IA con lista blanca.
- **Parcial:** panel de administración de usuarios (la BD lo soporta, falta UI); informes (sin editor con versiones); estadísticas de partido (dos enlaces externos «Toma de Datos» y «Análisis de Vídeo» delegan en otras apps); Salud y lesiones (migración 43 + pantalla, probado en local con datos sintéticos; faltan condiciones legales); IA Gemini (adaptador vía proxy escrito y probado con simulación, **sin proxy desplegado ni clave**).
- **Ausente:** autenticación real, multi-dispositivo, notificaciones, preparación física/RPE como módulo propio, multi-organización, cuentas de jugador/familia, importación real de Futgal, búsqueda semántica (RAG/vectores).
- **Documentación desactualizada:** `docs/01` aún dice «sin datos de salud»; `docs/09 §1` dice «sin Gemini»; ambas contradicen decisiones de 11-12 y el código (migr. 43, `crearGemini`). `docs/01` cuenta migraciones hasta 42.

## 4. Problemas estructurales (priorizados)
- **P0 · Los datos no existen fuera del navegador.** Cualquier jugador, informe o lesión se pierde al limpiar datos del navegador y no se comparte entre cuerpo técnico. Hay backup/restore (`db-tests/backup.js`) pero es manual. Sin Supabase no hay uso profesional.
- **P0 · Seguridad aún no es seguridad real.** RLS está bien diseñado y probado, pero con sesión emulada cualquiera puede elegirse usuario. Los permisos solo valen cuando la identidad venga de Supabase Auth (JWT firmado). Datos reales de menores o salud: **no** hasta entonces.
- **P1 · Peso y arranque.** ~16 MB de wasm/data + 2,2 MB de JS antes de usar nada; PGlite en cada dispositivo. Aceptable en escritorio; mala base para móvil en pabellón.
- **P1 · PWA a medias.** Existe `sw.js` (red primero, copia local) pero `index.html` no enlaza ningún `manifest`: no es instalable [Leído]. **Corrección (11-12, verificada en vista 375×812):** sí existe navegación móvil propia: barra inferior por rol (`nav.inferior`: Panel/Hoy/Semana/Informes + «Más», que abre el menú completo) y menú lateral deslizable. Pendiente de mejorar: la cabecera ocupa ~214 px (26 % de la pantalla) y el aviso rojo de entorno de pruebas otro cuarto; se pierde mucho espacio útil.
- **P1 · Navegación saturada.** 47 rutas en barra lateral con iconos Unicode; el prompt pide dashboards por rol y menos menús. Pantallas de 200–300 líneas JSX y `db.js` de 1.081 líneas → deuda de mantenimiento.
- **P2 · Identidad y nombre** (ver §1). **P2 · Estado en `localStorage`** (mapas, pabellón, continuidad) fuera del modelo de datos: no se sincronizará.
- **P2 · Accesibilidad:** 252 atributos `aria`/`role`, sin auditoría ni pruebas automatizadas.

## 5. Necesidades de usuario sin cubrir
Preparador físico (cargas, RPE, tests) sin módulo; fisioterapeuta con módulo nuevo y sin flujo de reincorporación; analista sin vídeo integrado; coordinador sin vista comparada de categorías con indicadores definidos; jugador/familia sin acceso; comunicación y avisos (convocatoria enviada, tareas pendientes) inexistentes; entrenador en pista sin vista móvil de bolsillo (dorsales, cambios, anotaciones rápidas).

## 6. Oportunidades de IA (sujetas a decisión legal)
Orden de coste/beneficio: (1) búsqueda y resumen sobre el centro documental (ya hay lista blanca y registro); (2) borrador de informe de jugador con datos autorizados; (3) avisos proactivos por reglas, sin IA (jugadores sin seguimiento, fichas incompletas, duplicados); (4) clasificación/extracción de documentos; (5) generador de tareas desde el catálogo MDJ. Bloqueante común: proxy servidor + verificar condiciones oficiales del nivel gratuito de Gemini + EIPD antes de enviar datos reales. Hasta entonces, solo sintéticos.

## 7. Prioridades visuales y móviles
1. Manifest + iconos para instalar; 2. navegación inferior móvil con 4–5 destinos por rol y «Más»; 3. dashboard por rol en lugar de 47 entradas; 4. tablas → tarjetas en <700 px; 5. carga diferida de PGlite/three/pdf/tesseract; 6. sistema de diseño con tokens (ya hay `tema.js`/`estilos.css`: reutilizar, no rehacer); 7. modo pabellón (alto contraste) ya existe: conservar.

## 8. Arquitectura futura propuesta (evolutiva, no reconstrucción)
Mantener React + Vite + SQL/RLS. Cambios:
- **Supabase** (Auth + Postgres UE, plan gratuito) ejecuta el mismo SQL (`aplicar_todo_en_supabase.sql` ya existe y se genera). PGlite se queda para pruebas y modo demo.
- Capa de acceso a datos única (hoy `db.js` consulta PGlite): interfaz con dos implementaciones (PGlite / Supabase) para migrar pantalla a pantalla.
- **IA**: proveedor intercambiable (ya: Ollama + Gemini vía proxy); proxy en función de servidor (plan gratuito) con la clave solo en servidor.
- **Multi-organización**: `org_id` + RLS; el usuario decidió el 21-11 «una organización», así que va después, no ahora.
- Salud: esquema separado, permisos propios, registro de lecturas, cifrado y retención; solo con autorización firmada (ya modelada en migr. 43).

## 9. Funcionalidades nuevas recomendadas (valor/coste)
1. Avisos por reglas (P2); 2. vista móvil de convocatoria/partido (P2); 3. perfil longitudinal visual del jugador sobre datos que ya existen (P2); 4. comparador de jugadores (P2); 5. módulo de carga/RPE **solo si** el usuario lo confirma, porque roza salud (P3); 6. búsqueda semántica sobre documentos (P3); 7. importación Futgal: no asumir API; empezar por documentos públicos subidos a mano con procedencia (P3); 8. mapas de talento y predictivos: P4, sin datos suficientes.

## 10. Hoja de ruta sin romper lo existente
| Fase | Contenido | Criterio de aceptación |
|---|---|---|
| A (P0) | Crear proyecto Supabase (**requiere autorización**), aplicar SQL, Auth real, invitaciones; capa de datos dual | Los 262 tests siguen en verde en PGlite; las mismas pruebas de permisos pasan contra Supabase de pruebas |
| B (P0/P1) | Panel de administración de usuarios; quitar sesión emulada del camino de producción | Un usuario sin rol no ve nada; alta/baja auditadas |
| C (P1) | PWA instalable + navegación móvil + carga diferida | Lighthouse PWA verde; arranque medido antes/después |
| D (P1) | Dashboards por rol y simplificación de menú | Cada rol ≤ 8 destinos principales |
| E (P2) | Avisos, perfil longitudinal, comparador | Pruebas de unidad + UI |
| F (P2/P3) | IA: proxy, búsqueda documental, borrador de informe | Pruebas de calidad con umbrales que apruebe el usuario (docs/08) |
| G | Legal salud/menores: consentimientos, EIPD, DPD | Aprobación de asesor antes de datos reales |

## Decisiones pendientes del usuario
1. **Nombre definitivo** (FíoGal vs RedSala) para unificar marca y código.
2. **Crear el proyecto Supabase** (gratuito, UE).
3. **RPE/carga física**: ¿dato de salud con autorización firmada, o planificación sin dato clínico?
4. Actualizar `docs/01` y `docs/09` a la realidad.

## Límites de esta auditoría
No se probó interfaz en móvil real ni con lector de pantalla; no se leyó cada pantalla línea a línea; calidad de IA y condiciones del nivel gratuito de Gemini sin verificar; `kb_search` no devolvió memoria previa para este proyecto (solo MEMORY.md y docs).
