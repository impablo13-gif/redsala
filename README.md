# RedSala

Plataforma para selecciones nacionales de fútbol sala base. Base de datos local (PGlite en el navegador) con **datos sintéticos**; no usa Supabase real todavía. No es un producto oficial de ninguna federación.

## Arrancar (Windows, con Node y Edge)
```bash
cd app
npm ci
npm run modelo   # una vez: modelo de voz (~109 MB)
npm run build
npm run app      # abre RedSala como aplicación en http://localhost:8780
```

## Pruebas
```bash
cd db-tests && npm ci && npm test
cd app && npm test && npm run test:ui
```

Versión web (datos inventados, instalable en el móvil): https://impablo13-gif.github.io/redsala/

Estado y pendientes: [docs/02_Estado_de_la_entrega.md](docs/02_Estado_de_la_entrega.md).
