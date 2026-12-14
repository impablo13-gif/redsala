-- SOLO para un proyecto de PRUEBAS con datos sintéticos. NUNCA ejecutar en el proyecto que vaya a tener datos reales de menores.
-- Desactiva la exigencia del compromiso del personal y de la MFA (modo desarrollo). Los usuarios no pueden ejecutarlo: solo el propietario de la base.
insert into configuracion values ('entorno', 'sintetico') on conflict (clave) do update set valor = 'sintetico';
