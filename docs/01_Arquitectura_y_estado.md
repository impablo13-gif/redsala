# RedSala · arquitectura y estado (v0.1 · 04-11-2026)

## 1. Decisiones del usuario que rigen
- **Producto nuevo e independiente** en `RedSala/` (Plataforma/FíoGal queda intacta como referencia).
- **Sin datos de salud** (se mantiene; los textos libres rechazan términos de salud). El módulo médico del prompt **no se construye**.
- **Categorías:** U-15, U-17, U-18, U-19, U-21 y U-23 (+ femeninas). U-N = «Under N» (menores de N años); límite de edad por competición que fija el usuario (`limite_edad`); supuesto por defecto 2027 − N.
- **Porteros** se mantienen. **Presupuesto 0 €.** Solo datos sintéticos hasta que un responsable autorice datos reales.

## 2. Auditoría de lo heredado de FíoGal
| Pieza | Clasificación | Decisión |
|---|---|---|
| Esquema SQL + RLS + auditoría (migraciones 01–20) y 140 pruebas | Reutilizable | Copiado y renombrado (ids `u15…u21`); es el núcleo de seguridad |
| Seguimiento (estados, «sigo»), límite de edad, dorsal, porteros | Reutilizable | Copiado |
| Taxonomía del fútbol sala (40 nodos, 5 pruebas) | Necesaria pero incompleta | Copiada; hay que ampliarla |
| Catálogo de modelo de juego | Reutilizable con mejoras | Copiado |
| Prototipo HTML (identidad FíoGal) | Obsoleto como producto | **No** copiado: identidad y diseño nuevos |
| Pizarras 2D/3D y Atalaya | Reutilizable | **Pendiente de copiar** (llevan marca FíoGal en la interfaz) |
| Pantalla de gestión sobre PGlite | Reutilizable con mejoras | Se rehace con la identidad nueva |
| Conexión a Supabase real | Inexistente | Sigue pendiente |

## 3. Arquitectura técnica (sin cambios de tecnología por moda)
- **Datos:** PostgreSQL con RLS. Hoy: PGlite (Postgres real en WASM) en el navegador, persistente en IndexedDB, para desarrollo y pruebas. Producción prevista: Supabase (plan gratuito, UE); **no creado**.
- **Aplicación:** React + Vite (el esquema de permisos vive en la base de datos, no en la pantalla).
- **Sesión:** emulada (se elige un usuario de prueba); no hay autenticación real hasta tener Supabase.
- **Documentos:** lectura en el navegador (sin enviar nada a terceros).

## 4. Mapa de módulos y estado real
| Módulo | Prioridad | Estado |
|---|---|---|
| Identidad y marca | P1 | Propuesta provisional (`docs/00`, `app/marca.html`); sin comprobar marca ni dominio |
| Usuarios, roles y permisos | P1 | Base de datos hecha y probada (roles, permisos por selección, auditoría). **Panel de administración: pendiente** |
| Base nacional de jugadores | P1 | **SQL hecho y probado** (territorio, scouting, observaciones, filtros guardados, seguimiento, dorsal, límite de edad). Pantalla: ver §5 |
| Informes vinculados al jugador | P1 | SQL parcial (`informe` de FíoGal); editor y versiones: pendiente |
| Metodología y conocimiento | P1 | Taxonomía y catálogo copiados; interfaz pendiente |
| Selecciones, calendario, convocatorias, sesiones | P1 | SQL heredado; interfaz pendiente |
| Centro de documentos / importación inteligente | P2 | Ver §5 |
| ABP, campeonatos, concentraciones, partidos/análisis, rivales, preparación física, porteros | P2 | SQL heredado en parte; sin interfaz nueva |
| IA transversal | P3 | **No implementada.** Cualquier clasificación actual es por reglas, no IA |

## 5. Qué se ha construido en esta entrega
Se detalla en `docs/02_Estado_de_la_entrega.md` (se actualiza al cerrar cada tramo).

## 6. Límites conocidos
Todo probado solo en local simulado (PGlite, no Supabase real); sin autenticación real; sin datos reales; no hay análisis automático de vídeo ni IA; nombre sin comprobar como marca.
