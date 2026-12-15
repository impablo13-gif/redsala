# Bloque 2: «Hoy» como bandeja de trabajo (estilo «Mi Nexo»)

Fecha: 15-12-2026. Estado: **aprobado**. Continúa el [bloque 1](14_Diseno_interfaz_Nexo.md).

## Para qué
Que al abrir RedSala se vea qué hay que hacer hoy y se pueda resolver desde ahí, en lugar de solo consultar cifras.

## Objetivos y límites
- La ruta `#/hoy` pasa de pantalla de consulta a bandeja: primero lo que hay que hacer, después el detalle.
- Sin tablas ni migraciones nuevas: todo sale de `panelHoy`, `resumenSemana` y `estadoAcuerdo`, que ya existen y respetan los permisos por rol.
- No se pierde nada de lo que muestra hoy: las seis tarjetas, las cifras, «Mi panel» y el aviso del modelo de juego se mantienen.
- Sin tareas propias con subtareas y notas (eso va con el bloque 4, la barra de apunte rápido).
- Sería un fracaso: una lista larga que tape lo urgente, o que un rol vea algo que su permiso no le deja ver.

## Alternativas
1. Reordenar lo que hay: muy poco cambio, pero sigue siendo de consulta.
2. **Elegida:** bandeja con lo existente.
3. Tareas propias como en Nexo: exige tablas y permisos nuevos. Pasa al bloque 4.

## Diseño

### Orden de la pantalla
1. Título y subtítulo, como ahora. Desaparece la fila de cuatro botones (ya están en el menú y las pestañas).
2. **¿Qué hago hoy?** Tarjeta con líneas que llevan a su pantalla. Solo salen las que tienen algo; si no hay ninguna: «Nada urgente hoy».
3. **Pendientes**, agrupados en Vencidas, Hoy, Próximos 7 días, Más adelante y Sin fecha.
4. Aviso del modelo de juego y «Mi panel», como ahora.
5. Cifras (jugadores, convocatorias, incidencias, revisiones, sesiones), ahora pulsables hacia su pantalla.
6. **Detalle:** las seis tarjetas actuales, sin cambios.

### Líneas de «¿Qué hago hoy?»
| Línea | Dato | Lleva a |
|---|---|---|
| «Hoy HH:MM · título» (uno por evento del día) | `panelHoy.proximos` con fecha de hoy | `cal` (o `entreno` si es entrenamiento) |
| «Concentración/Partido en N días» (≤ 30) | `panelHoy.concentracion` y próximos | `conc` o `part` |
| «N convocatorias en borrador» | `resumenSemana.borradores` | `conv` |
| «N revisiones vencidas» | `resumenSemana.vencidas` | `agenda` |
| «N observaciones en agenda esta semana» | `resumenSemana.agenda` | `agenda` |
| «N acuerdos vencen hoy o ya vencieron» | `resumenSemana.acuerdos` | `acuerdos` |
| «N incidencias abiertas» | `panelHoy.incidencias` | `conc` |

### Pendientes
Origen: acuerdos del cuerpo técnico en pendiente o en curso, observaciones de la agenda y revisiones de scouting con fecha. Cada fila indica su tipo, responsable y fecha, y enlaza a su pantalla. Los **acuerdos** llevan casilla «Hecho», que llama a `estadoAcuerdo(uid, id, 'hecho')`; si la base de datos lo rechaza por permisos, se avisa en pantalla y la fila no cambia. Si un dato no se puede leer con el rol actual, esa fuente se omite sin error.

### Código
- Nuevo `app/src/hoy.js`: funciones puras `lineasHoy(panel, semana, hoy)` y `agruparPendientes(items, hoy)`, con prueba propia en `app/tests/hoy.test.mjs`.
- `Paneles.jsx`: `Hoy` pasa a cargar también `resumenSemana` y a pintar el orden de arriba.
- `estilos.css`: tarjeta de líneas y grupos de pendientes con el estilo del bloque 1.

### Comprobación
- Prueba unitaria de las dos funciones: fechas límite (hoy, ayer, +7, +8, sin fecha), listas vacías y orden.
- Prueba de pantalla: aparece «¿Qué hago hoy?» con datos de prueba; marcar un acuerdo como hecho lo quita de pendientes; un rol sanitario no ve nada que no deba y la pantalla carga sin errores.
- `npm test`, `npm run test:ui`, `npm run build` y revisión a 1280 y 375 px.

## A criterio de quien lo construya
Redacción exacta de cada línea, iconos y medidas.
