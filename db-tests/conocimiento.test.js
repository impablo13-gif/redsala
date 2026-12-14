// Biblioteca de conocimiento (sql/24): conceptos, relaciones sin ciclos, decisión con acta por el grupo de trabajo.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
async function conGrupo(db) { await como(db, U.admin, d => d.query(`select admin_grupo_alta($1,'metodologia')`, [U.s12])); }   // s12 pasa a formar el grupo
const crea = (db, uid, codigo, o = {}) => como(db, uid, d => d.query(
  `insert into concepto (codigo,nombre,area,nivel,fase,definicion,observables,errores,categorias_recomendadas) values ($1,$2,$3,$4,'ataque',$5,$6,$7,$8) returning id`,
  [codigo, o.nombre ?? 'Concepto ' + codigo, o.area ?? 'tecnica', o.nivel ?? 2, o.def ?? 'Definición suficientemente larga del concepto.', o.obs ?? ['Se observa X'], o.err ?? ['Error frecuente Y'], o.cats ?? ['u17']])).then(r => r.rows[0].id);

test('conocimiento: todos los usuarios activos lo leen; solo el grupo de metodología crea', async () => {
  const db = await nuevaBD();
  await assert.rejects(crea(db, U.s12, 'TEC.PAS'), /row-level security/);                      // aún no está en el grupo
  await conGrupo(db);
  await crea(db, U.s12, 'TEC.PAS');
  await assert.rejects(crea(db, U.s14, 'TEC.CON'), /row-level security/);
  await assert.rejects(crea(db, U.admin, 'TEC.CON'), /row-level security/);                    // administración gestiona el grupo, no decide el contenido
  for (const u of [U.s12, U.s14, U.ana12, U.coord, U.admin]) assert.equal((await como(db, u, d => d.query(`select 1 from concepto`))).rows.length, 1);
  assert.equal((await como(db, U.baja12, d => d.query(`select 1 from concepto`))).rows.length, 0);
  await assert.rejects(como(db, null, d => d.query(`select 1 from concepto`)), /permission denied/);
});

test('conocimiento: nace como borrador de origen «grupo» y el estado solo cambia por decisión con acta', async () => {
  const db = await nuevaBD(); await conGrupo(db);
  const id = await crea(db, U.s12, 'TEC.PAS');
  const c = (await como(db, U.s12, d => d.query(`select estado, origen, autor_id from concepto where id=$1`, [id]))).rows[0];
  assert.deepEqual([c.estado, c.origen, c.autor_id], ['borrador', 'grupo', U.s12]);
  await assert.rejects(como(db, U.s12, d => d.query(`update concepto set estado='validado' where id=$1`, [id])), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`select decidir_concepto($1,'validado','corta')`, [id])), /exige acta/);
  await assert.rejects(como(db, U.s14, d => d.query(`select decidir_concepto($1,'validado','Acta de la reunión del 4-11')`, [id])), /solo el grupo/);
  await assert.rejects(como(db, U.admin, d => d.query(`select decidir_concepto($1,'validado','Acta de la reunión del 4-11')`, [id])), /solo el grupo/);
  await como(db, U.s12, d => d.query(`select decidir_concepto($1,'validado','Acta de la reunión del 4-11')`, [id]));
  assert.equal((await como(db, U.s14, d => d.query(`select estado from concepto where id=$1`, [id]))).rows[0].estado, 'validado');
  assert.equal(await n(db, `select 1 from concepto_decision where concepto_id='${id}'`), 1);
  await como(db, U.s12, d => d.query(`select decidir_concepto($1,'retirado','Acta: se retira por duplicado')`, [id]));
  assert.equal((await como(db, U.s12, d => d.query(`update concepto set nombre='Otro' where id=$1`, [id]))).affectedRows, 0);   // un retirado no se edita
  // La carga de la taxonomía base (propietario de la base) conserva su origen; desde la aplicación no se puede falsear.
  await db.exec("insert into concepto (codigo,nombre,area,nivel,definicion,origen) values ('BASE.1','Concepto base','tecnica',1,'Definición del concepto base.','taxonomia_base')");
  assert.equal((await db.query("select origen from concepto where codigo='BASE.1'")).rows[0].origen, 'taxonomia_base');
  await assert.rejects(como(db, U.s12, d => d.query("insert into concepto (codigo,nombre,area,nivel,definicion,origen) values ('BASE.2','Falso','tecnica',1,'Definición del falso.','taxonomia_base')")), /permission denied/);
});

test('conocimiento: las relaciones «requiere» no forman ciclos; no se relaciona un concepto consigo mismo', async () => {
  const db = await nuevaBD(); await conGrupo(db);
  const a = await crea(db, U.s12, 'A.UNO'), b = await crea(db, U.s12, 'B.DOS'), c = await crea(db, U.s12, 'C.TRES');
  const rel = (o, d, t = 'requiere') => como(db, U.s12, x => x.query(`insert into concepto_relacion (origen,destino,tipo) values ($1,$2,$3)`, [o, d, t]));
  await rel(a, b); await rel(b, c);
  await assert.rejects(rel(c, a), /ciclo/);
  await assert.rejects(rel(a, a), /ciclo|check/i);
  await rel(c, a, 'relacionado');                                                              // otro tipo de relación sí
  await assert.rejects(rel(a, b), /duplicate|primary|unique/);
  await assert.rejects(como(db, U.s14, x => x.query(`insert into concepto_relacion (origen,destino,tipo) values ($1,$2,'relacionado')`, [a, c])), /row-level security/);
  assert.equal(await n(db, `select 1 from concepto_relacion`), 3);
});

test('conocimiento: valores acotados, sin datos de salud y cada alta o cambio queda en la auditoría', async () => {
  const db = await nuevaBD(); await conGrupo(db);
  await assert.rejects(crea(db, U.s12, 'X.1', { area: 'otra' }), /check/i);
  await assert.rejects(crea(db, U.s12, 'X.2', { nivel: 9 }), /check/i);
  await assert.rejects(crea(db, U.s12, 'minus'), /check/i);                                    // código en mayúsculas
  await assert.rejects(crea(db, U.s12, 'X.3', { def: 'corta' }), /check/i);
  const id = await crea(db, U.s12, 'X.5');
  await como(db, U.s12, d => d.query(`update concepto set evaluacion='Observación en 2c1' where id=$1`, [id]));
  assert.equal(await n(db, `select 1 from auditoria where tabla='concepto'`), 2);
});
