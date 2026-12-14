// Decisión de convocatoria defendible, notas privadas y puntos ciegos (sql/34)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27';
const J2 = '10000000-0000-0000-0000-0000000000b2', J3 = '10000000-0000-0000-0000-0000000000b3';

async function preparar() {
  const db = await nuevaBD();
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento,comunidad_autonoma) values
      ('${J2}','Jugador','Demo B2','2014-08-15','Galicia'),('${J3}','Jugador','Demo B3','2014-11-02',null);
    update jugador set comunidad_autonoma = 'Galicia' where id = '${P.j12}';
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde) values
      ('${J2}','u17','${T}','convocable','2026-09-01'),('${J3}','u17','${T}','seguimiento','2026-09-01')`);
  const cid = (await q(db, U.s12, `insert into convocatoria (seleccion_id,titulo,tipo,temporada_id) values ('u17','Lista demo','definitiva',$1) returning id`, [T])).rows[0].id;
  const obs = (await q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto,fuente) values ($1,'2026-10-10','Partido de liga','video'),($1,'2026-10-20','Torneo','presencial') returning id`, [P.j12])).rows.map(r => r.id);
  const obsOtro = (await q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto) values ($1,'2026-10-11','Partido de liga') returning id`, [J2])).rows[0].id;
  return { db, cid, obs, obsOtro };
}
const anade = (db, cid, j, e = 'convocado') => q(db, U.s12, `insert into convocado (convocatoria_id,jugador_id,estado) values ($1,$2,$3)`, [cid, j, e]);

test('motivo de la convocatoria: lo escribe quien convoca, cita solo observaciones del jugador, sin salud y con un máximo', async () => {
  const { db, cid, obs, obsOtro } = await preparar();
  await anade(db, cid, P.j12);
  const ins = (u, motivo, o = []) => q(db, u, `insert into convocatoria_motivo (convocatoria_id,jugador_id,motivo,observaciones) values ($1,$2,$3,$4)`, [cid, P.j12, motivo, o]);
  await assert.rejects(ins(U.s12, 'Buen partido', [obsOtro]), /no es de este jugador/);              // observación de otro jugador
  await assert.rejects(ins(U.s12, 'ab'), /check/i);
  await assert.rejects(ins(U.s12, 'Motivo', Array(11).fill(obs[0])), /máximo 10/);
  await assert.rejects(ins(U.ana12, 'Motivo del analista'), /row-level security/);                  // sin «convocar»
  await assert.rejects(ins(U.s14, 'Motivo de otra selección'), /row-level security/);
  await ins(U.s12, 'Dos observaciones coincidentes y regularidad en liga', obs);
  const v = (u) => q(db, u, `select motivo, observaciones from convocatoria_motivo where convocatoria_id=$1`, [cid]);
  assert.equal((await v(U.s12)).rows[0].observaciones.length, 2);
  assert.equal((await v(U.s14)).rows.length, 0);                                                    // otra selección no lo ve
  assert.equal((await v(U.ana12)).rows.length, 0);                                                  // el analista tampoco: es el razonamiento de quien convoca
  await q(db, U.s12, `update convocatoria_motivo set motivo='Motivo corregido en borrador' where convocatoria_id=$1`, [cid]);
  assert.equal((await v(U.s12)).rows[0].motivo, 'Motivo corregido en borrador');
});

test('al publicar se guarda una instantánea de hechos; el motivo queda fijado y el cliente no puede falsear la instantánea', async () => {
  const { db, cid, obs } = await preparar();
  await anade(db, cid, P.j12); await anade(db, cid, J2);
  await q(db, U.s12, `insert into convocatoria_motivo (convocatoria_id,jugador_id,motivo,observaciones) values ($1,$2,'Regularidad en liga',$3)`, [cid, P.j12, obs]);
  await assert.rejects(q(db, U.s12, `insert into convocatoria_motivo (convocatoria_id,jugador_id,motivo,instantanea) values ($1,$2,'x tres','{}')`, [cid, J2]), /permission denied/);
  await q(db, U.s12, `select publicar_convocatoria($1)`, [cid]);
  const f = async () => (await q(db, U.s12, `select jugador_id, motivo, instantanea from convocatoria_motivo where convocatoria_id=$1`, [cid])).rows;
  let r = await f();
  assert.equal(r.length, 2);                                                                         // también el convocado sin motivo tiene instantánea
  const a = r.find(x => x.jugador_id === P.j12).instantanea, b = r.find(x => x.jugador_id === J2).instantanea;
  assert.equal(a.n_observaciones, 2); assert.equal(a.n_observadores, 1); assert.deepEqual(a.fuentes.sort(), ['presencial', 'video']); assert.equal(a.con_motivo, true); assert.equal(a.ultima_observacion, '2026-10-20');
  assert.equal(b.n_observaciones, 1); assert.equal(b.con_motivo, false); assert.equal(r.find(x => x.jugador_id === J2).motivo, null);
  // fijado: ni cambiar, ni borrar, ni añadir motivo después de publicar
  await q(db, U.s12, `update convocatoria_motivo set motivo='Cambio posterior' where convocatoria_id=$1`, [cid]);
  await q(db, U.s12, `delete from convocatoria_motivo where convocatoria_id=$1`, [cid]);
  r = await f(); assert.equal(r.find(x => x.jugador_id === P.j12).motivo, 'Regularidad en liga'); assert.equal(r.length, 2);
  await assert.rejects(q(db, U.s12, `update convocatoria_motivo set instantanea='{}' where convocatoria_id=$1`, [cid]), /permission denied/);
  // un jugador añadido a una lista ya publicada recibe también su instantánea; su motivo no se puede crear después
  await anade(db, cid, J3);
  r = await f(); assert.equal(r.length, 3); assert.equal(r.find(x => x.jugador_id === J3).instantanea.n_observaciones, 0);
  await assert.rejects(q(db, U.s12, `insert into convocatoria_motivo (convocatoria_id,jugador_id,motivo) values ($1,$2,'Tarde')`, [cid, J3]), /row-level security|duplicate/);
});

test('notas privadas: solo las ve y las cambia su autor (ni administración ni coordinación), sin salud y solo de jugadores que puede ver', async () => {
  const { db } = await preparar();
  await assert.rejects(q(db, U.s14, `insert into nota_privada (jugador_id,texto) values ($1,'Nota sobre un jugador de otra selección')`, [P.j12]), /row-level security/);
  await assert.rejects(q(db, U.s12, `insert into nota_privada (jugador_id,texto) values ($1,'   ')`, [P.j12]), /check/i);
  await assert.rejects(q(db, U.s12, `insert into nota_privada (jugador_id,texto,autor_id) values ($1,'Falsear autor',$2)`, [P.j12, U.s14]), /permission denied/);
  const id = (await q(db, U.s12, `insert into nota_privada (jugador_id,texto) values ($1,'Dudo de su continuidad como pivot') returning id`, [P.j12])).rows[0].id;
  const ver = async (u) => (await q(db, u, `select texto from nota_privada`)).rows.length;
  assert.equal(await ver(U.s12), 1);
  for (const u of [U.admin, U.coord, U.ana12, U.fis12, U.s14]) assert.equal(await ver(u), 0, 'no debe verla ' + u);
  await q(db, U.admin, `update nota_privada set texto='Intento de administración where true' where id=$1`, [id]);
  await q(db, U.admin, `delete from nota_privada where id=$1`, [id]);
  assert.equal((await db.query(`select texto from nota_privada`)).rows[0].texto, 'Dudo de su continuidad como pivot');   // nadie más pudo cambiarla ni borrarla
  await assert.rejects(q(db, U.s12, `update nota_privada set jugador_id=$2 where id=$1`, [id, J2]), /permission denied/);
  await q(db, U.s12, `update nota_privada set texto='Reconsiderado: encaja de pivot' where id=$1`, [id]);
  assert.equal((await q(db, U.s12, `select texto from nota_privada`)).rows[0].texto, 'Reconsiderado: encaja de pivot');
  // no hay copia en la auditoría que administración pueda leer
  assert.equal((await db.query(`select count(*)::int n from auditoria where tabla='nota_privada'`)).rows[0].n, 0);
  await q(db, U.s12, `delete from nota_privada where id=$1`, [id]);
  assert.equal(await ver(U.s12), 0);
});

test('puntos ciegos: recuentos de plantilla y convocados por trimestre, comunidad y observación previa; solo cuentan listas publicadas y no las bajas', async () => {
  const { db, cid } = await preparar();
  const pc = async (u = U.s12) => (await q(db, u, `select * from puntos_ciegos('u17',$1)`, [T])).rows;
  const get = (r, d, c) => r.find(x => x.dimension === d && x.categoria === c);
  let r = await pc();
  assert.deepEqual([get(r, 'total', 'jugadores').en_plantilla, get(r, 'total', 'jugadores').convocados], [3, 0]);
  assert.equal(get(r, 'trimestre_nacimiento', 'T1').en_plantilla, 1);                                  // j12: marzo
  assert.equal(get(r, 'trimestre_nacimiento', 'T3').en_plantilla, 1);                                  // J2: agosto
  assert.equal(get(r, 'trimestre_nacimiento', 'T4').en_plantilla, 1);                                  // J3: noviembre
  assert.equal(get(r, 'comunidad', 'Galicia').en_plantilla, 2);
  assert.equal(get(r, 'comunidad', 'sin indicar').en_plantilla, 1);
  assert.deepEqual([get(r, 'sin_observacion_previa', 'jugadores').en_plantilla], [1]);                 // solo J3 sin observaciones
  await anade(db, cid, P.j12); await anade(db, cid, J3); await anade(db, cid, J2, 'baja');
  r = await pc(); assert.equal(get(r, 'total', 'jugadores').convocados, 0);                            // borrador: no cuenta
  await q(db, U.s12, `select publicar_convocatoria($1)`, [cid]);
  r = await pc();
  assert.equal(get(r, 'total', 'jugadores').convocados, 2);                                            // la baja no cuenta
  assert.equal(get(r, 'trimestre_nacimiento', 'T1').convocados, 1); assert.equal(get(r, 'trimestre_nacimiento', 'T3').convocados, 0);
  assert.equal(get(r, 'comunidad', 'Galicia').convocados, 1); assert.equal(get(r, 'comunidad', 'sin indicar').convocados, 1);
  assert.equal(get(r, 'sin_observacion_previa', 'jugadores').convocados, 1);                           // J3, convocado sin ninguna observación previa
  assert.equal((await pc(U.s14)).length, 0);                                                           // otra selección no lo ve
});
