// Herramientas del cuerpo técnico en concentración y torneo (sql/32)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27';
const R1 = '70000000-0000-0000-0000-0000000000a1', PA = '60000000-0000-0000-0000-0000000000b1', PB = '60000000-0000-0000-0000-0000000000b2';
const SES = '81000000-0000-0000-0000-000000000001', SES18 = '81000000-0000-0000-0000-000000000002', TAR = '82000000-0000-0000-0000-000000000001';
const CONV = '84000000-0000-0000-0000-000000000001';
const jug = (n) => `10000000-0000-0000-0000-0000000000d${n}`;

async function preparar() {
  const db = await nuevaBD();
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Rival Demo');
    insert into partido (id,seleccion_id,temporada_id,rival_id,competicion,fecha,estado,goles_favor,goles_contra) values
      ('${PA}','u17','${T}','${R1}','Torneo demo','2026-11-07','jugado',3,1),('${PB}','u17','${T}','${R1}','Torneo demo','2026-11-14','jugado',1,1);
    insert into tarea (id,nombre,objetivo,autor_id) values ('${TAR}','Rondo demo','Objetivo de prueba','${U.s12}');
    insert into sesion (id,seleccion_id,objetivo_principal,autor_id) values ('${SES}','u17','Sesión demo','${U.s12}'),('${SES18}','u18','Sesión de otra selección','${U.s12}');
    insert into sesion_tarea (sesion_id,tarea_id,orden,duracion_min) values ('${SES}','${TAR}',1,12);
    insert into concepto (codigo,nombre,area,nivel,definicion) values ('TEC.DEMO','Concepto demo','tecnica',2,'Definición de prueba suficientemente larga');`);
  return db;
}
async function concentracion(db) {
  return (await q(db, U.s12, `insert into concentracion (seleccion_id,temporada_id,titulo,inicio,fin) values ('u17',$1,'Torneo demo','2026-11-01','2026-11-30') returning id`, [T])).rows[0].id;
}

test('actividad de sesión enlaza una sesión de la misma selección; el registro es de quien edita sesiones y rechaza salud', async () => {
  const db = await preparar(); const CON = await concentracion(db);
  const ins = (sesion, tipo = 'sesion', u = U.s12) => q(db, u, `insert into concentracion_actividad (concentracion_id,dia,hora_inicio,tipo,titulo,sesion_id) values ($1,'2026-11-03','10:00',$2,'Entreno',$3)`, [CON, tipo, sesion]);
  await ins(SES);
  await assert.rejects(ins(SES, 'reunion'), /tipo sesión/);
  await assert.rejects(ins(SES18), /misma selección/);
  // registro de tareas
  await q(db, U.s12, `insert into sesion_tarea_registro (sesion_id,tarea_id,orden,estado,minutos_reales) values ($1,$2,1,'modificada',9)`, [SES, TAR]);
  await assert.rejects(q(db, U.ana12, `insert into sesion_concepto_real (sesion_id,concepto_id) select $1, id from concepto`, [SES]), /row-level security/);
  await q(db, U.s12, `insert into sesion_concepto_real (sesion_id,concepto_id) select $1, id from concepto`, [SES]);
  const r = (await q(db, U.s12, `select * from trabajo_real_conceptos('u17')`)).rows;
  assert.equal(r.length, 1); assert.equal(r[0].codigo, 'TEC.DEMO'); assert.equal(r[0].sesiones, 1);
  assert.equal((await q(db, U.s14, `select * from trabajo_real_conceptos('u17')`)).rows.length, 0);            // otra selección no lo ve
  // si se borra la tarea de la sesión, su registro se va con ella
  await q(db, U.s12, `delete from sesion_tarea where sesion_id=$1`, [SES]);
  assert.equal((await q(db, U.s12, `select * from sesion_tarea_registro`)).rows.length, 0);
});

test('minutos de la concentración: previstos frente a jugados; NULL cuando no hay dato; lectura registrada y ajena vacía', async () => {
  const db = await preparar(); const CON = await concentracion(db);
  await db.exec(`insert into convocatoria (id,seleccion_id,titulo,estado,tipo,temporada_id) values ('${CONV}','u17','Lista torneo','publicada','definitiva','${T}');
    insert into convocado (convocatoria_id,jugador_id,estado) values ('${CONV}','${P.j12}','convocado');
    update concentracion set convocatoria_id='${CONV}' where id='${CON}'`);
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id,minutos) values ($1,$2,30)`, [PA, P.j12]);
  await q(db, U.s12, `insert into partido_jugador (partido_id,jugador_id) values ($1,$2)`, [PB, P.j12]);       // sin minutos registrados
  await q(db, U.s12, `insert into minutos_previstos (concentracion_id,jugador_id,minutos) values ($1,$2,60)`, [CON, P.j12]);
  await assert.rejects(q(db, U.s12, `insert into minutos_previstos (concentracion_id,jugador_id,minutos) values ($1,$2,-5)`, [CON, P.jmov]), /check|row-level/i);
  // la misma sentencia que usa la app (insertar o actualizar): debe permitirlo y sellar quién y cuándo
  const upsert = (m) => q(db, U.s12, `insert into minutos_previstos (concentracion_id,jugador_id,minutos) values ($1,$2,$3)
      on conflict (concentracion_id, jugador_id) do update set minutos = excluded.minutos`, [CON, P.j12, m]);
  await upsert(45); await upsert(60);
  assert.equal((await db.query(`select minutos, actualizado_por from minutos_previstos where jugador_id='${P.j12}'`)).rows[0].minutos, 60);
  assert.equal((await db.query(`select actualizado_por from minutos_previstos where jugador_id='${P.j12}'`)).rows[0].actualizado_por, U.s12);
  const r = (await q(db, U.s12, `select * from minutos_concentracion($1)`, [CON])).rows;
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].previstos, r[0].jugados, r[0].partidos_con_minutos, r[0].partidos_jugados], [60, 30, 1, 2]);
  assert.equal((await db.query(`select count(*)::int n from acceso where usuario_id='${U.s12}' and ambito='estadisticas'`)).rows[0].n >= 1, true);
  assert.equal((await q(db, U.s14, `select * from minutos_concentracion($1)`, [CON])).rows.length, 0);
  await assert.rejects(q(db, U.ana12, `insert into minutos_previstos (concentracion_id,jugador_id,minutos) values ($1,$2,10)`, [CON, P.j12]), /row-level security/);
});

test('quintetos: cinco distintos y presentes en el partido; forma canónica; lectura solo por función; resumen agrupa el mismo quinteto', async () => {
  const db = await preparar();
  const ids = [P.j12, jug(1), jug(2), jug(3), jug(4)];
  for (const [i, id] of ids.slice(1).entries()) await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${id}','Jugador${i}','Demo','2010-03-01');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values ('${id}','u17','${T}','convocable','2026-09-01',null)`);
  for (const id of ids) for (const p of [PA, PB]) await db.exec(`insert into partido_jugador (partido_id,jugador_id,minutos) values ('${p}','${id}',20)`);
  const ins = (partido, js, seg = 300, gf = 1, gc = 0, u = U.s12) => q(db, u, `insert into partido_quinteto (partido_id,parte,jugadores,segundos,goles_favor,goles_contra) values ($1,1,$2::uuid[],$3,$4,$5)`, [partido, `{${js.join(',')}}`, seg, gf, gc]);
  await ins(PA, ids, 300, 1, 0);
  await ins(PB, [...ids].reverse(), 200, 0, 1);                                           // mismos cinco, otro orden, otro partido
  await assert.rejects(ins(PA, ids.slice(0, 4)), /cinco jugadores distintos|check/i);                // cuatro no es un quinteto
  await assert.rejects(ins(PA, [ids[0], ids[0], ids[1], ids[2], ids[3]]), /cinco jugadores distintos/);
  await assert.rejects(ins(PA, [...ids.slice(0, 4), P.jmov]), /figurar en el partido/);
  await assert.rejects(ins(PA, ids, 300, 1, 0, U.ana12), /row-level security/);
  await assert.rejects(q(db, U.s12, 'select jugadores from partido_quinteto'), /permission denied/);
  const l = (await q(db, U.s12, `select * from leer_quintetos($1)`, [PA])).rows;
  assert.equal(l.length, 1); assert.equal(l[0].nombres.length, 5); assert.ok(l[0].nombres.every(Boolean));
  const r = (await q(db, U.s12, `select * from resumen_quintetos('u17')`)).rows;
  assert.equal(r.length, 1);                                                                // agrupados pese al orden distinto
  assert.deepEqual([r[0].partidos, r[0].segundos, r[0].goles_favor, r[0].goles_contra], [2, 500, 1, 1]);
  assert.equal((await q(db, U.s14, `select * from resumen_quintetos('u17')`)).rows.length, 0);
  assert.equal((await q(db, U.s14, `select * from leer_quintetos($1)`, [PA])).rows.length, 0);
});

test('porteros: trabajo solo de porteros, contenido POR.* y pertenencia vigente; lectura registrada; recuentos con portero-jugador en el partido', async () => {
  const db = await preparar();
  const G = jug(9);
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento,porta) values ('${G}','Portero','Demo','2010-02-02',true);
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values ('${G}','u17','${T}','convocable','2026-09-01',null);
    insert into contenido_metodologico (codigo,nivel,titulo) values ('POR.PJ','principio','Portero-jugador'),('ZZZ.OTRO','principio','No de porteros')`);
  const cid = (c) => `(select id from contenido_metodologico where codigo='${c}')`;
  const ins = (j, c, nota = null) => q(db, U.s12, `insert into portero_trabajo (jugador_id,seleccion_id,fecha,contenido_id,minutos,nota) values ($1,'u17','2026-11-03',${cid(c)},15,$2)`, [j, nota]);
  await ins(G, 'POR.PJ', 'Salida con el pie');
  await assert.rejects(ins(P.j12, 'POR.PJ'), /marcados como porteros/);
  await assert.rejects(ins(G, 'ZZZ.OTRO'), /currículo de porteros/);
  const r = (await q(db, U.s12, `select * from leer_trabajo_portero($1)`, [G])).rows;
  assert.equal(r.length, 1); assert.equal(r[0].codigo, 'POR.PJ');
  assert.equal((await q(db, U.s14, `select * from leer_trabajo_portero($1)`, [G])).rows.length, 0);
  await assert.rejects(q(db, U.s12, 'select nota from portero_trabajo'), /permission denied/);
  await q(db, U.s12, `update partido set pjug_goles_favor=2, pjug_goles_contra=1, pjug_perdidas=4 where id=$1`, [PA]);
  assert.equal((await q(db, U.s12, `select pjug_goles_contra from partido where id=$1`, [PA])).rows[0].pjug_goles_contra, 1);
  await assert.rejects(q(db, U.s12, `update partido set pjug_perdidas=-1 where id=$1`, [PA]), /check/i);
});

test('clips: solo https, con autorización declarada, sin salud, de la misma selección y sin jugadores ajenos', async () => {
  const db = await preparar();
  const ins = (o = {}, u = U.s12) => {
    const c = { titulo: 'Salida de presión', url: 'https://ejemplo.org/video/abc', ini: 120, fin: 150, autorizado: true, jugador: null, ...o };
    return q(db, u, `insert into clip_video (seleccion_id,titulo,url,inicio_seg,fin_seg,jugador_id,autorizado) values ('u17',$1,$2,$3,$4,$5,$6)`, [c.titulo, c.url, c.ini, c.fin, c.jugador, c.autorizado]);
  };
  await ins(); await ins({ jugador: P.j12, titulo: 'Acción individual' });
  await assert.rejects(ins({ url: 'http://ejemplo.org/v' }), /check/i);
  await assert.rejects(ins({ url: 'javascript:alert(1)' }), /check/i);
  await assert.rejects(ins({ autorizado: false }), /check/i);
  await assert.rejects(ins({ fin: 100 }), /check/i);
  await assert.rejects(ins({}, U.s14), /row-level security/);                                  // otra selección no crea clips de u17
  assert.equal((await q(db, U.s12, 'select * from clip_video')).rows.length, 2);
  assert.equal((await q(db, U.s14, 'select * from clip_video')).rows.length, 0);
});

test('feedback individual: borrador solo del autor; cerrado lo ve el cuerpo técnico del jugador; no se edita ni borra cerrado; sin salud', async () => {
  const db = await preparar();
  const alta = (u = U.s12, j = P.j12, sel = 'u17', m1 = 'Orientar el cuerpo antes de recibir') => q(db, u, `insert into feedback_jugador (jugador_id,seleccion_id,temporada_id,mejora_1) values ($1,$2,$3,$4) returning id`, [j, sel, T, m1]);
  const id = (await alta()).rows[0].id;
  await assert.rejects(alta(U.s14), /row-level security/);                                      // otra selección
  await assert.rejects(alta(U.s12, P.j12, 'u17', 'ab'), /check/i);
  assert.equal((await q(db, U.fis12, 'select id from feedback_jugador')).rows.length, 0);       // borrador: solo su autor
  await assert.rejects(q(db, U.fis12, `select cerrar_feedback_jugador($1)`, [id]), /sin permiso/);
  await q(db, U.s12, `select cerrar_feedback_jugador($1)`, [id]);
  assert.equal((await q(db, U.fis12, 'select id from feedback_jugador')).rows.length, 1);       // cerrado: lo ve el cuerpo técnico del jugador
  assert.equal((await q(db, U.s14, 'select id from feedback_jugador')).rows.length, 0);
  assert.equal((await q(db, U.s12, `update feedback_jugador set mejora_1='Otra cosa distinta' where id=$1`, [id])).affectedRows, 0);
  assert.equal((await q(db, U.s12, `delete from feedback_jugador where id=$1`, [id])).affectedRows, 0);
  await assert.rejects(q(db, U.s12, `select cerrar_feedback_jugador($1)`, [id]), /ya está cerrado/);
});
