# Fase 1 · Auditoría de RedSala frente al Prompt Maestro V8.2 (11-12-2026)

Etiquetas: **[Comprobado]** ejecutado o visto hoy; **[Memoria/docs]** tomado de docs previos, no revalidado hoy; **[No comprobado]**.

## 1. Qué es RedSala hoy
- Carpeta `Quinteto/` (paquete `redsala-app`). React 19 + Vite 8, ~4.900 líneas JSX, 40 pantallas/módulos, 105 `create table` en el SQL consolidado, migraciones 01–42 [Comprobado].
- Datos: PostgreSQL real en WASM (PGlite) en el navegador, con RLS y auditoría. **Sin servidor, sin Supabase, sin Firebase, sin cuentas reales, sin Gemini** (la sesión es emulada con usuarios de prueba) [Comprobado: no hay referencias a firebase/gemini en `app/src`; docs/01 y docs/05].
- IA: capa desmontable con adaptador local (Ollama) sobre documentos «aptos» sin datos personales; sin umbrales de aceptación fijados por el usuario [Memoria/docs: docs/06–08].
- Gráficos: Chart.js vía `Graficos.jsx`. Pizarras 2D/3D (three). OCR local (tesseract.js).

## 2. Qué funciona (verificado hoy)
| Comprobación | Resultado |
|---|---|
| `npm test` (unitarias) | 54/54 OK |
| `vitest tests-ui` (sin calidad-ia) | 116 OK, 2 omitidas |
| `vite build` | OK (aviso `eval` en pglite, de terceros) |
| Pruebas de BD/RLS (`db-tests`, ~232 según docs) | **No ejecutadas hoy** |
| Calidad de IA con modelo real | **No ejecutada hoy** |

## 3. Matriz del prompt (sección 3) con estado real
| Área | Estado | Deficiencia | Prioridad |
|---|---|---|---|
| Jugadores / base nacional | Hecho y probado (SQL + pantalla) | — | — |
| Selecciones, convocatorias, concentraciones | Hecho (migr. 25, 26, 32–34) | revisar UX | P2 |
| Cuerpo técnico / roles | Roles y permisos en BD; panel de administración pendiente (docs/01) | Sin cuentas reales | P1 |
| Preparación física (RPE, cargas) | **No encontrado como módulo propio** [No comprobado a fondo] | Ausente | decidir |
| Lesiones y cuerpo anatómico | **No existe, y choca con regla vigente (sin salud)** | Ver §4 | decidir |
| Microciclos / sesiones | Entrenamiento.jsx y creador de tareas existen; microciclo flexible [No comprobado] | Por auditar | P2 |
| Informes | Existen (migr. 23, Informes.jsx) | Editor/versiones | P2 |
| IA | Local/Ollama, solo documentos aptos | Sin Gemini | decidir |
| Interfaz móvil / PWA | [No comprobado] | Por auditar | P2 |
| Autenticación | Emulada | Sin real | P1 |
| Firebase | Inexistente | Ver §4 | decidir |

## 4. Choques entre el prompt V8.2 y decisiones ya tomadas por el usuario
1. **Salud/lesiones/cuerpo anatómico (secc. 5.3 y 24, fisio, médico).** Decisión vigente: **no se almacenan datos de salud** (docs/01, docs/05 §6, memoria). Una ficha de lesiones, tratamiento y reincorporación es dato de salud de menores. Hace falta decisión expresa: mantener la regla, o cambiarla (implica RGPD art. 9, base jurídica, DPD, cifrado y permisos separados).
2. **Gemini (secc. 2).** Decisión vigente: IA **solo sobre documentos sin datos personales**, local; adaptador externo «no se implementa» hasta base jurídica y DPD. El prompt pide asistentes sobre jugadores, RPE y lesiones. Un adaptador Gemini sobre documentos aptos sí cabe en la arquitectura actual; sobre datos de menores, no. Condiciones del nivel gratuito: **[No comprobado]**; verificar en la documentación oficial si Google usa los datos del nivel gratuito para mejorar sus productos antes de enviar nada.
3. **Firebase (secc. 23) vs. Postgres/RLS/Supabase.** Todo el modelo de seguridad (RLS, ~232 pruebas, auditoría) está en Postgres. Pasar a Firestore obligaría a reescribir permisos y datos en reglas de Firestore. Alternativa que cumple el mismo objetivo (cuentas, multidispositivo, 0 €): **Supabase Auth + RLS existente** (ya previsto, plan gratuito, UE). Si se quiere Firebase igualmente, solo Authentication es acoplable sin tirar lo hecho. Límites Spark/Blaze actuales: **[No comprobado]**.
4. **Multi-organización / jugadores y tutores con cuenta**: aplazado por decisión; son menores con acceso, riesgo alto.

## 5. Lo que el prompt pide y sí encaja sin romper nada
Rediseño UX/UI y sistema visual; experiencia móvil/PWA (por auditar); dashboards por rol; microciclos flexibles; ficha integral de jugador sin campos clínicos; autenticación real; sincronización; indicadores de conexión. RPE y carga: es percepción de esfuerzo, pero roza la regla de salud; lo decide el usuario.

## 5b. Decisiones del usuario (11-12-2026)
- **Lesiones: sí se almacenan**, con **autorización firmada obligatoria**. Revoca la regla «sin salud» de 02/05-11. Condiciones por cerrar antes de construir: consentimiento explícito de tutores (menores), base jurídica del art. 9 RGPD, evaluación de impacto (EIPD) y DPD, permisos separados para salud, registro de lecturas, cifrado y política de conservación. Los textos legales no valen hasta que los apruebe un asesor.
- **Backend: Supabase** (Auth + Postgres/RLS existente) en lugar de Firebase; plan gratuito, región UE. Sin crear proyecto hasta que lo autorices.
- **Gemini también sobre datos** (interpretación de «Gemini sobre datos igual»): revoca «IA solo sobre documentos sin datos personales». Se mantiene la arquitectura de lista blanca (`contexto_ia`, permisos del usuario, registro de operaciones), ampliada por módulo. Antes de enviar datos reales: verificar en la documentación oficial las condiciones del nivel gratuito (uso de datos para mejorar el producto, residencia, retención), contrato de encargo y EIPD. Hasta entonces, solo datos sintéticos. Salud hacia IA externa: requiere autorización firmada que lo cubra expresamente.

## 6. Siguiente paso
No se ha modificado ningún archivo de la aplicación. Las decisiones de §4.1–4.3 y RPE condicionan todo el plan de la Fase 2.
