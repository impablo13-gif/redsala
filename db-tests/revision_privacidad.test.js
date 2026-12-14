// Revisión adversarial de fugas de datos de menores. Cada test describe un caso de abuso concreto.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { exportar, restaurar, cifrarCopia, descifrarCopia } from './backup.js';

test('anónimo: acceso denegado a nivel de privilegios (no solo filas vacías), incluidas funciones', async () => {
  const db = await nuevaBD();
  for (const t of ['jugador', 'evaluacion', 'perfil', 'auditoria', 'supresion'])
    await assert.rejects(como(db, null, d => d.query(`select * from ${t}`)), /permission denied/, t);
  await assert.rejects(como(db, null, d => d.query(`select puede_ver_jugador('${P.j12}')`)), /permission denied/);
  await assert.rejects(como(db, null, d => d.query(`insert into jugador (nombre,apellidos,nacimiento) values ('a','b','2014-01-01')`)), /permission denied/);
});

test('creador de un jugador: pierde el acceso si lo desactivan o cuando el jugador pasa a otra selección', async () => {
  const db = await nuevaBD();
  const X = '10000000-0000-0000-0000-0000000000a9';
  await como(db, U.s12, d => d.query(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${X}','Nuevo','Demo X','2014-02-02')`));
  assert.equal((await como(db, U.s12, d => d.query(`select id from jugador where id='${X}'`))).rows.length, 1);   // recién creado: lo ve

  // pasa a U-18 (alta hecha por administración): el creador, que no es de U-18, deja de verlo
  await db.exec(`insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) values ('${X}','u18','2026-27','observado')`);
  assert.equal((await como(db, U.s12, d => d.query(`select id from jugador where id='${X}'`))).rows.length, 0, 'el creador conserva acceso tras el traspaso');
  await assert.rejects(como(db, U.s12, d => d.query(`update jugador set nombre='Cambiado' where id='${X}'`)).then(r => { if (!r.affectedRows) throw new Error('0 filas'); }));
  assert.equal((await como(db, U.s14, d => d.query(`select id from jugador where id='${X}'`))).rows.length, 1);

  // creador desactivado, jugador aún sin pertenencia
  const Y = '10000000-0000-0000-0000-0000000000aa';
  await como(db, U.s12, d => d.query(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${Y}','Nuevo','Demo Y','2014-02-02')`));
  await como(db, U.admin, d => d.query(`select admin_actualizar_perfil('${U.s12}', false, false, false)`));
  assert.equal((await como(db, U.s12, d => d.query(`select id from jugador where id='${Y}'`))).rows.length, 0, 'un usuario desactivado sigue viendo lo que creó');
});

test('evaluación con visibilidad amplia: solo la ven quienes pueden ver al jugador', async () => {
  const db = await nuevaBD();
  for (const vis of ['todas', 'plataforma']) {
    await como(db, U.s14, d => d.query(
      `insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,nivel,visibilidad,observacion)
       values ('${P.j14}','u18','2026-27','tarea','pase',2,'${vis}','obs ${vis}')`));
  }
  await como(db, U.s14, d => d.query(
    `insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,nivel,visibilidad,compartida_usuarios,observacion)
     values ('${P.j14}','u18','2026-27','tarea','pase',2,'usuarios','{${U.s12}}','obs usuarios')`));
  // s12 no ve a j14: tampoco debe ver sus evaluaciones aunque sean "todas" o se compartan con él por nombre
  const vistas = (await como(db, U.s12, d => d.query(`select observacion from leer_evaluaciones('${P.j14}')`))).rows;
  assert.deepEqual(vistas, [], 'fuga de evaluaciones de un jugador al que el usuario no tiene acceso');
  // quien sí ve al jugador (la coordinación global) las ve
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from leer_evaluaciones('${P.j14}') where visibilidad in ('todas','plataforma')`))).rows.length, 2);
});

test('motivo de no disponibilidad: la coordinación global no lo ve (puede contener un motivo médico)', async () => {
  const db = await nuevaBD();
  const C = '30000000-0000-0000-0000-000000000001';
  await como(db, U.s12, d => d.query(`insert into convocatoria (id,seleccion_id) values ('${C}','u17')`));
  await como(db, U.s12, d => d.query(`insert into convocado (convocatoria_id,jugador_id,estado) values ('${C}','${P.j12}','no_disponible')`));
  await como(db, U.s12, d => d.query(`insert into convocado_nota (convocatoria_id,jugador_id,nota) values ('${C}','${P.j12}','motivo reservado')`));
  assert.equal((await como(db, U.coord, d => d.query('select * from convocado_nota'))).rows.length, 0);
  assert.equal((await como(db, U.s14, d => d.query('select * from convocado_nota'))).rows.length, 0);
  assert.equal((await como(db, U.s12, d => d.query('select * from convocado_nota'))).rows.length, 1);
  const cols = (await db.query(`select column_name from information_schema.columns where table_name='convocado'`)).rows.map(r => r.column_name);
  assert.ok(!cols.includes('justificacion'), 'convocado sigue teniendo un campo libre visible para la coordinación');
});

test('la supresión alcanza también a las notas de convocatoria', async () => {
  const db = await nuevaBD();
  const C = '30000000-0000-0000-0000-000000000002';
  await db.exec(`insert into convocatoria (id,seleccion_id) values ('${C}','u17');
                 insert into convocado (convocatoria_id,jugador_id) values ('${C}','${P.j12}');
                 insert into convocado_nota values ('${C}','${P.j12}','nota con dato personal')`);
  await como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`));
  assert.equal((await db.query('select count(*)::int n from convocado_nota')).rows[0].n, 0);
});

test('copia cifrada: no contiene texto legible, exige la clave correcta y detecta manipulación', async () => {
  const origen = await nuevaBD();
  const copia = await exportar(origen);
  const clave = 'clave-de-prueba-larga-0123456789';
  const sobre = cifrarCopia(copia, clave);
  assert.ok(!JSON.stringify(sobre).includes('Demo 12') && !JSON.stringify(sobre).includes('Jugador'));
  assert.throws(() => descifrarCopia(sobre, 'otra-clave-de-prueba-larga-000000'));
  assert.throws(() => cifrarCopia(copia, 'corta'), /clave/);
  const alterado = { ...sobre, datos: Buffer.from(Buffer.from(sobre.datos, 'base64').map((b, i) => (i === 5 ? b ^ 1 : b))).toString('base64') };
  assert.throws(() => descifrarCopia(alterado, clave));
  const destino = await nuevaBD({ semilla: false });
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
  await restaurar(destino, descifrarCopia(sobre, clave));
  assert.equal((await destino.query('select count(*)::int n from jugador')).rows[0].n, 3);
});
