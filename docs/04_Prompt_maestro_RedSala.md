# RedSala · Motor de profundización profesional (12-11-2026)

Aplicación del prompt maestro al encargo «RedSala completa». El apartado 1 del prompt llegó sin rellenar; el usuario eligió como tarea «RedSala completa». Lo demás (rol, contexto, resultado, condiciones) se toma de lo ya acordado en el proyecto y se declara como tal; no se ha inventado nada nuevo.

**Escala de certeza usada:** [V] verificado en fuente consultada · [S] solo visto en resultados de búsqueda, texto oficial **no abierto** · [E] estado real del proyecto (docs/02 y 03) · [P] propuesta · [H] hipótesis.

---

## BLOQUE I. Diagnóstico inicial

**Qué se solicita.** Una plataforma profesional para las selecciones nacionales de fútbol sala de la RFEF en categorías de edad (U-15 a U-23), con presupuesto 0 €, sin datos de salud, con datos de menores, usada por un seleccionador que trabaja a distancia con pocas concentraciones y algún torneo al año. [E]

**Problema real.** Dar continuidad a un seguimiento que casi todo el año ocurre sin contacto con los jugadores, y poder defender cada decisión de convocatoria sin automatizarla.

**Qué falta en la formulación inicial.**
1. No hay definición de **quién es el responsable del tratamiento** (¿RFEF o federaciones territoriales?) ni de la base jurídica de tratar datos de menores. Es lo que más condiciona el despliegue real.
2. No hay **criterios de aceptación medibles** de «sirve al seleccionador» (hoy se prueba que funciona, no que se usa).
3. No hay **contraste con usuarios reales**: todo se ha probado con datos sintéticos y con el criterio del propio equipo de desarrollo.
4. No hay modelo de **sostenibilidad** (quién mantiene, quién paga el día que haya Supabase real u otro alojamiento).

**Complejidad.** Alta en tres ejes: normativa (menores), producto (usuarios muy distintos y poco tiempo) y deporte (criterios metodológicos que no son de quien programa).

---

## BLOQUE II. Las cinco preguntas

### 1. Profesionales de referencia

No se citan personas. Los cargos son genéricos del sector; que existan con ese nombre en la RFEF concreta **no está verificado** [H].

| Perfil | Aporta | Papel |
|---|---|---|
| Seleccionador / entrenador de selecciones | Qué decisión toma, con qué prisa y con qué información | Imprescindible (usuario principal) |
| Segundo entrenador, analista, preparador físico, entrenador de porteros | Lo que cada uno necesita ver y registrar | Imprescindible |
| Coordinación de selecciones / dirección técnica | Qué se exige para dar cuentas y qué ve cada rol | Imprescindible |
| Delegado de protección de datos (DPD) o asesoría jurídica en RGPD | Base jurídica, EIPD, derechos, retención | Imprescindible antes de datos reales |
| Responsable de seguridad de la información | Hospedaje, accesos, copias, incidentes | Complementario |
| Diseñador/investigador de experiencia de uso | Que se use en pabellón, móvil y con prisa | Complementario |
| Ingeniero de datos / arquitecto de base de datos | Esquema, permisos por fila, trazabilidad | Imprescindible (ya cubierto por el proyecto) |
| Metodólogo de fútbol sala (grupo de metodología de la RFEF) | Conceptos, modelo de juego, criterios | Especializado: **decide él**, no la plataforma [E: memoria «alcance fundamentos»] |
| Responsable de scouting territorial | Cómo se observa y se registra | Complementario |
| Auditor independiente / revisor externo de seguridad | Comprobar sin haber construido | Validación |
| Representante de familias o jugadores | Comprobar que lo que se tiene de ellos es proporcionado | Validación (ver bloque V) |

**Cómo deberían colaborar:** la plataforma recoge hechos; el grupo de metodología fija conceptos y modelo; el seleccionador decide; DPD y seguridad ponen límites; un revisor externo comprueba.

### 2. Cómo abordarían el trabajo

**A. Información que pedirían.** Quién es el responsable del tratamiento y quién el encargado; cuántos jugadores y cuántos usuarios por rol; qué datos se tratan hoy (hojas, mensajes, vídeo) y dónde; qué normativa interna de la RFEF y de las territoriales aplica; qué se hace ya con las convocatorias; calendario real de ventanas; presupuesto cero: qué alojamientos gratuitos admite la RFEF.

**B. Preguntas clave.**
- ¿Quién puede ver la ficha de un menor de 14 años y con qué consentimiento de quién?
- ¿Se pueden enviar convocatorias a clubes y familias? (hoy no, por ser cesión de datos de menores) [E]
- ¿Qué decisiones debe poder reconstruir el seleccionador ante una queja?
- ¿Cuánto tiempo conservar observaciones tras la edad límite?
- ¿Qué pasa cuando cambia el seleccionador?

**C. Investigación por iniciativa propia.** Marco de menores (art. 7 LOPDGDD) y listas de EIPD de la AEPD; Esquema Nacional de Seguridad; región de alojamiento de los datos; efecto de la edad relativa en fútbol sala; accesibilidad; funcionamiento sin conexión.

**D. Decisiones.** Dónde alojar; qué se exporta; qué se retiene tras una supresión; si las lecturas de observaciones/scouting/feedback/agenda pasan por funciones con registro y freno (**decisión pendiente del usuario** [E]); qué contexto de competición se muestra junto a minutos; notas privadas del seleccionador.

**E. Fases y entregables.** (1) Marco jurídico y EIPD preliminar; (2) piloto con usuarios reales en entorno controlado y datos sintéticos o mínimos; (3) alojamiento definitivo; (4) formación; (5) revisión externa; (6) uso en una ventana real; (7) evaluación y ajuste.

**F. Exigencias de aceptación.** Ningún dato de salud; ningún ranking ni alineación automática; todo dato con autor, fecha y fuente; todo acceso a datos de menores trazado; una supresión no deja residuos y se prueba; el seleccionador completa su tarea principal en pabellón con móvil en menos pasos de los que se fijen con él.

### 3. Material original de partida

| Necesidad | Fuente primaria | Estado |
|---|---|---|
| Consentimiento de menores | LOPDGDD (LO 3/2018), art. 7: 14 años; menores de 14 por titular de patria potestad o tutela | [S] resultados de búsqueda y una infografía de la AEPD; **no abierto el BOE consolidado** |
| Cuándo hace falta EIPD | Lista de la AEPD de tratamientos que la exigen (art. 35.4 RGPD): se exige con dos o más criterios; incluye sujetos vulnerables con datos de menores de 14 años | [S]; documento oficial indicado por la propia búsqueda: `aepd.es/media/criterios/listas-dpia-es-35-4.pdf`, **no abierto**; no se ha confirmado que la lista de 2019 siga vigente sin cambios |
| Seguridad | Real Decreto 311/2022 (ENS), BOE-A-2022-7191 | [S]; es seguro que alcanza al sector público; **si alcanza a la RFEF** (entidad privada con funciones delegadas) no consta y hay que pedir criterio jurídico |
| Alojamiento y residencia de datos | Documentación oficial de Supabase sobre regiones y RGPD | [S]: elegir una región concreta de la UE; copias, registros y subencargados pueden afectar a la residencia; hay contrato de encargado disponible. **No abierto**; una de las páginas indicadas del tema afirma cosas de terceros no verificadas, ignoradas |
| Edad relativa | Estudios sobre fútbol sala: PMC7126250 (1.ª división española, patrón invertido en profesionales), PMC8194498 (Portugal), estudios brasileños en revistas | [S] solo resúmenes; **resultados contradictorios** según nivel y país |
| Límites de edad de cada campeonato | Bases de campeonatos CESA 2025/26 leídas; 2026/27 pendientes; verificado en fuente oficial solo U-19 UEFA (nacidos desde 2008) | [E] |
| Metodología | Apuntes RFEF Nacional A/B en disco E:; falta Nacional C | [E] |

**Laguna principal:** ninguna fuente primaria sobre **responsable del tratamiento y funciones de la RFEF y las federaciones territoriales** con menores. Sin ella, todo el plan jurídico es provisional.

### 4. Métodos y herramientas

| Método / herramienta | Quién | Para qué | Estado |
|---|---|---|---|
| Evaluación de impacto (EIPD) | DPD | Decidir si y cómo tratar datos de menores | [P] no hecha |
| Ingeniería de requisitos con usuarios reales | Investigador de experiencia | Convertir «útil para el seleccionador» en tareas medibles | [P] no hecha |
| Pruebas de uso con tareas cronometradas | Investigador + seleccionador | Comprobar que se usa en pabellón | [P] |
| Pruebas de base de datos (permisos por fila, supresión, exportación) | Ingeniería | Garantías técnicas | **Aplicado**: 222 pruebas [E] |
| Pruebas de pantallas automatizadas | Ingeniería | Que todas abran y los flujos funcionen | **Aplicado**: 52 pasan, 2 se saltan [E] |
| Mutación (reintroducir un fallo conocido) | Ingeniería | Comprobar que las pruebas detectan | **Aplicado** una vez [E] |
| Análisis descriptivo con tamaños mínimos declarados | Analista | Evitar tasas sin muestra | **Aplicado** [E] |
| Revisión externa de seguridad | Auditor independiente | Comprobar permisos y alojamiento | [P] |
| Análisis de efecto de edad relativa sobre la propia convocatoria | Analista | Mostrar sesgo del propio proceso | [P] recuentos, sin umbrales |

**Limitaciones declaradas:** ninguna de las pruebas actuales sustituye a usuarios reales; las pruebas automáticas no cubren aspecto visual, móvil táctil, teclado real, impresión, ni Supabase real. [E]

### 5. Qué diferencia un resultado excelente y quién lo comprueba

**Frente a un trabajo ordinario:** el excelente no solo funciona; deja rastro de cada dato (quién, cuándo, de qué fuente), prueba lo que afirma, declara lo que no sabe y no decide por el profesional.

**Tipos de validación (no confundir):**

| Tipo | Quién | Qué comprueba | Evidencia | Límite |
|---|---|---|---|---|
| Técnica | Ingeniería interna + revisor externo | Permisos, supresión, copias | Pruebas, informe del revisor | El revisor externo aún no existe |
| Operativa | Seleccionador y staff en una ventana real | Que se usa y ahorra tiempo | Tiempos y uso registrados | Aún sin hacer |
| Profesional/metodológica | Grupo de metodología de la RFEF | Conceptos y criterios | Acta | Los conceptos son borrador propio |
| Normativa | DPD o asesoría jurídica | RGPD/LOPDGDD; EIPD | Informe firmado | Aún sin hacer |
| Externa de usuarios | Representantes de jugadores/familias | Proporcionalidad | Consulta documentada | Opcional, recomendable |
| Certificación formal | Organismo acreditado | ENS u otras | Certificado | **No se afirma que exista ni que sea exigible** |

**Criterios de aceptación propuestos [P]** (los umbrales numéricos los fija el usuario; no se inventan aquí): cero datos de salud en el esquema y en las pruebas; supresión y exportación cubren todas las tablas con datos del jugador (ya con prueba que lo vigila); todo acceso a identidad de menores en registro; una tarea de «anotar observación» en pabellón dentro del tiempo que fije el seleccionador; informe del DPD favorable antes de datos reales; revisión externa sin hallazgos críticos abiertos.

---

## BLOQUE III. Hallazgos adicionales

**Necesidades no identificadas antes**
1. **Defendibilidad de la convocatoria:** guardar decisión, motivo libre y evidencias vistas (sin puntuación). Pendiente.
2. **Puntos ciegos del propio proceso:** distribución de convocados por trimestre de nacimiento, territorios, jugadores nunca vistos. Pendiente. La literatura muestra efecto de edad relativa pero **con resultados contradictorios** [S], por lo que debe mostrarse como recuento y nunca como conclusión.
3. **Notas privadas del seleccionador** separadas del staff. Pendiente.
4. **Traspaso de cargo** sin perder histórico. Pendiente.
5. **Medir uso real** (quién rellena qué). Pendiente.

**Riesgos**
- Datos reales antes de EIPD y de definir responsable del tratamiento.
- Alojar fuera de una región concreta de la UE sin analizar copias y subencargados [S].
- Una herramienta muy completa que nadie rellena da falsa seguridad.
- Primera carga de ~30 s en el navegador (base local) [observado 12-11].
- El estado de entrega (docs/02) sigue citando cifras antiguas en su cabecera: conviene revisarlo.

**Oportunidades.** Cero coste con PGlite local y Chart.js; mucho ya probado; el cuaderno de decisiones puede ser el mayor diferenciador.

---

## BLOQUE IV. Solicitud profesional optimizada (lista para copiar)

> **Rol.** Actúa como equipo de proyecto formado por: arquitecto de datos, especialista en protección de datos de menores (RGPD/LOPDGDD), investigador de experiencia de uso en deporte de alto rendimiento y analista de fútbol sala. Tu interlocutor es el seleccionador (usuario principal) y el grupo de metodología (autoridad sobre conceptos y modelo de juego).
>
> **Objetivo.** Llevar RedSala, plataforma de seguimiento para selecciones nacionales de fútbol sala (U-15 a U-23) de una versión local con datos sintéticos a un piloto controlado utilizable en una ventana real, sin ampliar el alcance de datos sensibles.
>
> **Contexto.** Seleccionador que trabaja a distancia, con pocas concentraciones y algún torneo; 0 € de presupuesto; sin datos de salud; sin rankings ni alineaciones automáticas; la Toma de Datos y Atalaya son herramientas externas que no se tocan; la categoría la marca la edad, y jugar en una selección superior se muestra como hecho; las decisiones de criterio las toma el grupo de metodología. Estado actual: ver `docs/02` y `docs/03` (222 pruebas de base de datos, 14 unitarias y 52 de pantalla; sin Supabase real).
>
> **Problema.** Dar continuidad al seguimiento y permitir defender cada decisión, cumpliendo la normativa de menores.
>
> **Alcance.** Incluye: marco jurídico preliminar y EIPD; cuaderno de decisiones de convocatoria; panel de puntos ciegos (recuentos); notas privadas; traspaso de cargo; métricas de uso; revisión del alojamiento. Excluye: datos de salud, puntuaciones automáticas, envío de convocatorias a terceros, cambios en la Toma de Datos.
>
> **Información a recopilar.** Responsable del tratamiento y funciones de la RFEF y las territoriales; roles y número de usuarios; flujos actuales; normativa interna; tiempos de las tareas de pabellón; límites de edad 2026/27.
>
> **Material original a consultar y declarar si no se pudo abrir.** BOE consolidado de la LO 3/2018 y del RD 311/2022; lista de la AEPD de tratamientos con EIPD obligatoria; documentación oficial del proveedor de alojamiento (región, subencargados, copias); bases de campeonatos 2026/27; estudios sobre edad relativa en fútbol sala con texto completo.
>
> **Metodología.** EIPD; requisitos con usuarios reales; pruebas de uso cronometradas en móvil y pabellón; pruebas automáticas y de mutación ya existentes; revisión externa de seguridad. Distingue siempre entre método investigado, propuesto y aplicado.
>
> **Procedimiento.** (1) Marco jurídico y EIPD; (2) decisiones pendientes con el usuario (lecturas con registro y freno; contexto de competición); (3) funcionalidades del Bloque III por orden de impacto; (4) piloto con datos sintéticos y después mínimos; (5) revisión externa; (6) ventana real; (7) evaluación.
>
> **Entregables.** Informe jurídico; EIPD; funcionalidades con pruebas; guía de uso de una página por rol; informe de piloto con tiempos y uso; lista de lo no probado.
>
> **Criterios de calidad.** Los de la sección «Criterios de aceptación» del Bloque II.5; cada afirmación con su certeza [V]/[S]/[E]/[P]/[H]; ningún umbral inventado (declarar el supuesto y dejarlo editable).
>
> **Validación independiente.** DPD o asesoría jurídica; revisor externo de seguridad; grupo de metodología para conceptos; seleccionador para uso real.
>
> **Limitaciones.** No afirmar certificaciones inexistentes; no dar por bueno lo que no se haya abierto; comunicar tiempos de carga y lo no probado.
>
> **Finalización.** Piloto ejecutado en una ventana real, informe del DPD recibido, revisión externa sin hallazgos críticos abiertos y lista de pendientes entregada al usuario.

---

## BLOQUE V. Justificación de la mejora

- **Añadido:** responsables, normativa de menores, validación independiente, criterios medibles, uso real, traspaso y notas privadas.
- **Corregido:** el encargo se medía por «funciona»; ahora se mide por «se usa y es defendible».
- **Profundizado:** la parte jurídica (antes implícita) y la parte operativa (antes sin usuarios reales).
- **Estándares:** certeza etiquetada por afirmación; umbrales numéricos en manos del usuario.
- **Diferencia con lo original:** pasa de «una plataforma» a «un piloto verificable con responsables».

---

## BLOQUE VI. Limitaciones y validación pendiente

- **No abiertos:** BOE (LO 3/2018, RD 311/2022), PDF de la AEPD y documentos de Supabase: lo escrito sobre ellos procede de resultados de búsqueda; **hay que contrastarlo con el texto oficial** antes de decidir.
- **No verificados:** que los cargos de la tabla existan con ese nombre en la RFEF; la vigencia de la lista de 2019 de la AEPD; si el ENS alcanza a la RFEF; los resultados de edad relativa (solo resúmenes y contradictorios).
- **Sin información:** responsable del tratamiento; presupuesto real de alojamiento; tiempos de las tareas actuales.
- **Validaciones durante la ejecución:** jurídica, técnica externa, operativa en ventana real, metodológica.
- **Nada de esto se ha ejecutado:** este documento es la definición del trabajo; no se ha aplicado ninguna de las propuestas [P].
