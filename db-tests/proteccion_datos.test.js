import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { exportar, exportarSupresiones, restaurar } from './backup.js';

const cuentas = (db) => db.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
const nuevaConEval = async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(
    `insert into evaluacion (id,jugador_id,seleccion_id,temporada_id,contexto,dimension,nivel,observacion,aspectos_mejora)
     values ('20000000-0000-0000-0000-0000000000e1','${P.j12}','u17','2026-27','tarea','pase',3,'texto con datos personales','mejorar zurda')`));
  await db.exec(`update jugador set club_actual='Club Demo', localidad='Localidad Demo', perfil_juego='texto libre' where id='${P.j12}'`);
  return db;
};

test('catálogo de permisos: un permiso desconocido o con errata se rechaza', async () => {
  const db = await nuevaBD();
  await assert.rejects(db.query(`update miembro set permisos = '{"evaluar "}' where usuario_id='${U.ana12}'`), /permiso desconocido/);
  await assert.rejects(db.query(`update miembro set permisos = '{inventado}' where usuario_id='${U.ana12}'`), /permiso desconocido/);
  await db.query(`update miembro set permisos = '{evaluar,evaluar:ver}' where usuario_id='${U.ana12}'`);   // válidos
});

test('seudonimizar jugador: solo administración, con motivo, borra identificadores, deja traza sin datos personales', async () => {
  const db = await nuevaConEval();
  await assert.rejects(como(db, U.s12, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`)), /solo administración/);
  await assert.rejects(como(db, U.coord, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`)), /solo administración/);
  await assert.rejects(como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','  ')`)), /motivo/);
  await assert.rejects(como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','otro','solicitud_titular')`)), /modo/);

  await como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_representante')`));
  const j = (await db.query(`select * from jugador where id='${P.j12}'`)).rows[0];
  assert.equal(j.nombre, '[seudonimizado]'); assert.equal(j.apellidos, '[seudonimizado]');
  assert.equal(j.club_actual, null); assert.equal(j.localidad, null); assert.equal(j.perfil_juego, null);
  assert.equal(String(j.nacimiento.toISOString?.().slice(5, 10) ?? j.nacimiento).slice(-5), '01-01');   // solo se conserva el año
  assert.ok(j.anonimizado_en);
  const e = (await db.query(`select * from evaluacion where id='20000000-0000-0000-0000-0000000000e1'`)).rows[0];
  assert.equal(e.observacion, null); assert.equal(e.aspectos_mejora, null); assert.equal(e.nivel, 3);   // el nivel (dato técnico) se conserva
  // otro jugador intacto
  assert.equal((await db.query(`select nombre from jugador where id='${P.j14}'`)).rows[0].nombre, 'Jugador');
  // traza: sin datos personales en la auditoría ni en el registro
  const a = (await db.query(`select * from auditoria where accion='SUPRIMIR'`)).rows;
  assert.equal(a.length, 1);
  assert.ok(!JSON.stringify(a).includes('Demo 12'));
});

test('borrar jugador: desaparece con todo lo asociado, sin dejar huérfanos', async () => {
  const db = await nuevaConEval();
  await como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','borrar','solicitud_titular')`));
  for (const t of ['jugador', 'pertenencia', 'evaluacion'])
    assert.equal((await db.query(`select count(*)::int n from ${t} where ${t === 'jugador' ? 'id' : 'jugador_id'}='${P.j12}'`)).rows[0].n, 0, t);
  assert.equal((await db.query(`select count(*)::int n from supresion where jugador_id='${P.j12}'`)).rows[0].n, 1);   // queda la constancia, solo con uuid
});

test('un usuario normal no puede escribir ni leer el registro de supresiones, ni exportar', async () => {
  const db = await nuevaConEval();
  await como(db, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_titular')`));
  assert.equal((await como(db, U.s12, d => d.query('select * from supresion'))).rows.length, 0);
  await assert.rejects(como(db, U.admin, d => d.query(`insert into supresion (tipo,jugador_id,motivo) values ('jugador_borrar','${P.j14}','a mano')`)));
  await assert.rejects(como(db, U.s12, d => d.query(`select exportar_jugador('${P.j12}')`)), /solo administración/);
  await assert.rejects(como(db, U.admin, d => d.query(`select _aplicar_supresiones()`)));   // función interna: nadie la invoca desde la API
});

test('suprimir texto de una evaluación: vacía los campos libres y conserva el resto', async () => {
  const db = await nuevaConEval();
  await como(db, U.admin, d => d.query(`select suprimir_texto_evaluacion('20000000-0000-0000-0000-0000000000e1','error_de_alta')`));
  const e = (await db.query(`select * from evaluacion where id='20000000-0000-0000-0000-0000000000e1'`)).rows[0];
  assert.equal(e.observacion, null); assert.equal(e.aspectos_mejora, null); assert.equal(e.dimension, 'pase');
  assert.equal((await db.query(`select nombre from jugador where id='${P.j12}'`)).rows[0].nombre, 'Jugador');   // el jugador no se toca
});

test('exportación por jugador: completa, solo administración y deja traza', async () => {
  const db = await nuevaConEval();
  const x = (await como(db, U.admin, d => d.query(`select exportar_jugador('${P.j12}') as r`))).rows[0].r;
  assert.equal(x.jugador.id, P.j12);
  assert.equal(x.pertenencias.length, 1); assert.equal(x.evaluaciones.length, 1);
  assert.ok(!JSON.stringify(x).includes(P.j14));   // no mezcla datos de otro jugador
  assert.equal((await db.query(`select count(*)::int n from auditoria where accion='EXPORTAR'`)).rows[0].n, 1);
});

test('restaurar una copia ANTERIOR a una supresión no devuelve los datos suprimidos (si se aplica el registro aparte)', async () => {
  const origen = await nuevaConEval();
  const copiaVieja = await exportar(origen);                       // copia hecha ANTES de suprimir
  await como(origen, U.admin, d => d.query(`select suprimir_jugador('${P.j12}','seudonimizar','solicitud_representante')`));
  await como(origen, U.admin, d => d.query(`select suprimir_jugador('${P.jmov}','borrar','solicitud_representante')`));
  const registro = await exportarSupresiones(origen);              // el registro se guarda aparte y más a menudo

  // Sin el registro, la restauración resucita los datos: es el riesgo que el registro evita.
  const sin = await nuevaBD({ semilla: false }); await cuentas(sin);
  await restaurar(sin, copiaVieja);
  assert.equal((await sin.query(`select nombre from jugador where id='${P.j12}'`)).rows[0].nombre, 'Jugador');

  const con = await nuevaBD({ semilla: false }); await cuentas(con);
  await restaurar(con, copiaVieja, { supresiones: registro });
  const j = (await con.query(`select nombre, club_actual from jugador where id='${P.j12}'`)).rows[0];
  assert.equal(j.nombre, '[seudonimizado]'); assert.equal(j.club_actual, null);
  assert.equal((await con.query(`select count(*)::int n from jugador where id='${P.jmov}'`)).rows[0].n, 0);
});

test('política de conservación: no puede marcarse validada sin plazo y fuente; solo administración la escribe', async () => {
  const db = await nuevaBD();
  await assert.rejects(db.query(`insert into politica_conservacion (tipo_dato, validada) values ('evaluacion', true)`));
  await db.query(`insert into politica_conservacion (tipo_dato) values ('evaluacion')`);      // sin plazo: permitido, queda sin validar
  await assert.rejects(como(db, U.s12, d => d.query(`insert into politica_conservacion (tipo_dato) values ('evaluacion2')`)));
  await como(db, U.admin, d => d.query(`insert into politica_conservacion (tipo_dato, meses, fuente, validada) values ('convocatoria', 12, 'indicado por el asesor jurídico', true)`));
});

test('incidentes de seguridad: solo administración los ve y escribe, y no se borran', async () => {
  const db = await nuevaBD();
  await como(db, U.admin, d => d.query(`insert into incidente_seguridad (detectado_en, descripcion) values (now(), 'prueba sintética')`));
  assert.equal((await como(db, U.s12, d => d.query('select * from incidente_seguridad'))).rows.length, 0);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into incidente_seguridad (detectado_en, descripcion) values (now(), 'x')`)));
  await assert.rejects(como(db, U.admin, d => d.query('delete from incidente_seguridad')));
});
