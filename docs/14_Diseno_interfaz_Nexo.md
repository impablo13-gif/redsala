# RedSala con el armazón y la operativa de Nexo

Fecha: 14-12-2026. Estado: **aprobado**.

## Para qué
Que RedSala sea operativa en el día a día: que se use como Nexo, sin perder ninguna función.

## Objetivos y límites
- Las 61 secciones actuales siguen existiendo, con las mismas direcciones (`#/…`).
- Mismos datos y permisos: no cambia la base de datos.
- Colores RFEF (rojo), no el azul de Nexo. RedSala sigue separada de FíoGal y del código de Nexo.
- Sin dependencias nuevas (los iconos `lucide-react` ya están instalados).
- No se publica en la web sin permiso.
- Sería un fracaso: que algo deje de encontrarse, o que solo cambien los colores.

## Alternativas
1. Solo aspecto: rápido, pero se usa igual.
2. **Elegida:** armazón de Nexo y después funciones por bloques. Conserva datos y permisos.
3. Partir del código de Nexo: obliga a rehacer datos y permisos por rol. Descartada.

## Bloque 1: armazón

### Lateral
De arriba abajo: marca, selección activa, buscar (Ctrl+K), favoritos, menú siempre desplegado y, al pie, «Ver como» con el rol, ＋ Observación, Pabellón, avisos, conexión y Perfil y permisos. Desaparece la banda roja superior. El aviso de datos inventados se queda, en una línea.

### Menú (17 entradas; las demás secciones son pestañas)

| Grupo | Entrada | Secciones (la primera es la propia entrada) |
|---|---|---|
| Operaciones | Hoy | hoy, entreno, panel, semana, desde, voz, posib |
| | Calendario | cal, calgen, importar |
| Equipo | Plantilla | jug, base, altas, puestos |
| | Seguimiento | agenda, red, ciegas, dash, decisiones |
| | Convocatorias | conv, conc |
| | Carga y salud | micro, salud |
| Competición | Campeonatos | camp, torneo |
| | Partidos | part, quint, traslado, tomaimp, toma ↗ |
| | Rivales | riv, plan |
| | Vídeo | clips, video ↗ |
| | Informes | inf |
| Metodología | Sesiones | ses, creador, bib, recom |
| | Pizarras | pizarras, abp |
| | Modelo | meto, mdj, ventanas, expet |
| Gestión | Cuerpo técnico | equipo, acuerdos, forma, traspaso |
| | Documentos | docs, fuentes |
| | Coordinación (solo nacional) | resumen, cumpl, confl, promo, impl, regis, entregas, uso, organiza |

Más «perfil» al pie del lateral. Total: 61.

Reglas: las secciones ocultas por la organización o sin permiso no salen como pestaña; si no queda ninguna, la entrada desaparece. Los títulos renombrados y los favoritos funcionan igual. Las secciones ↗ se abren en otra pestaña del navegador.

### Móvil
Barra superior fina (menú, marca, selección activa). El menú se abre como cajón y la barra inferior actual se mantiene. Las pestañas se desplazan en horizontal.

### Estilo
Tarjetas, espaciados, botones y pestañas como los de Nexo, con los colores actuales. Modo oscuro, modo pabellón e impresión siguen funcionando.

### Comprobación
`menu.test.jsx` pasa a exigir que cada sección esté en una sola entrada. Toda la batería (`npm test`, `npm run test:ui`, `npm run build`) en verde y revisión en navegador a 1280 px y 375 px.

## Bloques siguientes (cada uno se diseña y aprueba aparte)
2. «Hoy» como «Mi Nexo»: lo de hoy primero, panel de tarjetas y accesos directos.
3. Calendario mensual en cuadrícula, con edición al pulsar un día.
4. Barra de apunte rápido (observación, nota de voz, acuerdo) sobre los datos que ya existen.

## A criterio de quien lo construya
Iconos concretos, medidas y nombres de clases CSS.

## Plan del bloque 1 (aprobado el 14-12-2026)

Ejecución directa en la sesión.

1. `app/tests-ui/menu.test.jsx`: cada sección en una sola entrada (más `PIE`); 16 entradas sin ámbito nacional. Ver que falla.
2. `app/src/rutas.jsx`: `NAV = [grupo, [[etiqueta, Icono, ids]]]` y `PIE = 'perfil'`.
3. `app/src/App.jsx`: lateral con todos los controles, pestañas de la entrada activa y barra fina en móvil.
4. `app/src/estilos.css`: lateral sin cabecera, pestañas, tarjetas y móvil.
5. `npm test`, `npm run test:ui`, `npm run build` y revisión a 1280 y 375 px.

Casos que revisar: entrada con la primera sección oculta; entrada con todas ocultas; usuario sin ámbito nacional; desplegable del buscador dentro del lateral; lateral en pantallas bajas y modo pabellón.
