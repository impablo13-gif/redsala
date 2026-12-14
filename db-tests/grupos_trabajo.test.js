// Grupos de trabajo (sql/13): quienes deciden el ABP y el Modelo de Juego.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { nuevaBD, como, U, SQL_DIR } from './harness.js';

const EXPERTO = '00000000-0000-0000-0000-0000000000e1';
const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;

async function conExperto(db) {   // experto externo: sin selección ni rol técnico
  await db.exec(`insert into auth.users values ('${EXPERTO}'); insert into perfil (id,nombre) values ('${EXPERTO}','Experto Demo')`);
}

test('grupos: solo administración gestiona la pertenencia; queda en auditoría; ámbito y usuario válidos', async () => {
  const db = await nuevaBD(); await conExperto(db);
  await assert.rejects(como(db, U.s12, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`)), /solo administración/);
  await assert.rejects(como(db, U.coord, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`)), /solo administración/);
  await assert.rejects(como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','inventado')`)), /check/i);
  await assert.rejects(como(db, U.admin, d => d.query(`select admin_grupo_alta('99999999-9999-9999-9999-999999999999','abp')`)), /inexistente/);
  await assert.rejects(como(db, U.admin, d => d.query(`insert into grupo_trabajo (usuario_id, ambito) values ('${EXPERTO}','abp')`)), /permission denied/);   // sin atajos
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`));
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`));          // repetir no duplica
  assert.equal(await n(db, `select 1 from grupo_trabajo`), 1);
  assert.equal(await n(db, `select 1 from auditoria where accion='GRUPO_ALTA'`), 2);
  await como(db, U.admin, d => d.query(`select admin_grupo_baja('${EXPERTO}','abp')`));
  assert.equal(await n(db, `select 1 from grupo_trabajo`), 0);
  assert.equal(await n(db, `select 1 from auditoria where accion='GRUPO_BAJA'`), 1);
});

test('un experto del grupo, sin pertenecer a ninguna selección, ve los catálogos y propone; quien no está en el grupo, no', async () => {
  const db = await nuevaBD(); await conExperto(db);
  await db.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  const propone = (u) => como(db, u, d => d.query(`insert into abp_jugada (familia,nombre) values ('esquina','Propuesta del experto')`));
  assert.equal((await como(db, EXPERTO, d => d.query('select id from mdj_opcion'))).rows.length, 0);     // sin grupo: no ve nada
  await assert.rejects(propone(EXPERTO), /row-level security/);
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`));
  assert.ok((await como(db, EXPERTO, d => d.query('select id from mdj_opcion'))).rows.length > 80);       // ahora ve los catálogos
  await propone(EXPERTO);                                                                                 // y propone jugadas de ABP
  await assert.rejects(como(db, EXPERTO, d => d.query(`insert into mdj_opcion (categoria,titulo,fuente) values ('sistema','Opción del experto','fuente')`)), /row-level security/);   // pero no es del grupo de MDJ
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','mdj')`));
  await como(db, EXPERTO, d => d.query(`insert into mdj_opcion (categoria,titulo,fuente) values ('sistema','Opción del experto','fuente')`));
  // el experto no ve datos de menores por serlo
  assert.equal((await como(db, EXPERTO, d => d.query('select id from jugador'))).rows.length, 0);
  assert.equal((await como(db, EXPERTO, d => d.query('select id from partido'))).rows.length, 0);
});

test('decisión del grupo: ABP y modelo de juego los registra solo un miembro del grupo correspondiente, con acta', async () => {
  const db = await nuevaBD(); await conExperto(db);
  await db.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('falta','Falta de prueba')`));
  const abp = (await db.query(`select id from abp_jugada`)).rows[0].id;
  const mdj = (await db.query(`select id from mdj_opcion where codigo='SIS.31'`)).rows[0].id;
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','abp')`));
  // miembro del grupo de ABP: decide ABP pero no valida el MDJ
  await assert.rejects(como(db, EXPERTO, d => d.query(`select validar_mdj('${mdj}','validada','Acta 1')`)), /grupo de trabajo del modelo de juego/);
  await assert.rejects(como(db, EXPERTO, d => d.query(`select decidir_abp('${abp}','aprobada','  ')`)), /acta/);
  await como(db, EXPERTO, d => d.query(`select decidir_abp('${abp}','aprobada','Acta del grupo de ABP 24-11')`));
  assert.equal((await db.query(`select decidida_por from abp_jugada`)).rows[0].decidida_por, EXPERTO);
  // dado de baja del grupo, ya no decide
  await como(db, U.admin, d => d.query(`select admin_grupo_baja('${EXPERTO}','abp')`));
  await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('esquina','Otra')`));
  const otra = (await db.query(`select id from abp_jugada where nombre='Otra'`)).rows[0].id;
  await assert.rejects(como(db, EXPERTO, d => d.query(`select decidir_abp('${otra}','aprobada','Acta 2')`)), /grupo de trabajo de ABP/);
  // un miembro desactivado en la plataforma tampoco
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','mdj')`));
  await db.exec(`update perfil set activo=false where id='${EXPERTO}'`);
  await assert.rejects(como(db, EXPERTO, d => d.query(`select validar_mdj('${mdj}','validada','Acta 3')`)), /grupo de trabajo del modelo de juego/);
});

test('en modo real, sin aceptar el compromiso, un miembro del grupo no ve ni propone nada', async () => {
  const db = await nuevaBD(); await conExperto(db);
  await db.exec(`insert into grupo_trabajo (usuario_id, ambito) values ('${EXPERTO}','abp');
    insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('compromiso_personal',1,'c','t','h','x',current_date,current_date);
    update configuracion set valor='real' where clave='entorno'`);
  assert.equal((await como(db, EXPERTO, d => d.query('select usuario_id from grupo_trabajo'))).rows.length, 0);
  await assert.rejects(como(db, EXPERTO, d => d.query(`insert into abp_jugada (familia,nombre) values ('falta','x')`)), /row-level security/);
});

test('ABP: se pueden asignar jugadas a las selecciones masculinas y a las femeninas (mismas seis categorías)', async () => {
  const db = await nuevaBD();
  await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre,selecciones) values ('esquina','Para ambas ramas','{u17,u17f,u19f}')`));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre,selecciones) values ('esquina','Categoría inventada','{u17m}')`)), /check|violates/i);
});

test('metodología (sql/14): el grupo propone y decide con acta; selección y administración no; todo en el servidor y auditado', async () => {
  const db = await nuevaBD(); await conExperto(db);
  const propone = (u, estado = 'propuesta') => como(db, u, d => d.query(`insert into contenido_metodologico (codigo,nivel,titulo,descripcion,estado) values ('GRP-${u.slice(-3)}-${estado}','principio','Situación del grupo','Descripción','${estado}') returning id`));
  await assert.rejects(propone(U.s12), /row-level security/);
  await assert.rejects(propone(U.admin), /row-level security/);
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${EXPERTO}','metodologia')`));
  await assert.rejects(propone(EXPERTO, 'comun'), /row-level security/);                       // no se autoproclama común
  const id = (await propone(EXPERTO)).rows[0].id;
  await assert.rejects(como(db, U.s12, d => d.query(`select decidir_contenido('${id}','comun','Acta 1')`)), /grupo de trabajo/);
  await assert.rejects(como(db, U.admin, d => d.query(`select decidir_contenido('${id}','comun','Acta 1')`)), /grupo de trabajo/);
  await assert.rejects(como(db, EXPERTO, d => d.query(`select decidir_contenido('${id}','comun','  ')`)), /acta/);
  await assert.rejects(como(db, EXPERTO, d => d.query(`select decidir_contenido('${id}','inventado','Acta 1')`)), /estado no válido/);
  await assert.rejects(como(db, EXPERTO, d => d.query(`update contenido_metodologico set estado='comun' where id='${id}'`)).then(r => { if (!r.affectedRows) throw new Error('0 filas'); }), /0 filas|row-level|check/);   // sin atajos por UPDATE
  await como(db, EXPERTO, d => d.query(`select decidir_contenido('${id}','comun','Acta 1')`));
  const f = (await db.query(`select estado, acta_ref, decidida_por from contenido_metodologico where id='${id}'`)).rows[0];
  assert.deepEqual([f.estado, f.acta_ref, f.decidida_por], ['comun', 'Acta 1', EXPERTO]);
  assert.equal(await n(db, `select 1 from auditoria where accion='DECIDIR' and tabla='contenido_metodologico'`), 1);
  assert.equal((await como(db, EXPERTO, d => d.query(`update contenido_metodologico set titulo='Cambio' where id='${id}'`))).affectedRows, 0);   // lo decidido ya no se edita
});
