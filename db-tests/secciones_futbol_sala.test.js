// Secciones de fútbol sala (sql/09): partidos y estadísticas, rivales y scouting, informes, ABP, porteros e importación de calendarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { probarRestauracion } from './prueba_restauracion.js';

const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const uno = async (db, sql) => (await db.query(sql)).rows[0];
const R1 = '50000000-0000-0000-0000-000000000001';

async function conPartido(db) {
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Club Rival Demo');
    insert into partido (id,seleccion_id,temporada_id,rival_id,competicion,fecha,estado,goles_favor,goles_contra) values
      ('60000000-0000-0000-0000-000000000001','u17','2026-27','${R1}','Liga demo','2026-11-07','jugado',4,2),
      ('60000000-0000-0000-0000-000000000002','u17','2026-27','${R1}','Liga demo','2026-11-14','jugado',1,1),
      ('60000000-0000-0000-0000-000000000003','u18','2026-27','${R1}','Liga demo','2026-11-08','jugado',0,3);
    insert into partido_jugador (partido_id,jugador_id,titular,minutos,goles,asistencias) values
      ('60000000-0000-0000-0000-000000000001','${P.j12}',true,25,2,1),
      ('60000000-0000-0000-0000-000000000002','${P.j12}',false,10,0,0),
      ('60000000-0000-0000-0000-000000000003','${P.j14}',true,30,1,0)`);
}

test('ABP: el catálogo está preparado y VACÍO; cualquiera con permiso propone y el grupo decide con acta', async () => {
  const db = await nuevaBD();
  assert.equal(await n(db, 'select 1 from abp_jugada'), 0);                       // no se precarga ninguna jugada
  const prop = (u, extra = '') => como(db, u, d => d.query(`insert into abp_jugada (familia,nombre,descripcion,objetivo,lectura_defensa,selecciones,nivel,funciones ${extra}) values ('esquina','Esquina de prueba','Estructura de ejemplo','finalizar','{individual,zonal}','{u18,u19}','N3','[{"funcion":"sacador","descripcion":"rota"},{"funcion":"receptor","descripcion":"rota"}]')`));
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into abp_jugada (familia,nombre) values ('esquina','Sin permiso')`)), /row-level security/);   // sin 'abp:editar'
  await prop(U.s12);
  const id = (await uno(db, `select id from abp_jugada`)).id;
  assert.equal((await uno(db, `select estado from abp_jugada`)).estado, 'propuesta');
  assert.equal((await como(db, U.s14, d => d.query('select id from abp_jugada'))).rows.length, 1);       // todo el personal ve el catálogo
  assert.equal((await como(db, U.coord, d => d.query('select id from abp_jugada'))).rows.length, 1);
  // nadie se aprueba a sí mismo ni fija el estado
  await assert.rejects(como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre,estado) values ('esquina','Truco','aprobada')`)), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`update abp_jugada set estado='aprobada' where id='${id}'`)), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`select decidir_abp('${id}','aprobada','Acta 1')`)), /grupo de trabajo de ABP/);
  await assert.rejects(como(db, U.coord, d => d.query(`select decidir_abp('${id}','aprobada','Acta 1')`)), /grupo de trabajo de ABP/);   // la coordinación, por serlo, no decide
  await assert.rejects(como(db, U.admin, d => d.query(`select decidir_abp('${id}','aprobada','Acta 1')`)), /grupo de trabajo de ABP/);    // ni administración: solo gestiona quién está en el grupo
  await como(db, U.admin, d => d.query(`select admin_grupo_alta('${U.coord}','abp')`));                  // coordinación entra en el grupo de ABP
  await assert.rejects(como(db, U.coord, d => d.query(`select decidir_abp('${id}','aprobada','  ')`)), /acta/);
  await assert.rejects(como(db, U.coord, d => d.query(`select decidir_abp('${id}','inventada','Acta 1')`)), /estado no válido/);
  // el autor edita su propuesta; otro no
  await como(db, U.s12, d => d.query(`update abp_jugada set descripcion='Ajustada' where id='${id}'`));
  assert.equal((await como(db, U.s14, d => d.query(`update abp_jugada set descripcion='Ajeno' where id='${id}'`))).affectedRows ?? 0, 0);
  // decisión del grupo
  await como(db, U.coord, d => d.query(`select decidir_abp('${id}','aprobada','Acta reunión metodológica 24-11')`));
  const j = await uno(db, `select estado, decidida_por, acta_ref from abp_jugada`);
  assert.equal(j.estado, 'aprobada'); assert.equal(j.decidida_por, U.coord); assert.equal(j.acta_ref, 'Acta reunión metodológica 24-11');
  assert.equal(await n(db, `select 1 from auditoria where accion='DECIDIR'`), 1);
  // una jugada aprobada no se edita (ni por quien la propuso): se propone una versión nueva
  assert.equal((await como(db, U.s12, d => d.query(`update abp_jugada set descripcion='Cambio' where id='${id}'`))).affectedRows ?? 0, 0);
  await assert.rejects(db.query(`update abp_jugada set descripcion='Cambio' where id='${id}'`), /no se edita/);
  await prop(U.s12, ``);                                                                                  // nueva propuesta
  const v2 = (await db.query(`select id from abp_jugada where estado='propuesta'`)).rows[0].id;
  await como(db, U.coord, d => d.query(`select decidir_abp('${id}','retirada','Acta 2')`));
  assert.equal((await uno(db, `select estado from abp_jugada where id='${id}'`)).estado, 'retirada');
  await assert.rejects(como(db, U.coord, d => d.query(`select decidir_abp('${id}','aprobada','Acta 3')`)), /solo se aprueba una propuesta/);
  assert.ok(v2);
});

test('ABP: validaciones de forma (familia, defensa, selecciones, nivel, funciones) y sin salud', async () => {
  const db = await nuevaBD();
  const ins = (cols, vals) => como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre,${cols}) values ('falta','Falta de prueba',${vals})`));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('familia_inventada','Nombre válido')`)), /familia/);
  await assert.rejects(ins('lectura_defensa', `'{presion_total}'`));
  await assert.rejects(ins('selecciones', `'{sub99}'`));
  await assert.rejects(ins('nivel', `'N9'`));
  await assert.rejects(ins('funciones', `'{"no":"es lista"}'::jsonb`));
  await assert.rejects(ins('funciones', `(select jsonb_agg(jsonb_build_object('funcion','f'||g)) from generate_series(1,9) g)`));
  await assert.rejects(ins('variantes', `repeat('a',601)`));
  await ins('descripcion', `'Estructura con 3c3 y sacador'`);
  for (const f of ['saque_banda', 'esquina', 'falta', 'saque_centro', 'saque_porteria', 'portero_jugador', 'defensa_abp'])
    await como(db, U.s12, d => d.query(`insert into abp_jugada (familia,nombre) values ('${f}','Familia ${f}')`));
});

test('partidos: resultados por selección, estadísticas de menores solo por función con registro, y reglas de coherencia', async () => {
  const db = await nuevaBD();
  await conPartido(db);
  // visibilidad: cada selección ve sus partidos; analista (sin 'partidos:editar') puede ver pero no editar
  assert.equal((await como(db, U.s12, d => d.query('select id from partido'))).rows.length, 3 - 1);   // s12 ve los 2 de U-17
  assert.equal((await como(db, U.s14, d => d.query('select id from partido'))).rows.length, 1);
  assert.equal((await como(db, U.coord, d => d.query('select id from partido'))).rows.length, 3);
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha) values ('u17','2026-27','2026-12-01')`)), /row-level security/);
  await como(db, U.s12, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha) values ('u17','2026-27','2026-12-01')`));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha,goles_favor) values ('u17','2026-27','2026-12-02',3)`)), /partido_check|check/i);   // goles sin estar jugado
  await assert.rejects(como(db, U.s12, d => d.query(`insert into partido (seleccion_id,temporada_id,fecha) values ('u18','2026-27','2026-12-04')`)), /row-level security/);   // otra selección
  // estadísticas del menor: ni lectura directa ni de jugadores ajenos
  await assert.rejects(como(db, U.s12, d => d.query('select goles from partido_jugador')), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query('select * from partido_jugador')), /permission denied/);
  const e = (await como(db, U.s12, d => d.query(`select * from leer_estadisticas_jugador('${P.j12}')`))).rows;
  assert.equal(e.length, 2); assert.equal(e[0].rival, 'Club Rival Demo');
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s12}' and jugador_id='${P.j12}' and ambito='estadisticas'`), 1);
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_estadisticas_jugador('${P.j14}')`))).rows.length, 0);   // jugador de otra selección
  assert.equal((await como(db, U.s14, d => d.query(`select * from leer_estadisticas_jugador('${P.j12}')`))).rows.length, 0);
  // alta de estadísticas: solo con permiso y de jugadores que se ven
  await como(db, U.s12, d => d.query(`insert into partido_jugador (partido_id,jugador_id,minutos) values ('60000000-0000-0000-0000-000000000002','${P.jmov}',5)`));
  await assert.rejects(como(db, U.s12, d => d.query(`insert into partido_jugador (partido_id,jugador_id,minutos) values ('60000000-0000-0000-0000-000000000001','${P.j14}',5)`)), /row-level security/);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into partido_jugador (partido_id,jugador_id,minutos) values ('60000000-0000-0000-0000-000000000002','${P.j12}',999)`)));   // minutos
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into partido_jugador (partido_id,jugador_id,minutos) values ('60000000-0000-0000-0000-000000000001','${P.jmov}',5)`)), /row-level security/);
  // resultados del equipo: sin datos personales
  const eq = (await como(db, U.s12, d => d.query(`select * from estadisticas_equipo('u17')`))).rows[0];
  assert.deepEqual([eq.jugados, eq.ganados, eq.empatados, eq.perdidos, eq.goles_favor, eq.goles_contra].map(Number), [2, 1, 1, 0, 5, 3]);
  assert.equal((await como(db, U.s14, d => d.query(`select * from estadisticas_equipo('u17')`))).rows.length, 0);          // no ve el equipo ajeno
});

test('comparativa entre jugadores disponible en todas las categorías, solo con ids, solo de la propia selección y con registro', async () => {
  const db = await nuevaBD();
  await conPartido(db);
  await como(db, U.s12, d => d.query(`select * from estadisticas_seleccion('u17')`));   // ya no se bloquea ninguna categoría
  assert.equal((await como(db, U.s14, d => d.query(`select * from estadisticas_seleccion('u17')`))).rows.length, 0);   // pero cada selección solo ve la suya
  const c = (await como(db, U.s14, d => d.query(`select * from estadisticas_seleccion('u18')`))).rows;
  assert.equal(c.length, 1); assert.equal(c[0].jugador_id, P.j14); assert.equal(Number(c[0].goles), 1);
  assert.deepEqual(Object.keys(c[0]).filter(k => /nombre|apellido/.test(k)), []);                       // sin identidad
  assert.equal((await como(db, U.s12, d => d.query(`select * from estadisticas_seleccion('u18')`))).rows.length, 0);   // otra selección: nada
  assert.ok(await n(db, `select 1 from acceso where usuario_id='${U.s14}' and ambito='listado'`) >= 1);
});

test('rivales y scouting: solo información colectiva; se rechazan dorsales, salud y valores fuera de catálogo', async () => {
  const db = await nuevaBD();
  const ins = (campo, valor, extra = '') => como(db, U.s12, d => d.query(`insert into scouting_rival (rival_id,seleccion_id,${campo}) values ('${R1}','u17',$1)`, [valor]));
  await db.exec(`insert into rival (id,nombre) values ('${R1}','Club Rival Demo')`);
  await como(db, U.s12, d => d.query(`insert into rival (nombre) values ('Otro Club Demo')`));
  await assert.rejects(como(db, U.ana12, d => d.query(`insert into rival (nombre) values ('Club Sin Permiso')`)), /row-level security/);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into rival (nombre) values ('Club Rival Demo')`)));      // único
  for (const mala of ['El número 7 recibe siempre en la banda', 'vigilar al dorsal 10', 'el #9 define bien', 'Número 4 lento'])
    await assert.rejects(ins('fortalezas', mala), /dorsales ni números/, mala);
  await ins('fortalezas', 'Defiende en 3-1 con el pívot adelantado y presiona tras pérdida');          // "3-1" no es un dorsal
  await ins('abp_observadas', 'Saque de esquina corto con bloqueo en el segundo palo');
  await assert.rejects(ins('sistema', '5-0'));
  await assert.rejects(ins('defensa', 'hombre a hombre'));
  await ins('sistema', '4-0');
  assert.equal((await como(db, U.s12, d => d.query('select id from scouting_rival'))).rows.length, 3);
  assert.equal((await como(db, U.s14, d => d.query('select id from scouting_rival'))).rows.length, 0);      // el scouting es de cada selección
  assert.equal((await como(db, U.coord, d => d.query('select id from scouting_rival'))).rows.length, 3);
  assert.equal(await n(db, `select 1 from information_schema.columns where table_name='scouting_rival' and column_name ~ 'nombre|dorsal|apellido'`), 0);   // sin columnas de identidad
});

test('informes: individuales con lectura registrada y título automático; cerrados inmutables; colectivos visibles a la selección', async () => {
  const db = await nuevaBD();
  const crear = (u, cols, vals, params = []) => como(db, u, d => d.query(`insert into informe (${cols}) values (${vals}) returning id`, params));
  const SEC = JSON.stringify([{ titulo: 'Evolución', texto: 'Mejora la orientación al recibir en juegos reducidos.' }]);
  await assert.rejects(crear(U.ana12, 'tipo,seleccion_id,temporada_id,jugador_id', `'individual','u17','2026-27','${P.j12}'`), /row-level security/);   // sin 'informes:editar'
  await assert.rejects(crear(U.s12, 'tipo,seleccion_id,temporada_id,jugador_id', `'individual','u17','2026-27','${P.j14}'`), /row-level security/);   // jugador ajeno
  await assert.rejects(crear(U.s12, 'tipo,seleccion_id,temporada_id', `'individual','u17','2026-27'`));                                         // individual sin jugador
  const r = await crear(U.s12, 'tipo,seleccion_id,temporada_id,jugador_id,titulo,secciones', `'individual','u17','2026-27','${P.j12}','Informe de Jugador Demo 12',$1::jsonb`, [SEC]);
  const id = r.rows[0].id;
  assert.equal((await uno(db, `select titulo from informe where id='${id}'`)).titulo, 'Informe individual 2026-27');     // el título no lleva nombres
  // forma y contenido
  for (const mala of [[{ texto: 'sin título' }], [{ titulo: 'x'.repeat(81), texto: 'a' }], [{ titulo: 'A', texto: 'b'.repeat(1501) }], { no: 'lista' }])
    await assert.rejects(como(db, U.s12, d => d.query(`update informe set secciones=$1::jsonb where id='${id}'`, [JSON.stringify(mala)])), undefined, JSON.stringify(mala).slice(0, 40));
  // metadatos por consulta directa; contenido y jugador solo por función
  await assert.rejects(como(db, U.s12, d => d.query('select secciones from informe')), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query('select jugador_id from informe')), /permission denied/);
  assert.equal((await como(db, U.s12, d => d.query('select id, tipo, estado from informe'))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query('select id from informe'))).rows.length, 0);                          // otra selección
  assert.equal((await como(db, U.coord, d => d.query('select id from informe'))).rows.length, 0);                         // individual: ni la coordinación sin 'informes:editar'
  const l = (await como(db, U.s12, d => d.query(`select * from leer_informe('${id}')`))).rows;
  assert.equal(l.length, 1); assert.equal(l[0].jugador_id, P.j12);
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s12}' and jugador_id='${P.j12}' and ambito='informes'`), 1);
  assert.equal((await como(db, U.s14, d => d.query(`select * from leer_informe('${id}')`))).rows.length, 0);
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_informes_jugador('${P.j12}')`))).rows.length, 1);
  // cerrar: solo el autor; después inmutable e imborrable
  await assert.rejects(como(db, U.s14, d => d.query(`select cerrar_informe('${id}')`)), /solo el autor/);
  await como(db, U.s12, d => d.query(`select cerrar_informe('${id}')`));
  assert.equal((await como(db, U.s12, d => d.query(`update informe set titulo='Otro' where id='${id}'`))).affectedRows ?? 0, 0);
  await assert.rejects(db.query(`update informe set secciones='[]' where id='${id}'`), /cerrado no se modifica/);
  assert.equal((await como(db, U.s12, d => d.query(`delete from informe where id='${id}'`))).affectedRows ?? 0, 0);
  await assert.rejects(db.query(`delete from informe where id='${id}'`), /cerrado no se borra/);
  await assert.rejects(como(db, U.s12, d => d.query(`update informe set estado='borrador' where id='${id}'`)), /permission denied/);
  // colectivo: lo ve el personal de la selección (y coordinación); una selección ajena no
  await crear(U.s12, 'tipo,seleccion_id,temporada_id,titulo,secciones', `'colectivo','u17','2026-27','Balance del trimestre',$1::jsonb`, [SEC]);
  assert.equal((await como(db, U.ana12, d => d.query(`select id from informe where tipo='colectivo'`))).rows.length, 1);
  assert.equal((await como(db, U.coord, d => d.query(`select id from informe where tipo='colectivo'`))).rows.length, 1);
  assert.equal((await como(db, U.s14, d => d.query(`select id from informe where tipo='colectivo'`))).rows.length, 0);
});

test('importar calendario: todo o nada, sin confirmar, sin duplicados, con permiso y con registro', async () => {
  const db = await nuevaBD();
  const ev = (o = {}) => ({ titulo: 'Entrenamiento demo', inicio: '2026-12-01T17:00:00+01:00', tipo: 'entrenamiento', lugar: 'Pabellón demo', ...o });   // sin fin por defecto
  const imp = (u, sel, lista, fuente = 'Calendario demo FGF') => como(db, u, d => d.query(`select * from importar_eventos('${sel}', $1, $2::jsonb)`, [fuente, JSON.stringify(lista)]));
  const r = (await imp(U.s12, 'u17', [ev(), ev({ titulo: 'Partido jornada 1', tipo: 'partido', inicio: '2026-12-05T10:00:00+01:00', fin: null }), ev({ titulo: 'Reunión técnica', tipo: 'reunion', inicio: '2026-12-09T20:00:00+01:00' })])).rows[0];
  assert.deepEqual([r.creados, r.duplicados], [3, 0]);
  assert.equal(await n(db, `select 1 from evento where seleccion_id='u17' and confirmado=false`), 3);               // entran SIN confirmar
  const r2 = (await imp(U.s12, 'u17', [ev(), ev({ titulo: 'Nuevo evento demo', inicio: '2026-12-12T10:00:00+01:00' })])).rows[0];
  assert.deepEqual([r2.creados, r2.duplicados], [1, 1]);
  // todo o nada: un evento malo invalida toda la importación
  const antes = await n(db, 'select 1 from evento');
  for (const [malo, esperado] of [[ev({ titulo: 'ab' }), /título/], [ev({ tipo: 'torneo' }), /tipo no válido/], [ev({ inicio: 'mañana' }), /fecha/], [ev({ inicio: null }), /fecha|falta/],
                                    [ev({ fin: '2026-11-01T10:00:00+01:00' }), /anterior al inicio/], [ev({ lugar: 'x'.repeat(121) }), /lugar/]])
    await assert.rejects(imp(U.s12, 'u17', [ev({ titulo: 'Válido que no debe entrar', inicio: '2027-01-01T10:00:00+01:00' }), malo]), esperado);
  assert.equal(await n(db, 'select 1 from evento'), antes);
  await assert.rejects(imp(U.s12, 'u17', Array.from({ length: 501 }, (_, i) => ev({ titulo: 'Evento ' + i }))), /máximo 500/);
  await assert.rejects(imp(U.s12, 'u17', [ev()], 'x'), /fuente/);
  await assert.rejects(como(db, U.s12, d => d.query(`select * from importar_eventos('u17','Calendario demo','{"no":"lista"}'::jsonb)`)), /lista de eventos/);
  // permisos
  await assert.rejects(imp(U.s14, 'u17', [ev()]), /sin permiso/);
  await assert.rejects(imp(U.ana12, 'u17', [ev()]), /sin permiso/);
  await imp(U.admin, 'u18', [ev({ titulo: 'Evento de U-18 demo' })]);
  assert.equal(await n(db, `select 1 from importacion_calendario`), 3);                                           // 2 de s12 válidas + 1 de admin
  assert.equal((await como(db, U.s12, d => d.query('select * from importacion_calendario'))).rows.length, 2);
  const de14 = (await como(db, U.s14, d => d.query('select seleccion_id from importacion_calendario'))).rows;   // la de U-18 hecha por administración sí; las de U-17 no
  assert.deepEqual(de14.map(r => r.seleccion_id), ['u18']);
});

test('modo real: sin aceptar el compromiso no se ve nada de las secciones nuevas', async () => {
  const db = await nuevaBD();
  await conPartido(db);
  await db.exec(`insert into abp_jugada (familia,nombre) values ('esquina','Propuesta demo');
    insert into scouting_rival (rival_id,seleccion_id) values ('${R1}','u17');
    insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('compromiso_personal',1,'c','texto','h','x',current_date,current_date);
    update configuracion set valor='real' where clave='entorno'`);
  for (const t of ['rival', 'partido', 'scouting_rival', 'abp_jugada']) assert.equal((await como(db, U.s12, d => d.query(`select id from ${t}`))).rows.length, 0, t);
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_estadisticas_jugador('${P.j12}')`))).rows.length, 0);
  assert.equal((await como(db, U.s12, d => d.query(`select * from estadisticas_equipo('u17')`))).rows.length, 0);
  await assert.rejects(como(db, U.s12, d => d.query(`select * from importar_eventos('u17','Calendario demo','[]'::jsonb)`)), /sin permiso/);
});

test('copia y restauración incluyen las secciones nuevas (informe cerrado, jugada aprobada, estadísticas, importaciones)', async () => {
  const origen = await nuevaBD();
  await conPartido(origen);
  await origen.exec(`insert into scouting_rival (rival_id,seleccion_id,sistema,defensa,fortalezas) values ('${R1}','u17','3-1','mixta','Presiona alto');
    insert into abp_jugada (familia,nombre,estado,decidida_por,decidida_en,acta_ref) values ('esquina','Jugada aprobada demo','aprobada','${U.coord}',now(),'Acta 1');
    insert into informe (tipo,seleccion_id,temporada_id,jugador_id,secciones,estado,autor_id,cerrado_en) values ('individual','u17','2026-27','${P.j12}','[{"titulo":"A","texto":"b"}]','cerrado','${U.s12}',now());
    insert into importacion_calendario (seleccion_id,fuente,recibidos,creados,duplicados) values ('u17','Calendario demo',3,3,0)`);
  const r = await probarRestauracion(origen, { clave: 'clave-de-prueba-muy-larga-0123456789' });
  assert.equal(r.correcta, true, r.motivo + ' ' + r.diferencias.join(','));
});
