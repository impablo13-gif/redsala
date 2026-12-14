// Coordinación y dirección metodológica (sql/31)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27';

test('cumplimiento: hechos por selección, solo coordinación o administración; sin datos personales', async () => {
  const db = await nuevaBD();
  await assert.rejects(q(db, U.s12, `select * from cumplimiento_selecciones($1)`, [T]), /solo coordinación/);
  const r = (await q(db, U.coord, `select * from cumplimiento_selecciones($1)`, [T])).rows;
  assert.ok(r.length >= 3);
  const u17 = r.find(x => x.seleccion_id === 'u17');
  assert.equal(u17.jugadores, 1); assert.equal(u17.modelo_version, null); assert.equal(u17.etapa, null); assert.equal(u17.hay_borrador, false);
  assert.equal(u17.sin_ficha_scouting, 1);                                               // el jugador vigente no tiene ficha
  assert.deepEqual(Object.keys(u17).filter(k => /nombre_jug|apellidos|nacimiento/.test(k)), []);
  await q(db, U.s12, `insert into modelo_juego (seleccion_id,temporada_id,titulo,identidad) values ('u17',$1,'Modelo U-17','Identidad')`, [T]);
  assert.equal((await q(db, U.admin, `select hay_borrador from cumplimiento_selecciones($1) where seleccion_id='u17'`, [T])).rows[0].hay_borrador, true);
});

test('conflictos del calendario: jugador en dos selecciones, mismo lugar y técnico en dos selecciones a la vez', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into evento (id,seleccion_id,tipo,titulo,inicio,fin,lugar) values
    ('c0000000-0000-0000-0000-00000000000a','u17','concentracion','Concentración U-17','2026-12-05 09:00+00','2026-12-06 18:00+00','CAR de prueba'),
    ('c0000000-0000-0000-0000-00000000000b','u18','concentracion','Concentración U-18','2026-12-06 10:00+00','2026-12-07 18:00+00',' car de prueba '),
    ('c0000000-0000-0000-0000-00000000000c','u17','partido','Partido U-17 sin fin','2027-01-20 17:00+00',null,null),
    ('c0000000-0000-0000-0000-00000000000d','u18','partido','Partido U-18 sin fin','2027-01-21 17:00+00',null,null);
    insert into convocatoria (id,seleccion_id,evento_id,titulo,estado,tipo,temporada_id) values
      ('d0000000-0000-0000-0000-00000000000a','u17','c0000000-0000-0000-0000-00000000000a','Lista U-17','publicada','definitiva','${T}'),
      ('d0000000-0000-0000-0000-00000000000b','u18','c0000000-0000-0000-0000-00000000000b','Lista U-18','publicada','definitiva','${T}');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values ('${P.jmov}','u17','${T}','convocable','2026-09-01',null);
    insert into convocado (convocatoria_id,jugador_id,estado) values
      ('d0000000-0000-0000-0000-00000000000a','${P.jmov}','convocado'),('d0000000-0000-0000-0000-00000000000b','${P.jmov}','convocado');
    insert into miembro values ('${U.s12}','u18','ayudante','{}')`);                                 // un técnico en dos selecciones
  await assert.rejects(q(db, U.s12, `select * from conflictos_calendario('2026-11-01','2027-03-01')`), /solo coordinación/);
  const r = (await q(db, U.coord, `select * from conflictos_calendario('2026-11-01','2027-03-01')`)).rows;
  const tipos = r.map(x => x.tipo).sort();
  assert.deepEqual(tipos, ['jugador', 'lugar', 'tecnico']);                                      // el partido sin fin del día 20 y el del 21 NO coinciden
  assert.equal(r.find(x => x.tipo === 'jugador').referencia, P.jmov);
  assert.equal(r.find(x => x.tipo === 'tecnico').referencia, U.s12);
  // una baja no cuenta como conflicto de jugador
  await db.exec(`update convocado set estado='baja' where convocatoria_id='d0000000-0000-0000-0000-00000000000b'`);
  assert.equal((await q(db, U.coord, `select * from conflictos_calendario('2026-11-01','2027-03-01')`)).rows.filter(x => x.tipo === 'jugador').length, 0);
  // sin fin el evento dura el día: mismo día en dos selecciones sí choca
  await db.exec(`update evento set inicio='2027-01-20 20:00+00' where id='c0000000-0000-0000-0000-00000000000d'`);
  assert.ok((await q(db, U.coord, `select * from conflictos_calendario('2026-11-01','2027-03-01')`)).rows.some(x => x.tipo === 'tecnico' && x.titulo_a.includes('sin fin')));
});

test('promociones: fuera de edad → selecciones de su rama que lo admiten; pasar_jugador cierra y abre pertenencia con auditoría', async () => {
  const db = await nuevaBD();
  const J = '10000000-0000-0000-0000-0000000000c9';
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${J}','Mayor','Demo','2008-05-01');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values ('${J}','u17','${T}','convocable','2026-09-01',null)`);
  await assert.rejects(q(db, U.s12, `select * from propuestas_promocion($1)`, [T]), /solo coordinación/);
  const r = (await q(db, U.coord, `select * from propuestas_promocion($1)`, [T])).rows;
  const p = r.find(x => x.jugador_id === J);
  assert.equal(p.seleccion_actual, 'u17'); assert.equal(p.anio_nacimiento, 2008); assert.equal(p.anio_limite, 2010);
  assert.deepEqual(p.candidatas, ['u19', 'u21']);                                                // nacido en 2008: U-18 (2009) no lo admite; U-19 (2008) y U-21 sí
  assert.equal(r.filter(x => x.jugador_id === P.j12).length, 0);                                 // los que están en edad no aparecen
  await assert.rejects(q(db, U.s12, `select pasar_jugador($1,'u19',$2)`, [J, T]), /solo coordinación/);
  await assert.rejects(q(db, U.coord, `select pasar_jugador($1,'u17',$2)`, [J, T]), /ya está/);
  await q(db, U.coord, `select pasar_jugador($1,'u19',$2)`, [J, T]);
  const pert = (await db.query(`select seleccion_id, hasta from pertenencia where jugador_id='${J}' order by desde, seleccion_id`)).rows;
  assert.equal(pert.length, 2); assert.equal(pert.filter(x => x.hasta === null)[0].seleccion_id, 'u19'); assert.notEqual(pert.find(x => x.seleccion_id === 'u17').hasta, null);
  assert.equal((await db.query(`select count(*)::int n from auditoria where accion='PASO_DE_CATEGORIA'`)).rows[0].n, 1);
  assert.equal((await q(db, U.coord, `select * from propuestas_promocion($1)`, [T])).rows.some(x => x.jugador_id === J), false);   // ya no está fuera de edad
});

test('implantación del modelo: solo coordinación, administración o grupo; hechos sin ranking', async () => {
  const db = await nuevaBD();
  await assert.rejects(q(db, U.s12, `select * from implantacion_modelo($1)`, [T]), /solo coordinación/);
  const m = (await q(db, U.s12, `insert into modelo_juego (seleccion_id,temporada_id,titulo,identidad) values ('u17',$1,'Modelo','Identidad') returning id`, [T])).rows[0].id;
  const pr = (await q(db, U.s12, `insert into modelo_elemento (modelo_id,tipo,titulo) values ($1,'principio','Principio uno') returning id`, [m])).rows[0].id;
  await q(db, U.s12, `insert into modelo_elemento (modelo_id,tipo,titulo) values ($1,'principio','Principio dos')`, [m]);
  const t = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Tarea','Obj','u17','seleccion') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [pr, t]);
  const f = (await q(db, U.coord, `select * from implantacion_modelo($1)`, [T])).rows.find(x => x.seleccion_id === 'u17');
  assert.deepEqual([f.estado, f.version, f.elementos, f.con_tarea, f.derivado_del_marco], ['borrador', 1, 2, 1, false]);
  await q(db, U.admin, `select admin_grupo_alta($1,'mdj')`, [U.s14]);
  assert.ok((await q(db, U.s14, `select * from implantacion_modelo($1)`, [T])).rows.length >= 3);   // el grupo del modelo también la ve
});

test('tareas recomendadas: solo el autor propone una tarea compartida; decide el grupo con acta; al recomendar la ven todos', async () => {
  const db = await nuevaBD();
  await q(db, U.admin, `select admin_grupo_alta($1,'metodologia')`, [U.s14]);
  const priv = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id) values ('Privada','Obj','u17') returning id`)).rows[0].id;
  const t = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Compartida','Obj','u17','seleccion') returning id`)).rows[0].id;
  await assert.rejects(q(db, U.s12, `select proponer_tarea_recomendada($1,'desarrollo')`, [priv]), /comparte la tarea/);
  await assert.rejects(q(db, U.ana12, `select proponer_tarea_recomendada($1,'desarrollo')`, [t]), /solo el autor/);
  await assert.rejects(q(db, U.s12, `select proponer_tarea_recomendada($1,'inventada')`, [t]), /etapa no válida/);
  await q(db, U.s12, `select proponer_tarea_recomendada($1,'desarrollo')`, [t]);
  await assert.rejects(q(db, U.s12, `select proponer_tarea_recomendada($1,'desarrollo')`, [t]), /ya está propuesta/);
  assert.equal((await q(db, U.ana12, `select * from tarea_recomendada`)).rows.length, 0);          // una propuesta no es pública
  await assert.rejects(q(db, U.s12, `select decidir_tarea_recomendada($1,'recomendada','desarrollo','Acta 1')`, [t]), /grupo de trabajo/);
  await assert.rejects(q(db, U.s14, `select decidir_tarea_recomendada($1,'recomendada','desarrollo','')`, [t]), /acta/);
  await q(db, U.s14, `select decidir_tarea_recomendada($1,'recomendada','desarrollo','Acta 4/2026','Buena para la etapa')`, [t]);
  assert.equal((await q(db, U.ana12, `select estado, etapa, acta_ref from tarea_recomendada`)).rows[0].acta_ref, 'Acta 4/2026');
  assert.equal((await q(db, U.s14, `select 1 from tarea where id=$1`, [t])).rows.length, 1);       // otra selección ya ve la tarea
  await q(db, U.s14, `select decidir_tarea_recomendada($1,'retirada',null,'Acta 9/2026')`, [t]);
  await q(db, U.s12, `select proponer_tarea_recomendada($1,null)`, [t]);                           // una retirada puede volver a proponerse
});

test('expectativas por etapa: las define el grupo, vigentes con acta; el avance cuenta tareas y sesiones por selección', async () => {
  const db = await nuevaBD();
  await q(db, U.admin, `select admin_grupo_alta($1,'metodologia')`, [U.s14]);
  const c = (await q(db, U.s14, `insert into concepto (codigo,nombre,area,nivel,definicion) values ('TEC.PAS','Pase','tecnica',2,'Definición suficientemente larga.') returning id`)).rows[0].id;
  await assert.rejects(q(db, U.s12, `insert into expectativa_etapa (etapa,concepto_id,titulo) values ('desarrollo',$1,'Intruso')`, [c]), /row-level security/);
  const e = (await q(db, U.s14, `insert into expectativa_etapa (etapa,concepto_id,titulo,descripcion) values ('desarrollo',$1,'Pase con ambos perfiles','Se espera que...') returning id`, [c])).rows[0].id;
  assert.equal((await q(db, U.ana12, `select 1 from expectativa_etapa`)).rows.length, 0);          // el borrador no lo ve el resto
  await assert.rejects(q(db, U.s14, `select decidir_expectativa($1,'vigente','')`, [e]), /acta/);
  await q(db, U.s14, `select decidir_expectativa($1,'vigente','Acta 2/2026')`, [e]);
  assert.equal((await q(db, U.ana12, `select 1 from expectativa_etapa`)).rows.length, 1);          // vigente: lo ve el personal
  assert.equal((await q(db, U.s14, `update expectativa_etapa set titulo='Cambiado' where id=$1`, [e])).affectedRows, 0);   // vigente no se edita
  await assert.rejects(q(db, U.s12, `select * from avance_expectativas()`), /solo coordinación/);
  assert.equal((await q(db, U.coord, `select * from avance_expectativas()`)).rows.length, 0);      // ninguna selección tiene etapa: no se inventa
  await q(db, U.admin, `select admin_asignar_etapa('u17','desarrollo')`);
  const t = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Pases','Obj','u17','seleccion') returning id`)).rows[0].id;
  const s = (await q(db, U.s12, `insert into sesion (seleccion_id,objetivo_principal,visibilidad) values ('u17','S','seleccion') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into tarea_concepto (tarea_id,concepto_id) values ($1,$2)`, [t, c]);
  await q(db, U.s12, `insert into sesion_tarea (sesion_id,tarea_id,orden) values ($1,$2,1)`, [s, t]);
  const av = (await q(db, U.coord, `select * from avance_expectativas()`)).rows;
  assert.deepEqual([av.length, av[0].seleccion_id, av[0].tareas, av[0].sesiones], [1, 'u17', 1, 1]);
});

test('formación: la define el grupo; la ve el personal; lo visto es del profesional y lo ven él, metodología y coordinación', async () => {
  const db = await nuevaBD();
  await q(db, U.admin, `select admin_grupo_alta($1,'metodologia')`, [U.s14]);
  await assert.rejects(q(db, U.s12, `insert into formacion_recurso (titulo,tipo,enlace) values ('Intruso','video','https://ejemplo.org')`), /row-level security/);
  await assert.rejects(q(db, U.s14, `insert into formacion_recurso (titulo,tipo,enlace) values ('Mal enlace','video','javascript:alert(1)')`), /check/i);
  const r = (await q(db, U.s14, `insert into formacion_recurso (titulo,tipo,descripcion,enlace,etapa,tema) values ('Salida de presión','sesion_modelo','Sesión modelo','https://ejemplo.org/sesion','desarrollo','ABP') returning id`)).rows[0].id;
  assert.equal((await q(db, U.ana12, `select 1 from formacion_recurso`)).rows.length, 1);
  await q(db, U.s12, `insert into formacion_visto (recurso_id,nota) values ($1,'Visto en la reunión')`, [r]);
  await assert.rejects(q(db, U.s12, `insert into formacion_visto (recurso_id,usuario_id) values ($1,$2)`, [r, U.ana12]), /permission denied|row-level security/);   // no se marca por otro
  await q(db, U.ana12, `insert into formacion_visto (recurso_id) values ($1)`, [r]);
  assert.equal((await q(db, U.s12, `select 1 from formacion_visto`)).rows.length, 1);              // cada uno ve lo suyo
  assert.equal((await q(db, U.s14, `select 1 from formacion_visto`)).rows.length, 2);              // el grupo de metodología ve todo
  assert.equal((await q(db, U.coord, `select 1 from formacion_visto`)).rows.length, 2);
  assert.equal((await q(db, U.s12, `delete from formacion_visto`)).affectedRows, 1);               // cada uno borra lo suyo
  await assert.rejects(como(db, null, d => d.query('select 1 from formacion_recurso')), /permission denied/);
});
