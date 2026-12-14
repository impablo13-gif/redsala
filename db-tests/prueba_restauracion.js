// Prueba de restauración automatizable: copia cifrada -> descifrado -> restauración en una base VACÍA -> comparación tabla a tabla.
// Hoy solo opera sobre PGlite (la copia lógica de backup.js usa su API). En producción hará falta el equivalente con pg_dump o un
// cliente Postgres contra una base de pruebas separada; ESTE SCRIPT NO SUSTITUYE ESA PRUEBA REAL.
// Uso con datos sintéticos:  REDSALA_CLAVE_COPIA=<24+ caracteres> node prueba_restauracion.js
import { nuevaBD, U } from './harness.js';
import { exportar, exportarSupresiones, restaurar, cifrarCopia, descifrarCopia, claveDeEntorno } from './backup.js';

export async function probarRestauracion(origen, { clave = claveDeEntorno(), alterar = null } = {}) {
  const sobre = cifrarCopia({ copia: await exportar(origen), supresiones: await exportarSupresiones(origen) }, clave);
  let paquete;
  try { paquete = descifrarCopia(sobre, clave); } catch (e) { return { correcta: false, motivo: 'no se pudo descifrar: ' + e.message, diferencias: [] }; }
  if (alterar) alterar(paquete);                                    // solo para probar que la prueba detecta problemas
  const destino = await nuevaBD({ semilla: false });
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);   // requisito: las cuentas de autenticación existen antes
  try { await restaurar(destino, paquete.copia, { supresiones: paquete.supresiones }); }
  catch (e) { return { correcta: false, motivo: 'la restauración falló: ' + e.message, diferencias: [] }; }
  const otra = await exportar(destino);
  const diferencias = Object.keys(paquete.copia.manifiesto).filter(t => otra.manifiesto[t]?.sha256 !== paquete.copia.manifiesto[t].sha256);
  return { correcta: diferencias.length === 0, motivo: diferencias.length ? 'tablas distintas tras restaurar' : 'ok', diferencias };
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('prueba_restauracion.js')) {
  const r = await probarRestauracion(await nuevaBD());
  console.log(r.correcta ? 'PRUEBA DE RESTAURACIÓN CORRECTA (datos sintéticos)' : `PRUEBA FALLIDA: ${r.motivo} ${r.diferencias.join(', ')}`);
  process.exit(r.correcta ? 0 : 1);
}
