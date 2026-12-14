// Configuración de la organización, preferencias y sugerencias por reglas (sql/39)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const guarda = (db, u, o = {}) => q(db, u, `select guardar_config_organizacion($1,$2,$3,$4,$5,$6::jsonb)`,
  [o.nombre ?? 'Mi organización', o.lema ?? null, o.c1 ?? '#8B1A1A', o.c2 ?? '#7FD0E8', o.mod ?? [], JSON.stringify(o.tit ?? {})]);

test('configuración: valores por defecto, solo administración guarda, y valida contraste, secciones protegidas y títulos', async () => {
  const db = await nuevaBD();
  const c0 = (await q(db, U.s12, `select * from config_organizacion()`)).rows[0];
  assert.deepEqual([c0.nombre, c0.personalizada, c0.modulos_ocultos], ['RedSala', false, []]);
  await assert.rejects(guarda(db, U.s12), /solo administración/);
  await assert.rejects(guarda(db, U.coord), /solo administración/);
  await assert.rejects(guarda(db, U.admin, { c1: '#FFE066' }), /poco contraste/);                 // amarillo claro sobre blanco
  await assert.rejects(guarda(db, U.admin, { c1: 'rojo' }), /check|hex|invalid|poco contraste/i);
  await assert.rejects(guarda(db, U.admin, { mod: ['perfil'] }), /no se puede ocultar/);
  await assert.rejects(guarda(db, U.admin, { mod: ['Mal Id'] }), /no válido/);
  await assert.rejects(guarda(db, U.admin, { tit: { conv: 'x' } }), /título no válido/);
  await assert.rejects(guarda(db, U.admin, { nombre: 'A' }), /check|nombre/i);
  await guarda(db, U.admin, { nombre: 'Organización de prueba', lema: 'Lema propio', mod: ['clips', 'quint'], tit: { conv: 'Listas de convocados' }, c1: '#1f4e79' });
  const c = (await q(db, U.ana12, `select * from config_organizacion()`)).rows[0];                // cualquier usuario activo la lee
  assert.deepEqual([c.nombre, c.lema, c.color_principal, c.personalizada], ['Organización de prueba', 'Lema propio', '#1F4E79', true]);
  assert.deepEqual(c.modulos_ocultos, ['clips', 'quint']); assert.equal(c.titulos.conv, 'Listas de convocados');
  await assert.rejects(q(db, U.admin, `select * from organizacion_config`), /permission denied/);   // solo por función
  assert.equal((await db.query(`select count(*)::int n from organizacion_config`)).rows[0].n, 1);    // una sola organización
  await guarda(db, U.admin, { nombre: 'Otra vez' });
  assert.equal((await db.query(`select count(*)::int n from organizacion_config`)).rows[0].n, 1);
  assert.ok((await db.query(`select count(*)::int n from auditoria where tabla='organizacion_config'`)).rows[0].n >= 2);
});

test('preferencias: solo las ve y cambia su dueño; favoritos acotados y validados', async () => {
  const db = await nuevaBD();
  await q(db, U.s12, `insert into preferencia_usuario (inicio, favoritos) values ('conv', array['conv','hoy'])`);
  await assert.rejects(q(db, U.s12, `update preferencia_usuario set favoritos = array['a1','a2','a3','a4','a5','a6','a7','a8','a9']`), /check/i);
  await assert.rejects(q(db, U.s12, `update preferencia_usuario set favoritos = array['Mal Id']`), /favorito no válido/);
  await assert.rejects(q(db, U.s12, `insert into preferencia_usuario (usuario_id, inicio) values ($1,'hoy')`, [U.s14]), /permission denied/);
  assert.equal((await q(db, U.s14, `select count(*)::int n from preferencia_usuario`)).rows[0].n, 0);
  assert.equal((await q(db, U.admin, `select count(*)::int n from preferencia_usuario`)).rows[0].n, 0);     // ni administración
  await q(db, U.s12, `update preferencia_usuario set favoritos = array['hoy']`);
  assert.deepEqual((await q(db, U.s12, `select favoritos from preferencia_usuario`)).rows[0].favoritos, ['hoy']);
});

test('sugerencias: reglas sobre lo que el usuario ve (recuentos, sin nombres); descartar, posponer y desactivar tipos', async () => {
  const db = await nuevaBD();
  const sug = async (u, sel = 'u17', ocultas = false) => (await q(db, u, `select * from sugerencias_para($1,60,$2)`, [sel, ocultas])).rows;
  const por = (r, t) => r.find(x => x.tipo === t);
  await q(db, U.s12, `insert into convocatoria (seleccion_id,titulo,tipo,temporada_id) values ('u17','Borrador demo','definitiva','2026-27')`);
  let r = await sug(U.s12);
  assert.equal(por(r, 'conv_borrador').n, 1); assert.equal(por(r, 'conv_borrador').ruta, 'conv');
  assert.ok(por(r, 'sin_observar').n >= 1);                                                              // la plantilla de la demo no tiene observaciones recientes
  assert.equal(por(r, 'traspaso_pendiente').n, 1);
  assert.ok(!JSON.stringify(r).includes('Demo'), 'ninguna sugerencia lleva nombres de jugadores (la demo los llama «... Demo»)');
  assert.equal(por(await sug(U.s14, 'u17'), 'conv_borrador'), undefined);                                // otra selección no ve lo ajeno
  assert.equal(por(await sug(U.fis12, 'u17'), 'sin_observar'), undefined);                              // sin permiso de evaluar/convocar no se cuenta lo que no ve
  const antes = por(r, 'sin_observar').n;
  await q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto) values ($1,current_date,'Partido de liga')`, [P.j12]);
  const despues = por(await sug(U.s12), 'sin_observar'); assert.equal(despues ? despues.n : 0, antes - 1);    // con 0 la sugerencia desaparece
  await q(db, U.s12, `insert into sugerencia_estado (clave,estado) values ('conv_borrador:u17','descartada')`);
  await q(db, U.s12, `insert into sugerencia_estado (clave,estado,hasta) values ('traspaso_pendiente:u17','pospuesta', current_date + 7)`);
  await assert.rejects(q(db, U.s12, `insert into sugerencia_estado (clave,estado) values ('sin_observar:u17','pospuesta')`), /check/i);   // posponer exige fecha
  r = await sug(U.s12); assert.equal(por(r, 'conv_borrador'), undefined); assert.equal(por(r, 'traspaso_pendiente'), undefined);
  r = await sug(U.s12, 'u17', true);
  assert.equal(por(r, 'conv_borrador').oculta, 'descartada'); assert.equal(por(r, 'traspaso_pendiente').oculta, 'pospuesta');
  await q(db, U.s12, `update sugerencia_estado set hasta = current_date - 1 where clave='traspaso_pendiente:u17'`);          // la pospuesta vence y vuelve
  assert.ok(por(await sug(U.s12), 'traspaso_pendiente'));
  await q(db, U.s12, `insert into preferencia_usuario (sugerencias_desactivadas) values (array['traspaso_pendiente'])`);
  assert.equal(por(await sug(U.s12), 'traspaso_pendiente'), undefined);
  assert.equal(por(await sug(U.s12, 'u17', true), 'traspaso_pendiente').oculta, 'desactivada');
  await q(db, U.s12, `delete from sugerencia_estado where clave='conv_borrador:u17'`);                                     // restaurar
  assert.ok(por(await sug(U.s12), 'conv_borrador'));
  assert.equal((await q(db, U.admin, `select count(*)::int n from sugerencia_estado`)).rows[0].n, 0);                    // los estados son personales
  assert.equal(por(await sug(U.admin, 'u17'), 'traspaso_pendiente'), undefined);                                           // administración no es «convocar»
});

test('sugerencias de administración: fuentes sin comprobar y documentos sin vigencia', async () => {
  const db = await nuevaBD();
  await db.exec(`update fuente_federativa set verificada_en = current_date - 120 where id in ('mad','nav')`);
  const r = (await q(db, U.admin, `select * from sugerencias_para('u17')`)).rows;
  assert.equal(r.find(x => x.tipo === 'fuentes_antiguas').n, 2);
  assert.equal((await q(db, U.s12, `select * from sugerencias_para('u17')`)).rows.find(x => x.tipo === 'fuentes_antiguas'), undefined);
  const id = (await q(db, U.s12, `insert into documento (nombre,tamano,sha256) values ('a.txt',1,'${'7'.repeat(64)}') returning id`)).rows[0].id;
  assert.equal((await q(db, U.s12, `select * from sugerencias_para('u17')`)).rows.find(x => x.tipo === 'docs_pendientes').n, 1);
  await q(db, U.s12, `select revisar_documento($1,'aprobado')`, [id]);
  const r2 = (await q(db, U.s12, `select * from sugerencias_para('u17')`)).rows;
  assert.equal(r2.find(x => x.tipo === 'docs_pendientes'), undefined);
  assert.equal(r2.find(x => x.tipo === 'docs_sin_vigencia').n, 1);
});

test('parámetros de procesos: administración los cambia; las sugerencias los usan (observación y comprobación de fuentes); límites validados', async () => {
  const db = await nuevaBD();
  const p0 = (await q(db, U.s12, `select * from parametros_procesos()`)).rows[0];
  assert.deepEqual([p0.dias_sin_observar, p0.dias_fuentes, p0.personalizados], [60, 90, false]);
  await assert.rejects(q(db, U.s12, `select guardar_parametros_procesos(30,60)`), /solo administración/);
  await assert.rejects(q(db, U.admin, `select guardar_parametros_procesos(3,60)`), /check/i);
  await assert.rejects(q(db, U.admin, `select guardar_parametros_procesos(30,10)`), /check/i);
  const sug = async (u, dias = null) => (await q(db, u, `select * from sugerencias_para('u17',$1)`, [dias])).rows;
  // j12 observado hace 20 días: con 60 días NO cuenta como «sin observar»; con 7 días sí
  await q(db, U.s12, `insert into observacion_jugador (jugador_id,fecha,contexto) values ($1,current_date - 20,'Partido de liga')`, [P.j12]);
  assert.equal((await sug(U.s12)).find(x => x.tipo === 'sin_observar'), undefined);
  await q(db, U.admin, `select guardar_parametros_procesos(7,90)`);
  const r = (await sug(U.s12)).find(x => x.tipo === 'sin_observar');
  assert.equal(r.n, 1); assert.match(r.detalle, /7 días/);
  assert.equal((await sug(U.s12, 60)).find(x => x.tipo === 'sin_observar'), undefined);          // un valor explícito manda
  // fuentes: con 30 días, una comprobación de hace 40 días cuenta
  await db.exec(`update fuente_federativa set verificada_en = current_date - 40 where id = 'mad'`);
  assert.equal((await sug(U.admin)).find(x => x.tipo === 'fuentes_antiguas'), undefined);
  await q(db, U.admin, `select guardar_parametros_procesos(7,30)`);
  assert.equal((await sug(U.admin)).find(x => x.tipo === 'fuentes_antiguas').n, 1);
  assert.equal((await q(db, U.ana12, `select * from parametros_procesos()`)).rows[0].dias_fuentes, 30);   // todos los leen
  assert.equal((await db.query(`select count(*)::int n from organizacion_config`)).rows[0].n, 1);
});

test('panel personal: tarjetas elegidas de una lista cerrada, solo del propio usuario', async () => {
  const db = await nuevaBD();
  await q(db, U.s12, `insert into preferencia_usuario (widgets) values (array['sugerencias','favoritos'])`);
  await assert.rejects(q(db, U.s12, `update preferencia_usuario set widgets = array['sugerencias','otra']`), /check/i);
  await assert.rejects(q(db, U.s12, `update preferencia_usuario set widgets = array['sugerencias','favoritos','sugerencias']`), /check/i);
  assert.deepEqual((await q(db, U.s12, `select widgets from preferencia_usuario`)).rows[0].widgets, ['sugerencias', 'favoritos']);
  assert.equal((await q(db, U.s14, `select count(*)::int n from preferencia_usuario`)).rows[0].n, 0);
});

test('clasificación con IA: solo con IA activa, límite diario compartido, se registra sin texto', async () => {
  const db = await nuevaBD();
  await assert.rejects(q(db, U.s12, `select iniciar_clasificacion_ia()`), /no está activada/);
  await q(db, U.admin, `select guardar_config_ia(true,'ollama','modelo-local','http://localhost:11434',2)`);
  const id = (await q(db, U.s12, `select iniciar_clasificacion_ia() id`)).rows[0].id;
  assert.ok(id > 0);
  const op = (await db.query(`select tipo, documentos, fragmentos, usuario_id from ia_operacion where id=${id}`)).rows[0];
  assert.deepEqual([op.tipo, op.documentos, op.fragmentos, op.usuario_id], ['clasificacion', [], 0, U.s12]);
  await q(db, U.s12, `select iniciar_clasificacion_ia()`);
  await assert.rejects(q(db, U.s12, `select iniciar_clasificacion_ia()`), /límite diario/);
  await q(db, U.s12, `select cerrar_operacion_ia($1,true)`, [id]);
  assert.equal((await db.query(`select aceptada from ia_operacion where id=${id}`)).rows[0].aceptada, true);
});
