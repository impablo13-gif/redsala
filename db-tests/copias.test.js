import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { exportar, restaurar, verificar, TABLAS } from './backup.js';

test('copia y restauración: idéntica, con permisos vivos y sin duplicar auditoría', async () => {
  const origen = await nuevaBD();
  // actividad real previa: un cambio administrativo y una evaluación nueva
  await como(origen, U.admin, d => d.query(`select admin_actualizar_perfil('${U.ana12}', false, false, true)`));
  await como(origen, U.s12, d => d.query(
    `insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,nivel) values ('${P.j12}','u17','2026-27','tarea','pase',3)`));

  const copia = await exportar(origen);
  assert.deepEqual(verificar(copia), []);
  assert.ok(copia.manifiesto.jugador.filas === 3 && copia.manifiesto.evaluacion.filas === 4);

  const destino = await nuevaBD({ semilla: false });
  // Requisito de restauración: las cuentas de autenticación (auth.users, gestionadas por Supabase) deben existir antes,
  // con los mismos id. Se simula aquí; en producción hay que restaurar/conservar ese esquema por separado.
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
  await restaurar(destino, copia);

  // 1) contenido idéntico, tabla a tabla
  const otra = await exportar(destino);
  for (const t of TABLAS) assert.deepEqual(otra.manifiesto[t], copia.manifiesto[t], `difiere ${t}`);

  // 2) los permisos siguen funcionando sobre la base restaurada
  const s12 = (await como(destino, U.s12, d => d.query('select id from jugador'))).rows.map(r => r.id);
  assert.ok(s12.includes(P.j12) && !s12.includes(P.j14));

  // 3) la auditoría sigue siendo escribible por trigger después de restaurar y no se duplicó
  const n = (await destino.query('select count(*)::int n from auditoria')).rows[0].n;
  assert.equal(n, copia.manifiesto.auditoria.filas);
  await como(destino, U.admin, d => d.query(`select admin_actualizar_perfil('${U.ana12}', false, false, true)`));
  assert.equal((await destino.query('select count(*)::int n from auditoria')).rows[0].n, n + 1);
});

test('una copia alterada o incompleta se rechaza antes de restaurar', async () => {
  const origen = await nuevaBD();
  const copia = await exportar(origen);
  copia.datos.jugador[0].nombre = 'Alterado';
  assert.ok(verificar(copia).some(e => e.startsWith('jugador')));
  const destino = await nuevaBD({ semilla: false });
  await assert.rejects(restaurar(destino, copia), /Copia corrupta/);
  assert.equal((await destino.query('select count(*)::int n from jugador')).rows[0].n, 0);   // no quedó restaurada a medias
});

test('restauración todo o nada: si falla a mitad, no queda nada a medias', async () => {
  const origen = await nuevaBD();
  const copia = await exportar(origen);
  const destino = await nuevaBD({ semilla: false });
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
  // un jugador con el mismo id ya existe: el fallo ocurre en la tabla 6, después de insertar las 5 anteriores
  await destino.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${P.j12}','Previo','Demo','2014-01-01')`);
  await assert.rejects(restaurar(destino, copia));
  for (const t of ['temporada', 'seleccion', 'perfil', 'miembro'])
    assert.equal((await destino.query(`select count(*)::int n from ${t}`)).rows[0].n, 0, `quedó basura en ${t}`);
  // y el trigger de auditoría sigue activo (se deshizo el "disable trigger")
  const trg = (await destino.query(`select tgenabled from pg_trigger where tgname='aud_perfil'`)).rows[0].tgenabled;
  assert.equal(trg, 'O');
});
