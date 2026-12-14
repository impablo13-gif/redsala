import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

let db;
before(async () => { db = await nuevaBD(); });

const ids = (r) => r.rows.map(x => x.id);
const rechaza = async (p) => { await assert.rejects(p); };

test('esquema carga y el usuario anónimo no ve nada', async () => {
  for (const t of ['jugador', 'pertenencia', 'evaluacion', 'convocatoria', 'sesion', 'auditoria', 'perfil', 'miembro']) {
    const r = await como(db, null, d => d.query(`select count(*)::int n from ${t}`).catch(() => ({ rows: [{ n: 0 }] })));
    assert.equal(r.rows[0].n, 0, `anónimo ve filas en ${t}`);
  }
});

test('seleccionador U-17 ve a sus jugadores y no a los exclusivos de U-18', async () => {
  const r = await como(db, U.s12, d => d.query('select id from jugador'));
  assert.ok(ids(r).includes(P.j12));
  assert.ok(ids(r).includes(P.jmov));        // tuvo pertenencia a U-17
  assert.ok(!ids(r).includes(P.j14));
});

test('U-18 ve al jugador que subió desde U-17 (mismo id) y no a los de U-17', async () => {
  const r = await como(db, U.s14, d => d.query('select id from jugador'));
  assert.ok(ids(r).includes(P.jmov));
  assert.ok(ids(r).includes(P.j14));
  assert.ok(!ids(r).includes(P.j12));
});

test('coordinación (ve_global) y admin ven todos los jugadores', async () => {
  for (const u of [U.coord, U.admin]) {
    const r = await como(db, u, d => d.query('select id from jugador'));
    assert.equal(r.rows.length, 3);
  }
});

test('usuario desactivado no ve nada de su selección', async () => {
  const r = await como(db, U.baja12, d => d.query('select id from jugador'));
  assert.equal(r.rows.length, 0);
});

test('evaluaciones heredadas: U-18 solo ve las compartidas con U-18', async () => {
  const r = await como(db, U.s14, d => d.query(`select id from leer_evaluaciones('${P.jmov}')`));
  assert.deepEqual(ids(r), ['20000000-0000-0000-0000-000000000002']);
});

test('evaluación privada: solo autor y admin', async () => {
  const privada = '20000000-0000-0000-0000-000000000003';
  assert.ok(ids(await como(db, U.s12, d => d.query(`select id from leer_evaluaciones('${P.jmov}')`))).includes(privada));
  assert.ok(ids(await como(db, U.admin, d => d.query(`select id from leer_evaluaciones('${P.jmov}')`))).includes(privada));
  for (const u of [U.s14, U.ana12, U.coord])
    assert.ok(!ids(await como(db, u, d => d.query(`select id from leer_evaluaciones('${P.jmov}')`))).includes(privada), `lo ve ${u}`);
});

test('evaluaciones son append-only: no se pueden modificar ni borrar', async () => {
  const id = '20000000-0000-0000-0000-000000000001';
  for (const u of [U.s12, U.admin]) {
    await rechaza(como(db, u, d => d.query(`update evaluacion set nivel = 4 where id = '${id}'`)));
    await rechaza(como(db, u, d => d.query(`delete from evaluacion where id = '${id}'`)));
  }
  assert.equal((await db.query(`select nivel from evaluacion where id='${id}'`)).rows[0].nivel, 2);
});

test('no se puede firmar una evaluación como otro evaluador ni sin permiso', async () => {
  const ins = (uid, ev, sel) => como(db, uid, d => d.query(
    `insert into evaluacion (jugador_id,seleccion_id,temporada_id,evaluador_id,contexto,dimension,nivel)
     values ('${P.j12}','${sel}','2026-27','${ev}','tarea','pase',2)`));
  await rechaza(ins(U.s12, U.s14, 'u17'));    // suplantar autoría
  await rechaza(ins(U.ana12, U.ana12, 'u17')); // analista sin permiso 'evaluar'
  await rechaza(ins(U.s12, U.s12, 'u18'));    // seleccionador en otra selección
  await ins(U.s12, U.s12, 'u17');             // caso legítimo
});

test('convocatorias: solo con permiso y en su selección', async () => {
  const ins = (u, sel) => como(db, u, d => d.query(`insert into convocatoria (seleccion_id) values ('${sel}')`));
  await ins(U.s12, 'u17');
  await rechaza(ins(U.ana12, 'u17'));
  await rechaza(ins(U.s12, 'u18'));
});

test('auditoría: solo admin lee y nadie escribe directamente', async () => {
  await rechaza(como(db, U.s12, d => d.query(`insert into auditoria (accion) values ('x')`)));
  await rechaza(como(db, U.admin, d => d.query(`insert into auditoria (accion) values ('x')`)));
  assert.equal((await como(db, U.s12, d => d.query('select * from auditoria'))).rows.length, 0);
});

test('no hay escalada de privilegios: nadie se hace admin ni se añade a otra selección', async () => {
  await rechaza(como(db, U.s12, d => d.query(`update perfil set es_admin = true where id = '${U.s12}'`)));
  await rechaza(como(db, U.s12, d => d.query(`select admin_actualizar_perfil('${U.s12}', true, true, true)`)));
  await rechaza(como(db, U.s12, d => d.query(`insert into miembro values ('${U.s12}','u18','seleccionador','{}')`)));
  const m = await como(db, U.s12, d => d.query(`update miembro set seleccion_id='u18' where usuario_id='${U.s12}'`));
  assert.equal(m.affectedRows, 0);
  const p = (await db.query(`select es_admin from perfil where id='${U.s12}'`)).rows[0];
  assert.equal(p.es_admin, false);
});

test('el propio usuario puede editar nombre y cargo, y solo los suyos', async () => {
  const ok = await como(db, U.s12, d => d.query(`update perfil set cargo = 'Seleccionador (demo)' where id = '${U.s12}'`));
  assert.equal(ok.affectedRows, 1);
  const otro = await como(db, U.s12, d => d.query(`update perfil set cargo = 'x' where id = '${U.s14}'`));
  assert.equal(otro.affectedRows, 0);
});

test('administración cambia privilegios y queda registrado en auditoría', async () => {
  const antes = (await db.query('select count(*)::int n from auditoria')).rows[0].n;
  await como(db, U.admin, d => d.query(`select admin_actualizar_perfil('${U.ana12}', false, true, true)`));
  await como(db, U.admin, d => d.query(`select admin_actualizar_perfil('${U.ana12}', false, false, true)`));
  const rows = (await como(db, U.admin, d => d.query(`select usuario_id, accion, tabla from auditoria order by id desc limit 2`))).rows;
  assert.equal(rows.length, 2);
  assert.ok(rows.every(r => r.usuario_id === U.admin && r.tabla === 'perfil' && r.accion === 'UPDATE'));
  assert.equal((await db.query('select count(*)::int n from auditoria')).rows[0].n, antes + 2);
});

test('historial de pertenencia: solo se puede cerrar (hasta), no reescribir', async () => {
  const id = (await db.query(`select id from pertenencia where jugador_id='${P.j12}'`)).rows[0].id;
  await rechaza(como(db, U.s12, d => d.query(`update pertenencia set seleccion_id='u18' where id='${id}'`)));
  await rechaza(como(db, U.s12, d => d.query(`update pertenencia set estado='baja' where id='${id}'`)));
  const cierra = await como(db, U.s12, d => d.query(`update pertenencia set hasta = '2027-06-30' where id='${id}'`));
  assert.equal(cierra.affectedRows, 1);
  const otro = await como(db, U.s14, d => d.query(`update pertenencia set hasta = '2027-06-30' where id='${id}'`));
  assert.equal(otro.affectedRows, 0);
  await rechaza(como(db, U.s12, d => d.query(`delete from pertenencia where id='${id}'`)));
});

test('alta de jugador: el creador lo ve y puede asignarlo a su selección, pero no a otra', async () => {
  await como(db, U.s12, async d => {
    const r = await d.query(`insert into jugador (nombre,apellidos,nacimiento) values ('Nuevo','Demo','2015-01-01') returning id`);
    const id = r.rows[0].id;
    await d.query(`insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) values ('${id}','u17','2026-27','observado')`);
    await rechaza(d.query(`insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) values ('${id}','u18','2026-27','observado')`));
  });
  const visto = await como(db, U.s14, d => d.query(`select 1 from listar_jugadores() where nombre='Nuevo'`));
  assert.equal(visto.rows.length, 0);
});

test('edición de datos del jugador: solo con pertenencia vigente y permiso', async () => {
  const ok = await como(db, U.s14, d => d.query(`update jugador set club_actual='Club Demo' where id='${P.j14}'`));
  assert.equal(ok.affectedRows, 1);
  const no = await como(db, U.s12, d => d.query(`update jugador set club_actual='x' where id='${P.j14}'`));
  assert.equal(no.affectedRows, 0);
  // jmov ya no está vigente en U-17 (hasta rellenado) → su antiguo seleccionador no lo edita
  const ant = await como(db, U.s12, d => d.query(`update jugador set club_actual='x' where id='${P.jmov}'`));
  assert.equal(ant.affectedRows, 0);
});

test('pertenencia: U-18 ve la trayectoria completa del jugador que subió (antecedentes)', async () => {
  const r = await como(db, U.s14, d => d.query(`select seleccion_id from pertenencia where jugador_id='${P.jmov}' order by desde`));
  assert.deepEqual(r.rows.map(x => x.seleccion_id), ['u17', 'u18']);
});

test('metodología: solo el grupo de trabajo propone; ni selección ni administración crean contenido común', async () => {
  const ins = (u, estado) => como(db, u, d => d.query(`insert into contenido_metodologico (codigo,nivel,titulo,estado) values ('C-${estado}-${u.slice(-3)}','principio','Demo','${estado}')`));
  await rechaza(ins(U.s12, 'propuesta'));      // estar en una selección ya no basta: hay que estar en el grupo
  await rechaza(ins(U.s12, 'comun'));
  await rechaza(ins(U.admin, 'comun'));        // administración no decide el contenido
});


test('estado de competición confirmado exige fuente', async () => {
  await rechaza(db.query(`insert into seleccion_temporada values ('u17','2026-27','confirmado',null)`));
  await db.query(`insert into seleccion_temporada values ('u15','2026-27','sin_campeonato','Fuente de prueba')`);
});

test('metodología y calendario: lectura para autenticados, escritura solo con permiso', async () => {
  const ev = (u) => como(db, u, d => d.query(`insert into evento (tipo,titulo,inicio) values ('reunion','Demo','2026-11-24')`));
  await rechaza(ev(U.s12));           // evento federativo: solo admin
  await ev(U.admin);
  assert.ok((await como(db, U.s12, d => d.query('select id from evento'))).rows.length >= 1);
});
