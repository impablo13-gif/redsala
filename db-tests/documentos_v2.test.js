// Centro documental v2 (sql/37): ficha, vigencia no deducida, fuente externa trazable, confidencialidad y búsqueda de texto completo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const hash = (c) => c.repeat(64).slice(0, 64);
const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
let k = 0;
const sube = (db, u, o = {}) => q(db, u,
  `insert into documento (nombre,tamano,sha256,contenido,seleccion_id,entidad_emisora,fecha_documento,temporada,ambito,origen,url_origen,fecha_consulta,confidencialidad,original)
   values ($1,10,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) returning id`,
  [o.nombre ?? 'doc.txt', o.sha ?? (++k).toString(16).padStart(64, 'e'), o.contenido ?? 'Texto', o.sel ?? null, o.entidad ?? null, o.fecha ?? null, o.temporada ?? null, o.ambito ?? null,
   o.origen ?? 'propio', o.url ?? null, o.consulta ?? null, o.conf ?? 'interna', Buffer.from('x')]).then(r => r.rows[0].id);
const aprueba = (db, u, id) => q(db, u, `select revisar_documento($1,'aprobado')`, [id]);

test('ficha: la fuente externa exige enlace y fecha de consulta; la vigencia no se propone al subir y nace «sin comprobar»', async () => {
  const db = await nuevaBD();
  await assert.rejects(sube(db, U.s12, { origen: 'fuente_externa' }), /documento_fuente_externa|check/i);
  await assert.rejects(sube(db, U.s12, { origen: 'fuente_externa', url: 'https://ejemplo.invalid/x.pdf' }), /documento_fuente_externa|check/i);
  await assert.rejects(sube(db, U.s12, { origen: 'fuente_externa', url: 'ftp://ejemplo.invalid/x.pdf', consulta: '2026-11-21' }), /check/i);
  await assert.rejects(q(db, U.s12, `insert into documento (nombre,tamano,sha256,vigencia) values ('x',1,'${hash('z')}','vigente')`), /permission denied/);
  const id = await sube(db, U.s12, { origen: 'fuente_externa', url: 'https://ejemplo.invalid/circular.pdf', consulta: '2026-11-21', entidad: 'Federación de prueba' });
  const r = (await q(db, U.s12, `select vigencia, origen, url_origen from documento where id=$1`, [id])).rows[0];
  assert.deepEqual([r.vigencia, r.origen, r.url_origen], ['sin_comprobar', 'fuente_externa', 'https://ejemplo.invalid/circular.pdf']);
});

test('fichar: solo quien subió, coordinación o administración; la vigencia no se deduce de una versión nueva; queda en la auditoría', async () => {
  const db = await nuevaBD();
  const v1 = await sube(db, U.s12, { nombre: 'reglamento.txt', contenido: 'Versión uno' });
  await aprueba(db, U.s12, v1);
  await assert.rejects(q(db, U.s14, `select fichar_documento($1,'{"vigencia":"vigente"}')`, [v1]), /sin permiso/);
  await assert.rejects(q(db, U.ana12, `select fichar_documento($1,'{"vigencia":"vigente"}')`, [v1]), /sin permiso/);
  await assert.rejects(q(db, U.s12, `select fichar_documento($1,'{"vigencia":"inventada"}')`, [v1]), /check/i);
  await q(db, U.s12, `select fichar_documento($1,$2::jsonb)`, [v1, JSON.stringify({ vigencia: 'vigente', entidad_emisora: 'Entidad de prueba', fecha_documento: '2026-09-01', temporada: '2026-27', ambito: 'nacional', etiquetas: ['reglamento', ' ', 'juvenil'] })]);
  const a = (await q(db, U.s12, `select vigencia, entidad_emisora, temporada, ambito, etiquetas from documento where id=$1`, [v1])).rows[0];
  assert.deepEqual([a.vigencia, a.entidad_emisora, a.temporada, a.ambito, a.etiquetas], ['vigente', 'Entidad de prueba', '2026-27', 'nacional', ['reglamento', 'juvenil']]);
  // una versión posterior NO cambia la vigencia de la anterior por sí sola
  const v2 = await q(db, U.s12, `insert into documento (nombre,tamano,sha256,contenido,reemplaza) values ('reglamento.txt',10,'${hash('1')}','Versión dos',$1) returning id`, [v1]).then(r => r.rows[0].id);
  assert.equal((await q(db, U.s12, `select vigencia from documento where id=$1`, [v1])).rows[0].vigencia, 'vigente');
  assert.equal((await q(db, U.s12, `select vigencia, version from documento where id=$1`, [v2])).rows[0].vigencia, 'sin_comprobar');
  await q(db, U.admin, `select fichar_documento($1,'{"vigencia":"sustituido"}')`, [v1]);
  assert.equal((await db.query(`select vigencia from documento where id='${v1}'`)).rows[0].vigencia, 'sustituido');
  assert.ok((await db.query(`select count(*)::int n from auditoria where tabla='documento' and registro='${v1}'`)).rows[0].n >= 2);
});

test('confidencialidad: un documento confidencial no lo ve el personal de la selección vinculada, sí quien lo subió y administración', async () => {
  const db = await nuevaBD();
  const interno = await sube(db, U.s12, { nombre: 'interno.txt', sel: 'u17', conf: 'interna' });
  const conf = await sube(db, U.s12, { nombre: 'confidencial.txt', sel: 'u17', conf: 'confidencial' });
  await aprueba(db, U.s12, interno); await aprueba(db, U.s12, conf);
  const ve = async (u) => (await q(db, u, `select nombre from documento order by nombre`)).rows.map(r => r.nombre);
  assert.deepEqual(await ve(U.ana12), ['interno.txt']);
  assert.deepEqual(await ve(U.s12), ['confidencial.txt', 'interno.txt']);
  assert.deepEqual(await ve(U.admin), ['confidencial.txt', 'interno.txt']);
  assert.deepEqual(await ve(U.s14), []);
  await assert.rejects(q(db, U.ana12, `select documento_original($1)`, [conf]), /sin permiso/);
});

test('búsqueda: texto completo en español con fragmentos citables, filtros y solo lo que el usuario puede ver; no devuelve rechazados', async () => {
  const db = await nuevaBD();
  const a = await sube(db, U.s12, { nombre: 'circular-juvenil.txt', contenido: 'Las circulares de competición establecen que los equipos juveniles de fútbol sala deben inscribirse antes del 15 de octubre.', entidad: 'Federación de prueba A', fecha: '2026-09-10', temporada: '2026-27', ambito: 'autonomico', sel: 'u17' });
  const b = await sube(db, U.s12, { nombre: 'reglamento-b.txt', contenido: 'El reglamento fija cinco jugadores en pista y un máximo de doce inscritos.', entidad: 'Federación de prueba B', fecha: '2025-08-01', temporada: '2025-26', ambito: 'nacional', origen: 'fuente_externa', url: 'https://ejemplo.invalid/b.pdf', consulta: '2026-11-21' });
  const c = await sube(db, U.s12, { nombre: 'rechazado.txt', contenido: 'circular rechazada' });
  await aprueba(db, U.s12, a); await aprueba(db, U.s12, b); await q(db, U.s12, `select revisar_documento($1,'rechazado')`, [c]);
  await q(db, U.s12, `select fichar_documento($1,'{"vigencia":"vigente"}')`, [a]);
  const bus = (u, ...args) => q(db, u, `select * from buscar_documentos($1,$2,$3,$4,$5,$6,$7)`, args.concat(Array(7).fill(null)).slice(0, 7)).then(r => r.rows);
  let r = await bus(U.s12, 'circular');                                                    // «circulares» y «circular» comparten raíz
  assert.deepEqual(r.map(x => x.nombre), ['circular-juvenil.txt']);
  assert.match(r[0].fragmentos, /«circulares»/);
  assert.ok(r[0].puntuacion > 0);
  r = await bus(U.s12, 'jugadores pista');
  assert.deepEqual(r.map(x => x.nombre), ['reglamento-b.txt']);
  assert.equal(r[0].origen, 'fuente_externa'); assert.equal(r[0].url_origen, 'https://ejemplo.invalid/b.pdf'); assert.equal(String(r[0].fecha_consulta).slice(0, 10).length, 10);
  assert.equal((await bus(U.s12, 'rechazada')).length, 0);                                  // rechazados fuera
  assert.equal((await bus(U.s12, 'inexistente zzz')).length, 0);                            // sin resultados: no se inventa nada
  // filtros sin texto
  assert.deepEqual((await bus(U.s12, null, 'vigente')).map(x => x.nombre), ['circular-juvenil.txt']);
  assert.deepEqual((await bus(U.s12, null, null, 'prueba B')).map(x => x.nombre), ['reglamento-b.txt']);
  assert.deepEqual((await bus(U.s12, null, null, null, '2025-26')).map(x => x.nombre), ['reglamento-b.txt']);
  assert.deepEqual((await bus(U.s12, null, null, null, null, 'fuente_externa')).map(x => x.nombre), ['reglamento-b.txt']);
  assert.deepEqual((await bus(U.s12, null, null, null, null, null, '2026-01-01')).map(x => x.nombre), ['circular-juvenil.txt']);
  // visibilidad: otra selección no ve nada; el analista de la u17 ve solo lo aprobado y vinculado a su selección
  assert.equal((await bus(U.s14, 'circular')).length, 0);
  assert.deepEqual((await bus(U.ana12, 'circular')).map(x => x.nombre), ['circular-juvenil.txt']);
  assert.equal((await bus(U.ana12, 'reglamento')).length, 0);                               // b no está vinculado a ninguna selección
});
