# Diseño de la capa de IA (21-11-2026)

**Estado (actualizado 21-11-2026): implementados los pasos 1, 2 y 4 con proveedor local (Ollama) y la lectura de documentos aptos; ver `docs/03`, apartado 22. Sin probar con un modelo real. Hechos también la clasificación al subir (paso 5) y el OCR local (paso 6), ver `docs/03`, apartado 23. Prueba de calidad con dos modelos reales hecha: ver `docs/07` (umbrales de aceptación pendientes del usuario).** Parte de las decisiones del usuario: IA **solo sobre documentos sin datos personales**, capa **desmontable**, presupuesto 0 €, sin datos de salud, sin decisiones deportivas automáticas. Etiquetas: **[Comprobado]** visto en el proyecto o en una fuente citada; **[Deducido]**; **[No comprobado]**.

## 1. Qué puede ver el modelo (y qué no)
**Permitido (lista blanca)**: texto de documentos del Centro de documentos que cumplan **todo** esto:
1. Estado «aprobado» y el usuario que pregunta ya puede verlos (políticas de fila actuales) [Comprobado: `doc_ver`, `confidencialidad`].
2. Marcados por una persona como «apto para IA» (campo nuevo, lo marca quien revisa; por defecto **no**).
3. No pueden marcarse aptos si el análisis ya hecho al subirlos detecta jugadores mencionados por nombre (`metadatos.jugadores_mencionados` no vacío) [Comprobado que existe ese metadato] ni términos de salud (ya bloqueados).
4. Nunca «confidencial».

**Prohibido siempre**: fichas, observaciones, informes, notas privadas, traspasos, convocatorias, motivos, scouting, feedback, estadísticas por jugador, cualquier tabla con `jugador_id`. Esto se hace cumplir **en la base de datos**, no en la pantalla: una única función `contexto_ia(...)` (no `security definer`, hereda los permisos del usuario) es el único camino de datos hacia el modelo.

## 2. Arquitectura desmontable
```
Pantalla ──> capa IA (cliente) ──> proveedor (adaptador)
                │                       ├─ ninguno (por defecto)
                │                       ├─ local en el navegador
                │                       ├─ local en el equipo (servidor propio)
                └─> contexto_ia() ──────└─ externo (bloqueado salvo decisión expresa)
```
- **Interfaz única del adaptador**: `disponible()`, `generar({instrucciones, fragmentos, pregunta})`. Cambiar de proveedor = escribir otro adaptador; la lógica de negocio no lo conoce.
- **Configuración** (administración, una fila, con auditoría): proveedor, modelo, `activa` (interruptor general), `permitir_externo` (falso por defecto), límite diario de operaciones. Con `activa = false` o sin proveedor, **todas las funciones de IA desaparecen** y la aplicación funciona igual que hoy.
- **Estado honesto**: sin proveedor la pantalla dice «no hay proveedor de IA configurado»; no se muestra ninguna respuesta simulada. Los dobles de prueba (proveedor falso) existen solo en las pruebas automáticas.

## 3. Qué haría (por niveles)
| Nivel | Función | Entradas | Salida | Control humano |
|---|---|---|---|---|
| 1 Consulta | Responder preguntas sobre los documentos aptos | Fragmentos recuperados por la búsqueda de texto completo **ya existente** | Respuesta con citas | Ninguna acción; solo lectura |
| 1 Consulta | Resumir un documento apto | Texto del documento | Resumen etiquetado «síntesis» | — |
| 2 Asistencia | Proponer entidad emisora, fecha, ámbito y tipo al subir | Texto extraído del documento (sin jugadores) | Propuesta en la **cola de revisión actual** | Una persona acepta o corrige antes de guardar |
| 2 Asistencia | Contrastar dos fragmentos (qué dice cada uno) | Dos fragmentos citados | Tabla «dice A / dice B» | Sin conclusión de cuál prevalece |
| 3 Acción | **Ninguna.** No crea, convoca, descarta, publica ni cambia datos | — | — | — |

## 4. Contrato de respuesta (lo que lo hace fiable)
1. **Sin recuperación, no hay llamada**: si la búsqueda no devuelve fragmentos, la respuesta es «no hay información suficiente en los documentos disponibles» **sin consultar al modelo**.
2. El modelo recibe solo los fragmentos y la instrucción de responder **únicamente** con ellos y de citar el número de fragmento.
3. **Verificación en la aplicación**: toda cita que el modelo devuelva se comprueba como texto literal dentro del fragmento citado; si no está, la afirmación se marca «no verificada» o se descarta. Es una comprobación mecánica, no otra IA.
4. La respuesta se presenta separada en **«confirmado en la fuente»** (citas verificadas), **«síntesis de la IA»** y **«no verificado»**. Cada cita muestra documento, versión, entidad, fecha, vigencia y, si es externo, enlace y fecha de consulta (todo ya está en la ficha del documento).
5. Aviso permanente: «generado por IA; compruébalo en el documento original». Nunca se presenta como normativa oficial.

## 5. Registro y privacidad
- Tabla `ia_operacion`: usuario, momento, proveedor, modelo, tipo, **identificadores** de los documentos usados, tamaño aproximado, si la persona aceptó el resultado. **No se guarda el texto de la pregunta ni de la respuesta** (podrían contener datos personales); sí un resumen técnico del fallo si lo hubo.
- Con proveedor **externo** (deshabilitado por defecto): solo si `permitir_externo` está activo, el documento está marcado apto y se muestra al usuario un aviso de que el texto saldrá del equipo. Requiere antes base jurídica, contrato de encargo y revisión del DPD (pendiente). Hasta entonces **no se implementa ese adaptador**.
- Los fragmentos nunca incluyen metadatos de personas (usuario que subió, etc.).

## 6. Opciones de proveedor con presupuesto 0 €
| Opción | Datos | Coste | Lo comprobado | Lo no comprobado |
|---|---|---|---|---|
| **Modelo en el navegador** (WebLLM o Transformers.js, WebGPU) | No salen del equipo | 0 € | WebLLM usa WebGPU y ofrece API tipo OpenAI; un modelo de ~1.000 millones de parámetros ocupa unos 750 MB y uno de 7.000 millones ~4 GB (cuantizados, guardados en IndexedDB) según una guía; requiere navegador reciente con WebGPU ([arXiv](https://arxiv.org/html/2412.15803v1), [Intel](https://www.intel.com/content/www/us/en/developer/articles/technical/web-developers-guide-to-in-browser-llms.html), [DEV](https://dev.to/pockit_tools/running-llms-in-the-browser-webgpu-transformersjs-and-chromes-built-in-ai-explained-5g18)) | **Calidad en español** con documentos federativos; qué modelos concretos hay disponibles hoy; rendimiento en los equipos reales del cuerpo técnico |
| **Servidor local en el equipo (Ollama)** | No salen del equipo | 0 € | Requiere instalarlo y permitir el origen de la aplicación con `OLLAMA_ORIGINS`; **no usar `*`**, porque permitiría que cualquier web visitada hable con él ([guía](https://objectgraph.com/blog/ollama-cors/), [otra](https://www.simplified.guide/ollama/origins-set)); fuentes de terceros, no la documentación oficial | Facilidad real para el personal no técnico; modelos y rendimiento |
| **API externa gratuita o de pago** | Salen del equipo | Cuotas o pago | — | Condiciones, cuotas y residencia de datos **no investigadas**; no se promete uso gratuito ilimitado |

**Recomendación**: primero el adaptador «navegador» o «Ollama» **solo sobre documentos aptos**, tras una **prueba de calidad** (sección 7). Si la calidad en español no es aceptable, la conclusión honesta es que con 0 € no hay IA útil todavía, y la aplicación sigue sin ella.

## 7. Cómo se decide si sirve (evaluación antes de publicar)
Conjunto de preguntas con respuesta conocida sobre documentos normativos reales **sin datos personales**, y se miden: (a) porcentaje de citas que existen literalmente; (b) porcentaje de veces que responde «no hay información» cuando no la hay; (c) errores en fechas, cifras y plazos; (d) revisión humana del español. **Los umbrales de aceptación los fija el usuario**; no se inventan aquí. Si no se alcanzan, no se activa.

## 8. OCR (mismo marco: local, revisable)
Tesseract.js es Apache-2.0; el idioma se distribuye aparte (`spa`) y por defecto se descarga de un CDN, pero puede servirse desde el propio sitio con `langPath` ([documentación](https://cdn.jsdelivr.net/npm/tesseract.js@7.0.0/docs/faq.md)). Propuesta: alojar `spa.traineddata.gz` en la aplicación (sin llamadas a terceros), ejecutarlo en un worker y dejar el texto en la **cola de revisión** con la etiqueta «OCR, puede contener errores». No comprobado: licencia exacta del dato de idioma español, tamaño y precisión en documentos escaneados reales.

## 9. Riesgos
| Riesgo | Mitigación |
|---|---|
| Respuestas inventadas | Sin recuperación no hay llamada; citas verificadas literalmente; etiquetas de certeza |
| Fuga de datos personales | Lista blanca por base de datos; documentos con jugadores no pueden ser aptos; nada de fichas |
| Cita de un documento derogado | Se muestra la vigencia; «sin comprobar» se avisa; no se deduce vigencia |
| Falsa sensación de oficialidad | Etiqueta permanente; propio ≠ oficial |
| Dependencia de un proveedor | Adaptador intercambiable; interruptor general |
| Mala calidad en español | Prueba previa con umbral del usuario; si falla, no se activa |
| Equipos sin WebGPU o lentos | Detección y mensaje; sigue funcionando sin IA |
| Prompt injection desde un documento subido | El texto del documento va como dato, nunca como instrucciones; sin acciones de nivel 3; la salida se muestra, no se ejecuta |

## 10. Orden de construcción (si se aprueba)
1. Migración: `ia_config`, `ia_operacion`, campo `apto_ia` en documentos, función `contexto_ia`; pruebas de que **no** devuelve nada con jugadores, confidenciales o sin permiso.
2. Capa cliente con adaptador «ninguno» y estado honesto; interruptor en Organización.
3. Prueba de calidad con el conjunto del apartado 7 (decide si se sigue).
4. Adaptador local elegido + contrato de respuesta con verificación de citas.
5. Propuestas de clasificación en la cola de revisión.
6. OCR local en cola de revisión.

## 11. Pendiente de decisión del usuario
- Proveedor a probar primero (navegador o servidor local) y en qué equipos.
- Quién fija los umbrales de calidad y quién marca un documento como «apto para IA».
- Si el asistente contextual (fichas de jugadores, informes) queda **fuera por ahora**, como está decidido, o se reabre tras la revisión del DPD.
