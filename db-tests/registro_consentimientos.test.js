import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { exportar, restaurar } from './backup.js';

const admin2 = (db, fn) => como(db, U.admin, fn, { aal: 'aal2' });
const uno = async (db, sql) => (await db.query(sql)).rows[0];
const n = async (db, sql) => (await uno(db, `select count(*)::int n from (${sql}) x`)).n;
const TIPOS = ['aviso_privacidad', 'informacion_menores', 'consentimiento_imagen', 'compromiso_personal'];

async function docs(db, { aprobados = TIPOS } = {}) {
  const ids = {};
  for (const t of TIPOS) {
    const ap = aprobados.includes(t);
    ids[t] = (await uno(db, `insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde)
      values ('${t}',1,'Borrador de prueba ${t}','texto de prueba ${t}','abc123',${ap ? `'DPD de prueba',current_date,current_date` : 'null,null,null'}) returning id`)).id;
  }
  return ids;
}

test('lectura de evaluaciones: solo por función, queda registrada, sin ruido ni lecturas fantasma', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, d => d.query('select * from evaluacion')), /permission denied/);   // no hay lectura directa
  const ev = await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.jmov}')`));
  assert.ok(ev.rows.length >= 2);
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s12}' and ambito='evaluaciones'`), 1);
  await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.jmov}')`));     // segunda lectura inmediata: no duplica
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s12}' and ambito='evaluaciones'`), 1);
  // quien no ve nada no genera un registro (no leyó nada)
  const antes = await n(db, 'select 1 from acceso');
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.j14}')`))).rows.length, 0);
  assert.equal(await n(db, 'select 1 from acceso'), antes);
});

test('apertura de ficha: exige poder ver al jugador y queda registrada una vez por ventana', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, d => d.query(`select registrar_acceso('${P.j14}')`)), /sin acceso/);
  await como(db, U.s12, d => d.query(`select registrar_acceso('${P.j12}')`));
  await como(db, U.s12, d => d.query(`select registrar_acceso('${P.j12}')`));
  assert.equal(await n(db, `select 1 from acceso where jugador_id='${P.j12}' and ambito='ficha'`), 1);
  await assert.rejects(como(db, null, d => d.query(`select registrar_acceso('${P.j12}')`)), /permission denied/);
});

test('registro inalterable y discreto: usuarios normales no lo ven; nadie lo modifica; la función interna no es invocable', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(`select registrar_acceso('${P.j12}')`));
  for (const u of [U.s12, U.coord, U.admin]) {
    await assert.rejects(como(db, u, d => d.query('select * from acceso')), /permission denied/, `lee ${u}`);
    await assert.rejects(como(db, u, d => d.query('delete from acceso')), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`update acceso set usuario_id='${u}'`)), /permission denied/);
    await assert.rejects(como(db, u, d => d.query(`insert into acceso (usuario_id,ambito) values ('${u}','ficha')`)), /permission denied/);
  }
  await assert.rejects(como(db, U.admin, d => d.query(`select _log_acceso('${P.j12}','ficha')`)), /permission denied/);
});

test('consulta del registro: solo administración y auditoría; cada consulta queda registrada; auditor lo asigna solo admin', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.jmov}')`));
  await assert.rejects(como(db, U.s12, d => d.query('select * from consultar_accesos()')), /solo administración o auditoría/);
  await assert.rejects(como(db, U.coord, d => d.query('select * from consultar_accesos()')), /solo administración o auditoría/);
  await assert.rejects(como(db, U.s12, d => d.query(`select admin_asignar_auditor('${U.s12}', true)`)), /solo administración/);
  await assert.rejects(como(db, U.s12, d => d.query(`update perfil set es_auditor = true where id='${U.s12}'`)), /permission denied/);

  await como(db, U.admin, d => d.query(`select admin_asignar_auditor('${U.coord}', true)`));
  const r = (await como(db, U.coord, d => d.query(`select * from consultar_accesos(null, '${U.s12}')`))).rows;
  assert.equal(r.length, 1);
  assert.equal(r[0].usuario, 'Seleccionador12 Demo'); assert.equal(r[0].ambito, 'evaluaciones'); assert.equal(r[0].jugador_id, P.jmov);
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.coord}' and ambito='consulta_registro'`), 1);
  // la asignación de auditor queda en la auditoría administrativa
  assert.ok(await n(db, `select 1 from auditoria where tabla='perfil' and registro='${U.coord}'`) >= 1);
});

test('exportación y consulta se registran siempre (sin ventana de ruido)', async () => {
  const db = await nuevaBD();
  await como(db, U.admin, d => d.query(`select exportar_jugador('${P.j12}')`));
  await como(db, U.admin, d => d.query(`select exportar_jugador('${P.j12}')`));
  assert.equal(await n(db, `select 1 from acceso where ambito='exportacion'`), 2);
});

test('documentos legales: el borrador se edita, el aprobado es inmutable, solo administración, no vigente hasta aprobar', async () => {
  const db = await nuevaBD();
  const d = await docs(db, { aprobados: [] });
  assert.equal((await uno(db, `select documento_vigente('aviso_privacidad') v`)).v, null);
  await db.query(`update documento_legal set titulo='Editado' where id='${d.aviso_privacidad}'`);                   // borrador: se puede
  await assert.rejects(como(db, U.s12, d2 => d2.query(`select aprobar_documento('${d.aviso_privacidad}','x')`)), /solo administración/);
  await assert.rejects(como(db, U.admin, d2 => d2.query(`select aprobar_documento('${d.aviso_privacidad}','  ')`)), /quién aprueba/);
  await como(db, U.admin, d2 => d2.query(`select aprobar_documento('${d.aviso_privacidad}','DPD de prueba')`));
  assert.equal((await uno(db, `select documento_vigente('aviso_privacidad') v`)).v, d.aviso_privacidad);
  await assert.rejects(db.query(`update documento_legal set titulo='Otro' where id='${d.aviso_privacidad}'`), /aprobado no se modifica/);
  await assert.rejects(db.query(`delete from documento_legal where id='${d.aviso_privacidad}'`), /aprobado no se modifica/);
  await assert.rejects(como(db, U.s12, d2 => d2.query(`insert into documento_legal (tipo,version,titulo,texto,sha256) values ('aviso_privacidad',2,'x','t','y')`)));
});

test('vídeo/imagen de un menor: solo con consentimiento de imagen vigente; la revocación lo vuelve a bloquear', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into dominio_permitido (dominio) values ('ejemplo.invalid')`);
  const ev = (url) => como(db, U.s12, d => d.query(
    `insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,evidencia_url) values ('${P.j12}','u17','2026-27','partido','pase',${url ? `'${url}'` : 'null'})`));
  await ev(null);                                                                                    // sin vídeo: siempre permitido
  await assert.rejects(ev('https://ejemplo.invalid/v1'), /consentimiento de imagen/);

  const d = await docs(db, { aprobados: [] });
  // consentimiento sobre un documento NO aprobado no cuenta
  await db.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,verificado_por) values ('${P.j12}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','${U.admin}')`);
  await assert.rejects(ev('https://ejemplo.invalid/v2'), /consentimiento de imagen/);

  await db.query(`update documento_legal set aprobado_por='DPD de prueba', aprobado_en=current_date, vigente_desde=current_date where id='${d.consentimiento_imagen}'`);
  await ev('https://ejemplo.invalid/v3');                                                            // ya vale
  // otro jugador sin consentimiento sigue bloqueado
  await assert.rejects(como(db, U.s14, d2 => d2.query(
    `insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,evidencia_url) values ('${P.j14}','u18','2026-27','partido','pase','https://ejemplo.invalid/v4')`)), /consentimiento de imagen/);

  const cid = (await uno(db, `select id from consentimiento where jugador_id='${P.j12}'`)).id;
  await como(db, U.s12, d2 => d2.query(`select revocar_consentimiento('${cid}')`));
  await assert.rejects(ev('https://ejemplo.invalid/v5'), /consentimiento de imagen/);
  assert.ok((await uno(db, `select revocado_en from consentimiento where id='${cid}'`)).revocado_en);
});

test('consentimientos: solo quien puede editar al jugador los registra; sin UPDATE/DELETE directo; revocar exige permiso', async () => {
  const db = await nuevaBD();
  const d = await docs(db);
  const alta = (u, j) => como(db, u, x => x.query(
    `insert into consentimiento (jugador_id,documento_id,resultado,otorgante,registrado_por,evidencia_ref) values ('${j}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','${u}','arch-1')`));
  await alta(U.s12, P.j12);
  await assert.rejects(alta(U.s12, P.j14));                      // jugador de otra selección
  await assert.rejects(alta(U.ana12, P.j12));                    // analista sin 'jugadores:editar'
  await assert.rejects(como(db, U.s12, x => x.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,registrado_por,evidencia_ref) values ('${P.j12}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','${U.s14}','arch-1')`)));   // no se firma como otro
  const cid = (await uno(db, `select id from consentimiento`)).id;
  for (const u of [U.s12, U.admin]) {
    await assert.rejects(como(db, u, x => x.query(`update consentimiento set resultado='denegado' where id='${cid}'`)), /permission denied/);
    await assert.rejects(como(db, u, x => x.query(`delete from consentimiento where id='${cid}'`)), /permission denied/);
  }
  await assert.rejects(como(db, U.s14, x => x.query(`select revocar_consentimiento('${cid}')`)), /sin permiso/);
});

test('avisos pendientes: lista los documentos de información vigentes aún no entregados a ese jugador', async () => {
  const db = await nuevaBD();
  assert.deepEqual((await como(db, U.s12, x => x.query(`select * from avisos_pendientes('${P.j12}')`))).rows, []);   // sin documentos vigentes: nada que avisar
  const d = await docs(db);
  const p1 = (await como(db, U.s12, x => x.query(`select * from avisos_pendientes('${P.j12}') as t`))).rows.map(r => r.t).sort();
  assert.deepEqual(p1, ['aviso_privacidad', 'informacion_menores']);
  await como(db, U.s12, x => x.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,registrado_por) values ('${P.j12}','${d.aviso_privacidad}','informado','madre_padre_tutor','${U.s12}')`));
  const p2 = (await como(db, U.s12, x => x.query(`select * from avisos_pendientes('${P.j12}') as t`))).rows.map(r => r.t);
  assert.deepEqual(p2, ['informacion_menores']);
  await assert.rejects(como(db, U.s12, x => x.query(`select * from avisos_pendientes('${P.j14}')`)), /sin acceso/);
});

test('modo datos reales: no se activa sin cumplir lo exigible; una vez activo exige aceptar el compromiso para ver menores', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, x => x.query('select activar_datos_reales()')), /solo administración/);
  const falta = await como(db, U.admin, x => x.query('select * from estado_cumplimiento()'));
  assert.ok(falta.rows.every(r => r.cumple === false) && falta.rows.length >= 10);
  await assert.rejects(como(db, U.admin, x => x.query('select activar_datos_reales()')), /Falta: .*aviso_privacidad.*responsable/s);

  // cumplir todo
  const d = await docs(db);
  await como(db, U.admin, x => x.query(`select admin_fijar_configuracion('responsable_tratamiento','Entidad de prueba')`));
  await como(db, U.admin, x => x.query(`select admin_fijar_configuracion('contacto_proteccion_datos','dpd@ejemplo.invalid')`));
  await assert.rejects(como(db, U.admin, x => x.query(`select admin_fijar_configuracion('datos_reales','true')`)), /clave no permitida/);
  for (const t of ['evaluacion', 'convocatoria', 'acceso'])
    await db.query(`insert into politica_conservacion (tipo_dato,meses,fuente,validada) values ('${t}',12,'prueba',true)`);
  await assert.rejects(como(db, U.admin, x => x.query('select activar_datos_reales()')), /auditor/);
  await como(db, U.admin, x => x.query(`select admin_asignar_auditor('${U.coord}', true)`));

  // antes de activar (modo sintético) el seleccionador ve sin aceptar nada
  assert.ok((await como(db, U.s12, x => x.query('select id from jugador'))).rows.length >= 1);
  await como(db, U.admin, x => x.query('select activar_datos_reales()'));
  assert.equal(await n(db, `select 1 from auditoria where accion='ACTIVAR'`), 1);

  // activo: sin aceptar el compromiso, no ve nada de menores (ni por jugador, ni evaluaciones, ni coordinación)
  for (const u of [U.s12, U.coord]) {
    assert.equal((await como(db, u, x => x.query('select id from jugador'))).rows.length, 0, `ve jugadores sin aceptar: ${u}`);
    assert.equal((await como(db, u, x => x.query(`select * from leer_evaluaciones('${P.jmov}')`))).rows.length, 0);
  }
  await como(db, U.s12, x => x.query(`select aceptar_documento('${d.compromiso_personal}')`));
  assert.ok((await como(db, U.s12, x => x.query('select id from jugador'))).rows.length >= 1);
  assert.equal((await como(db, U.s14, x => x.query('select id from jugador'))).rows.length, 0);   // otro usuario sigue sin aceptar

  // una versión nueva aprobada obliga a aceptar de nuevo
  const v2 = (await uno(db, `insert into documento_legal (tipo,version,titulo,texto,sha256) values ('compromiso_personal',2,'v2','texto v2','h2') returning id`)).id;
  await admin2(db, x => x.query(`select aprobar_documento('${v2}','DPD de prueba')`));
  assert.equal((await como(db, U.s12, x => x.query('select id from jugador'))).rows.length, 0);
  await como(db, U.s12, x => x.query(`select aceptar_documento('${v2}')`));
  assert.ok((await como(db, U.s12, x => x.query('select id from jugador'))).rows.length >= 1);
  // no se puede aceptar un documento no vigente
  const borrador = (await uno(db, `insert into documento_legal (tipo,version,titulo,texto,sha256) values ('compromiso_personal',3,'v3','texto v3','h3') returning id`)).id;
  await assert.rejects(como(db, U.s14, x => x.query(`select aceptar_documento('${borrador}')`)), /no está vigente/);
});

test('supresión y exportación alcanzan consentimientos; el registro de accesos conserva solo uuids', async () => {
  const db = await nuevaBD();
  const d = await docs(db);
  await db.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,evidencia_ref) values
    ('${P.j12}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','archivo físico nº 123'),
    ('${P.j14}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','archivo físico nº 124')`);
  const x = (await como(db, U.admin, q => q.query(`select exportar_jugador('${P.j12}') as r`))).rows[0].r;
  assert.equal(x.consentimientos.length, 1);

  await como(db, U.admin, q => q.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`));
  const c = await uno(db, `select evidencia_ref, resultado from consentimiento where jugador_id='${P.j12}'`);
  assert.equal(c.evidencia_ref, '[suprimida]'); assert.equal(c.resultado, 'otorgado');                          // constancia sí, referencia no
  await como(db, U.admin, q => q.query(`select suprimir_jugador('${P.j14}','borrar','solicitud_titular')`));
  assert.equal(await n(db, `select 1 from consentimiento where jugador_id='${P.j14}'`), 0);
  assert.equal(await n(db, `select 1 from acceso where jugador_id='${P.j14}' and ambito='exportacion'`), 0);   // aún no se exportó j14
});

test('copia y restauración incluyen documentos, consentimientos, aceptaciones, configuración y accesos', async () => {
  const origen = await nuevaBD();
  await origen.exec(`insert into dominio_permitido (dominio) values ('ejemplo.invalid')`);
  const d = await docs(origen);
  await origen.query(`insert into consentimiento (jugador_id,documento_id,resultado,otorgante,verificado_por) values ('${P.j12}','${d.consentimiento_imagen}','otorgado','madre_padre_tutor','${U.admin}')`);
  await como(origen, U.s12, x => x.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,evidencia_url) values ('${P.j12}','u17','2026-27','partido','pase','https://ejemplo.invalid/v')`));
  await como(origen, U.s12, x => x.query(`select aceptar_documento('${d.compromiso_personal}')`));
  await como(origen, U.admin, x => x.query(`select admin_fijar_configuracion('responsable_tratamiento','Entidad de prueba')`));
  await como(origen, U.s12, x => x.query(`select * from leer_evaluaciones('${P.jmov}')`));
  const copia = await exportar(origen);
  for (const t of ['documento_legal', 'consentimiento', 'aceptacion_documento', 'configuracion', 'acceso']) assert.ok(copia.manifiesto[t].filas > 0, t);

  const destino = await nuevaBD({ semilla: false });
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
  await restaurar(destino, copia);                    // incluye una evaluación con vídeo: no debe fallar por el bloqueo de consentimiento
  const otra = await exportar(destino);
  for (const t of Object.keys(copia.manifiesto)) assert.deepEqual(otra.manifiesto[t], copia.manifiesto[t], `difiere ${t}`);
  // el trigger de consentimiento sigue activo tras restaurar, y el registro sigue siendo escribible
  await assert.rejects(como(destino, U.s14, x => x.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,evidencia_url) values ('${P.j14}','u18','2026-27','partido','pase','https://ejemplo.invalid/w')`)), /consentimiento de imagen/);
  await como(destino, U.s12, x => x.query(`select registrar_acceso('${P.j12}')`));
  assert.equal(await n(destino, `select 1 from acceso`), copia.manifiesto.acceso.filas + 1);
});
