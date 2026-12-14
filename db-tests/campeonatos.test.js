// Campeonatos (sql/27): expediente, fases, clasificación, partidos, vínculos y límite de edad de la competición.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const crea = (db, uid, o = {}) => como(db, uid, d => d.query(
  `insert into campeonato (seleccion_id,temporada_id,nombre,organizador,ambito,inicio,fin,formato) values ($1,'2026-27',$2,$3,$4,$5,$6,'Fase de grupos y eliminatorias') returning id`,
  [o.sel ?? 'u17', o.nombre ?? 'Campeonato de prueba', o.org ?? 'Organizador demo', o.ambito ?? 'oficial', o.ini ?? '2027-01-10', o.fin ?? '2027-01-20'])).then(r => r.rows[0].id);
const fase = (db, uid, cid, o = {}) => como(db, uid, d => d.query(
  `insert into campeonato_fase (campeonato_id,orden,nombre,tipo,inicio,fin) values ($1,$2,$3,$4,$5,$6) returning id`, [cid, o.orden ?? 1, o.nombre ?? 'Fase de grupos', o.tipo ?? 'grupos', o.ini ?? null, o.fin ?? null])).then(r => r.rows[0].id);
const fn = (db, uid, nombre, ...args) => como(db, uid, d => d.query(`select ${nombre}(${args.map((_, i) => '$' + (i + 1)).join(',')})`, args));

test('campeonato: lo crea quien tiene «calendario:editar»; nace planificado; nombre único por selección y temporada', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  assert.equal((await como(db, U.s12, d => d.query(`select estado from campeonato where id=$1`, [id]))).rows[0].estado, 'planificado');
  await assert.rejects(como(db, U.s12, d => d.query(`insert into campeonato (seleccion_id,temporada_id,nombre,estado) values ('u17','2026-27','Falso','finalizado')`)), /permission denied/);
  await assert.rejects(crea(db, U.s12), /duplicate|unique/);
  await assert.rejects(crea(db, U.s12, { nombre: 'Fechas mal', ini: '2027-02-01', fin: '2027-01-01' }), /check/i);
  await assert.rejects(crea(db, U.s12, { nombre: 'Ámbito raro', ambito: 'inventado' }), /check/i);
  await assert.rejects(crea(db, U.s14, { nombre: 'Intruso' }), /row-level security/);
  await assert.rejects(crea(db, U.baja12, { nombre: 'Baja' }), /row-level security/);
  await assert.rejects(crea(db, null, { nombre: 'Anónimo' }), /permission denied/);
  await crea(db, U.admin, { nombre: 'Creado por administración' });
});

test('campeonato: sin datos de salud; no se inventa nada (los campos no registrados quedan vacíos)', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const r = (await como(db, U.s12, d => d.query(`select sede, pais, normativa, fuente_normativa, balance from campeonato where id=$1`, [id]))).rows[0];
  assert.deepEqual(Object.values(r), [null, null, null, null, null]);
});

test('fases: orden único, dentro de las fechas del campeonato; clasificación coherente (pj = g + e + p) con puntos calculados', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const f = await fase(db, U.s12, id, { ini: '2027-01-10', fin: '2027-01-14' });
  await assert.rejects(fase(db, U.s12, id), /duplicate|unique/);                                               // mismo orden
  await assert.rejects(fase(db, U.s12, id, { orden: 2, ini: '2027-01-05' }), /dentro de las fechas/);
  await assert.rejects(fase(db, U.s12, id, { orden: 3, tipo: 'inventada' }), /check/i);
  const cl = (o) => como(db, U.s12, d => d.query(`insert into campeonato_clasificacion (fase_id,grupo,equipo,propio,pj,g,e,p,gf,gc,fuente) values ($1,'A',$2,$3,$4,$5,$6,$7,$8,$9,'Web oficial (ejemplo)')`, [f, o.eq, o.propio ?? false, o.pj, o.g, o.e, o.p, o.gf ?? 0, o.gc ?? 0]));
  await cl({ eq: 'Nuestra selección', propio: true, pj: 3, g: 2, e: 1, p: 0, gf: 9, gc: 4 });
  await assert.rejects(cl({ eq: 'Incoherente', pj: 3, g: 2, e: 2, p: 0 }), /check/i);
  await cl({ eq: 'Rival A', pj: 3, g: 1, e: 0, p: 2, gf: 3, gc: 6 });
  const t = (await como(db, U.s12, d => d.query(`select equipo, pts from campeonato_clasificacion order by pts desc`))).rows;
  assert.deepEqual(t.map(x => [x.equipo, x.pts]), [['Nuestra selección', 7], ['Rival A', 3]]);
  await assert.rejects(como(db, U.s12, d => d.query(`update campeonato_clasificacion set pts=99`)), /permission denied|generated|DEFAULT/i);
  await assert.rejects(como(db, U.s14, d => d.query(`insert into campeonato_clasificacion (fase_id,equipo) values ($1,'Intruso')`, [f])), /row-level security/);
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from campeonato_clasificacion`))).rows.length, 0);
});

test('partidos: ligados al campeonato solo si coinciden selección y temporada; la fase debe ser de ese campeonato', async () => {
  const db = await nuevaBD();
  const c1 = await crea(db, U.s12), c2 = await crea(db, U.s12, { nombre: 'Otro campeonato' });
  const f1 = await fase(db, U.s12, c1), f2 = await fase(db, U.s12, c2);
  const partido = (u, o) => como(db, u, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha,campeonato_id,fase_id,jornada) values ($1,$2,'2027-01-11',$3,$4,1) returning id, competicion`, [o.sel ?? 'u17', o.temp ?? '2026-27', o.c ?? null, o.f ?? null]));
  const ok = (await partido(U.s12, { c: c1, f: f1 })).rows[0];
  assert.equal(ok.competicion, 'Campeonato de prueba');                                                       // toma el nombre del campeonato
  await assert.rejects(partido(U.s12, { c: c1, f: f2 }), /no pertenece a ese campeonato/);
  await assert.rejects(partido(U.s12, { f: f1 }), /exige un campeonato/);
  await db.exec(`insert into temporada values ('2027-28','2027-28',false)`);
  await assert.rejects(partido(U.s12, { c: c1, temp: '2027-28' }), /misma selección y temporada/);
  await assert.rejects(partido(U.s14, { sel: 'u18', c: c1 }), /misma selección y temporada|row-level security/);
});

test('estado: finalizar exige balance; un finalizado no cambia de fechas ni admite fases nuevas', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  await assert.rejects(fn(db, U.s14, 'cambiar_estado_campeonato', id, 'en_curso'), /sin permiso/);
  await fn(db, U.s12, 'cambiar_estado_campeonato', id, 'en_curso');
  await assert.rejects(fn(db, U.s12, 'cambiar_estado_campeonato', id, 'finalizado'), /balance/);
  await como(db, U.s12, d => d.query(`update campeonato set balance='Balance: buen torneo y aprendizajes claros' where id=$1`, [id]));
  await assert.rejects(como(db, U.s12, d => d.query(`update campeonato set estado='finalizado' where id=$1`, [id])), /permission denied/);
  await fn(db, U.s12, 'cambiar_estado_campeonato', id, 'finalizado');
  await assert.rejects(fn(db, U.s12, 'cambiar_estado_campeonato', id, 'en_curso'), /ya está finalizado/);
  await assert.rejects(como(db, U.s12, d => d.query(`update campeonato set fin='2027-02-01' where id=$1`, [id])), /no cambia/);
  await assert.rejects(fase(db, U.s12, id), /finalizado/);
});

test('límite de edad del campeonato: lo fijan administración y coordinación con su fuente; debe coincidir en selección y temporada', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const lim = (u, o = {}) => como(db, u, d => d.query(`insert into limite_edad (seleccion_id,temporada_id,competicion,anio_nacimiento_min,origen,fuente,campeonato_id) values ($1,'2026-27','x',$2,'confirmado',$3,$4)`, [o.sel ?? 'u17', o.anio ?? 2010, o.fuente ?? 'Bases del campeonato, art. 5', id]));
  await assert.rejects(lim(U.s12), /row-level security/);                                                       // el seleccionador no lo fija
  await lim(U.coord); await lim(U.admin, { anio: 2011 });
  await assert.rejects(lim(U.admin, { sel: 'u18' }), /misma selección y temporada/);
  await assert.rejects(lim(U.admin, { fuente: '' }), /check/i);                                                 // confirmado exige fuente
  const v = (await como(db, U.s12, d => d.query(`select competicion, anio_nacimiento_min from limite_edad_actual where campeonato_id=$1`, [id]))).rows;
  assert.deepEqual(v.map(x => [x.competicion, x.anio_nacimiento_min]), [['Campeonato de prueba', 2011]]);        // el último vale y la competición lleva el nombre del campeonato
  const ref = (await como(db, U.s12, d => d.query(`select * from anio_limite_edad('u17','2026-27')`))).rows[0];
  assert.deepEqual([ref.anio, ref.origen], [2011, 'confirmado']);
});

test('vínculos: convocatoria de la misma selección y documentos aprobados; incidencias que se resuelven; auditoría', async () => {
  const db = await nuevaBD();
  const id = await crea(db, U.s12);
  const conv12 = (await como(db, U.s12, d => d.query(`insert into convocatoria (seleccion_id,titulo) values ('u17','Lista u17') returning id`))).rows[0].id;
  const conv14 = (await como(db, U.s14, d => d.query(`insert into convocatoria (seleccion_id,titulo) values ('u18','Lista u18') returning id`))).rows[0].id;
  const vc = (cv) => como(db, U.s12, d => d.query(`insert into campeonato_convocatoria (campeonato_id,convocatoria_id) values ($1,$2)`, [id, cv]));
  await assert.rejects(vc(conv14), /misma selección|row-level security/);
  await vc(conv12);
  const doc = (await como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256,seleccion_id) values ('bases.txt',10,'${'b'.repeat(64)}','u17') returning id`))).rows[0].id;
  const vd = () => como(db, U.s12, d => d.query(`insert into campeonato_documento (campeonato_id,documento_id) values ($1,$2)`, [id, doc]));
  await assert.rejects(vd(), /solo se vinculan documentos aprobados/);
  await fn(db, U.s12, 'revisar_documento', doc, 'aprobado'); await vd();
  const inc = (await como(db, U.s12, d => d.query(`insert into campeonato_incidencia (campeonato_id,fecha,tipo,descripcion) values ($1,'2027-01-12','normativa','Duda sobre el reglamento de sustituciones') returning id`, [id]))).rows[0].id;
  await assert.rejects(como(db, U.s12, d => d.query(`update campeonato_incidencia set descripcion='x' where id=$1`, [inc])), /permission denied/);
  await como(db, U.s12, d => d.query(`update campeonato_incidencia set resuelta=true, resolucion='Consultado con la organización' where id=$1`, [inc]));
  assert.equal(await n(db, `select 1 from auditoria where tabla='campeonato_incidencia'`), 2);
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from campeonato_documento`))).rows.length, 1);       // la selección ve sus vínculos
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from campeonato`))).rows.length, 0);
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from campeonato`))).rows.length, 1);
});
