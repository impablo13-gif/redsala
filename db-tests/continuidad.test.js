// Continuidad entre ventanas y red de seguimiento (sql/33)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const T = '2026-27';
const TAR = '82000000-0000-0000-0000-000000000001', SES = '81000000-0000-0000-0000-000000000001';

test('reparto por ventanas: planificado y trabajado se distinguen; el trabajo real sale del registro de la sesión', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into tarea (id,nombre,objetivo,autor_id) values ('${TAR}','Rondo demo','Objetivo de prueba','${U.s12}');
    insert into sesion (id,seleccion_id,objetivo_principal,autor_id) values ('${SES}','u17','Sesión demo','${U.s12}');
    insert into sesion_tarea (sesion_id,tarea_id,orden,duracion_min) values ('${SES}','${TAR}',1,12)`);
  await q(db, U.s12, `insert into modelo_juego (seleccion_id,temporada_id,titulo,identidad) values ('u17',$1,'Modelo U-17','Identidad de prueba')`, [T]);
  const mid = (await db.query(`select id from modelo_juego where seleccion_id='u17'`)).rows[0].id;
  await q(db, U.s12, `insert into modelo_elemento (modelo_id,tipo,titulo) values ($1,'principio','Salida de presión'),($1,'principio','Pressing tras pérdida')`, [mid]);
  const els = (await db.query(`select id, titulo from modelo_elemento order by titulo`)).rows;
  const salida = els.find(e => e.titulo === 'Salida de presión').id, press = els.find(e => e.titulo === 'Pressing tras pérdida').id;
  await q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [salida, TAR]);
  const c1 = (await q(db, U.s12, `insert into concentracion (seleccion_id,temporada_id,titulo,inicio,fin) values ('u17',$1,'Ventana 1','2026-11-01','2026-11-03') returning id`, [T])).rows[0].id;
  const c2 = (await q(db, U.s12, `insert into concentracion (seleccion_id,temporada_id,titulo,inicio,fin) values ('u17',$1,'Ventana 2','2027-02-01','2027-02-03') returning id`, [T])).rows[0].id;
  await q(db, U.s12, `insert into concentracion_elemento (concentracion_id,elemento_id) values ($1,$2),($3,$2)`, [c1, press, c2]);   // pressing: planificado en las dos ventanas
  await q(db, U.s12, `insert into concentracion_actividad (concentracion_id,dia,hora_inicio,tipo,titulo,sesion_id) values ($1,'2026-11-02','10:00','sesion','Entreno',$2)`, [c1, SES]);
  const celdas = async () => (await q(db, U.s12, `select * from reparto_ventanas('u17',$1)`, [T])).rows;
  let r = await celdas();
  assert.equal(r.length, 4);                                                                         // 2 elementos × 2 ventanas
  const f = (el, v) => r.find(x => x.elemento_id === el && x.ventana === v);
  assert.equal(f(press, 'Ventana 1').planificado, true); assert.equal(f(press, 'Ventana 1').trabajado, false);
  assert.equal(f(salida, 'Ventana 1').planificado, false); assert.equal(f(salida, 'Ventana 1').trabajado, false);   // sin registro aún: no cuenta como trabajado
  await q(db, U.s12, `insert into sesion_tarea_registro (sesion_id,tarea_id,orden,estado) values ($1,$2,1,'omitida')`, [SES, TAR]);
  r = await celdas(); assert.equal(f(salida, 'Ventana 1').trabajado, false);                          // omitida no cuenta
  await q(db, U.s12, `update sesion_tarea_registro set estado='hecha' where sesion_id=$1`, [SES]);
  r = await celdas(); assert.equal(f(salida, 'Ventana 1').trabajado, true); assert.equal(f(salida, 'Ventana 2').trabajado, false);
  assert.equal((await q(db, U.s14, `select * from reparto_ventanas('u17',$1)`, [T])).rows.length, 0);   // otra selección no lo ve
  // un elemento de otra selección o de un tipo no planificable se rechaza; una ventana cerrada no admite cambios
  await q(db, U.s14, `insert into modelo_juego (seleccion_id,temporada_id,titulo,identidad) values ('u15',$1,'Modelo U-15','x')`, [T]).catch(() => {});
  await q(db, U.s12, `insert into modelo_elemento (modelo_id,tipo,titulo,puesto) values ($1,'rol','Cierre','cierre')`, [mid]);
  const rol = (await db.query(`select id from modelo_elemento where tipo='rol'`)).rows[0].id;
  await assert.rejects(q(db, U.s12, `insert into concentracion_elemento (concentracion_id,elemento_id) values ($1,$2)`, [c1, rol]), /principios, subprincipios y sistemas/);
  await assert.rejects(q(db, U.ana12, `insert into concentracion_elemento (concentracion_id,elemento_id) values ($1,$2)`, [c1, salida]), /row-level security/);
});

test('agenda de observación: jugador de la selección, responsable del cuerpo técnico, sin salud; lo resuelto no se reabre', async () => {
  const db = await nuevaBD();
  const ins = (u, j, resp = U.s12, nota = null) => q(db, u, `insert into agenda_observacion (seleccion_id,jugador_id,fecha,lugar,competicion,responsable_id,nota) values ('u17',$1,'2026-11-14','Pabellón demo','Liga demo',$2,$3) returning id`, [j, resp, nota]);
  const id = (await ins(U.s12, P.j12)).rows[0].id;
  await assert.rejects(ins(U.s12, P.j14), /no pertenece ahora/);                                   // jugador de otra selección
  await assert.rejects(ins(U.s12, P.j12, U.s14), /responsable debe ser del cuerpo técnico/);       // responsable de otra selección
  await assert.rejects(ins(U.ana12, P.j12), /row-level security/);                                 // sin permiso de jugadores
  assert.equal((await q(db, U.s14, `select * from agenda_observacion`)).rows.length, 0);
  await q(db, U.s12, `update agenda_observacion set estado='hecha' where id=$1`, [id]);
  assert.ok((await db.query(`select resuelta_en from agenda_observacion where id='${id}'`)).rows[0].resuelta_en);
  await assert.rejects(q(db, U.s12, `update agenda_observacion set estado='pendiente' where id=$1`, [id]), /no se modifica/);
});

test('acuerdos del cuerpo técnico: cualquiera del staff los crea, el responsable los cierra, lo cerrado no se reabre, otra selección no los ve', async () => {
  const db = await nuevaBD();
  const ins = (u, resp, titulo = 'Preparar vídeo del rival') => q(db, u, `insert into acuerdo_staff (seleccion_id,titulo,responsable_id,vence,origen) values ('u17',$1,$2,'2026-11-20','reunión') returning id`, [titulo, resp]);
  const id = (await ins(U.ana12, U.fis12)).rows[0].id;                                              // el analista crea, asigna al preparador
  await assert.rejects(ins(U.s12, U.s14), /responsable debe ser del cuerpo técnico/);
  await assert.rejects(ins(U.s14, U.fis12), /row-level security/);                                    // quien no es de u17 no crea en u17
  assert.equal((await q(db, U.s14, `select * from acuerdo_staff`)).rows.length, 0);
  assert.equal((await q(db, U.fis12, `update acuerdo_staff set estado='en_curso' where id=$1`, [id])).affectedRows, 1);   // responsable
  assert.equal((await q(db, U.s12, `update acuerdo_staff set estado='hecho' where id=$1`, [id])).affectedRows, 1);         // seleccionador (calendario:editar)
  await assert.rejects(q(db, U.s12, `update acuerdo_staff set estado='pendiente' where id=$1`, [id]), /no se reabre/);
  assert.ok((await db.query(`select cerrado_en from acuerdo_staff where id='${id}'`)).rows[0].cerrado_en);
});

test('cambios de club, fuente de la observación y seguimiento «desde la última vez»', async () => {
  const db = await nuevaBD();
  await db.exec(`update jugador set club_actual='Club A' where id='${P.j12}'`);
  await db.exec(`update jugador set club_actual='Club B' where id='${P.j12}'`);
  await db.exec(`update jugador set club_actual='Club B' where id='${P.j12}'`);                    // sin cambio real: no registra
  assert.equal((await q(db, U.s12, `select * from jugador_club_cambio where jugador_id=$1`, [P.j12])).rows.length, 2);
  assert.equal((await q(db, U.s14, `select * from jugador_club_cambio where jugador_id=$1`, [P.j12])).rows.length, 0);
  await assert.rejects(q(db, U.s12, `insert into jugador_club_cambio (jugador_id,club_nuevo) values ($1,'X')`, [P.j12]), /permission denied/);
  await q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto,fuente) values ($1,'2026-10-01','Partido de liga','video'),($1,'2026-11-10','Torneo','presencial')`, [P.j12]);
  await assert.rejects(q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto,fuente) values ($1,'2026-11-11','x y z','telepatia')`, [P.j12]), /check/i);
  const r = (await q(db, U.s12, `select * from seguimiento_desde('u17','2026-10-15')`)).rows.find(x => x.jugador_id === P.j12);
  assert.equal(r.observaciones, 1); assert.equal(String(r.ultima).slice(0, 10) >= '2026-11-10', true);
  const r0 = (await q(db, U.s12, `select * from seguimiento_desde('u17','2026-01-01')`)).rows.find(x => x.jugador_id === P.j12);
  assert.equal(r0.observaciones, 2);
  assert.equal((await q(db, U.s14, `select * from seguimiento_desde('u17','2026-01-01')`)).rows.length, 0);   // no ve la selección ajena
});

test('categoría lógica por edad: un jugador con edad de U-15 en la U-18 «juega por encima» sin cambiar de selección', async () => {
  const db = await nuevaBD();
  const A = '10000000-0000-0000-0000-0000000000a5', B = '10000000-0000-0000-0000-0000000000a6', C = '10000000-0000-0000-0000-0000000000a7';
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${A}','Joven','Demo','2012-05-01'),('${B}','Natural','Demo','2009-03-01'),('${C}','Mayor','Demo','2007-01-01');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values
      ('${A}','u18','${T}','convocable','2026-09-01',null),('${B}','u18','${T}','convocable','2026-09-01',null),('${C}','u18','${T}','convocable','2026-09-01',null)`);
  const r = (await q(db, U.coord, `select * from juega_por_encima('u18',$1)`, [T])).rows;
  assert.deepEqual(r.filter(x => [A, B, C].includes(x.jugador_id)).map(x => [x.jugador_id, x.categoria_logica]), [[A, 'u15']]);              // el de 2012 es de U-15; el de 2009 es de U-18; el de 2007 está fuera de edad (no es «por encima»)
  assert.equal((await db.query(`select seleccion_id from pertenencia where jugador_id='${A}' and hasta is null`)).rows[0].seleccion_id, 'u18');   // no se mueve
  assert.equal((await q(db, U.s12, `select * from juega_por_encima('u18',$1)`, [T])).rows.length, 0);   // el seleccionador de u17 no ve u18
  assert.ok((await q(db, U.s14, `select * from juega_por_encima('u18',$1)`, [T])).rows.length >= 1);     // el de u18 sí
});

test('minutos acumulados en un campeonato y comprobaciones de calidad de la red', async () => {
  const db = await nuevaBD();
  const CAMP = '90000000-0000-0000-0000-000000000001', PA = '60000000-0000-0000-0000-0000000000b1', PB = '60000000-0000-0000-0000-0000000000b2';
  await db.exec(`insert into campeonato (id,seleccion_id,temporada_id,nombre,creado_por) values ('${CAMP}','u17','${T}','Torneo demo','${U.s12}');
    insert into partido (id,seleccion_id,temporada_id,campeonato_id,fecha,estado,goles_favor,goles_contra) values
      ('${PA}','u17','${T}','${CAMP}','2026-11-07','jugado',3,1),('${PB}','u17','${T}','${CAMP}','2026-11-08','jugado',1,1);
    insert into partido_jugador (partido_id,jugador_id,minutos) values ('${PA}','${P.j12}',25),('${PB}','${P.j12}',null)`);
  const m = (await q(db, U.s12, `select * from minutos_campeonato($1)`, [CAMP])).rows;
  assert.equal(m.length, 1); assert.deepEqual([m[0].minutos, m[0].partidos_con_minutos, m[0].partidos_jugados], [25, 1, 2]);
  assert.equal((await q(db, U.s14, `select * from minutos_campeonato($1)`, [CAMP])).rows.length, 0);
  assert.ok((await db.query(`select count(*)::int n from acceso where usuario_id='${U.s12}' and ambito='estadisticas'`)).rows[0].n >= 1);
  // calidad de la red
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) select '10000000-0000-0000-0000-0000000000dd', nombre, apellidos, nacimiento from jugador where id='${P.j12}';
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado,desde,hasta) values ('10000000-0000-0000-0000-0000000000dd','u17','${T}','observado','2026-09-01',null);
`);
  await q(db, U.s12, `insert into scouting_jugador (jugador_id,proxima_observacion) values ($1,'2020-01-01')`, [P.j12]);
  const c = (await q(db, U.s12, `select * from calidad_red('u17')`)).rows;
  const de = (p) => c.filter(x => x.problema === p).map(x => x.jugador_id);
  assert.ok(de('sin_ficha').includes('10000000-0000-0000-0000-0000000000dd')); assert.ok(!de('sin_ficha').includes(P.j12));
  assert.ok(de('proxima_vencida').includes(P.j12)); assert.ok(de('sin_responsable').includes(P.j12));
  assert.ok(de('sin_observacion').includes(P.j12));
  assert.deepEqual(de('posible_duplicado').sort(), [P.j12, '10000000-0000-0000-0000-0000000000dd'].sort());
  assert.equal((await q(db, U.s14, `select * from calidad_red('u17')`)).rows.length, 0);
});
