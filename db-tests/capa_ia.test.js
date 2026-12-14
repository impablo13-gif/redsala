// Capa de IA (sql/40): solo documentos aptos, visibles y sin datos personales; configuración local; registro y límite diario.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
let k = 0;
const sube = async (db, u, o = {}) => {
  const id = (await q(db, u, `insert into documento (nombre,tamano,sha256,contenido,seleccion_id,confidencialidad,metadatos) values ($1,10,$2,$3,$4,$5,$6::jsonb) returning id`,
    [o.nombre ?? 'doc.txt', (++k).toString(16).padStart(64, 'a'), o.contenido ?? 'Texto', o.sel ?? null, o.conf ?? 'interna', JSON.stringify(o.meta ?? {})])).rows[0].id;
  if (o.aprobar !== false) await q(db, u, `select revisar_documento($1,'aprobado')`, [id]);
  return id;
};
const activa = (db, o = {}) => q(db, U.admin, `select guardar_config_ia($1,$2,$3,$4,$5)`, [o.activa ?? true, o.prov ?? 'ollama', o.modelo ?? 'modelo-local', o.url ?? 'http://localhost:11434', o.limite ?? 100]);
const ctx = (db, u, tipo, qq, doc = null) => q(db, u, `select * from contexto_ia($1,$2,$3)`, [tipo, qq, doc]).then(r => r.rows);

test('configuración: solo administración; activar exige proveedor y modelo; solo URL del propio equipo; desactivada por defecto', async () => {
  const db = await nuevaBD();
  const c0 = (await q(db, U.s12, `select * from config_ia()`)).rows[0];
  assert.deepEqual([c0.activa, c0.proveedor], [false, 'ninguno']);
  await assert.rejects(q(db, U.s12, `select guardar_config_ia(true,'ollama','m','http://localhost:11434',10)`), /solo administración/);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia(true,'ninguno',null,null,10)`), /elegir un proveedor/);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia(true,'ollama','',null,10)`), /elegir un proveedor/);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia(true,'ollama','m','https://api.externo.example',10)`), /check/i);   // nada fuera del equipo
  await assert.rejects(q(db, U.admin, `select guardar_config_ia(true,'ollama','m','http://192.168.1.5:11434',10)`), /check/i);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia(true,'openai','m',null,10)`), /check/i);                                 // sin proveedor externo
  await activa(db);
  const c = (await q(db, U.ana12, `select * from config_ia()`)).rows[0];
  assert.deepEqual([c.activa, c.proveedor, c.modelo, c.url_local], [true, 'ollama', 'modelo-local', 'http://localhost:11434']);
  await assert.rejects(q(db, U.admin, `select * from ia_config`), /permission denied/);
});

test('apto para IA: requiere aprobado, sin confidencial, sin salud, sin jugadores nombrados y confirmación; confidencial lo revoca', async () => {
  const db = await nuevaBD();
  const ok = await sube(db, U.s12, { contenido: 'La circular regula la inscripción de equipos juveniles.' });
  await assert.rejects(q(db, U.s14, `select marcar_apto_ia($1,true,true)`, [ok]), /sin permiso/);
  await assert.rejects(q(db, U.s12, `select marcar_apto_ia($1,true,false)`, [ok]), /confirmar expresamente/);
  const pend = await sube(db, U.s12, { aprobar: false });
  await assert.rejects(q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [pend]), /aprobado/);
  const conf = await sube(db, U.s12, { conf: 'confidencial' });
  await assert.rejects(q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [conf]), /confidencial/);
  const jug = await sube(db, U.s12, { meta: { jugadores_mencionados: ['10000000-0000-0000-0000-000000000001'] } });
  await assert.rejects(q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [jug]), /menciona jugadores/);
  await q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [ok]);
  assert.equal((await q(db, U.s12, `select apto_ia from documento where id=$1`, [ok])).rows[0].apto_ia, true);
  assert.ok((await q(db, U.s12, `select metadatos->'apto_ia' a from documento where id=$1`, [ok])).rows[0].a.por);               // queda quién lo marcó
  await assert.rejects(q(db, U.s12, `update documento set apto_ia = true where id=$1`, [pend]), /permission denied/);            // el cliente no lo marca a mano
  await q(db, U.s12, `select fichar_documento($1,'{"confidencialidad":"confidencial"}')`, [ok]);
  assert.equal((await q(db, U.s12, `select apto_ia from documento where id=$1`, [ok])).rows[0].apto_ia, false);                    // se revoca solo
});

test('contexto_ia: exige IA activa; devuelve solo documentos aptos y visibles; registra la operación; sin coincidencias, 0 filas', async () => {
  const db = await nuevaBD();
  const apto = await sube(db, U.s12, { nombre: 'circular-apta.txt', contenido: 'Las circulares establecen que la inscripción de equipos juveniles cierra el 15 de octubre.', sel: 'u17' });
  const noApto = await sube(db, U.s12, { nombre: 'no-apta.txt', contenido: 'Otra circular sobre inscripción de equipos juveniles.', sel: 'u17' });
  await q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [apto]);
  await assert.rejects(ctx(db, U.s12, 'consulta', 'inscripción'), /no está activada/);
  await activa(db);
  let r = await ctx(db, U.s12, 'consulta', 'inscripción equipos');
  assert.deepEqual(r.map(x => x.nombre), ['circular-apta.txt']);                                                             // el no apto no sale
  assert.match(r[0].texto, /inscripción/i);
  assert.ok(r[0].op_id > 0);
  assert.equal((await ctx(db, U.s12, 'consulta', 'zzzqqq inexistente')).length, 0);                                             // sin información: 0 filas
  // visibilidad: el analista de la u17 lo ve (aprobado y vinculado a su selección); otra selección no
  assert.equal((await ctx(db, U.ana12, 'consulta', 'inscripción')).length, 1);
  assert.equal((await ctx(db, U.s14, 'consulta', 'inscripción')).length, 0);
  // un documento sin vincular y subido por otra persona no lo ve quien no puede verlo
  const ajeno = await sube(db, U.s14, { nombre: 'ajeno.txt', contenido: 'Texto sobre inscripción de equipos juveniles.' });
  await q(db, U.s14, `select marcar_apto_ia($1,true,true)`, [ajeno]);
  assert.deepEqual((await ctx(db, U.s12, 'consulta', 'inscripción')).map(x => x.nombre), ['circular-apta.txt']);
  // la revocación por confidencialidad quita el documento del contexto
  await q(db, U.s12, `select fichar_documento($1,'{"confidencialidad":"confidencial"}')`, [apto]);
  assert.equal((await ctx(db, U.s12, 'consulta', 'inscripción')).length, 0);
  // registro: operaciones con identificadores, sin texto de preguntas ni respuestas
  const cols = (await db.query(`select attname from pg_attribute where attrelid='ia_operacion'::regclass and attnum>0 and not attisdropped`)).rows.map(x => x.attname).sort();
  assert.deepEqual(cols, ['aceptada', 'documentos', 'en', 'error', 'fragmentos', 'id', 'modelo', 'proveedor', 'tipo', 'usuario_id']);
  assert.ok((await db.query(`select count(*)::int n from ia_operacion`)).rows[0].n >= 5);
});

test('resumen de un documento: solo si es apto y visible; mismas reglas', async () => {
  const db = await nuevaBD();
  await activa(db);
  const a = await sube(db, U.s12, { contenido: 'Texto largo de la normativa. '.repeat(10), sel: 'u17' });
  assert.equal((await ctx(db, U.s12, 'resumen', null, a)).length, 0);                       // aún no apto
  await q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [a]);
  const r = await ctx(db, U.s12, 'resumen', null, a);
  assert.equal(r.length, 1); assert.ok(r[0].texto.length > 100);
  assert.equal((await ctx(db, U.s14, 'resumen', null, a)).length, 0);
  await assert.rejects(q(db, U.s12, `select * from contexto_ia('accion','x',null)`), /tipo no válido/);
});

test('límite diario por usuario, cierre de operación propio y resumen solo para administración', async () => {
  const db = await nuevaBD();
  await activa(db, { limite: 2 });
  const a = await sube(db, U.s12, { contenido: 'Texto de la circular sobre inscripción.' });
  await q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [a]);
  const op = (await ctx(db, U.s12, 'consulta', 'inscripción'))[0].op_id;
  await ctx(db, U.s12, 'consulta', 'inscripción');
  await assert.rejects(ctx(db, U.s12, 'consulta', 'inscripción'), /límite diario/);
  assert.equal((await ctx(db, U.ana12, 'consulta', 'inscripción')).length, 0);                      // el límite es por usuario (el analista no ve el doc, pero sí puede preguntar)
  await q(db, U.s14, `select cerrar_operacion_ia($1,true)`, [op]);                                    // ajena: no cambia
  assert.equal((await db.query(`select aceptada from ia_operacion where id=${op}`)).rows[0].aceptada, null);
  await q(db, U.s12, `select cerrar_operacion_ia($1,true)`, [op]);
  await q(db, U.s12, `select cerrar_operacion_ia($1,false,'otro')`, [op]);                            // solo una vez
  assert.equal((await db.query(`select aceptada from ia_operacion where id=${op}`)).rows[0].aceptada, true);
  assert.equal((await q(db, U.s14, `select count(*)::int n from ia_operacion`)).rows[0].n, 0);       // cada uno ve las suyas
  assert.ok((await q(db, U.admin, `select count(*)::int n from ia_operacion`)).rows[0].n >= 3);       // administración ve el registro (sin contenido)
  await assert.rejects(q(db, U.s12, `select * from resumen_ia()`), /solo administración/);
  const r = (await q(db, U.admin, `select * from resumen_ia(7)`)).rows;
  assert.ok(r[0].operaciones >= 3 && r[0].usuarios >= 2);
});

test('el fragmento enviado es texto literal del documento, sin marcas de resaltado', async () => {
  const db = await nuevaBD();
  await activa(db);
  const texto = 'El reglamento establece que cada equipo puede inscribir un máximo de doce jugadores en la lista.';
  const id = await sube(db, U.s12, { contenido: texto, sel: 'u17' });
  await q(db, U.s12, `select marcar_apto_ia($1,true,true)`, [id]);
  const r = await ctx(db, U.s12, 'consulta', 'máximo de jugadores por equipo');
  assert.equal(r.length, 1);
  assert.ok(!/[<>⟦⟧]|StopSel/.test(r[0].texto), 'sin marcas');
  assert.ok(texto.includes(r[0].texto.replace(/^\.\.\.|\.\.\.$/g, '').trim()), 'el fragmento es una porción literal del texto');
});
