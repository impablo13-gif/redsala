// Roles técnicos, ramas masculina/femenina, personal común, vídeo en ABP, catálogo del Modelo de Juego y plan de partido (sql/11 y cambios en 01–09).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { nuevaBD, como, U, P, SQL_DIR } from './harness.js';
import { probarRestauracion } from './prueba_restauracion.js';
import { join } from 'node:path';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const uno = async (db, sql) => (await db.query(sql)).rows[0];
const AYU = '00000000-0000-0000-0000-0000000000d1', PF = '00000000-0000-0000-0000-0000000000d2', F1 = '00000000-0000-0000-0000-0000000000d3';
const PARTIDO = '60000000-0000-0000-0000-0000000000a1';

async function usuario(db, id, nombre, miembros = [], extra = '') {
  await db.exec(`insert into auth.users values ('${id}'); insert into perfil (id,nombre) values ('${id}','${nombre}');`);
  for (const [sel, rol] of miembros) await db.exec(`insert into miembro values ('${id}','${sel}','${rol}','{}')`);
  if (extra) await db.exec(extra);
}
async function conSeleccionFemenina(db) {
  await db.exec(`insert into seleccion values ('u18f','U-18 F',31,'femenina')`);
  await usuario(db, F1, 'Seleccionadora14F Demo', [['u18f', 'seleccionador']]);
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) values ('10000000-0000-0000-0000-0000000000f1','Jugadora','Demo F','2013-04-01');
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) values ('10000000-0000-0000-0000-0000000000f1','u18f','2026-27','convocable');
    insert into convocatoria (id,seleccion_id) values ('30000000-0000-0000-0000-0000000000f1','u18f')`);
}

test('ramas: una selección masculina y una femenina no se ven entre sí; la coordinación ve solo las ramas asignadas; administración todas', async () => {
  const db = await nuevaBD();
  await conSeleccionFemenina(db);
  const JF = '10000000-0000-0000-0000-0000000000f1';
  const ve = async (u, t, id) => (await como(db, u, d => d.query(`select id from ${t} where id='${id}'`))).rows.length;
  assert.equal(await ve(U.s14, 'jugador', JF), 0);                                // seleccionador masculino: no ve a la jugadora
  assert.equal(await ve(F1, 'jugador', JF), 1);
  assert.equal(await ve(F1, 'jugador', P.j14), 0);                                // seleccionadora femenina: no ve a los chicos
  assert.equal(await ve(U.s14, 'convocatoria', '30000000-0000-0000-0000-0000000000f1'), 0);
  assert.equal(await ve(F1, 'convocatoria', '30000000-0000-0000-0000-0000000000f1'), 1);
  // coordinación: por defecto ve las dos ramas; se puede limitar
  assert.equal(await ve(U.coord, 'jugador', JF), 1); assert.equal(await ve(U.coord, 'jugador', P.j14), 1);
  await db.exec(`update perfil set ramas='{masculina}' where id='${U.coord}'`);
  assert.equal(await ve(U.coord, 'jugador', JF), 0); assert.equal(await ve(U.coord, 'jugador', P.j14), 1);
  assert.equal(await ve(U.coord, 'convocatoria', '30000000-0000-0000-0000-0000000000f1'), 0);
  assert.equal((await como(db, U.coord, d => d.query(`select * from ver_jugador('${JF}')`))).rows.length, 0);
  await db.exec(`update perfil set ramas='{femenina}' where id='${U.coord}'`);
  assert.equal(await ve(U.coord, 'jugador', JF), 1); assert.equal(await ve(U.coord, 'jugador', P.j14), 0);
  assert.equal(await ve(U.admin, 'jugador', JF), 1); assert.equal(await ve(U.admin, 'jugador', P.j14), 1);   // administración: todas
  await assert.rejects(db.query(`update perfil set ramas='{}' where id='${U.coord}'`));                         // al menos una rama
  await assert.rejects(db.query(`update perfil set ramas='{mixta}' where id='${U.coord}'`));
  await assert.rejects(db.query(`insert into seleccion values ('x','X',9,'mixta')`));
  // una persona puede estar en las dos ramas (miembro en ambas)
  await db.exec(`insert into miembro values ('${U.s14}','u18f','seleccionador','{}')`);
  assert.equal(await ve(U.s14, 'jugador', JF), 1);
});

test('roles: el ayudante tiene casi todo salvo convocar y editar fichas; el preparador físico solo sesiones; el rol debe ser válido', async () => {
  const db = await nuevaBD();
  await usuario(db, AYU, 'Ayudante12 Demo', [['u17', 'ayudante']]);
  await usuario(db, PF, 'PrepFisico Demo', [['u17', 'preparador_fisico']]);
  await assert.rejects(db.query(`insert into miembro values ('${U.ana12}','u18','ayudante_inventado','{}')`), /rol_tecnico_valido/);
  // ayudante
  await como(db, AYU, d => d.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension) values ('${P.j12}','u17','2026-27','tarea','pase')`));
  await como(db, AYU, d => d.query(`insert into sesion (seleccion_id,objetivo_principal,autor_id) values ('u17','obj','${AYU}')`));
  await como(db, AYU, d => d.query(`insert into abp_jugada (familia,nombre) values ('esquina','Propuesta del ayudante')`));
  await assert.rejects(como(db, AYU, d => d.query(`insert into convocatoria (seleccion_id) values ('u17')`)), /row-level security/);       // no convoca
  assert.equal((await como(db, AYU, d => d.query(`update jugador set club_actual='x' where id='${P.j12}'`))).affectedRows ?? 0, 0);         // no edita fichas
  // preparador físico
  await como(db, PF, d => d.query(`insert into sesion (seleccion_id,objetivo_principal,autor_id) values ('u17','Preparación física','${PF}')`));
  await assert.rejects(como(db, PF, d => d.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension) values ('${P.j12}','u17','2026-27','tarea','pase')`)), /row-level security/);
  await assert.rejects(como(db, PF, d => d.query(`insert into abp_jugada (familia,nombre) values ('esquina','No debería')`)), /row-level security/);
  await assert.rejects(como(db, PF, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha) values ('u17','2026-27','2026-12-01')`)), /row-level security/);
  // los permisos sueltos siguen sumando
  await db.exec(`update miembro set permisos='{convocar}' where usuario_id='${AYU}'`);
  await como(db, AYU, d => d.query(`insert into convocatoria (seleccion_id) values ('u17')`));
  // el ayudante cuenta para la titulación mínima de los técnicos (listas de campeonato)
  assert.equal(await n(db, `select 1 from miembro where rol_tecnico='ayudante'`), 1);
});

test('personal común: el preparador físico se da de alta en TODAS las selecciones, también en las que se creen después', async () => {
  const db = await nuevaBD();
  await usuario(db, PF, 'PrepFisico Comun Demo');
  await assert.rejects(como(db, U.s12, d => d.query(`select admin_asignar_comun('${PF}')`)), /solo administración/);
  await assert.rejects(como(db, U.admin, d => d.query(`select admin_asignar_comun('${PF}','entrenador')`)), /rol común no válido/);
  await como(db, U.admin, d => d.query(`select admin_asignar_comun('${PF}')`));
  assert.equal(await n(db, `select 1 from miembro where usuario_id='${PF}' and rol_tecnico='preparador_fisico'`), 5);
  await db.exec(`insert into seleccion values ('u18f','U-18 F',31,'femenina')`);                                    // selección nueva: se añade sola
  assert.equal(await n(db, `select 1 from miembro where usuario_id='${PF}'`), 6);
  await como(db, PF, d => d.query(`insert into sesion (seleccion_id,objetivo_principal,autor_id) values ('u18f','Prep. física','${PF}')`));
  assert.ok(await n(db, `select 1 from auditoria where accion='ASIGNAR_COMUN'`) === 1);
  await como(db, U.admin, d => d.query(`select admin_quitar_comun('${PF}')`));
  assert.equal(await n(db, `select 1 from miembro where usuario_id='${PF}'`), 0);
  await db.exec(`insert into seleccion values ('u19f','U-19 F',41,'femenina')`);
  assert.equal(await n(db, `select 1 from miembro where usuario_id='${PF}'`), 0);                                       // ya no se añade
});

test('ABP con vídeo: solo https, dominios autorizados y confirmación de que no aparecen menores identificables', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into grupo_trabajo (usuario_id, ambito) values ('${U.coord}','abp')`);   // quien decide es el grupo de ABP
  const prop = (url, conf, extra = '') => como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre,video_url,video_sin_menores) values ('esquina','Jugada con vídeo',$1,${conf})`, [url]));
  await assert.rejects(prop('https://videos.ejemplo.invalid/esquina', true), /dominio no autorizado/);                   // lista vacía
  await db.exec(`insert into dominio_permitido (dominio) values ('ejemplo.invalid')`);
  await assert.rejects(prop('https://videos.ejemplo.invalid/esquina', false), /check|violates/i);                       // sin confirmar
  for (const mala of ['http://videos.ejemplo.invalid/a', 'javascript:alert(1)', 'https://otro.invalid/a', 'https://ejemplo.invalid/a b'])
    await assert.rejects(prop(mala, true), undefined, mala);
  await prop('https://videos.ejemplo.invalid/esquina', true);
  await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('falta','Sin vídeo')`));           // el vídeo es opcional
  const id = (await uno(db, `select id from abp_jugada where video_url is not null`)).id;
  await como(db, U.s12, d => d.query(`update abp_jugada set video_url='https://ejemplo.invalid/otra' where id='${id}'`));   // editable mientras es propuesta
  await assert.rejects(como(db, U.s12, d => d.query(`update abp_jugada set video_url='https://otro.invalid/x' where id='${id}'`)), /dominio no autorizado/);
  await assert.rejects(como(db, U.s12, d => d.query(`update abp_jugada set video_sin_menores=false where id='${id}'`)), /check|violates/i);
  await como(db, U.coord, d => d.query(`select decidir_abp('${id}','aprobada','Acta 1')`));
  await assert.rejects(db.query(`update abp_jugada set video_url='https://ejemplo.invalid/cambio' where id='${id}'`), /no se edita/);   // aprobada: inmutable
});

test('ABP: las familias son las acordadas (sin superioridad/inferioridad, penaltis ni últimos segundos)', async () => {
  const db = await nuevaBD();
  for (const f of ['superioridad_inferioridad', 'penalti_doble_penalti', 'ultimos_segundos'])
    await assert.rejects(como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('${f}','Familia retirada')`)), /familia/);
  for (const f of ['saque_banda', 'esquina', 'falta', 'saque_centro', 'saque_porteria', 'portero_jugador', 'defensa_abp'])
    await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('${f}','Familia ${f}')`));
  // (Retirada la aserción «sin sección de porteros»: el usuario decidió mantener los porteros el 03-11-2026; sus pruebas están en porteros.test.js. Original en modelo_juego_roles.test.antes_unificacion.js.)
});

test('catálogo del Modelo de Juego: semilla con fuente y sin validar; los grupos crean las suyas; coordinación valida con acta', async () => {
  const db = await nuevaBD();
  await db.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  const total = await n(db, 'select 1 from mdj_opcion');
  assert.ok(total >= 80, `catálogo corto: ${total}`);
  assert.equal(await n(db, `select 1 from mdj_opcion where estado<>'pendiente_validacion' or origen<>'catalogo'`), 0);
  assert.equal(await n(db, `select 1 from mdj_opcion where length(fuente) < 5`), 0);                                     // todas con fuente
  for (const c of ['grupal2_of', 'grupal3_of', 'grupal2_df', 'grupal3_df', 'sistema', 'defensa', 'transicion', 'momento', 'individual', 'proceso'])
    assert.ok(await n(db, `select 1 from mdj_opcion where categoria='${c}'`) > 0, `sin opciones de ${c}`);
  // lectura: el personal sí; quien no tiene rol, no
  assert.equal((await como(db, U.s12, d => d.query('select id from mdj_opcion'))).rows.length, total);
  assert.equal((await como(db, U.coord, d => d.query('select id from mdj_opcion'))).rows.length, total);
  await usuario(db, '00000000-0000-0000-0000-0000000000f9', 'Sin rol Demo');
  assert.equal((await como(db, '00000000-0000-0000-0000-0000000000f9', d => d.query('select id from mdj_opcion'))).rows.length, 0);
  // el grupo crea la suya
  const ins = (cols, vals) => como(db, U.s12, d => d.query(`insert into mdj_opcion (${cols}) values (${vals})`));
  await ins('categoria,titulo,descripcion,fuente', `'grupal2_of','Medio propio del grupo','Descripción','Propuesta del grupo U-17'`);
  const propia = await uno(db, `select id, codigo, origen, estado from mdj_opcion where titulo='Medio propio del grupo'`);
  assert.equal(propia.origen, 'grupo'); assert.match(propia.codigo, /^GRP\./); assert.equal(propia.estado, 'pendiente_validacion');
  await assert.rejects(ins('categoria,titulo,fuente', `'inventada','Opción mala','x fuente'`), /categoria/);
  await assert.rejects(ins('categoria,titulo,fuente,estado', `'sistema','Se autovalida','x fuente','validada'`), /permission denied/);
  await assert.rejects(ins('categoria,titulo,fuente,origen', `'sistema','Se hace pasar por catálogo','x fuente','catalogo'`), /permission denied/);
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into mdj_opcion (categoria,titulo,fuente) values ('sistema','Sin permiso','fuente')`)), /row-level security/);
  // validación
  await assert.rejects(como(db, U.s12, d => d.query(`select validar_mdj('${propia.id}','validada','Acta 1')`)), /grupo de trabajo del modelo de juego/);
  await assert.rejects(como(db, U.admin, d => d.query(`select validar_mdj('${propia.id}','validada','Acta 1')`)), /grupo de trabajo del modelo de juego/);
  await db.exec(`insert into grupo_trabajo (usuario_id, ambito) values ('${U.coord}','mdj')`);
  await assert.rejects(como(db, U.coord, d => d.query(`select validar_mdj('${propia.id}','validada','  ')`)), /acta/);
  await como(db, U.coord, d => d.query(`select validar_mdj('${propia.id}','validada','Acta 24-11')`));
  assert.equal((await uno(db, `select estado, acta_ref from mdj_opcion where id='${propia.id}'`)).acta_ref, 'Acta 24-11');
  await assert.rejects(db.query(`update mdj_opcion set titulo='Cambiado' where id='${propia.id}'`), /ya validada no se edita/);   // validada: inmutable
  const cat1 = (await uno(db, `select id from mdj_opcion where origen='catalogo' limit 1`)).id;
  await assert.rejects(db.query(`update mdj_opcion set titulo='Cambiado' where id='${cat1}'`), /no se editan/);             // el catálogo no se reescribe
  await como(db, U.coord, d => d.query(`select validar_mdj('${cat1}','validada','Acta 24-11')`));                          // pero sí se valida
});

test('Modelo de juego de cada selección: adoptar, estudiar o descartar por temporada; separado por selección', async () => {
  const db = await nuevaBD();
  await db.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  await usuario(db, AYU, 'Ayudante12 Demo', [['u17', 'ayudante']]);
  const op = (await db.query(`select id, codigo from mdj_opcion where codigo in ('SIS.31','G2.OF.PARED','DEF.ALT.MED')`)).rows;
  const id = (c) => op.find(o => o.codigo === c).id;
  const dec = (u, sel, c, d, nota = null) => como(db, u, x => x.query(`insert into mdj_seleccion (seleccion_id,temporada_id,opcion_id,decision,nota) values ('${sel}','2026-27','${id(c)}','${d}',$1)`, [nota]));
  await dec(U.s12, 'u17', 'G2.OF.PARED', 'adoptada', 'Con apoyo por detrás de la línea del balón');
  await dec(AYU, 'u17', 'DEF.ALT.MED', 'en_estudio');                                                              // el ayudante también edita el modelo
  await dec(U.s12, 'u17', 'SIS.31', 'descartada', 'De momento no');
  await assert.rejects(dec(U.s12, 'u17', 'SIS.31', 'adoptada'), /unique|duplicate/i);                              // una decisión por opción y temporada
  await assert.rejects(dec(U.s12, 'u17', 'SIS.31', 'quizá'), /decision/);
  await assert.rejects(dec(U.s12, 'u18', 'SIS.31', 'adoptada'), /row-level security/);                              // no decide por otra selección
  await assert.rejects(dec(U.ana12, 'u17', 'SIS.31', 'adoptada'), /row-level security/);
  await assert.rejects(dec(U.s12, 'u17', 'G2.OF.PARED', 'adoptada', 'el jugador enfermo no puede'), /datos de salud|unique/);
  await assert.rejects(como(db, U.s12, x => x.query(`insert into mdj_seleccion (seleccion_id,temporada_id,opcion_id,decision,decidido_por) values ('u17','2026-27','${id('G2.OF.PARED')}','adoptada','${U.s14}')`)), /row-level security/);   // no firma otro
  await dec(U.s14, 'u18', 'SIS.31', 'adoptada');
  assert.equal((await como(db, U.s12, x => x.query('select id from mdj_seleccion'))).rows.length, 3);                // U-17 ve las suyas
  assert.equal((await como(db, U.s14, x => x.query('select id from mdj_seleccion'))).rows.length, 1);
  assert.equal((await como(db, U.coord, x => x.query('select id from mdj_seleccion'))).rows.length, 4);              // coordinación ve todas
  await como(db, U.s12, x => x.query(`update mdj_seleccion set decision='adoptada' where opcion_id='${id('SIS.31')}' and seleccion_id='u17'`));   // se puede cambiar de idea
  await como(db, U.s12, x => x.query(`delete from mdj_seleccion where opcion_id='${id('DEF.ALT.MED')}' and seleccion_id='u17'`));
  assert.equal((await como(db, U.s12, x => x.query('select id from mdj_seleccion'))).rows.length, 2);
});

test('plan de partido: plantilla de secciones, ABP solo aprobadas, opciones del MDJ existentes, cerrado = inmutable', async () => {
  const db = await nuevaBD();
  await db.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  await usuario(db, AYU, 'Ayudante12 Demo', [['u17', 'ayudante']]);
  await db.exec(`insert into rival (id,nombre) values ('50000000-0000-0000-0000-0000000000a1','Club Rival Demo');
    insert into partido (id,seleccion_id,temporada_id,rival_id,fecha) values ('${PARTIDO}','u17','2026-27','50000000-0000-0000-0000-0000000000a1','2026-12-05');
    insert into partido (id,seleccion_id,temporada_id,fecha) values ('60000000-0000-0000-0000-0000000000a2','u18','2026-27','2026-12-06');
    insert into abp_jugada (id,familia,nombre,estado,decidida_por,decidida_en,acta_ref) values ('70000000-0000-0000-0000-0000000000a1','esquina','Aprobada demo','aprobada','${U.coord}',now(),'Acta 1');
    insert into abp_jugada (id,familia,nombre) values ('70000000-0000-0000-0000-0000000000a2','falta','Solo propuesta')`);
  const OP = (await uno(db, `select id from mdj_opcion where codigo='SIS.31'`)).id;
  const crear = (u, cols, vals, p = []) => como(db, u, d => d.query(`insert into plan_partido (${cols}) values (${vals}) returning id`, p));
  const SEC = JSON.stringify({ contexto: 'Partido de liga en casa', objetivos: 'Consolidar la salida de presión', quintetos: 'Portero + cierre + 2 alas + pívot; rotación cada 5 minutos', ajustes: 'Si el rival presiona alto, salida con apoyo del portero' });
  await assert.rejects(crear(U.ana12, 'partido_id,seleccion_id', `'${PARTIDO}','u17'`), /row-level security/);       // analista sin permiso
  await assert.rejects(crear(U.s12, 'partido_id,seleccion_id', `'60000000-0000-0000-0000-0000000000a2','u17'`), /no pertenece/);   // partido de otra selección
  const r = await crear(U.s12, 'partido_id,seleccion_id,secciones,opciones_mdj,abp_ids', `'${PARTIDO}','u17',$1::jsonb,'{${OP}}','{70000000-0000-0000-0000-0000000000a1}'`, [SEC]);
  const id = r.rows[0].id;
  await assert.rejects(crear(U.s12, 'partido_id,seleccion_id', `'${PARTIDO}','u17'`));                               // un plan por partido
  const upd = (u, sql, p = []) => como(db, u, d => d.query(sql, p));
  await assert.rejects(upd(U.s12, `update plan_partido set secciones='{"inventada":"x"}' where id='${id}'`), /sección no válida/);
  await assert.rejects(upd(U.s12, `update plan_partido set secciones=$1::jsonb where id='${id}'`, [JSON.stringify({ ataque: 'x'.repeat(1501) })]), /1500/);
  await assert.rejects(upd(U.s12, `update plan_partido set secciones='{"ataque":["lista"]}' where id='${id}'`), /texto/);
  await assert.rejects(upd(U.s12, `update plan_partido set abp_ids='{70000000-0000-0000-0000-0000000000a2}' where id='${id}'`), /aprobadas/);          // propuesta sin aprobar
  await assert.rejects(upd(U.s12, `update plan_partido set abp_ids='{99999999-9999-9999-9999-999999999999}' where id='${id}'`), /aprobadas/);
  await assert.rejects(upd(U.s12, `update plan_partido set opciones_mdj='{99999999-9999-9999-9999-999999999999}' where id='${id}'`), /inexistente/);
  await assert.rejects(upd(U.s12, `update plan_partido set estado='cerrado' where id='${id}'`), /permission denied/);
  await upd(U.s12, `update plan_partido set secciones=$1::jsonb where id='${id}'`, [JSON.stringify({ defensa: 'Defensa mixta con salto en banda' })]);
  // visibilidad: su selección y coordinación; no otra selección
  assert.equal((await como(db, AYU, d => d.query('select id from plan_partido'))).rows.length, 1);
  assert.equal((await como(db, U.coord, d => d.query('select id from plan_partido'))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query('select id from plan_partido'))).rows.length, 0);
  // edita el autor (el ayudante lo lee pero no lo pisa)
  assert.equal((await upd(AYU, `update plan_partido set secciones='{"mensajes":"x"}' where id='${id}'`)).affectedRows ?? 0, 0);
  await assert.rejects(upd(U.s14, `select cerrar_plan_partido('${id}')`), /solo el autor/);
  await upd(U.s12, `select cerrar_plan_partido('${id}')`);
  assert.equal((await upd(U.s12, `update plan_partido set secciones='{"post":"x"}' where id='${id}'`)).affectedRows ?? 0, 0);
  await assert.rejects(db.query(`update plan_partido set secciones='{"post":"x"}' where id='${id}'`), /cerrado no se modifica/);
  assert.equal((await upd(U.s12, `delete from plan_partido where id='${id}'`)).affectedRows ?? 0, 0);
  await assert.rejects(db.query(`delete from plan_partido where id='${id}'`), /cerrado no se borra/);
  // las plantillas de sección son consultables
  assert.equal((await como(db, U.s12, d => d.query('select plan_claves() as c'))).rows[0].c.length, 18);
});

test('copia y restauración incluyen el catálogo, las decisiones y los planes de partido', async () => {
  const origen = await nuevaBD();
  await origen.exec(readFileSync(join(SQL_DIR, '12_semilla_catalogo_mdj.sql'), 'utf8'));
  await origen.exec(`insert into partido (id,seleccion_id,temporada_id,fecha) values ('${PARTIDO}','u17','2026-27','2026-12-05');
    insert into mdj_seleccion (seleccion_id,temporada_id,opcion_id,decision,nota,decidido_por) select 'u17','2026-27',id,'adoptada','nota','${U.s12}' from mdj_opcion where codigo='G2.OF.PARED';
    insert into plan_partido (partido_id,seleccion_id,secciones,estado,autor_id,cerrado_en) values ('${PARTIDO}','u17','{"contexto":"Plan de prueba"}','cerrado','${U.s12}',now())`);
  const r = await probarRestauracion(origen, { clave: 'clave-de-prueba-muy-larga-0123456789' });
  assert.equal(r.correcta, true, r.motivo + ' ' + r.diferencias.join(','));
});
