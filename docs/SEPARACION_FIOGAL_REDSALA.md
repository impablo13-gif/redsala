# FíoGal y RedSala: dos productos distintos (11-12-2026)

Instrucción del usuario: «FíoGal y RedSala no son lo mismo; son dos cosas similares pero diferentes». Este documento fija la separación.

| | **RedSala** | **FíoGal** |
|---|---|---|
| Carpeta | `Quinteto/` (app en `Quinteto/app`, SQL en `Quinteto/sql`, docs en `Quinteto/docs`) | `Plataforma/` (app en `Plataforma/app`) |
| Identidad visual | **Colores RFEF, decisión del usuario del 12-12-2026** (principal `#C8102E`, acento `#FFC400`, barra `#14171F`; códigos aproximados). Sustituyen a la paleta azul de Galicia del día 11 | No se ha comprobado aquí; es la de `Plataforma/` |
| Relación | Producto independiente; **reutiliza ideas y código** de FíoGal (taxonomía, esquema, pizarras) | Referencia y origen; **no se modifica desde RedSala** |

**Regla:** no usar los dos nombres como sinónimos, no copiar la marca de uno al otro, y no editar `Plataforma/` desde trabajo de RedSala ni al revés. Cada sesión debe decir en cuál de los dos trabaja.

## Qué ocurrió hoy
Entre las 19:22 y las 19:40 de hoy otra sesión («Evolución integral de FioGal») cambió **el nombre** de `Quinteto/app` de RedSala a FíoGal (título, manifest, textos de la interfaz, `marca.js`, valores por defecto de las migraciones 39 y 41). Esa misma sesión reconoce en su nota de memoria que fue un error y que trata de RedSala. Aparte, y en la misma tanda, se aplicó la paleta azul de Galicia, que **sí es decisión del usuario** y se mantiene.

**Error mío, corregido:** al separar, primero devolví también los colores al rojo y amarillo antiguos creyendo que el azul era de FíoGal. Era falso: deshice una decisión del usuario. Se restauraron desde el respaldo (38 archivos, ninguno saltado).

## Qué se hizo
- Los archivos de `Quinteto/` vuelven a llamarse **RedSala** (nombre, textos de la interfaz, caché del service worker `redsala-app-v1`, valores por defecto de SQL y la prueba que fijaba el nombre). **Los colores quedan como los eligió el usuario.**
- **Respaldo:** la versión con marca FíoGal de cada archivo cambiado está en `Quinteto/_respaldo_fiogal_2026-12-11/` (misma estructura de carpetas). Si ese trabajo debe vivir en FíoGal, se copia desde ahí a `Plataforma/`.
- Verificado después: 268 pruebas de base de datos, 129 de pantalla, 58 unitarias y el build.

## Lo que se dejó igual a propósito (compartido o verdadero)
- `fiogal-pizarras` (nombre de la base local de pizarras y formato de archivo de las pizarras): es un identificador de **intercambio** con FíoGal; cambiarlo haría perder las pizarras guardadas en el navegador. Los archivos de pizarras son compatibles entre los dos productos.
- «Taxonomía base de FíoGal» en `src/db.js` y «estructura inspirada en FíoGal» en `estilos.css`: es la **procedencia real** del código y los datos.

## Pendiente y no resuelto
- **`docs/00`** (identidad visual de RedSala: tinta, marfil y coral) está desactualizado respecto a la paleta azul elegida; hay que actualizarlo.
- **Dos sesiones tocan `aplicar_todo_en_supabase.sql`.** La otra sesión dice en su nota que lo editó a mano para no incluir la migración 44; yo lo regeneré con `generar_aplicar_todo.mjs` (incluye 43 y 44) porque la app local lo carga y Salud/Microciclos lo necesitan. Quien lo use para pegar en un Supabase real debe saberlo. Hay que decidir qué sesión lo mantiene.
- **Iconos PNG** (`public/icon-192.png`, `icon-512.png`, `icon-maskable-512.png`, `apple-touch-icon.png`) y el favicon: no sé de qué producto son. Habría que verlos y, si son de FíoGal, hacer los de RedSala.
- **Decisión del usuario (11-12-2026): la sesión «Evolución integral de FioGal» pasa a trabajar en `Plataforma/`.** Se le envió un mensaje pidiéndole no tocar marca, colores ni `aplicar_todo_en_supabase.sql` en `Quinteto/`. El mensaje llegó a su bandeja; **no hay confirmación de que lo haya leído**. Si vuelven a aparecer cambios de marca en `Quinteto/`, volver a comprobarlo.
- Textos de la documentación de `Quinteto/docs` que dicen «FíoGal» hablan del otro producto (referencia): se dejan.
