# RedSala · nombre e identidad (v0.3 · 12-12-2026)

## 1. Nombre
**RedSala**: la **red** nacional de selecciones, categorías y profesionales conectados, y la **sala** (fútbol sala). Evoca la organización y la gestión en red, y la «R» de la federación, sin usar sus siglas. Breve, pronunciable y sin referencias directas a una entidad.

**Historial de decisiones:** el nombre provisional «Quinteto» se descartó el 05-11-2026 por decisión del usuario. Se propusieron Pista40, Alero y Rotación, y luego RedSala, Convoca y Federa (nombres que juegan con la federación y la gestión). El usuario eligió **RedSala**.

**Por qué no se usan las siglas «RFEF» en el nombre:** hacerlo presentaría la plataforma como producto oficial de la Federación, y ese vínculo no está acreditado. Si la Federación lo autoriza, el nombre se puede revisar en `app/src/marca.js`.

**Comprobación realizada (limitada):** búsquedas web de «RedSala» / «Red Sala» junto a fútbol sala y software: ningún producto con ese nombre. Aparecen nombres próximos que conviene mirar antes de usarlo en público: *RedSalsa Technologies* (consultora de software) y *RedSail Technologies* (software farmacéutico, EE. UU.). **No** equivale a una búsqueda de marca: hay que consultar la base de la EUIPO y la OEPM, y comprobar dominios (redsala.es / .com). Nada de esto se ha hecho.

## 2. Identidad visual
Colores **RFEF** (rojo y amarillo), pedidos por el usuario el 12-12-2026. Sustituyen a la paleta azul de Galicia del 11-12-2026. RedSala y FíoGal son productos distintos: ver `SEPARACION_FIOGAL_REDSALA.md`. Los valores viven en `app/src/estilos.css` y, como valores por defecto de la organización, en `app/src/tema.js` y las migraciones 39 y 41.

| Token | Valor | Uso |
|---|---|---|
| `--marca-rojo`  | `#C8102E` | Color principal |
| `--marca-2` | `#A50D26` | Variante oscura del principal |
| `--acento` | `#FFC400` | Acento amarillo |
| (sin token) | `#14171F` | Casi negro: barra lateral y fondo del manifest |
| `--tinta` | `#14171F` | Texto |
| `--grafito` | `#262B38` | Superficies oscuras |
| `--marfil` | `#F6F3EE` | Fondo claro |
| `--arena` | `#E7DDCB` | Bordes y fondos suaves |
| `--ok` | `#2E9E6B` | Estado correcto |
| `--aviso` | `#D99A00` | Atención |
| `--error` | `#C7352B` | Error |
| `--info` | `#2F6FDE` | Información |

**Marca provisional:** cinco nodos unidos en red (los cinco de la pista, conectados) dentro de un anillo. Es un identificador propio, no un logotipo definitivo.
**Tipografía:** pila del sistema, sin descargas ni dependencias. **Principios:** limpieza, jerarquía clara, tarjetas de radio 14 px, sombras suaves, movimiento sutil (≤180 ms) y modo oscuro automático.

Tablero de marca: `app/marca.html`. El nombre vive en `app/src/marca.js`.

**12-12-2026:** el usuario pide los colores RFEF (rojo y amarillo); sustituyen a la paleta azul de Galicia. Los códigos son aproximados: no se ha localizado el manual de identidad de la RFEF. No se usa su escudo ni su logotipo.
