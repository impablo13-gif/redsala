# Fase A · Crear el proyecto Supabase (pasos del usuario) · 11-12-2026

Crear cuentas y proyectos lo haces tú (Claude no crea cuentas ni maneja contraseñas). Cuesta 0 €: plan Free, sin tarjeta [condiciones del plan: comprobar en supabase.com/pricing el día del alta; no verificadas hoy].

## Pasos
1. Entra en supabase.com → «Start your project» → inicia sesión con GitHub o correo.
2. «New project»: nombre `fiogal-pruebas`, **región UE** (p. ej. Frankfurt o París), contraseña de base de datos larga (guárdala en tu gestor; no me la pases).
3. Con el proyecto creado: **SQL Editor → New query**, pega el contenido de `sql/aplicar_todo_en_supabase.sql` y ejecuta.
4. Pega y ejecuta `sql/verificar_despues_de_aplicar.sql` y dime el resultado (no contiene datos personales).
5. En **Project Settings → API** copia la *Project URL* y la clave **anon/publishable** (pública por diseño). La `service_role` NO me la des nunca ni la pongas en la app.

## Reglas mientras sea un proyecto de pruebas
- Solo datos sintéticos (`sql/declarar_entorno_sintetico.sql` lo marca así).
- El plan Free no está pensado para datos reales (pausas por inactividad, sin copias garantizadas). Producción con datos reales requerirá decisión y posible coste: **la tomas tú más adelante**.
- Nada de menores ni salud reales hasta cerrar la fase G (consentimientos, EIPD, DPD).

## Qué haré yo cuando me pases la URL y la clave pública
Capa de datos con dos implementaciones (PGlite / Supabase), Auth real (correo + invitación) y permisos tomados del JWT. Las 262 pruebas de BD deben seguir verdes en PGlite y las de permisos pasar también contra el proyecto de pruebas.
