# Bloque 3: calendario mensual de la selección (estilo Nexo)

Fecha: 15-12-2026. Estado: **aprobado**. Continúa los bloques [1](14_Diseno_interfaz_Nexo.md) y [2](15_Diseno_Hoy_como_Mi_Nexo.md).

## Para qué
Que el calendario de la selección se use como el de Nexo: se ve el mes de un vistazo, se pulsa un día y desde ahí se crea, se corrige o se quita lo que haga falta.

## Cómo está hoy
- «Calendario» de la selección (`cal`): un formulario y una tabla de eventos. No hay mes, ni edición, ni borrado, y no se ven las concentraciones, los campeonatos ni los partidos.
- «Calendario general» (`calgen`): ya tiene una cuadrícula mensual con todas las selecciones, pero solo para consultar.
- Importar calendario (`importar`): lee `.ics`; no se puede exportar.

## Objetivos y límites
- La pestaña `cal` pasa a mes en cuadrícula (lunes primero) con las flechas ‹ ›, botón «Hoy» y vista Mes / Lista.
- Muestra todo lo de la selección activa y lo federativo: eventos, concentraciones (varios días), campeonatos y partidos, con un color por tipo y leyenda.
- Pulsar un día abre su panel: lo que hay ese día (cada elemento enlaza a su pantalla) y el formulario de «Nuevo evento» con ese día ya puesto.
- Los eventos propios se pueden **editar** y **quitar**. Los que vienen de concentraciones, campeonatos o partidos solo enlazan a su pantalla.
- Los días con dos eventos de la misma selección que se pisan llevan ⚠ y lo explican en el panel.
- Botón «Exportar .ics» del mes visible, para pasarlo al móvil.
- El calendario general reutiliza la misma cuadrícula, sin cambiar lo que muestra.
- Sin tablas ni migraciones. Los permisos los sigue decidiendo la base de datos: quien no pueda editar recibe un aviso y no cambia nada.
- Fuera de este bloque: solapes entre selecciones (siguen en «Conflictos del calendario», solo nacional, para no mostrar compromisos ajenos), ensanchar el día de partido, tarjetas laterales del rival y de objetivos, y arrastrar eventos.
- Sería un fracaso: perder la tabla de eventos que hay hoy, o mostrar a un rol algo que su permiso no le deja ver.

## Alternativas
1. Añadir solo un mes de consulta a lo actual: poco cambio, no se opera desde él.
2. **Elegida:** mes operable con panel de día, reutilizando la cuadrícula del calendario general.
3. Calendario completo estilo Nexo, con edición arrastrando, tarjetas laterales y recurrencias: mucho más trabajo; se decide después de usar esta versión.

## Diseño

### Pantalla
```
‹  diciembre 2026  ›  [Hoy]   [Mes|Lista]   [＋ Evento]  [Exportar .ics]
● Concentración ● Entreno ● Partido ● Campeonato ● Viaje ● Reunión ● Entrega ● Otro
 L   M   X   J   V   S   D
 …  21  22  23 …   (⚠ en los días con solape)
┌ Lunes 21 de diciembre ────────────────────────────┐
│ 18:00 Sesión de seguimiento     [Editar] [Quitar] │
│ Concentración U-18 (varios días)  → Concentraciones│
│ ＋ Nuevo evento (21/12, 18:00)  Tipo  Título  Lugar │
└───────────────────────────────────────────────────┘
```
En móvil el panel va debajo de la cuadrícula y la vista Lista es la tabla actual.

### Datos
- Lectura: `calendarioGeneral(uid)` filtrada por la selección activa y los eventos federativos.
- Nuevas funciones en `db.js`: `actualizarEvento(uid, id, {tipo, titulo, inicio, fin, lugar})` y `eliminarEvento(uid, id)`. Si el evento está enlazado a una convocatoria o concentración y la base rechaza el borrado, se avisa («Este evento está enlazado; quítalo desde su convocatoria») sin cambiar nada.
- Creación: `crearEvento`, como ahora.

### Código
- Nuevo `app/src/calendario.js`, funciones puras: `celdasDelMes(anio, mes)`, `elementosDelDia(elementos, iso)`, `diasConSolape(elementos)` y `generarIcs(elementos, nombre)`.
- Nuevo `app/src/MesCalendario.jsx`: la cuadrícula, usada por `cal` y por `calgen`.
- `Selecciones.jsx`: el componente `Calendario` pasa a usar la cuadrícula, el panel de día y la tabla como vista Lista.
- `estilos.css`: leyenda, día seleccionado, panel y ⚠, con los estilos de los bloques anteriores.

### Comprobación
- Pruebas de las funciones puras: mes que empieza en domingo, febrero bisiesto, evento de varios días, evento a medianoche, solape y no solape, y `.ics` válido (cabecera, `UID`, escape de comas y saltos de línea, líneas de 75 bytes como máximo).
- Prueba de pantalla: crear un evento desde un día, editarlo, quitarlo; el rol sin permiso recibe aviso y el evento sigue; el borrado de un evento enlazado explica por qué no se hace; la tabla (vista Lista) sigue mostrando los eventos.
- `npm test`, `npm run test:ui`, `npm run build` y revisión a 1280 y 375 px.

## A criterio de quien lo construya
Colores de cada tipo (dentro de la paleta RFEF), iconos, redacción de avisos y medidas. La exportación `.ics` se puede dejar para el final del bloque si hace falta recortar.
