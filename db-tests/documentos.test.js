// Centro de documentos (sql/22): conserva el original, revisión humana, duplicados, versiones y visibilidad.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const hash = (c) => c.repeat(64).slice(0, 64);
const sube = (db, uid, o = {}) => como(db, uid, d => d.query(
  `insert into documento (nombre,mime,tamano,sha256,tipo_detectado,destino_propuesto,contenido,seleccion_id,reemplaza,original) values ($1,'text/plain',$2,$3,'Informe de scouting','Expediente del jugador',$4,$5,$6,$7) returning id`,
  [o.nombre ?? 'informe.txt', 10, o.sha ?? hash('a'), o.contenido ?? 'Texto del informe', o.sel ?? null, o.reemplaza ?? null, Buffer.from('original')])).then(r => r.rows[0].id);
const revisa = (db, uid, id, estado) => como(db, uid, d => d.query(`select revisar_documento($1,$2)`, [id, estado]));

test('documentos: nacen pendientes (aunque se intente otra cosa) y conservan el original; el original solo sale por función', async () => {
  const db = await nuevaBD();
  const id = await sube(db, U.s12);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256,estado) values ('x',1,'${hash('b')}','aprobado')`)), /permission denied/);   // estado no es insertable
  assert.equal((await como(db, U.s12, d => d.query(`select estado from documento where id=$1`, [id]))).rows[0].estado, 'pendiente');
  await assert.rejects(como(db, U.s12, d => d.query(`select original from documento`)), /permission denied/);
  const o = (await como(db, U.s12, d => d.query(`select documento_original($1) as o`, [id]))).rows[0].o;
  assert.equal(Buffer.from(o).toString(), 'original');
  await assert.rejects(como(db, U.s14, d => d.query(`select documento_original($1)`, [id])), /sin permiso/);
});

test('documentos: la huella es única entre no rechazados (duplicados); un rechazado permite volver a subirlo', async () => {
  const db = await nuevaBD();
  const id = await sube(db, U.s12);
  await assert.rejects(sube(db, U.s14, { nombre: 'copia.txt' }), /documento_huella_unica|duplicate/);
  await revisa(db, U.s12, id, 'rechazado');
  await sube(db, U.s14, { nombre: 'copia.txt' });
  assert.equal(await n(db, `select 1 from documento`), 2);
});

test('documentos: revisión por quien lo subió, coordinación o administración; no se revisa dos veces', async () => {
  const db = await nuevaBD();
  const a = await sube(db, U.s12, { sha: hash('c') });
  await assert.rejects(revisa(db, U.s14, a, 'aprobado'), /sin permiso/);
  await assert.rejects(revisa(db, U.s12, a, 'cualquiera'), /no válido/);
  await revisa(db, U.s12, a, 'aprobado');
  await assert.rejects(revisa(db, U.s12, a, 'rechazado'), /ya fue revisado/);
  const b = await sube(db, U.s12, { sha: hash('d'), contenido: 'El jugador arrastra una lesión de rodilla' });
  await revisa(db, U.s12, b, 'rechazado');                                                       // rechazar sí
  const reg = await sube(db, U.s12, { sha: hash('7'), contenido: 'Reglamento: se permite la sustitución de un jugador por lesión durante el partido.' });
  const frag = (await como(db, U.s12, d => d.query(`select fragmentos_sensibles(contenido) as f from documento where id=$1`, [reg]))).rows[0].f;
  assert.ok(frag.length === 1 && /lesion/.test(frag[0]));
  await como(db, U.s12, d => d.query(`select revisar_documento($1,'aprobado',null,true)`, [reg]));
  const c = await sube(db, U.s12, { sha: hash('e') });
  await revisa(db, U.coord, c, 'aprobado');
  const e = await sube(db, U.s12, { sha: hash('f') });
  await revisa(db, U.admin, e, 'aprobado');
  assert.equal(await n(db, `select 1 from auditoria where tabla='documento'`), 10);   // 5 altas + 5 revisiones
});

test('documentos: versiones (reemplaza → versión + 1, sin borrar la anterior); no se editan ni se borran', async () => {
  const db = await nuevaBD();
  const v1 = await sube(db, U.s12, { sha: hash('1') });
  const v2 = await sube(db, U.s12, { sha: hash('2'), reemplaza: v1 });
  const v3 = await sube(db, U.s12, { sha: hash('3'), reemplaza: v2 });
  const r = (await como(db, U.s12, d => d.query(`select id, version from documento order by version`))).rows;
  assert.deepEqual(r.map(x => x.version), [1, 2, 3]);
  await assert.rejects(sube(db, U.s12, { sha: hash('4'), reemplaza: '99999999-9999-9999-9999-999999999999' }), /foreign key|no existe/);
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, d => d.query(`update documento set nombre='x'`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`delete from documento`)), /permission denied/);
  }
  assert.ok(v3);
});

test('documentos: pendientes solo los ve quien los subió, coordinación y administración; aprobados, también la selección del documento', async () => {
  const db = await nuevaBD();
  const id = await sube(db, U.s12, { sel: 'u17' });
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from documento`))).rows.length, 0);      // pendiente: ni la propia selección
  assert.equal((await como(db, U.s12, d => d.query(`select 1 from documento`))).rows.length, 1);
  assert.equal((await como(db, U.coord, d => d.query(`select 1 from documento`))).rows.length, 1);
  assert.equal((await como(db, U.admin, d => d.query(`select 1 from documento`))).rows.length, 1);
  await revisa(db, U.s12, id, 'aprobado');
  assert.equal((await como(db, U.ana12, d => d.query(`select 1 from documento`))).rows.length, 1);      // aprobado: la selección u17
  assert.equal((await como(db, U.s14, d => d.query(`select 1 from documento`))).rows.length, 0);        // otra selección
  assert.equal((await como(db, U.baja12, d => d.query(`select 1 from documento`))).rows.length, 0);
  await assert.rejects(como(db, null, d => d.query(`select 1 from documento`)), /permission denied/);
  await assert.rejects(sube(db, U.baja12, { sha: hash('9') }), /row-level security/);
});

test('documentos: tamaño del original y del texto acotados; búsqueda por contenido', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256,contenido) values ('x',1,'${hash('7')}',$1)`, ['a'.repeat(400001)])), /check/i);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256) values ('',1,'${hash('7')}')`)), /check/i);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into documento (nombre,tamano,sha256) values ('x',1,'no-es-una-huella')`)), /check/i);
  await sube(db, U.s12, { sha: hash('5'), contenido: 'Principios del modelo de juego: presión alta y transiciones rápidas' });
  const r = await como(db, U.s12, d => d.query(`select nombre from documento where contenido ilike '%transiciones%'`));
  assert.equal(r.rows.length, 1);
});
