# Fase 2 · Estudio: Gemini, Supabase y módulo de lesiones (11-12-2026)

Continúa `docs/09_Fase1_auditoria_prompt_V8_2.md`. Etiquetas: **[Fuente oficial]** leído en la web del proveedor vía búsqueda (no abierta la página completa); **[Foro]** mensaje de usuario, no oficial; **[Comprobado en código]**; **[No comprobado]**. Los precios y cuotas cambian: confirmar en la página en vivo antes de decidir.

## 1. Gemini API: lo que condiciona el uso con datos reales
- **Nivel gratuito: los datos se usan para mejorar productos de Google** (la tabla de precios marca «Used to improve our products: Yes» en gratuito y «No» en de pago) [Fuente oficial: ai.google.dev/gemini-api/docs/pricing].
- Las condiciones adicionales dicen que revisores humanos pueden leer entrada y salida del servicio gratuito (desconectadas de la cuenta) y **desaconsejan enviar información sensible, confidencial o personal** [Fuente oficial: ai.google.dev/gemini-api/terms].
- Las mismas condiciones dicen que **solo pueden usarse Servicios de Pago para poner clientes de la API a disposición de usuarios en el EEE, Suiza o Reino Unido** [Fuente oficial: ai.google.dev/gemini-api/terms]. RedSala se usaría en España. Cómo se aplica esa cláusula a una app interna es discutido en el foro [Foro]; no encontré aclaración oficial.
- Los límites gratuitos por modelo cambian a menudo; hay quejas de recortes recientes [Foro]. No se fijan cifras aquí.
- **Conclusión:** con 0 € no es defendible enviar datos de menores ni de salud a Gemini. Las llamadas con datos reales requieren nivel de pago (coste, lo que rompe el 0 €), contrato/DPA y EIPD. **Decisión de producto propuesta:** construir el adaptador Gemini **desactivado por defecto**; activable solo cuando el responsable (a) habilite facturación por su cuenta, (b) cierre el contrato de encargo y (c) apruebe la EIPD. Hasta entonces, Gemini solo con datos sintéticos y la IA con datos reales solo local (Ollama, ya implementado).
- Medidas de diseño que aplican siempre: lista blanca de campos por función, seudonimización (dorsal/id, nunca nombre ni fecha de nacimiento completa), permisos del usuario que consulta, registro de operaciones sin guardar el texto, salud hacia IA externa solo si la autorización firmada lo cubre expresamente (casilla propia).

## 2. Supabase
- Plan gratuito: 500 MB de base de datos por proyecto, 2 proyectos, 50.000 usuarios activos al mes, 1 GB de archivos, 5 GB de salida; **pausa el proyecto tras una semana de poca actividad** (se restaura, datos conservados 90 días) [Fuente oficial: supabase.com/pricing y kb]. Pro desde 25 $/mes sin pausa [Fuente oficial].
- **No comprobado:** copias de seguridad en el plan gratuito, región UE seleccionable, DPA firmable, cifrado y registros de acceso. Hay que verlo antes de guardar salud de menores.
- **Choque con el 0 €:** guardar datos de salud de menores en un servicio que se pausa solo y sin copias garantizadas no es aceptable en producción. Propuesta: **desarrollo y pruebas en gratuito con datos sintéticos; producción con datos reales solo cuando el responsable autorice el coste** (o aloje Postgres propio). La seguridad por filas actual es portable a cualquier Postgres.
- Autenticación: Supabase Auth (correo, Google, recuperación, verificación), invitación por administrador con registro cerrado, roles en tabla propia + `auth.uid()` en las políticas actuales. Sesiones y dispositivos: Auth no ofrece inventario completo; si se quiere, tabla propia de sesiones registrada por la app.

## 3. Estado real en el código para las secciones 5 y 24 del prompt
- **RPE/cargas:** cero coincidencias de «rpe» o «microciclo» en `app/src` [Comprobado en código]. Hay `sesion` y `sesion_tarea` (sql/01, 02) y `sesion_tarea_registro` (sql/32). Hay que **crear** el módulo; reutilizar `sesion`.
- **PWA/móvil:** **CORRECCIÓN (11-12-2026):** esta línea decía que no había manifest ni service worker y es falsa: `app/public` ya tiene `manifest.webmanifest`, `sw.js` (red primero, copia local de la propia app) e iconos, y `main.jsx` registra el service worker en producción. Mi búsqueda de archivos devolvió vacío por error y no la contrasté. Lo que sí faltaba era navegación inferior, indicador de conexión y paneles por rol (ver §11).
- **Bloqueo de salud:** `texto_sensible()` (sql/07) se usa en 114 puntos de 22 archivos [Comprobado en código]. Hay que **acotar** el cambio: la función sigue bloqueando en todo el sistema y solo el módulo de lesiones usa campos propios.

## 4. Diseño del módulo de lesiones con autorización firmada
**Principios:** minimización, salud en tablas y permisos propios, nada de salud fuera del módulo, todo acceso registrado.

**Tablas nuevas (propuesta, sin implementar):**
- `autorizacion_salud` (jugador, firmante y relación, finalidades marcadas por separado: `lesiones`, `compartir_disponibilidad`, `ia_externa`; fecha, vigencia, huella SHA-256 del documento firmado, `revocada_en`). El PDF firmado se guarda como documento confidencial con la huella ya existente en el centro documental.
- `zona_anatomica` (catálogo con lado, vista, región; ver §5).
- `lesion` (jugador, zona, lateralidad, fecha, tipo de lista cerrada, estado, restricción deportiva de lista cerrada, profesional).
- `lesion_seguimiento` (lesion, fecha, estado, nota breve, profesional) con historial inmutable.
- `ficha_disponibilidad` (derivada): **estado simple (disponible / limitado / no disponible) y fecha prevista**, sin diagnóstico. Es lo único que ve el seleccionador, y solo si la autorización incluye `compartir_disponibilidad`.

**Reglas en la base de datos (no en la pantalla):**
1. `insert` en `lesion` falla si no existe autorización vigente y no revocada para ese jugador y finalidad (función `autorizacion_vigente`).
2. Lectura de salud solo para roles sanitarios asignados a esa selección; cada lectura en `registro_acceso`.
3. Revocación: bloquea nuevas altas y lecturas; los datos existentes pasan a «bloqueados» hasta decidir conservación o supresión (plazos: por fijar con el asesor).
4. Menores: firma del tutor; qué edad permite consentir por sí mismo en salud lo valida el asesor, no lo resuelvo yo.
5. Sin autorización firmada el jugador no aparece en el módulo.
6. Salud nunca va a IA externa salvo casilla `ia_externa` y adaptador de pago activado (§1).

**Roles:** se añaden `medico` y `fisioterapeuta` (hoy no existen como roles de salud) con permisos separados del cuerpo técnico.

## 5. Cuerpo anatómico interactivo (secc. 24)
- Solución recomendada: **SVG 2D** propio con una región por zona (`<path id="zona_muslo_post_izq">`), vistas frontal/posterior, lateralidad por sufijo, foco por teclado y `aria-label`, texto e icono además del color. Ligero, 0 €, sin librería, reutilizable (ficha, módulo, dashboard).
- No usar 3D (three ya está para pizarras, pero el coste de mantenimiento y accesibilidad no compensa).
- **[No comprobado]**: no se ha buscado ninguna ilustración con licencia; no copiar la del ejemplo visual sin saber su origen.
- Prueba específica: cada región del SVG existe en `zona_anatomica`, izquierda y derecha no se cruzan, funciona con táctil y teclado, y no se expone contenido clínico a quien solo ve disponibilidad.

## 6. RPE, cargas y microciclos (resumen de diseño)
- `rpe_registro` (sesion, jugador, rpe 1–10, minutos, carga = rpe × minutos calculada, fecha). RPE es esfuerzo percibido, no diagnóstico; asociado a lesiones se trata como salud en informes combinados.
- Umbrales del semáforo: **configurables por el administrador, sin valores por defecto inventados**; se muestran con valor y etiqueta, no solo color.
- Microciclo: tablas `microciclo` y `microciclo_dia` con 0–2 sesiones por día y tipo de día (entreno, partido, recuperación, viaje, libre); reutiliza `sesion`.

## 7. Orden de implementación propuesto (cada paso funcional antes del siguiente)
1. **P0** Supabase de desarrollo + Auth + invitaciones, con RLS actual y pruebas de permisos (datos sintéticos).
2. **P0** Autorización firmada y su función de comprobación, con pruebas.
3. **P1** Lesiones + disponibilidad + cuerpo SVG, sobre el paso 2.
4. **P1** RPE/carga + semáforo configurable.
5. **P2** Microciclos flexibles.
6. **P2** Rediseño móvil/PWA y dashboards por rol.
7. **P3** Adaptador Gemini desactivado + contexto por función.

## 8. Decisiones que necesito del usuario
**Respuesta 11-12-2026:** punto 1 aceptado en principio («Sí, más adelante»): el pago de producción se autorizará cuando haya datos reales; hasta entonces 0 € y datos sintéticos. Puntos 2–4 sin responder.
1. **Coste de producción:** ¿se autoriza más adelante un Postgres/Supabase de pago (≈25 $/mes en Pro, a confirmar) cuando haya datos reales de salud? Sin eso, solo datos sintéticos.
2. **Gemini:** ¿se mantiene el adaptador desactivado hasta que haya facturación, contrato y EIPD, y mientras tanto IA local con datos reales?
3. **Roles sanitarios:** ¿médico y fisioterapeuta son personas distintas con acceso, o solo uno?
4. **Custodia de las autorizaciones** (federación o cuerpo técnico) y modelo del documento, que debe redactar un asesor.

## 9. Estado de implementación (11-12-2026, tras «no voy a gastar un euro… tú construye»)
Decisión del usuario: 0 € sin excepciones; Gemini y lesiones tienen que existir; autorización firmada obligatoria. Se construyó **todo en local, sin ningún servicio de pago ni cuenta nueva**.

| Pieza | Archivo | Estado |
|---|---|---|
| Autorización firmada, lesiones, seguimiento, disponibilidad, catálogo de 30 zonas, roles `fisioterapeuta` y `medico` | `sql/43_salud_autorizaciones_lesiones.sql` | Hecho. 7 pruebas nuevas en `db-tests/salud_lesiones.test.js`; suite completa 262/262 |
| Supresión y exportación del titular incluyen la salud; copia de seguridad la incluye | `sql/43` §7, `db-tests/backup.js` | Hecho y probado (la guarda existente lo exigía) |
| Cuerpo SVG interactivo + pantalla «Salud y lesiones» | `app/src/Salud.jsx`, ruta `salud` | Hecho. 3 pruebas en `tests-ui/salud.test.jsx` (una detectó un fallo real de selección de zona, ya corregido) |
| Gemini mediante proxy (clave solo en el entorno del proxy) | `app/src/ia.js` (`crearGemini`, `resumirSalud`), `app/scripts/proxy-gemini.mjs` | Hecho y probado **con respuesta simulada**. **No probado contra la API real** |
| Datos de salud hacia IA | `contexto_ia_salud` | Seudonimizado (sin nombre, mes en vez de fecha, sin notas libres); proveedor externo solo con la casilla `ia_externa` firmada |

**Cómo usar Gemini (sin gasto de dinero, bajo tu responsabilidad):**
1. Consigue tu clave y arranca el proxy en tu equipo (PowerShell): `$env:GEMINI_API_KEY = '<tu clave>'; node app/scripts/proxy-gemini.mjs` (escucha en `http://127.0.0.1:8787`).
2. Administración configura la IA con `guardarConfigGemini` (modelo y URL `http://127.0.0.1:8787`). La clave no se escribe en la aplicación, ni en la base de datos, ni en el repositorio.
3. El resumen de lesiones solo se ofrece a personal sanitario con autorización vigente y, para Gemini, con la casilla `ia_externa`.

**Riesgos que siguen abiertos (no los resuelve el código):**
- **Condiciones de Gemini sin pago:** según sus condiciones, el nivel gratuito usa los datos para mejorar productos y exige servicios de pago para usuarios del EEE. Enviar datos de salud de menores por ese nivel es un riesgo jurídico del responsable; las autorizaciones firmadas deben decirlo expresamente. El interruptor `ia_externa` por jugador permite que quien no lo firme nunca salga.
- **Producción con salud de menores:** Supabase gratuito se pausa por inactividad y no he comprobado copias ni región UE. Hasta decidirlo, solo desarrollo y datos sintéticos.
- **Copia de seguridad:** el mecanismo existente la cifra, pero ahora contiene salud: la gestión de la clave sigue sin resolverse.
- **Exportación del titular** (`exportar_jugador`) incluye la salud y la lee administración, que por lo demás no accede a ella; queda registrada como exportación.
- Texto de la autorización, edad de consentimiento en salud y plazos de conservación: los decide el asesor.
- Ilustración del cuerpo: figuras geométricas propias, sin licencias externas; el dibujo es esquemático y se puede sustituir manteniendo los identificadores de zona.
- Sin cuentas reales: la sesión sigue emulada (Supabase Auth, pendiente de que alguien cree el proyecto).

## 10. RPE, cargas y microciclos (11-12-2026)
Hecho en local, sin coste, reutilizando la tabla `sesion` (no hay un segundo modelo de sesiones).

| Pieza | Archivo | Estado |
|---|---|---|
| Microciclos de 1 a 21 días; cada día con su tipo (entrenamiento, partido, recuperación, viaje, libre, concentración); 0–2 sesiones por día (mañana, tarde o única); duplicar y plantilla | `sql/44_microciclos_rpe.sql` | Hecho. 6 pruebas en `db-tests/microciclos_rpe.test.js`; suite completa 268/268 |
| RPE (1–10) × minutos = carga interna; por jugador, solo por funciones, con registro de lectura; evolución individual; pendientes | `sql/44` | Hecho y probado |
| Semáforo configurable por la selección, **sin valores por defecto**: sin umbrales muestra solo el valor; siempre con símbolo, texto y valor (el color no va solo) | `sql/44`, `Microciclos.jsx` | Hecho y probado |
| Planificado frente a realizado por día (carga prevista = RPE previsto × minutos; real = media de los registros) | `resumen_microciclo` | Hecho y probado |
| Pantalla «Microciclos y carga»: semana en tarjetas por día, barras previsto/real, gráfica de carga total (Chart.js vía `Graficos.jsx`), registro de RPE por jugador, umbrales | `app/src/Microciclos.jsx` | Hecho. 2 pruebas de pantalla (una detectó una etiqueta de accesibilidad ambigua, corregida) |
| Supresión, exportación y copia de seguridad del titular incluyen el RPE | `sql/44` §3, `db-tests/backup.js` | Hecho; la guarda existente lo exigía |

**Quién puede qué:** RPE y cargas, solo seleccionador, ayudante o preparador físico de la selección (no analista, coordinación ni administración). Microciclos: los edita quien tiene `sesiones:editar`; los ve toda la selección. El analista ve la estructura del microciclo pero no las cargas.

**Límites conocidos (no se han resuelto):**
- Duplicar copia días, sesiones, tareas y conceptos (`sql/48`, 14-12-2026); no copia asistencia, RPE ni registro. Las sesiones de plantillas no salen en las listas de sesiones.
- Se puede mezclar «sesión única» con mañana/tarde en el mismo día desde la base de datos; la pantalla lo evita, la base de datos no.
- Los umbrales por defecto no existen a propósito: los fija el cuerpo técnico con su criterio; RedSala no propone cifras.
- No hay alertas automáticas ni avisos de registros pendientes fuera de la pantalla; hoy solo se cuentan los pendientes.
- Comparar entre microciclos y entre jugadores en una sola vista no está hecho; la evolución individual existe como función (`rpe_evolucion_jugador`) pero sin pantalla propia.
- No probado en un navegador real ni en móvil: solo jsdom. La experiencia móvil y la PWA siguen sin hacerse.
- RPE asociado a lesiones se trataría como salud en informes combinados; hoy no se cruzan.

## 11. Móvil y paneles por rol (11-12-2026)
**Ya existía** (no se ha tocado): manifest, iconos, service worker, menú lateral desplegable en pantallas estrechas, tamaños táctiles de 44 px (`pointer:coarse`) y el modo «Pabellón» de letra y botones grandes.

| Pieza | Archivo | Estado |
|---|---|---|
| Navegación inferior para una mano: 4 accesos por rol + «Más» (abre el menú). Solo en pantallas ≤ 900 px; marca la sección actual (`aria-current`) | `App.jsx`, `estilos.css` | Hecho y probado en jsdom |
| Indicador «En línea» / «Sin conexión · tus datos están en este dispositivo» (en móvil solo cuando no hay conexión) | `App.jsx` | Hecho. Es verdad porque los datos viven en el navegador; **no hay sincronización**, así que no existen los estados «sincronizando» ni «cambios pendientes» |
| Panel «Mi panel» por rol | `app/src/PanelRol.jsx`, ruta `panel` | Hecho. 5 pruebas en `tests-ui/panel-rol.test.jsx` |
| Microciclos, Salud y Mi panel **añadidos al menú** | `rutas.jsx` (`NAV`) | Hecho. **Corrige un fallo mío:** las secciones Microciclos y Salud existían pero no estaban en el menú, solo se alcanzaban escribiendo la dirección |

**Qué ve cada rol en «Mi panel»:** seleccionador/ayudante/preparador físico: microciclo en curso, carga prevista y real de hoy, RPE pendientes, gráfica de carga, disponibilidad del plantel (solo estado) y aviso si no hay umbrales. Fisioterapeuta/médico: lesiones en curso con zona, estado y restricción, y jugadores sin autorización vigente (sin RPE). Analista: accesos a informes y rivales (sin disponibilidad, salud ni cargas). Coordinación/administración: microciclo y día de hoy de cada selección (sin salud ni RPE).

**Límites conocidos:**
- No verificado en un móvil ni en un navegador real: solo jsdom. El diseño responsive y la navegación inferior no se han visto con los ojos.
- El rol del panel sale de los usuarios de demostración (`usuario.rol`); con cuentas reales habrá que derivarlo de `miembro`.
- El panel del fisioterapeuta y el de disponibilidad hacen una consulta por jugador (hasta 40) y **cada una queda en el registro de accesos**: abrir el panel genera muchas anotaciones. Habría que agruparlas o resumir en la base de datos.
- Sin alertas push ni avisos fuera de la aplicación; sin sincronización ni modo sin conexión de datos (la base es local).
- **FíoGal y RedSala son productos distintos** (aviso del usuario, 11-12-2026): FíoGal es `Plataforma/`; RedSala es `Quinteto/`. Sin embargo la aplicación de `Quinteto/app` muestra hoy «FíoGal» (título, manifest, cabecera, `tema.js`), y `src/marca.js` afirma que el usuario confirmó ese nombre el 11-12-2026. **No es un detalle de redacción: choca con `docs/00`** («identidad distinta de FíoGal»). **Resuelto después ese mismo día:** la aplicación de `Quinteto/` vuelve a llamarse RedSala (se mantiene la paleta azul que eligió el usuario) y FíoGal es `Plataforma/`; ver `docs/SEPARACION_FIOGAL_REDSALA.md`.

## 12. Configuración de Gemini en pantalla (11-12-2026)
Está en **Organización → Inteligencia artificial** (solo administración), junto a Ollama; no hay una pantalla paralela.

| Pieza | Archivo | Estado |
|---|---|---|
| Selector de proveedor con «Gemini (servicio externo, mediante tu proxy)»; campos modelo, dirección del proxy y límite diario; el guardado de Gemini usa `guardar_config_ia_gemini` (solo administración, `https` o el propio equipo) | `AsistenteIA.jsx` (`ConfigIA`) | Hecho y probado (4 pruebas en `tests-ui/config-gemini.test.jsx`) |
| **No hay campo para la clave**: vive solo en `GEMINI_API_KEY` del proceso del proxy; la pantalla lo dice y muestra la orden de arranque | `AsistenteIA.jsx` | Hecho |
| Aviso visible de servicio externo y de las condiciones de Google (nivel gratuito, EEE) | `AsistenteIA.jsx` | Hecho (es un aviso, no un bloqueo: la decisión es del usuario) |
| «Probar conexión»: el adaptador comprueba que el proxy **responde y tiene clave** (`GET /salud`), sin enviar nada a Google; antes bastaba con tener una URL escrita | `ia.js` (`crearGemini.disponible`), `proxy-gemini.mjs` | Hecho y probado |

**Sigue sin probarse:** una llamada real a la API de Gemini (no hay clave en el proyecto); el formato de petición está probado solo contra una respuesta simulada. Si falla con la clave real, el fallo estará en `aGemini`/`deGemini` del proxy.

## 13. Menú en seis zonas (12-12-2026, RedSala)
- Menú lateral: Hoy, Jugadores, Convocatorias, Entrenar, Competir y Gestión, plegables (solo se abre «Hoy» y la zona de la pantalla actual). «Coordinación» aparece además para administración y coordinación. Siguen las 54 secciones; `tests-ui/menu.test.jsx` comprueba que ninguna se pierde.
- La aplicación abre en «Hoy» (antes en el resumen federativo, que es de ámbito nacional) y «Hoy» tiene accesos a Sesiones, Carga y RPE y Convocatorias.
- Comprobado: 135 pruebas de pantalla, 59 unitarias, build y vista de 375 px. No probado en un móvil físico. La pantalla única de entrenamiento (asistencia, tareas y RPE juntos) no está hecha.

## 14. Entrenamiento de hoy y colores RFEF (12-12-2026, RedSala)
- Pantalla `entreno`: asistencia (vino / tarde / faltó, con motivo), RPE y tareas realizadas de una sesión. Tabla nueva `sesion_asistencia` (`sql/45`), solo para quien puede editar la sesión; incluida en supresión, exportación y copia de seguridad. El motivo es texto libre **sin filtro de salud** (decisión del usuario, 12-12-2026): puede contener datos de salud aunque no haya autorización firmada; su lectura queda registrada como «salud».
- Sin sesión hoy, se abre la de fecha más cercana.
- Colores RFEF (rojo `#C8102E`, amarillo `#FFC400`, códigos aproximados) en lugar del azul; iconos y favicon incluidos. La base local pasa a `redsala-v31`: lo anotado en la anterior no aparece en la nueva.
- No probado en un móvil físico.

## 15. Fin del filtro de salud en los campos (12-12-2026, RedSala)
- Decisión del usuario: `sql/46` deja `texto_sensible` sin efecto, así que cualquier campo de texto admite datos de salud, **sin autorización firmada** ni registro de lectura propio de salud. Se quitan las etiquetas «sin salud».
- Se conservan: el módulo de lesiones con autorización obligatoria, el bloqueo de documentos con salud como «aptos para IA» (`texto_salud`) y el aviso del Creador antes de enviar contexto a la IA. No he revisado que ningún otro texto libre pueda llegar a una IA externa.
- `docs/04` y `docs/09` aún describen la regla anterior. Antes de datos reales, el asesor de protección de datos debe revisar esto.
