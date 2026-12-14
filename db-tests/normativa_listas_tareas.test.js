import test, { before } from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';
import { TABLAS, exportar, restaurar } from './backup.js';

let db;
const NORMA = '30000000-0000-0000-0000-000000000001';
const L12 = '40000000-0000-0000-0000-000000000012';
const L16 = '40000000-0000-0000-0000-000000000016';
const rechaza = async (p) => { await assert.rejects(p); };
const res = (r) => Object.fromEntries(r.rows.map(x => [x.regla, x]));

const PARAMS = {
  preinscritos: 20, lista_definitiva: [12, 14],
  cupo_club: { u15: 3, u17: 3, u18: 3, u19: { primera: 3, otros: 4 } },
  titulacion_minima: ['nivel_basico', 'nivel_1', 'nacional_b', 'grado_medio'],
};

before(async () => {
  db = await nuevaBD();
  await db.exec(`
    insert into normativa_temporada (id,temporada_id,ambito,documento,estado,parametros,verificado_en)
      values ('${NORMA}','2026-27','cesa_fs','Circular 46 RFEF (2025/26) — prueba','vigente','${JSON.stringify(PARAMS)}','2026-11-01');
    insert into seleccion (id,nombre,orden) values ('u19x','U-19 (prueba)',9) on conflict do nothing;
    insert into lista_campeonato (id,seleccion_id,temporada_id,normativa_id,tipo) values
      ('${L12}','u17','2026-27','${NORMA}','preinscripcion'),('${L16}','u19','2026-27','${NORMA}','preinscripcion');
    insert into miembro values ('${U.s12}','u19','seleccionador','{}') on conflict do nothing;
    -- 20 jugadores sintéticos para la lista U-17: 5 del 'Club A' (excede cupo 3), resto de clubes distintos
    insert into jugador (id,nombre,apellidos,nacimiento,porta)
      select ('50000000-0000-0000-0000-' || lpad(g::text,12,'0'))::uuid, 'J'||g, 'Demo', '2015-01-01', false from generate_series(1,20) g;
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado)
      select id,'u17','2026-27','convocable' from jugador where apellidos='Demo';
    insert into lista_jugador (lista_id,jugador_id,club)
      select '${L12}', id, case when nombre in ('J1','J2','J3','J4','J5') then 'Club A' else 'Club '||nombre end from jugador where apellidos='Demo';
  `);
});

test('la copia de seguridad cubre TODAS las tablas del esquema', async () => {
  const todas = (await db.query(`select table_name from information_schema.tables where table_schema='public' and table_type='BASE TABLE'`)).rows.map(r => r.table_name);
  const faltan = todas.filter(t => !TABLAS.includes(t));
  assert.deepEqual(faltan, [], `tablas fuera de la copia: ${faltan.join(', ')}`);
});

test('normativa: lectura para usuarios activos, escritura solo administración', async () => {
  assert.equal((await como(db, U.s12, d => d.query('select id from normativa_temporada'))).rows.length, 1);
  assert.equal((await como(db, U.baja12, d => d.query('select id from normativa_temporada'))).rows.length, 0);
  await rechaza(como(db, U.s12, d => d.query(`update normativa_temporada set estado='sustituida'`).then(r => { if (!r.affectedRows) throw new Error('0 filas'); })));
  await como(db, U.admin, d => d.query(`insert into normativa_temporada (temporada_id,ambito,documento,estado) values ('2026-27','cesa_fs','Bases 2026/27 (pendiente)','no_publicada')`));
});

test('validador: detecta cupo por club, titulación ausente y documentos pendientes', async () => {
  const r = res(await como(db, U.s12, d => d.query(`select * from validar_lista('${L12}')`)));
  assert.equal(r.tamano.estado, 'ok');
  assert.equal(r.cupo_club.estado, 'error');
  assert.match(r.cupo_club.detalle, /Club A \(5>3\)/);
  assert.equal(r.titulacion_tecnicos.estado, 'error');
  assert.equal(r.documento_original.estado, 'pendiente');
});

test('validador: una vez corregido todo, la lista queda en verde', async () => {
  await como(db, U.s12, d => d.query(`update perfil set titulacion='nacional_b' where id='${U.s12}'`));
  const j45 = (await db.query(`select id, nombre from jugador where nombre in ('J4','J5')`)).rows;   // la identidad ya no se lee directamente como usuario
  await como(db, U.s12, async d => {
    for (const r of j45) await d.query(`delete from lista_jugador where lista_id='${L12}' and jugador_id = '${r.id}'`);
    for (const r of j45) await d.query(`insert into lista_jugador (lista_id,jugador_id,club) values ('${L12}','${r.id}','Club X${r.nombre}') on conflict do nothing`);
    await d.query(`update lista_jugador set documento_original_verificado = true where lista_id='${L12}'`);
  });
  const r = res(await como(db, U.s12, d => d.query(`select * from validar_lista('${L12}')`)));
  assert.deepEqual(Object.values(r).map(x => x.estado), ['ok', 'ok', 'ok', 'ok']);
});

test('validador: tamaño incorrecto se marca', async () => {
  await como(db, U.s12, d => d.query(`delete from lista_jugador where lista_id='${L12}' and jugador_id = '50000000-0000-0000-0000-000000000020'`));
  const r = res(await como(db, U.s12, d => d.query(`select * from validar_lista('${L12}')`)));
  assert.equal(r.tamano.estado, 'error');
  assert.match(r.tamano.detalle, /19 de 20/);
});

test('validador: el primer portero de cada club no cuenta, el segundo sí; filiales cuentan con su matriz', async () => {
  // Club P: 3 jugadores de campo + 1 portero → ok; con 2 porteros → error
  await db.exec(`
    insert into jugador (id,nombre,apellidos,nacimiento,porta) values
      ('60000000-0000-0000-0000-000000000001','C1','P','2015-01-01',false),('60000000-0000-0000-0000-000000000002','C2','P','2015-01-01',false),
      ('60000000-0000-0000-0000-000000000003','C3','P','2015-01-01',false),('60000000-0000-0000-0000-000000000004','G1','P','2015-01-01',true),
      ('60000000-0000-0000-0000-000000000005','G2','P','2015-01-01',true);
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) select id,'u17','2026-27','convocable' from jugador where apellidos='P';
    insert into lista_campeonato (id,seleccion_id,temporada_id,normativa_id,tipo) values ('40000000-0000-0000-0000-0000000000aa','u17','2026-27','${NORMA}','definitiva');
    insert into lista_jugador (lista_id,jugador_id,club) select '40000000-0000-0000-0000-0000000000aa', id, 'Club P' from jugador where apellidos='P' and nombre in ('C1','C2','C3','G1');`);
  const v = async () => res(await como(db, U.s12, d => d.query(`select * from validar_lista('40000000-0000-0000-0000-0000000000aa')`))).cupo_club;
  assert.equal((await v()).estado, 'ok');
  await db.exec(`insert into lista_jugador (lista_id,jugador_id,club) values ('40000000-0000-0000-0000-0000000000aa','60000000-0000-0000-0000-000000000005','Club P')`);
  assert.equal((await v()).estado, 'error');
  await db.exec(`delete from lista_jugador where jugador_id='60000000-0000-0000-0000-000000000005' and lista_id='40000000-0000-0000-0000-0000000000aa';
                 update lista_jugador set club='Club P Filial', club_matriz='Club P' where jugador_id='60000000-0000-0000-0000-000000000001' and lista_id='40000000-0000-0000-0000-0000000000aa';
                 insert into lista_jugador (lista_id,jugador_id,club,club_matriz) values ('40000000-0000-0000-0000-0000000000aa','60000000-0000-0000-0000-000000000005','Club P Filial','Club P')`);
  assert.equal((await v()).estado, 'error');      // 3 de campo + 2.º portero, aunque algunos vengan del filial
});

test('validador: U-19 distingue club de Primera (3) y otros (4); sin parámetro no inventa', async () => {
  await db.exec(`
    insert into jugador (id,nombre,apellidos,nacimiento) select ('70000000-0000-0000-0000-' || lpad(g::text,12,'0'))::uuid,'S'||g,'D16','2011-01-01' from generate_series(1,4) g;
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) select id,'u19','2026-27','convocable' from jugador where apellidos='D16';
    insert into lista_jugador (lista_id,jugador_id,club,club_nivel) select '${L16}', id, 'Club Q', 'otros' from jugador where apellidos='D16';`);
  const v = async () => res(await como(db, U.s12, d => d.query(`select * from validar_lista('${L16}')`))).cupo_club;
  assert.equal((await v()).estado, 'ok');                       // 4 jugadores de un club «otros» (tope 4)
  await db.exec(`update lista_jugador set club_nivel='primera' where lista_id='${L16}'`);
  assert.equal((await v()).estado, 'error');                    // mismo club de Primera: tope 3
  await db.exec(`update normativa_temporada set parametros = parametros - 'cupo_club' where id='${NORMA}'`);
  assert.equal((await v()).estado, 'sin_parametro');
  await db.exec(`update normativa_temporada set parametros = '${JSON.stringify(PARAMS)}' where id='${NORMA}'`);
});

test('validador respeta permisos: otra selección no ve la lista', async () => {
  const r = await como(db, U.s14, d => d.query(`select * from validar_lista('${L12}')`));
  assert.equal(r.rows[0].estado, 'error');
  assert.match(r.rows[0].detalle, /sin acceso/);
  assert.equal((await como(db, U.s14, d => d.query(`select * from lista_jugador where lista_id='${L12}'`))).rows.length, 0);
});

test('listas: solo con permiso de convocar y en su selección', async () => {
  const ins = (u, sel) => como(db, u, d => d.query(`insert into lista_campeonato (seleccion_id,temporada_id,tipo) values ('${sel}','2026-27','definitiva')`));
  await ins(U.s12, 'u17');
  await rechaza(ins(U.ana12, 'u17'));
  await rechaza(ins(U.s12, 'u18'));
});

test('perfil: cada cual fija su titulación pero no la ajena ni sus privilegios; datos reservados solo propios', async () => {
  assert.equal((await como(db, U.s14, d => d.query(`update perfil set titulacion='nivel_1' where id='${U.s14}'`))).affectedRows, 1);
  assert.equal((await como(db, U.s14, d => d.query(`update perfil set titulacion='nacional_b' where id='${U.s12}'`))).affectedRows, 0);
  await rechaza(como(db, U.s14, d => d.query(`update perfil set es_admin=true where id='${U.s14}'`)));
  await como(db, U.s14, d => d.query(`insert into perfil_privado values ('${U.s14}','2027-06-30')`));
  assert.equal((await como(db, U.s12, d => d.query('select * from perfil_privado'))).rows.length, 0);
  assert.equal((await como(db, U.s14, d => d.query('select * from perfil_privado'))).rows.length, 1);
  assert.equal((await como(db, U.admin, d => d.query('select * from perfil_privado'))).rows.length, 1);
  await rechaza(como(db, U.s12, d => d.query(`insert into perfil_privado values ('${U.s14}','2030-01-01')`)));
});

test('etapas: lectura general, escritura solo administración; la correspondencia con categorías no viene dada', async () => {
  await como(db, U.admin, d => d.query(`insert into etapa values ('iniciacion',1,'Iniciación',null,'Apuntes RFEF Nacional B (uso en fichas de tarea)')`));
  assert.equal((await como(db, U.s12, d => d.query('select * from etapa'))).rows.length, 1);
  await rechaza(como(db, U.s12, d => d.query(`insert into etapa values ('x',9,'X',null,null)`)));
  assert.equal((await db.query('select count(*)::int n from seleccion_etapa')).rows[0].n, 0);
});

test('tareas: privadas por defecto, el autor decide quién las ve y solo él las edita', async () => {
  const id = (await como(db, U.s12, d => d.query(`insert into tarea (nombre,objetivo,tipo,oposicion,errores_previstos,etapa_desde) values ('3c3+S ABP','Entender el ABP con 3c3+sacador','condicionado','activa','Racimo en el corte','iniciacion') returning id`))).rows[0].id;
  const ve = async (u) => (await como(db, u, d => d.query(`select id from tarea where id='${id}'`))).rows.length;
  assert.equal(await ve(U.s12), 1); assert.equal(await ve(U.ana12), 0); assert.equal(await ve(U.s14), 0); assert.equal(await ve(U.admin), 1);
  await como(db, U.s12, d => d.query(`update tarea set visibilidad='selecciones', compartida_con='{u18}' where id='${id}'`));
  assert.equal(await ve(U.s14), 1); assert.equal(await ve(U.ana12), 0);
  await como(db, U.s12, d => d.query(`update tarea set visibilidad='todas' where id='${id}'`));
  assert.equal(await ve(U.ana12), 1);
  assert.equal((await como(db, U.s14, d => d.query(`update tarea set nombre='robada' where id='${id}'`))).affectedRows, 0);
  assert.equal((await como(db, U.s14, d => d.query(`delete from tarea where id='${id}'`))).affectedRows, 0);
  await rechaza(como(db, U.baja12, d => d.query(`insert into tarea (nombre,objetivo) values ('x','y')`)));      // desactivado
  await rechaza(como(db, U.s12, d => d.query(`insert into tarea (nombre,objetivo,autor_id) values ('x','y','${U.s14}')`)));  // autoría ajena
});

test('sesión ↔ tarea: se puede añadir a sesiones de la propia selección y no a otras', async () => {
  const sid12 = (await db.query(`insert into sesion (seleccion_id,objetivo_principal,autor_id) values ('u17','demo','${U.s12}') returning id`)).rows[0].id;
  const sid14 = (await db.query(`insert into sesion (seleccion_id,objetivo_principal,autor_id) values ('u18','demo','${U.s14}') returning id`)).rows[0].id;
  const tid = (await db.query(`select id from tarea limit 1`)).rows[0].id;
  await como(db, U.s12, d => d.query(`insert into sesion_tarea values ('${sid12}','${tid}',1,10)`));
  await rechaza(como(db, U.s12, d => d.query(`insert into sesion_tarea values ('${sid14}','${tid}',1,10)`)));
});

test('copia y restauración incluyen las tablas nuevas y mantienen la validación', async () => {
  const copia = await exportar(db);
  const destino = await nuevaBD({ semilla: false });
  await destino.exec(`insert into auth.users values ${Object.values(U).map(u => `('${u}')`).join(',')}`);
  await restaurar(destino, copia);
  const r = res(await como(destino, U.s12, d => d.query(`select * from validar_lista('${L12}')`)));
  assert.equal(r.cupo_club.estado, 'ok');
  assert.equal((await destino.query('select count(*)::int n from tarea')).rows[0].n, copia.manifiesto.tarea.filas);
});

test('un usuario desactivado no puede crear nada, aunque siga figurando como miembro', async () => {
  await rechaza(como(db, U.baja12, d => d.query(`insert into jugador (nombre,apellidos,nacimiento) values ('X','Y','2015-01-01')`)));
  await rechaza(como(db, U.baja12, d => d.query(`insert into contenido_metodologico (codigo,nivel,titulo) values ('ZZ','principio','x')`)));
  await rechaza(como(db, U.baja12, d => d.query(`insert into tarea (nombre,objetivo) values ('x','y')`)));
});
