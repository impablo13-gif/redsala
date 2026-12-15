# Bloque 4: apunte rápido (estilo «Captura rápida» de Nexo)

Fecha: 15-12-2026. Estado: **aprobado**. Continúa los bloques [1](14_Diseno_interfaz_Nexo.md), [2](15_Diseno_Hoy_como_Mi_Nexo.md) y [3](16_Diseno_calendario_mensual.md).

## Para qué
Que apuntar algo cueste unos segundos y desde cualquier pantalla: una tarea para el cuerpo técnico, una observación de un jugador, o varias cosas dictadas de golpe. En Nexo es «Captura rápida» y la barra de tareas de «Mi Nexo».

## Qué hay ya en RedSala (se reutiliza)
- «＋ Observación» (lateral): ventana para anotar una observación de **un** jugador.
- «Notas de voz» (`#/voz`): graba o escribe, transcribe en el propio equipo, propone anotaciones (`proponer` en `extraer.js`) y guarda solo las que se marcan, como observación de un jugador o como acuerdo del cuerpo técnico.
- Acuerdos del cuerpo técnico (`crearAcuerdo`), que desde el bloque 2 salen en «Pendientes» de «Hoy».
- RedSala no filtra datos de salud en los campos de texto (decisión del 12-12-2026); eso no cambia. El bloqueo de salud hacia IA externa tampoco: el apunte rápido no usa ninguna IA, la transcripción es local.

## Objetivos y límites
1. **Barra de tarea en «Hoy»**: una caja «Apunta una tarea…» entre «¿Qué hago hoy?» y «Pendientes». Se escribe, se pulsa Intro y se crea un acuerdo a nombre de quien escribe, para la selección activa. Si el texto trae fecha («mañana», «el viernes», «el 20»), esa es la fecha de vencimiento; si no, queda sin fecha. Aparece al instante en «Pendientes».
2. **«＋ Apuntar» en el lateral** (sustituye al botón «＋ Observación»): una ventana con dos pestañas.
   - *Un jugador*: la ventana de observación de ahora, sin cambios.
   - *Varias cosas / voz*: la pantalla de «Notas de voz» en versión compacta, con las propuestas ya marcadas para guardar de un toque cuando el jugador está claro o es una tarea.
3. La pantalla «Notas de voz» sigue como está, con todos sus campos.
4. Sin tablas ni migraciones. Todo pasa por funciones que ya existen y por los permisos de siempre.
- Fuera de este bloque: foto adjunta, destinos nuevos (sesión, partido, calendario, diario), clasificación con IA, tareas con subtareas y notas, y recordatorios. Siguen siendo posibles más adelante.
- Sería un fracaso: que un apunte se guarde donde no debe o dos veces, o que la barra estorbe en el móvil.

## Alternativas
1. Solo la barra de tarea: poco, no cubre las observaciones ni el dictado.
2. **Elegida:** barra de tarea en «Hoy» y ventana «＋ Apuntar» que reúne observación y notas de voz.
3. Copiar la «Captura rápida» de Nexo con destinos nuevos y fotos: exige tablas y permisos nuevos y no encaja con lo que RedSala guarda.

## Diseño

### Pantalla de «Hoy»
```
┌ ¿Qué hago hoy? ───────────────────────────┐
└───────────────────────────────────────────┘
[ Apunta una tarea… («revisar vídeo del rival el viernes») ] [Añadir]
┌ Pendientes ───────────────────────────────┐
│ ☐ revisar vídeo del rival el viernes  18/12│
```

### Ventana «＋ Apuntar»
```
Apuntar   [Un jugador] [Varias cosas / voz]               ✕
● Grabar   Audio…   Idioma
Texto: «Hugo llegó tarde. Hay que pedir balones el lunes.»
☑ Observación · Hugo Demo 12 · «Hugo llegó tarde»
☑ Tarea · «Hay que pedir balones el lunes»  (vence lunes)
[Guardar 2]
```
Lo guardado sale de la lista, para que un fallo a medias no duplique nada. Si la base rechaza algo (por ejemplo por permisos), se avisa y el resto sigue marcado.

### Código
- Nuevo `app/src/apuntes.js`, función pura `tareaDeTexto(texto, hoy)` → `{ titulo, vence }` (usa `cuando` de `extraer.js`; el título es el texto recortado a 120 caracteres).
- `NotasAudio.jsx`: nueva propiedad `compacto`, que oculta el título y el subtítulo y deja las propuestas marcadas. Sin ella, todo igual que hoy.
- Nuevo `ApunteRapido.jsx`: la ventana con las dos pestañas; reutiliza `ObservacionRapida` y `NotasAudio compacto`.
- `App.jsx`: el botón del lateral pasa a «＋ Apuntar» y abre la ventana nueva.
- `Paneles.jsx` (`Hoy`): la barra de tarea.
- `estilos.css`: barra y pestañas de la ventana.

### Comprobación
- Prueba unitaria de `tareaDeTexto`: con fecha («mañana», «el viernes», «el 20»), sin fecha, texto vacío o muy largo, y un texto con dos fechas.
- Pruebas de pantalla: escribir una tarea en «Hoy» la crea y aparece en «Pendientes»; un rol sin permiso recibe aviso y no se crea nada; «＋ Apuntar» abre la ventana en sus dos pestañas; en «Varias cosas» se guardan una observación y una tarea de un texto con dos frases; si la base rechaza una anotación, se avisa y no se guarda.
- `npm test`, `npm run test:ui`, `npm run build` y revisión a 1280 y 375 px.

## A criterio de quien lo construya
Redacción de textos y avisos, iconos y medidas. Aviso corregido en la construcción: el ejemplo de fecha «el 20» solo se reconoce como «el 20 de diciembre» o «20/12». Si el micrófono no está disponible, la ventana lo dice y deja escribir.
