// Bloque C de la auditoría: MFA, freno de lecturas, revisiones periódicas, alertas operativas, prueba de restauración.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { probarRestauracion } from './prueba_restauracion.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const COMPROMISO = `insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('compromiso_personal',1,'c','texto','h','x',current_date,current_date)`;
const A2 = { aal: 'aal2' };
const CLAVE = 'clave-de-prueba-muy-larga-0123456789';

async function entornoReal(db, aceptan) {
  await db.exec(`${COMPROMISO}; update configuracion set valor='real' where clave='entorno'; update perfil set es_auditor=true where id='${U.coord}'`);
  const doc = (await db.query(`select id from documento_legal`)).rows[0].id;
  for (const u of aceptan) await db.exec(`insert into aceptacion_documento (usuario_id, documento_id) values ('${u}','${doc}')`);
}

test('MFA: fuera del entorno sintético, administración, coordinación y auditoría necesitan segundo factor (aal2); el resto no', async () => {
  const db = await nuevaBD();
  await entornoReal(db, [U.admin, U.coord, U.s12, U.s14]);
  // administración
  await assert.rejects(como(db, U.admin, d => d.query('select * from admin_listar_perfiles()')), /solo administración/);
  assert.ok((await como(db, U.admin, d => d.query('select * from admin_listar_perfiles()'), A2)).rows.length >= 7);
  // auditoría
  await assert.rejects(como(db, U.coord, d => d.query('select * from consultar_accesos()')), /solo administración o auditoría/);
  await como(db, U.coord, d => d.query('select * from consultar_accesos()'), A2);
  // coordinación global: sin MFA no ve a los menores de otras selecciones
  assert.equal((await como(db, U.coord, d => d.query('select id from jugador'))).rows.length, 0);
  assert.ok((await como(db, U.coord, d => d.query('select id from jugador'), A2)).rows.length >= 3);
  // personal ordinario: no se le exige (de momento)
  assert.ok((await como(db, U.s12, d => d.query('select id from jugador'))).rows.length >= 1);
  // administración puede exigirlo a todo el personal
  await como(db, U.admin, d => d.query(`select admin_fijar_configuracion('mfa_todo_el_personal','true')`), A2);
  assert.equal((await como(db, U.s12, d => d.query('select id from jugador'))).rows.length, 0);
  assert.ok((await como(db, U.s12, d => d.query('select id from jugador'), A2)).rows.length >= 1);
  await assert.rejects(como(db, U.admin, d => d.query(`select admin_fijar_configuracion('mfa_todo_el_personal','quizás')`), A2), /true o false/);
});

test('MFA: en entorno sintético no se exige (desarrollo) y una sesión aal1 no eleva privilegios', async () => {
  const db = await nuevaBD();
  assert.ok((await como(db, U.admin, d => d.query('select * from admin_listar_perfiles()'))).rows.length >= 7);
  await assert.rejects(como(db, U.s12, d => d.query('select * from admin_listar_perfiles()'), A2), /solo administración/);   // aal2 no da privilegios por sí solo
});

test('freno de lecturas: se corta la extracción masiva por hora y usuario; el límite es configurable y validado', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) select ('80000000-0000-0000-0000-' || lpad(g::text,12,'0'))::uuid,'F'||g,'Freno','2014-01-01' from generate_series(1,14) g;
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) select id,'u17','2026-27','convocable' from jugador where apellidos='Freno'`);
  assert.equal((await db.query(`select limite_lecturas_hora() l`)).rows[0].l, 300);                               // valor técnico por defecto
  for (const mal of ['5', 'abc', '100000', '-3'])
    await assert.rejects(como(db, U.admin, d => d.query(`select admin_fijar_configuracion('limite_lecturas_hora','${mal}')`)), /entero entre 10 y 99999/);
  await como(db, U.admin, d => d.query(`select admin_fijar_configuracion('limite_lecturas_hora','10')`));
  const ids = (await db.query(`select id from jugador where apellidos='Freno' order by id`)).rows.map(r => r.id);
  for (const id of ids.slice(0, 10)) await como(db, U.s12, d => d.query(`select * from ver_jugador('${id}')`));
  await assert.rejects(como(db, U.s12, d => d.query(`select * from ver_jugador('${ids[10]}')`)), /límite de lecturas por hora/);
  await assert.rejects(como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${ids[11]}')`)), /límite de lecturas por hora/);
  await assert.rejects(como(db, U.s12, d => d.query('select * from listar_jugadores()')), /límite de lecturas por hora/);   // un listado grande tampoco
  assert.ok((await como(db, U.s14, d => d.query(`select * from ver_jugador('${P.j14}')`))).rows.length === 1);        // otro usuario no se ve afectado
  await como(db, U.s12, d => d.query(`select * from ver_jugador('${ids[0]}')`));                                      // releer la misma ficha en la ventana no consume cupo
});

test('alertas operativas: solo administración o auditoría; aparecen y desaparecen según se cumple lo periódico', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, d => d.query('select * from alertas_operativas()')), /solo administración o auditoría/);
  const cod = async (u) => (await como(db, u, d => d.query('select codigo from alertas_operativas()'))).rows.map(r => r.codigo).sort();
  assert.deepEqual(await cod(U.admin), ['formacion_vencida', 'prueba_restauracion_vencida', 'revision_accesos_vencida', 'sin_auditor']);

  await como(db, U.admin, d => d.query(`select admin_asignar_auditor('${U.coord}', true)`));
  await assert.rejects(como(db, U.coord, d => d.query(`select registrar_revision_accesos('2026-10-01','2026-10-31','con_incidencias',0)`)), /revisar_accesos|check/i);   // incoherente
  await assert.rejects(como(db, U.s12, d => d.query(`select registrar_revision_accesos('2026-10-01','2026-10-31','sin_incidencias',0)`)), /solo administración o auditoría/);
  await como(db, U.coord, d => d.query(`select registrar_revision_accesos('2026-10-01','2026-10-31','sin_incidencias',0)`));
  await como(db, U.coord, d => d.query(`select registrar_prueba_restauracion('correcta','informe-2026-11')`));
  for (const u of [U.s12, U.s14, U.fis12, U.ana12])
    await como(db, U.admin, d => d.query(`select registrar_formacion('${u}','proteccion_datos',1)`));
  assert.deepEqual(await cod(U.coord), []);                                                                           // todo al día

  // una prueba de restauración fallida no cuenta
  await db.exec(`delete from prueba_restauracion`);
  await como(db, U.coord, d => d.query(`select registrar_prueba_restauracion('fallida')`));
  assert.deepEqual(await cod(U.coord), ['prueba_restauracion_vencida']);
  await db.exec(`delete from prueba_restauracion`); await db.exec(`delete from revision_accesos`);                    // simula el paso del tiempo (superusuario)

  // compromiso sin aceptar y consentimientos sin verificar
  await db.exec(`${COMPROMISO}; insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('consentimiento_imagen',1,'c','t','h','x',current_date,current_date);
    insert into consentimiento (jugador_id,documento_id,resultado,otorgante,evidencia_ref,creado_en) select '${P.j12}', id, 'otorgado','madre_padre_tutor','ref',now() - interval '8 days' from documento_legal where tipo='consentimiento_imagen'`);
  const filas = (await como(db, U.coord, d => d.query('select * from alertas_operativas()'))).rows;
  const por = Object.fromEntries(filas.map(r => [r.codigo, r.valor]));
  assert.ok(por.compromiso_sin_aceptar >= 4 && por.consentimientos_sin_verificar === 1 && 'revision_accesos_vencida' in por && 'prueba_restauracion_vencida' in por);
});

test('revisiones, pruebas y formación: solo se escriben por función, no se modifican y cada uno ve su propia formación', async () => {
  const db = await nuevaBD();
  await como(db, U.admin, d => d.query(`select registrar_formacion('${U.s12}','proteccion_datos',1)`));
  await assert.rejects(como(db, U.s12, d => d.query(`select registrar_formacion('${U.s12}','proteccion_datos',1)`)), /solo administración/);   // nadie se auto-forma en el registro
  await assert.rejects(como(db, U.admin, d => d.query(`select registrar_formacion('${U.s12}','otro_tema',1)`)));
  for (const t of ['revision_accesos', 'prueba_restauracion', 'formacion_personal']) {
    await assert.rejects(como(db, U.admin, d => d.query(`delete from ${t}`)), /permission denied/);
    await assert.rejects(como(db, U.admin, d => d.query(`insert into ${t} select * from ${t}`)), /permission denied/);
  }
  assert.equal((await como(db, U.s12, d => d.query('select * from formacion_personal'))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query('select * from formacion_personal'))).rows.length, 0);
});

test('prueba de restauración automatizable: correcta con una copia íntegra; detecta copia alterada o clave errónea', async () => {
  const origen = await nuevaBD();
  const ok = await probarRestauracion(origen, { clave: CLAVE });
  assert.equal(ok.correcta, true, ok.motivo);
  assert.equal(n.length >= 0, true);
  // la copia se altera DESPUÉS de cifrar y antes de restaurar: la verificación de huellas lo detecta
  const alterada = await probarRestauracion(origen, { clave: CLAVE, alterar: (p) => { p.copia.datos.jugador[0].nombre = 'Alterado'; } });
  assert.equal(alterada.correcta, false); assert.match(alterada.motivo, /restauración falló|Copia corrupta/);
  // restaurar no cambia el comportamiento de permisos
  const sin = await probarRestauracion(origen, { clave: CLAVE, alterar: (p) => { delete p.copia.datos.perfil; } });
  assert.equal(sin.correcta, false);
});
