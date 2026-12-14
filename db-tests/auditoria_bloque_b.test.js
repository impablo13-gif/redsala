// Regresión de la auditoría (bloque B): H-04, H-06, H-07, H-08, H-13, H-14, H-16, H-17.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const uno = async (db, sql) => (await db.query(sql)).rows[0];

test('H-04: los privilegios (admin, coordinación, auditor) no son legibles por los compañeros; cada uno ve los suyos con mi_perfil()', async () => {
  const db = await nuevaBD();
  await como(db, U.admin, d => d.query(`select admin_asignar_auditor('${U.ana12}', true)`));
  for (const c of ['es_admin', 've_global', 'es_auditor'])
    await assert.rejects(como(db, U.s12, d => d.query(`select ${c} from perfil`)), /permission denied/, c);
  await assert.rejects(como(db, U.s12, d => d.query('select * from perfil')), /permission denied/);
  const compañeros = (await como(db, U.s12, d => d.query('select id, nombre, cargo from perfil'))).rows;     // nombre y cargo de compañeros: sí
  assert.ok(compañeros.some(r => r.id === U.ana12));
  const yo = (await como(db, U.ana12, d => d.query('select * from mi_perfil()'))).rows;
  assert.equal(yo.length, 1); assert.equal(yo[0].es_auditor, true); assert.equal(yo[0].es_admin, false);
  assert.equal((await como(db, U.s12, d => d.query('select * from mi_perfil()'))).rows[0].es_auditor, false);
  await assert.rejects(como(db, U.s12, d => d.query('select * from admin_listar_perfiles()')), /solo administración/);
  const todos = (await como(db, U.admin, d => d.query('select * from admin_listar_perfiles()'))).rows;
  assert.ok(todos.length >= 7 && todos.find(r => r.id === U.ana12).es_auditor === true);
  // sigue pudiendo editar su propio nombre y cargo
  await como(db, U.s12, d => d.query(`update perfil set cargo='Seleccionador' where id='${U.s12}'`));
});

test('H-06: una corrección solo enlaza con evaluaciones del mismo jugador que el autor puede ver, con el mismo error para todo', async () => {
  const db = await nuevaBD();
  const E14 = '20000000-0000-0000-0000-0000000000f4', E12 = '20000000-0000-0000-0000-0000000000f2';
  await db.exec(`insert into evaluacion (id,jugador_id,seleccion_id,temporada_id,evaluador_id,contexto,dimension,nivel,visibilidad) values
    ('${E14}','${P.j14}','u18','2026-27','${U.s14}','tarea','pase',2,'privado'),
    ('${E12}','${P.j12}','u17','2026-27','${U.s12}','tarea','pase',2,'seleccion')`);
  const corrige = (id) => como(db, U.s12, d => d.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,corrige_a) values ('${P.j12}','u17','2026-27','tarea','pase','${id}')`));
  const mensajes = [];
  for (const id of [E14, '99999999-9999-9999-9999-999999999999', '20000000-0000-0000-0000-000000000001']) {   // otra selección / inexistente / otro jugador (jmov)
    try { await corrige(id); assert.fail('se aceptó'); } catch (e) { mensajes.push(e.message); }
  }
  assert.ok(mensajes.every(m => m === 'corrección no válida'), `mensajes distintos: ${mensajes}`);
  await corrige(E12);                                                                                       // la propia, del mismo jugador: válida
});

test('H-07: seudonimización elimina más cuasi-identificadores, exige un motivo codificado y ya no se llama anonimizar', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into lista_campeonato (id,seleccion_id,temporada_id,tipo) values ('40000000-0000-0000-0000-0000000000a1','u17','2026-27','definitiva');
    insert into lista_jugador (lista_id,jugador_id,club,club_matriz,club_nivel) values ('40000000-0000-0000-0000-0000000000a1','${P.j12}','Club Demo','Matriz Demo','primera');
    update jugador set club_actual='Club Demo', localidad='Loc', demarcacion_principal='pivot', demarcaciones_sec='{ala}', pierna='izq', perfil_juego='texto' where id='${P.j12}'`);
  await assert.rejects(como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','anonimizar','solicitud_titular')`)), /modo retirado/);
  for (const malo of ['texto libre con nombre', '', 'prueba'])
    await assert.rejects(como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','${malo}')`)), /motivo no válido/);
  await assert.rejects(como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar',null)`)), /motivo no válido/);
  await assert.rejects(db.query(`insert into supresion (tipo,jugador_id,motivo) values ('jugador_borrar','${P.j14}','texto libre')`), /supresion_motivo_codigo/);
  await como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_representante')`));
  const j = await uno(db, `select nombre, apellidos, club_actual, localidad, demarcacion_principal, demarcaciones_sec, pierna, perfil_juego from jugador where id='${P.j12}'`);
  assert.deepEqual(j, { nombre: '[seudonimizado]', apellidos: '[seudonimizado]', club_actual: null, localidad: null, demarcacion_principal: null, demarcaciones_sec: null, pierna: null, perfil_juego: null });
  const l = await uno(db, `select club, club_matriz, club_nivel from lista_jugador where jugador_id='${P.j12}'`);
  assert.deepEqual(l, { club: '[suprimido]', club_matriz: null, club_nivel: null });
  assert.ok(Object.keys((await uno(db, `select * from supresion limit 1`))).includes('motivo'));
});

test('H-08: ningún usuario puede sondear por RPC si un uuid tiene pertenencia o consentimiento', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s14, d => d.query(`select sin_pertenencia('${P.j12}')`)), /does not exist|function/i);   // ya no está en el esquema expuesto
  // consentimiento_vigente solo responde sobre jugadores que el usuario puede ver: para el resto, siempre false (igual que si no existiera)
  await db.exec(`insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('consentimiento_imagen',1,'c','t','h','x',current_date,current_date);
    insert into consentimiento (jugador_id,documento_id,resultado,otorgante,verificado_por) select '${P.j12}', id, 'otorgado','madre_padre_tutor','${U.admin}' from documento_legal`);
  const ve = (u, j) => como(db, u, d => d.query(`select consentimiento_vigente('${j}','consentimiento_imagen') v`)).then(r => r.rows[0].v);
  assert.equal(await ve(U.s12, P.j12), true);              // quien lo ve: la respuesta real
  assert.equal(await ve(U.s14, P.j12), false);             // quien no lo ve: false
  assert.equal(await ve(U.s14, '99999999-9999-9999-9999-999999999999'), false);   // indistinguible de un uuid inexistente
  // y el alta de jugadores sigue funcionando (el creador lo ve antes de tener pertenencia)
  await como(db, U.s12, async d => {
    const r = await d.query(`insert into jugador (nombre,apellidos,nacimiento) values ('Nuevo','Demo','2015-01-01') returning id`);
    assert.equal((await d.query(`select id from jugador where id='${r.rows[0].id}'`)).rows.length, 1);
  });
});

test('H-13: el texto libre admite términos de salud (sql/46) y hay límites de longitud', async () => {
  const db = await nuevaBD();
  const C = '30000000-0000-0000-0000-0000000000d1';
  await db.exec(`insert into convocatoria (id,seleccion_id) values ('${C}','u17'); insert into convocado (convocatoria_id,jugador_id) values ('${C}','${P.j12}')`);
  const ev = (campo, texto) => como(db, U.s12, d => d.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,${campo}) values ('${P.j12}','u17','2026-27','tarea','pase',$1)`, [texto]));
  for (const mala of ['Se retiró por una LESIÓN de rodilla', 'tiene asma', 'esta en tratamiento medico', 'fractura de tobillo', 'posible TDAH', 'operado el mes pasado', 'ansiedad antes del partido'])
    for (const campo of ['observacion', 'aspectos_mejora', 'proximo_objetivo'])
      await ev(campo, mala);
  for (const buena of ['Buen control orientado y pase corto', 'Mejorar la salida de presión', 'Trabajar el perfil cambiado', 'Participó en la sesión de prevención táctica'])
    await ev('observacion', buena);
  await como(db, U.s12, d => d.query(`insert into convocado_nota values ('${C}','${P.j12}','llega tarde por el autobús')`));
  // longitudes
  await assert.rejects(ev('observacion', 'a'.repeat(1001)), /eval_longitud/);
  await assert.rejects(ev('aspectos_mejora', 'a'.repeat(501)), /eval_longitud/);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into convocado_nota values ('${C}','${P.j14}', $1)`, ['a'.repeat(301)])));
});

test('H-14: una sesión compartida no lleva el registro posterior y solo la ve personal con rol en alguna selección', async () => {
  const db = await nuevaBD();
  const S = (vis, reg) => como(db, U.s12, d => d.query(`insert into sesion (seleccion_id,objetivo_principal,plan,registro_posterior,visibilidad,autor_id) values ('u17','obj','[]',$1,'${vis}','${U.s12}')`, [reg]));
  await assert.rejects(S('plataforma', '{"logrado":"x"}'), /registro posterior/);
  await assert.rejects(S('todas', '{"logrado":"x"}'), /registro posterior/);
  await S('seleccion', '{"logrado":"x"}');                       // dentro de la selección: sí
  await S('plataforma', null);                                    // compartida sin registro: sí
  await assert.rejects(como(db, U.s12, d => d.query(`update sesion set registro_posterior='{"x":"y"}' where visibilidad='plataforma'`)), /registro posterior/);
  // un usuario activo SIN rol en ninguna selección no ve sesiones compartidas
  const SIN = '00000000-0000-0000-0000-0000000000f9';
  await db.exec(`insert into auth.users values ('${SIN}'); insert into perfil (id,nombre) values ('${SIN}','Sin rol Demo')`);
  assert.equal((await como(db, SIN, d => d.query('select id from sesion'))).rows.length, 0);
  assert.equal((await como(db, U.s14, d => d.query(`select id from sesion where visibilidad='plataforma'`))).rows.length, 1);   // personal de otra selección sí
});

test('H-16: el consentimiento otorgado no vale hasta que lo verifica otra persona; exige referencia al original', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('consentimiento_imagen',1,'c','t','h','x',current_date,current_date)`);
  const doc = (await uno(db, `select id from documento_legal`)).id;
  const alta = (u, ref) => como(db, u, d => d.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,registrado_por,evidencia_ref) values ('${P.j12}','${doc}','otorgado','madre_padre_tutor','${u}',$1)`, [ref]));
  await assert.rejects(alta(U.s12, null), /row-level security/);       // sin referencia al original
  await assert.rejects(alta(U.s12, '  '), /row-level security/);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,registrado_por,evidencia_ref,verificado_por) values ('${P.j12}','${doc}','otorgado','madre_padre_tutor','${U.s12}','x','${U.s12}')`)), /permission denied/);   // no se autoverifica al insertar
  await alta(U.s12, 'archivo 1');
  const ev = () => como(db, U.s12, d => d.query(`select consentimiento_vigente('${P.j12}','consentimiento_imagen') v`)).then(r => r.rows[0].v);
  assert.equal(await ev(), false);                                      // registrado, sin verificar: no vale
  const cid = (await uno(db, `select id from consentimiento`)).id;
  await assert.rejects(como(db, U.s12, d => d.query(`select verificar_consentimiento('${cid}')`)), /persona distinta/);   // no lo verifica quien lo registró
  await assert.rejects(como(db, U.s14, d => d.query(`select verificar_consentimiento('${cid}')`)), /sin permiso/);          // ni quien no gestiona al jugador
  await assert.rejects(como(db, U.ana12, d => d.query(`select verificar_consentimiento('${cid}')`)), /sin permiso/);        // analista sin permiso de edición
  await como(db, U.admin, d => d.query(`select verificar_consentimiento('${cid}')`));
  assert.equal(await ev(), true);
  assert.equal(await n(db, `select 1 from auditoria where accion='VERIFICAR'`), 1);
  await assert.rejects(como(db, U.s12, d => d.query(`update consentimiento set verificado_por='${U.s12}'`)), /permission denied/);
});

test('H-17: el documento guarda su texto y la huella la calcula la base (no se declara)', async () => {
  const db = await nuevaBD();
  await assert.rejects(db.query(`insert into documento_legal (tipo,version,titulo,sha256) values ('aviso_privacidad',1,'x','falsa')`), /incluir su texto/);
  await assert.rejects(db.query(`insert into documento_legal (tipo,version,titulo,texto,sha256) values ('aviso_privacidad',1,'x','   ','falsa')`), /incluir su texto/);
  const r = await uno(db, `insert into documento_legal (tipo,version,titulo,texto,sha256) values ('aviso_privacidad',1,'x','Texto exacto del aviso','falsa') returning id, sha256`);
  const esperado = (await uno(db, `select encode(sha256(convert_to('Texto exacto del aviso','UTF8')),'hex') h`)).h;
  assert.equal(r.sha256, esperado);                                      // la huella declarada ('falsa') se ignora
  await db.query(`update documento_legal set texto='Texto corregido' where id='${r.id}'`);                       // borrador editable: la huella se recalcula
  assert.notEqual((await uno(db, `select sha256 from documento_legal where id='${r.id}'`)).sha256, esperado);
  await como(db, U.admin, d => d.query(`select aprobar_documento('${r.id}','DPD de prueba')`));
  const aprobado = (await uno(db, `select sha256 from documento_legal where id='${r.id}'`)).sha256;
  assert.equal(aprobado, (await uno(db, `select encode(sha256(convert_to('Texto corregido','UTF8')),'hex') h`)).h);
  await assert.rejects(db.query(`update documento_legal set texto='Otro texto' where id='${r.id}'`), /aprobado no se modifica/);   // aprobado: inmutable
});
