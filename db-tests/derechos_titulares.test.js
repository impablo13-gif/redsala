// Derechos de los titulares con TODAS las tablas con datos de jugadores: supresión (borrar y seudonimizar) y exportación (sql/33 §6)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27', PA = '60000000-0000-0000-0000-0000000000b1';
const SIN_DATOS_PROPIOS = ['supresion', 'acceso'];      // constancia de la supresión (solo uuid) y registro de accesos: se conservan a propósito

async function tablasConJugador(db) {
  const fk = (await db.query(`select distinct cl.relname t from pg_constraint c join pg_class cl on cl.oid = c.conrelid join pg_namespace n on n.oid = cl.relnamespace and n.nspname = 'public'
                               where c.contype = 'f' and c.confrelid = 'jugador'::regclass`)).rows.map(r => r.t);
  return [...new Set([...fk, 'convocado_nota', 'convocatoria_cambio', 'partido_quinteto', 'convocatoria_motivo'])].filter(t => !SIN_DATOS_PROPIOS.includes(t)).sort();
}

async function conDatos() {
  const db = await nuevaBD();
  await db.exec(`insert into rival (id,nombre) values ('70000000-0000-0000-0000-0000000000a1','Rival Demo');
    insert into partido (id,seleccion_id,temporada_id,rival_id,fecha,estado,goles_favor,goles_contra) values ('${PA}','u17','${T}','70000000-0000-0000-0000-0000000000a1','2026-11-07','jugado',2,1);
    update jugador set club_actual='Club A', localidad='Localidad Demo' where id='${P.j12}';
    update jugador set club_actual='Club B' where id='${P.j12}'`);
  const s = (sql, p = []) => q(db, U.s12, sql, p);
  await s(`insert into seguimiento (jugador_id,seleccion_id,temporada_id,estado,nota) values ($1,'u17',$2,'observacion','nota de seguimiento')`, [P.j12, T]);
  await s(`insert into seguimiento_personal (jugador_id) values ($1)`, [P.j12]);
  await s(`insert into scouting_jugador (jugador_id,fortalezas,perfil_jugador,detectado_por) values ($1,'fortaleza detectada','perfil libre','Persona X')`, [P.j12]);
  await s(`insert into observacion_jugador (jugador_id,fecha,contexto,club_observado,nota,fuente) values ($1,'2026-10-10','Partido de liga','Club A','nota de observación','video')`, [P.j12]);
  await s(`insert into informe_jugador (jugador_id,tipo,titulo,seleccion_id,temporada_id,observaciones) values ($1,'tecnico','Informe técnico','u17',$2,'texto del informe')`, [P.j12, T]);
  await s(`insert into feedback_jugador (jugador_id,seleccion_id,temporada_id,fortaleza,mejora_1) values ($1,'u17',$2,'lo hace bien','mejorar la orientación')`, [P.j12, T]);
  await s(`insert into agenda_observacion (seleccion_id,jugador_id,fecha,responsable_id,nota) values ('u17',$1,'2026-11-20',$2,'ver en liga')`, [P.j12, U.s12]);
  await s(`insert into clip_video (seleccion_id,titulo,url,inicio_seg,jugador_id,autorizado,nota) values ('u17','Acción de pase','https://ejemplo.org/v',10,$1,true,'nota de clip')`, [P.j12]);
  await s(`insert into partido_jugador (partido_id,jugador_id,minutos,goles) values ($1,$2,30,1)`, [PA, P.j12]);
  // lista PUBLICADA con motivo (la supresión debe poder quitar a un convocado de una lista publicada) y una nota privada
  const obs = (await s(`select id from observacion_jugador where jugador_id=$1`, [P.j12])).rows[0].id;
  const cid = (await s(`insert into convocatoria (seleccion_id,titulo,tipo,temporada_id) values ('u17','Lista demo','definitiva',$1) returning id`, [T])).rows[0].id;
  await s(`insert into convocado (convocatoria_id,jugador_id) values ($1,$2)`, [cid, P.j12]);
  await s(`insert into convocatoria_motivo (convocatoria_id,jugador_id,motivo,observaciones) values ($1,$2,'motivo de la convocatoria',$3)`, [cid, P.j12, [obs]]);
  await s(`select publicar_convocatoria($1)`, [cid]);
  await s(`insert into nota_privada (jugador_id,texto) values ($1,'nota privada del seleccionador')`, [P.j12]);
  const cid2 = (await db.query(`insert into campo_personalizado (clave,etiqueta,tipo) values ('criterio_propio','Criterio propio','texto') returning id`)).rows[0].id;
  await s(`insert into valor_campo_jugador (campo_id,jugador_id,valor) values ($1,$2,'valor personalizado del jugador')`, [cid2, P.j12]);
  const tid = (await s(`insert into traspaso (seleccion_id,temporada_id,titulo) values ('u17',$1,'Traspaso de prueba') returning id`, [T])).rows[0].id;
  await s(`insert into traspaso_item (traspaso_id,jugador_id,texto) values ($1,$2,'nota de traspaso sobre el jugador')`, [tid, P.j12]);
  return db;
}
const cuenta = async (db, t) => (await db.query(`select count(*)::int n from ${t} where jugador_id = '${P.j12}'`)).rows[0].n;

test('guarda: toda tabla con datos de un jugador está en la supresión y en la exportación (si se crea una tabla nueva y se olvida, falla)', async () => {
  const db = await nuevaBD();
  const def = async (f) => (await db.query(`select pg_get_functiondef('${f}'::regproc) d`)).rows[0].d;
  const supr = await def('_aplicar_supresiones'), expo = await def('exportar_jugador');
  const faltanSupr = [], faltanExpo = [];
  for (const t of await tablasConJugador(db)) {
    if (!new RegExp(`delete from ${t}\\b`).test(supr)) faltanSupr.push(t);
    if (!new RegExp(`from ${t}\\b`).test(expo)) faltanExpo.push(t);
  }
  // Se admite que no se exporten: convocatoria_cambio (registro técnico de cambios de lista, ya reflejado en 'convocatorias') y seguimiento_personal
  // (marcador privado de cada usuario: solo lo ve su dueño, ni siquiera administración, y por tanto tampoco se vuelca en una exportación administrativa).
  assert.deepEqual(faltanSupr, [], `sin supresión: ${faltanSupr.join(', ')}`);
  assert.deepEqual(faltanExpo.filter(t => !['convocatoria_cambio', 'seguimiento_personal'].includes(t)), [],`sin exportación: ${faltanExpo.join(', ')}`);
});

test('borrar un jugador con datos en todas las áreas: no falla y no deja nada suyo', async () => {
  const db = await conDatos();
  await q(db, U.admin, `select suprimir_jugador('${P.j12}','borrar','solicitud_titular')`);
  assert.equal((await db.query(`select count(*)::int n from jugador where id='${P.j12}'`)).rows[0].n, 0);
  for (const t of (await tablasConJugador(db)).filter(t => !['partido_quinteto', 'convocatoria_cambio'].includes(t))) assert.equal(await cuenta(db, t), 0, t);
  assert.equal((await db.query(`select count(*)::int n from supresion where jugador_id='${P.j12}'`)).rows[0].n, 1);       // queda la constancia, solo con uuid
});

test('seudonimizar: se vacían los textos libres de todas las áreas y no queda el club en el historial', async () => {
  const db = await conDatos();
  await q(db, U.admin, `select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`);
  const uno = async (sql) => (await db.query(sql)).rows[0];
  assert.equal((await uno(`select nombre from jugador where id='${P.j12}'`)).nombre, '[seudonimizado]');
  assert.deepEqual(Object.values(await uno(`select nota from seguimiento where jugador_id='${P.j12}'`)), [null]);
  const sc = await uno(`select fortalezas, perfil_jugador, detectado_por from scouting_jugador where jugador_id='${P.j12}'`); assert.deepEqual(Object.values(sc), [null, null, null]);
  const ob = await uno(`select nota, club_observado, contexto from observacion_jugador where jugador_id='${P.j12}'`); assert.deepEqual([ob.nota, ob.club_observado, ob.contexto], [null, null, '[suprimido]']);
  const inf = await uno(`select titulo, observaciones from informe_jugador where jugador_id='${P.j12}'`); assert.deepEqual([inf.titulo, inf.observaciones], ['[suprimido]', null]);
  const fb = await uno(`select fortaleza, mejora_1 from feedback_jugador where jugador_id='${P.j12}'`); assert.deepEqual([fb.fortaleza, fb.mejora_1], [null, '[suprimido]']);
  assert.equal(await cuenta(db, 'agenda_observacion'), 0);
  assert.equal(await cuenta(db, 'seguimiento_personal'), 0);
  assert.equal(await cuenta(db, 'nota_privada'), 0);
  assert.equal(await cuenta(db, 'valor_campo_jugador'), 0);                                                                  // los valores personalizados también se suprimen
  assert.equal((await uno(`select texto from traspaso_item where jugador_id='${P.j12}'`)).texto, '[suprimido]');
  const mo = await uno(`select motivo, observaciones from convocatoria_motivo where jugador_id='${P.j12}'`); assert.deepEqual([mo.motivo, mo.observaciones], [null, []]);
  const cl = await uno(`select nota, titulo, jugador_id from clip_video where seleccion_id='u17'`); assert.deepEqual([cl.nota, cl.titulo, cl.jugador_id], [null, '[suprimido]', null]);
  assert.equal((await db.query(`select count(*)::int n from jugador_club_cambio where jugador_id='${P.j12}' and (club_anterior is not null or club_nuevo is not null)`)).rows[0].n, 0);
  assert.equal(await cuenta(db, 'partido_jugador'), 1);                                                                       // las estadísticas agregadas se conservan sin identidad
});

test('exportación completa del jugador: incluye todas las áreas y no mezcla datos de otro jugador', async () => {
  const db = await conDatos();
  const x = (await q(db, U.admin, `select exportar_jugador('${P.j12}') as r`)).rows[0].r;
  for (const k of ['seguimiento', 'observaciones', 'informes_jugador', 'estadisticas', 'feedback', 'clips', 'agenda_observacion', 'cambios_club', 'decisiones_convocatoria', 'notas_privadas', 'notas_traspaso', 'campos_personalizados']) assert.equal(x[k].length >= 1, true, k);
  assert.equal(x.ficha_scouting.fortalezas, 'fortaleza detectada');
  assert.ok(!JSON.stringify(x).includes(P.j14));
});
