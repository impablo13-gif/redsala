// Salud (sql/43): sin autorización firmada vigente no hay alta ni lectura; solo personal sanitario de la selección; todo por funciones y con registro.
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U, P } from './harness.js';

const FIS = '00000000-0000-0000-0000-0000000001f3';   // fisioterapeuta de u17
const FIS18 = '00000000-0000-0000-0000-0000000001f4'; // médico de u18
const SHA = 'a'.repeat(64);
const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));

async function bd() {
  const db = await nuevaBD();
  await db.exec(`
    insert into auth.users values ('${FIS}'),('${FIS18}');
    insert into perfil (id,nombre,activo) values ('${FIS}','Fisio17 Demo',true),('${FIS18}','Fisio18 Demo',true);
    insert into miembro values ('${FIS}','u17','fisioterapeuta','{}'),('${FIS18}','u18','medico','{}');`);
  return db;
}
const autoriza = (db, o = {}) => q(db, o.por ?? FIS, `select registrar_autorizacion_salud($1,'Tutor Demo','madre_padre_tutor',true,$2,$3,$4,$5,$6)`,
  [o.jug ?? P.j12, o.disp ?? false, o.ia ?? false, SHA, o.firmada ?? '2026-09-01', o.hasta ?? null]);
const lesion = (db, o = {}) => q(db, FIS, `select registrar_lesion($1,$2,'2026-10-01',$3,$4,$5) id`, [P.j12, o.zona ?? 'muslo_post_izq', o.tipo ?? 'muscular', o.rest ?? 'parcial', o.nota ?? null]).then(r => r.rows[0].id);

test('catálogo anatómico: 30 zonas, lateralidad y cada región con su vista', async () => {
  const db = await bd();
  const z = (await q(db, FIS, `select id, lado, vistas from zona_anatomica`)).rows;
  assert.equal(z.length, 30);                                                        // 13 pares × 2 + 4 centrales
  assert.ok(z.find(x => x.id === 'muslo_post_izq' && x.lado === 'izq' && x.vistas.includes('posterior')));
  assert.ok(z.find(x => x.id === 'lumbar_central' && x.lado === 'central'));
  assert.equal(z.filter(x => x.id.startsWith('muslo_post')).length, 2);
});

test('sin autorización firmada no se puede registrar ni leer nada; con ella sí, y solo el sanitario de la selección', async () => {
  const db = await bd();
  await assert.rejects(lesion(db), /autorización firmada vigente/);
  await assert.rejects(q(db, FIS, `select * from leer_lesiones($1)`, [P.j12]), /autorización firmada vigente/);
  await autoriza(db);
  const id = await lesion(db, { nota: 'Sobrecarga tras el partido' });
  const l = (await q(db, FIS, `select * from leer_lesiones($1)`, [P.j12])).rows;
  assert.equal(l.length, 1);
  assert.deepEqual([l[0].zona_id, l[0].lado, l[0].estado, l[0].restriccion], ['muslo_post_izq', 'izq', 'activa', 'parcial']);
  // ni el seleccionador, ni administración, ni coordinación, ni un sanitario de otra selección leen o escriben salud
  for (const u of [U.s12, U.admin, U.coord, U.ana12, FIS18]) {
    await assert.rejects(q(db, u, `select * from leer_lesiones($1)`, [P.j12]), /sin permiso/);
    await assert.rejects(q(db, u, `select registrar_lesion($1,'rodilla_der','2026-10-01','otra','ninguna',null)`, [P.j12]), /sin permiso/);
    await assert.rejects(q(db, u, `select * from leer_seguimiento_lesion($1)`, [id]), /sin permiso/);
  }
  // las tablas no se leen con SELECT ni se escriben directamente, tampoco por quien sí tiene permiso por función
  for (const t of ['lesion', 'lesion_seguimiento', 'autorizacion_salud']) {
    await assert.rejects(q(db, FIS, `select * from ${t}`), /permission denied/);
    await assert.rejects(q(db, U.admin, `select * from ${t}`), /permission denied/);
  }
  await assert.rejects(q(db, FIS, `insert into lesion (jugador_id,zona_id,fecha,tipo) values ($1,'rodilla_der','2026-10-01','otra')`, [P.j12]), /permission denied/);
  await assert.rejects(q(db, FIS, `update autorizacion_salud set revocada_en = null`), /permission denied/);
});

test('seguimiento append-only; el alta quita la restricción; zona y tipo deben existir', async () => {
  const db = await bd(); await autoriza(db);
  const id = await lesion(db);
  await q(db, FIS, `select seguimiento_lesion($1,'recuperacion','parcial','Mejora')`, [id]);
  await q(db, FIS, `select seguimiento_lesion($1,'alta','sin_entrenar',null)`, [id]);
  const l = (await q(db, FIS, `select estado, restriccion, seguimientos from leer_lesiones($1)`, [P.j12])).rows[0];
  assert.deepEqual([l.estado, l.restriccion, l.seguimientos], ['alta', 'ninguna', 3]);
  const s = (await q(db, FIS, `select estado from leer_seguimiento_lesion($1)`, [id])).rows.map(x => x.estado);
  assert.deepEqual(s, ['activa', 'recuperacion', 'alta']);
  await assert.rejects(q(db, FIS, `select registrar_lesion($1,'zona_que_no_existe','2026-10-01','otra')`, [P.j12]), /foreign key|violates/i);
  await assert.rejects(q(db, FIS, `select registrar_lesion($1,'rodilla_der','2026-10-01','diagnostico_libre')`, [P.j12]), /check/i);
});

test('revocar, caducar o firmar en el futuro bloquea todo; la disponibilidad pasa a «sin_datos»', async () => {
  const db = await bd(); await autoriza(db, { disp: true });
  const id = await lesion(db);
  assert.equal((await q(db, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'limitado');
  assert.equal((await q(db, FIS, `select revocar_autorizacion_salud($1) n`, [P.j12])).rows[0].n, 1);
  await assert.rejects(q(db, FIS, `select * from leer_lesiones($1)`, [P.j12]), /bloqueados/);
  await assert.rejects(q(db, FIS, `select seguimiento_lesion($1,'alta','ninguna')`, [id]), /autorización firmada vigente/);
  await assert.rejects(lesion(db), /autorización firmada vigente/);
  assert.equal((await q(db, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'sin_datos');
  // caducada
  const db2 = await bd(); await autoriza(db2, { firmada: '2020-01-01', hasta: '2020-12-31' });
  await assert.rejects(lesion(db2), /autorización firmada vigente/);
  // firmada en el futuro
  const db3 = await bd(); await autoriza(db3, { firmada: '2099-01-01' });
  await assert.rejects(lesion(db3), /autorización firmada vigente/);
  // la vigencia no puede terminar antes de la firma; huella válida; debe incluir lesiones
  await assert.rejects(autoriza(db3, { firmada: '2026-09-01', hasta: '2026-01-01' }), /check/i);
  await assert.rejects(q(db3, FIS, `select registrar_autorizacion_salud($1,'Tutor Demo','madre_padre_tutor',true,false,false,'xyz','2026-09-01')`, [P.j12]), /check/i);
  await assert.rejects(q(db3, FIS, `select registrar_autorizacion_salud($1,'Tutor Demo','madre_padre_tutor',false,false,false,$2,'2026-09-01')`, [P.j12, SHA]), /incluir el registro de lesiones/);
});

test('disponibilidad: el cuerpo técnico solo ve el estado simple y solo de sus jugadores; sin casilla, «sin_datos»', async () => {
  const db = await bd(); await autoriza(db);                      // sin permite_disponibilidad
  await lesion(db, { rest: 'sin_entrenar' });
  assert.equal((await q(db, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'sin_datos');   // no revela que hay lesión
  const db2 = await bd(); await autoriza(db2, { disp: true });
  assert.equal((await q(db2, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'disponible');
  const id2 = await lesion(db2, { rest: 'sin_entrenar' });
  assert.equal((await q(db2, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'no_disponible');
  await q(db2, FIS, `select seguimiento_lesion($1,'alta','ninguna')`, [id2]);
  assert.equal((await q(db2, U.s12, `select disponibilidad_jugador($1) d`, [P.j12])).rows[0].d, 'disponible');
  await assert.rejects(q(db2, U.s14, `select disponibilidad_jugador($1)`, [P.j12]), /sin permiso/);              // otra selección
});

test('cada acceso a salud queda en el registro de accesos', async () => {
  const db = await bd(); await autoriza(db);
  await lesion(db);
  await q(db, FIS, `select * from leer_lesiones($1)`, [P.j12]);
  await q(db, FIS, `select * from leer_lesiones($1)`, [P.j12]);     // salud no se agrupa: cada lectura cuenta
  const n = (await db.query(`select count(*)::int n from acceso where ambito = 'salud' and usuario_id = $1 and jugador_id = $2`, [FIS, P.j12])).rows[0].n;
  assert.ok(n >= 4);   // autorización + alta + 2 lecturas
});

test('IA: Gemini solo con proxy https, solo administración; los datos salen seudonimizados y solo con la casilla ia_externa', async () => {
  const db = await bd(); await autoriza(db);                          // sin ia_externa
  await lesion(db, { nota: 'Juan Pérez se resintió' });
  await assert.rejects(q(db, U.s12, `select guardar_config_ia_gemini(true,'gemini-modelo','https://proxy.example/ia',50)`), /solo administración/);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia_gemini(true,'gemini-modelo','http://inseguro.example',50)`), /check/i);
  await assert.rejects(q(db, U.admin, `select guardar_config_ia_gemini(true,null,'https://proxy.example/ia',50)`), /modelo y URL/);
  await assert.rejects(q(db, FIS, `select * from contexto_ia_salud($1)`, [P.j12]), /no está activada/);
  await q(db, U.admin, `select guardar_config_ia_gemini(true,'gemini-modelo','https://proxy.example/ia',50)`);
  const c = (await q(db, FIS, `select * from config_ia()`)).rows[0];
  assert.deepEqual([c.proveedor, c.url_proxy], ['gemini', 'https://proxy.example/ia']);
  await assert.rejects(q(db, FIS, `select * from contexto_ia_salud($1)`, [P.j12]), /no permite enviar sus datos a un proveedor externo/);
  await assert.rejects(q(db, U.s12, `select * from contexto_ia_salud($1)`, [P.j12]), /sin permiso/);
  // con la casilla firmada
  const db2 = await bd(); await autoriza(db2, { ia: true }); await lesion(db2, { nota: 'Juan Pérez se resintió' });
  await q(db2, U.admin, `select guardar_config_ia_gemini(true,'gemini-modelo','https://proxy.example/ia',50)`);
  const r = (await q(db2, FIS, `select * from contexto_ia_salud($1)`, [P.j12])).rows;
  assert.equal(r.length, 1);
  assert.deepEqual([r[0].sujeto, r[0].mes, r[0].zona], ['jugador A', '2026-10', 'Muslo posterior (izquierda)']);
  const texto = JSON.stringify(r);
  assert.ok(!/Juan|Pérez|Demo|2026-10-01|resintió/.test(texto));                    // sin nombre, sin fecha exacta, sin notas libres
  assert.ok(!Object.keys(r[0]).some(k => /nombre|apellido|nota|nacimiento|jugador_id/.test(k)));
  const op = (await db2.query(`select tipo, proveedor from ia_operacion order by id desc limit 1`)).rows[0];
  assert.deepEqual([op.tipo, op.proveedor], ['salud', 'gemini']);
  // con la autorización revocada, ni Gemini ni nada
  await q(db2, FIS, `select revocar_autorizacion_salud($1)`, [P.j12]);
  await assert.rejects(q(db2, FIS, `select * from contexto_ia_salud($1)`, [P.j12]), /autorización firmada/);
});
