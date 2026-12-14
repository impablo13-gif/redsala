// Regresión de la auditoría (bloque A): cada test reproduce el abuso demostrado en auditoria/probes/probes.mjs y comprueba que ya no es posible.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { nuevaBD, como, U, P } from './harness.js';
import { guardarCopia, guardarRegistroSupresiones, leerCopia, claveDeEntorno } from './backup.js';

const admin2 = (db, fn) => como(db, U.admin, fn, { aal: 'aal2' });   // administración con segundo factor (MFA), exigido fuera del entorno sintético
const n = async (db, sql) => (await db.query(`select count(*)::int n from (${sql}) x`)).rows[0].n;
const IMG = (id) => `insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('consentimiento_imagen',1,'c','texto de prueba','h','x',current_date,current_date);
  insert into consentimiento (jugador_id,documento_id,resultado,otorgante,verificado_por) select '${id}', id, 'otorgado','madre_padre_tutor','${U.admin}' from documento_legal where tipo='consentimiento_imagen'`;
const COMPROMISO = `insert into documento_legal (tipo,version,titulo,texto,sha256,aprobado_por,aprobado_en,vigente_desde) values ('compromiso_personal',1,'c','texto de prueba','h','x',current_date,current_date)`;

test('H-01: no se puede añadir a la propia selección a un jugador que no se ve (conociendo su uuid)', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s12, d => d.query(`insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) values ('${P.j14}','u17','2026-27','observado')`)), /row-level security/);
  assert.equal((await como(db, U.s12, d => d.query(`select id from jugador where id='${P.j14}'`))).rows.length, 0);
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.j14}')`))).rows.length, 0);
});

test('H-01: el traspaso lo inicia la selección de origen (o administración); el destino no puede tirar de un jugador', async () => {
  const db = await nuevaBD();
  await assert.rejects(como(db, U.s14, d => d.query(`select traspasar_jugador('${P.j12}','u18','2026-27')`)), /sin permiso/);        // destino no puede
  await assert.rejects(como(db, U.ana12, d => d.query(`select traspasar_jugador('${P.j12}','u18','2026-27')`)), /sin permiso/);       // analista sin 'jugadores:editar'
  await assert.rejects(como(db, U.s12, d => d.query(`select traspasar_jugador('${P.j12}','u18','2026-27','inventado')`)), /estado no válido/);
  await assert.rejects(como(db, U.s12, d => d.query(`select traspasar_jugador('${P.j12}','sub99','2026-27')`)), /inexistente/);
  await assert.rejects(como(db, null, d => d.query(`select traspasar_jugador('${P.j12}','u18','2026-27')`)), /permission denied/);

  assert.equal((await como(db, U.s14, d => d.query(`select id from listar_jugadores() where id='${P.j12}'`))).rows.length, 0);
  await como(db, U.s12, d => d.query(`select traspasar_jugador('${P.j12}','u18','2026-27','convocable')`));
  assert.equal((await como(db, U.s14, d => d.query(`select id from listar_jugadores() where id='${P.j12}'`))).rows.length, 1);       // ahora lo ve
  assert.equal(await n(db, `select 1 from pertenencia where jugador_id='${P.j12}' and seleccion_id='u17' and hasta is not null`), 1);   // origen cerrada, no borrada
  assert.equal(await n(db, `select 1 from auditoria where accion='TRASPASO' and registro='${P.j12}'`), 1);
  // tras traspasar, el origen ya no puede editar al jugador (pertenencia vigente cerrada)
  const r = await como(db, U.s12, d => d.query(`update jugador set club_actual='x' where id='${P.j12}'`));
  assert.equal(r.affectedRows ?? 0, 0);
  await como(db, U.admin, d => d.query(`select traspasar_jugador('${P.j14}','u17','2026-27')`));                                  // administración puede mover cualquiera
  assert.equal((await como(db, U.s12, d => d.query(`select id from listar_jugadores() where id='${P.j14}'`))).rows.length, 1);
});

test('H-03: sin declarar entorno sintético, la plataforma arranca CERRADA (nadie ve menores)', async () => {
  const db = await nuevaBD();
  await db.exec(`delete from configuracion where clave='entorno'`);       // simula un despliegue donde nadie configuró nada
  for (const u of [U.s12, U.s14, U.coord, U.admin])
    assert.equal((await como(db, u, d => d.query('select id from jugador'))).rows.length, 0, `ve menores sin entorno declarado: ${u}`);
  assert.equal((await como(db, U.s12, d => d.query(`select * from leer_evaluaciones('${P.jmov}')`))).rows.length, 0);
  // y los usuarios no pueden declararse "sintético" ellos mismos
  await assert.rejects(como(db, U.admin, d => d.query(`insert into configuracion values ('entorno','sintetico')`)), /permission denied/);
  await assert.rejects(admin2(db, d => d.query(`select admin_fijar_configuracion('entorno','sintetico')`)), /clave no permitida/);
});

test('H-02: en modo real, sin aceptar el compromiso no se lee NADA sobre menores (convocatorias, notas, sesiones, listas, pertenencias)', async () => {
  const db = await nuevaBD();
  await db.exec(`${COMPROMISO};
    update configuracion set valor='real' where clave='entorno';
    insert into convocatoria (id,seleccion_id) values ('30000000-0000-0000-0000-0000000000c1','u17');
    insert into convocado (convocatoria_id,jugador_id) values ('30000000-0000-0000-0000-0000000000c1','${P.j12}');
    insert into convocado_nota values ('30000000-0000-0000-0000-0000000000c1','${P.j12}','nota libre');
    insert into sesion (seleccion_id,objetivo_principal,plan,registro_posterior,autor_id) values ('u17','obj','[{"t":"texto"}]','{"x":"texto"}','${U.s12}');
    insert into lista_campeonato (id,seleccion_id,temporada_id,tipo) values ('40000000-0000-0000-0000-0000000000a1','u17','2026-27','definitiva');
    insert into lista_jugador (lista_id,jugador_id,club) values ('40000000-0000-0000-0000-0000000000a1','${P.j12}','Club Demo')`);
  const cuenta = (u, t) => como(db, u, d => d.query(`select count(*)::int n from ${t}`)).then(r => r.rows[0].n);
  for (const t of ['jugador', 'pertenencia', 'convocatoria', 'convocado', 'convocado_nota', 'sesion', 'lista_campeonato', 'lista_jugador'])
    assert.equal(await cuenta(U.s12, t), 0, `s12 lee ${t} sin aceptar el compromiso`);
  assert.equal(await cuenta(U.coord, 'convocatoria'), 0);
  await assert.rejects(admin2(db, d => d.query(`select exportar_jugador('${P.j12}')`)), /compromiso/);        // ni siquiera administración exporta sin aceptar
  // tras aceptar, sí
  const doc = (await db.query(`select id from documento_legal where tipo='compromiso_personal'`)).rows[0].id;
  await como(db, U.s12, d => d.query(`select aceptar_documento('${doc}')`));
  for (const t of ['jugador', 'convocatoria', 'convocado', 'convocado_nota', 'sesion', 'lista_jugador'])
    assert.ok(await cuenta(U.s12, t) >= 1, `s12 debería ver ${t} tras aceptar`);
  assert.equal(await cuenta(U.s14, 'convocatoria'), 0);                                                              // otro usuario sigue bloqueado
});

test('H-05: enlaces de vídeo solo https y solo de dominios autorizados (lista vacía = ninguno)', async () => {
  const db = await nuevaBD();
  await db.exec(IMG(P.j12));
  const ev = (url) => como(db, U.s12, d => d.query(`insert into evaluacion (jugador_id,seleccion_id,temporada_id,contexto,dimension,evidencia_url) values ('${P.j12}','u17','2026-27','partido','pase',$1)`, [url]));
  await assert.rejects(ev('https://videos.ejemplo.invalid/a'), /dominio no autorizado/);                          // lista vacía: cerrado
  await db.exec(`insert into dominio_permitido (dominio) values ('ejemplo.invalid')`);
  await ev('https://videos.ejemplo.invalid/a?token=abc');                                                          // subdominio autorizado
  await ev('https://ejemplo.invalid/v');
  for (const mala of ['javascript:alert(1)', 'http://ejemplo.invalid/v', 'https://otro.invalid/v', 'https://malo-ejemplo.invalid/v',
                      'https://ejemplo.invalid/v w', 'https://ejemplo.invalid/<script>', 'ftp://ejemplo.invalid/v', 'https://ejemplo.invalid.otro.invalid/v',
                      'https://' + 'a'.repeat(2100) + '.ejemplo.invalid/'])
    await assert.rejects(ev(mala), undefined, `se aceptó: ${mala.slice(0, 40)}`);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into dominio_permitido (dominio) values ('malo.invalid')`)));   // solo administración
  await assert.rejects(como(db, U.admin, d => d.query(`insert into dominio_permitido (dominio) values ('Mayus.invalid')`)));   // formato
});

test('H-09/H-10: la identidad del menor no se lee con SELECT directo; ver_jugador y listar_jugadores registran', async () => {
  const db = await nuevaBD();
  for (const c of ['nombre', 'apellidos', 'nacimiento', 'club_actual', 'localidad'])
    await assert.rejects(como(db, U.s12, d => d.query(`select ${c} from jugador`)), /permission denied/, c);
  await assert.rejects(como(db, U.s12, d => d.query('select * from jugador')), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`select id from jugador where nombre='Jugador'`)), /permission denied/);   // ni filtrando por ella
  assert.ok((await como(db, U.s12, d => d.query('select id from jugador'))).rows.length >= 1);                      // los id sí (necesarios para las políticas)

  const f = (await como(db, U.s12, d => d.query(`select * from ver_jugador('${P.j12}')`))).rows;
  assert.equal(f.length, 1); assert.equal(f[0].nombre, 'Jugador');
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s12}' and jugador_id='${P.j12}' and ambito='ficha'`), 1);
  // un jugador ajeno: sin error, sin datos, sin registro
  const antes = await n(db, 'select 1 from acceso');
  assert.equal((await como(db, U.s12, d => d.query(`select * from ver_jugador('${P.j14}')`))).rows.length, 0);
  assert.equal((await como(db, U.s12, d => d.query(`select * from ver_jugador(gen_random_uuid())`))).rows.length, 0);
  assert.equal(await n(db, 'select 1 from acceso'), antes);

  const l = (await como(db, U.s14, d => d.query('select * from listar_jugadores()'))).rows;
  assert.ok(l.length >= 1 && !l.some(r => r.id === P.j12));
  const reg = (await db.query(`select n from acceso where usuario_id='${U.s14}' and ambito='listado'`)).rows;
  assert.equal(reg.length, 1); assert.equal(reg[0].n, l.length);
  await como(db, U.s14, d => d.query('select * from listar_jugadores()'));                                          // repetir no duplica
  assert.equal(await n(db, `select 1 from acceso where usuario_id='${U.s14}' and ambito='listado'`), 1);
  const f14 = (await como(db, U.s12, d => d.query(`select id from listar_jugadores('u18')`))).rows.map(r => r.id);
  assert.ok(!f14.includes(P.j14));                                                                                  // el jugador exclusivo de U-18 no aparece (jmov sí: tuvo pertenencia en U-17)
  await assert.rejects(como(db, null, d => d.query('select * from listar_jugadores()')), /permission denied/);
});

test('H-09: columnas de control del jugador no son escribibles (creado_por, creado_en, anonimizado_en) y creado_por no se falsifica', async () => {
  const db = await nuevaBD();
  const X = '10000000-0000-0000-0000-0000000000b9';
  await assert.rejects(como(db, U.s12, d => d.query(`insert into jugador (id,nombre,apellidos,nacimiento,creado_por) values ('${X}','P','D','2014-01-01','${U.s14}')`)), /permission denied/);
  await assert.rejects(como(db, U.s12, d => d.query(`insert into jugador (id,nombre,apellidos,nacimiento,anonimizado_en) values ('${X}','P','D','2014-01-01',now())`)), /permission denied/);
  await como(db, U.s12, d => d.query(`insert into jugador (id,nombre,apellidos,nacimiento) values ('${X}','P','D','2014-01-01')`));
  assert.equal((await db.query(`select creado_por from jugador where id='${X}'`)).rows[0].creado_por, U.s12);          // lo fija la base
  for (const c of ["creado_por='" + U.s14 + "'", "creado_en='2000-01-01'", 'anonimizado_en=null', "id=gen_random_uuid()"])
    await assert.rejects(como(db, U.s12, d => d.query(`update jugador set ${c} where id='${P.j12}'`)), /permission denied/, c);
  await como(db, U.s12, d => d.query(`update jugador set club_actual='Club' where id='${P.j12}'`));                    // los datos editables sí
});

test('H-10: el auditor ve listados y fichas, y la alerta por volumen detecta lecturas masivas', async () => {
  const db = await nuevaBD();
  await db.exec(`insert into jugador (id,nombre,apellidos,nacimiento) select ('70000000-0000-0000-0000-' || lpad(g::text,12,'0'))::uuid,'M'||g,'Masivo','2014-01-01' from generate_series(1,6) g;
    insert into pertenencia (jugador_id,seleccion_id,temporada_id,estado) select id,'u17','2026-27','convocable' from jugador where apellidos='Masivo'`);
  await como(db, U.admin, d => d.query(`select admin_asignar_auditor('${U.coord}', true)`));
  for (const r of (await db.query(`select id from jugador where apellidos='Masivo'`)).rows)
    await como(db, U.s12, d => d.query(`select * from ver_jugador('${r.id}')`));
  await como(db, U.s12, d => d.query('select * from listar_jugadores()'));
  await assert.rejects(como(db, U.s12, d => d.query('select * from anomalias_acceso()')), /solo administración o auditoría/);
  const alto = (await como(db, U.coord, d => d.query(`select * from anomalias_acceso(24, 5)`))).rows;
  assert.equal(alto.length, 1); assert.equal(alto[0].usuario_id, U.s12); assert.ok(Number(alto[0].jugadores_distintos) >= 6);
  assert.equal((await como(db, U.coord, d => d.query(`select * from anomalias_acceso(24, 500)`))).rows.length, 0);       // umbral alto: sin alertas
  const reg = (await como(db, U.coord, d => d.query(`select * from consultar_accesos(null, '${U.s12}')`))).rows;
  assert.ok(reg.some(r => r.ambito === 'listado' && r.n >= 6) && reg.some(r => r.ambito === 'ficha'));
  assert.ok(await n(db, `select 1 from acceso where usuario_id='${U.coord}' and ambito='consulta_registro'`) >= 2);   // las consultas quedan registradas
});

test('H-11: las copias en disco solo se escriben cifradas, con la clave del entorno', async () => {
  const db = await nuevaBD();
  const dir = mkdtempSync(join(tmpdir(), 'redsala-'));
  try {
    assert.throws(() => claveDeEntorno({}), /REDSALA_CLAVE_COPIA/);
    assert.throws(() => claveDeEntorno({ REDSALA_CLAVE_COPIA: 'corta' }), /REDSALA_CLAVE_COPIA/);
    await assert.rejects(guardarCopia(db, join(dir, 'x.json'), 'corta'), /clave/);
    const clave = 'clave-de-prueba-muy-larga-0123456789';
    await guardarCopia(db, join(dir, 'copia.json'), clave);
    await guardarRegistroSupresiones(db, join(dir, 'sup.json'), clave);
    for (const f of ['copia.json', 'sup.json']) {
      const txt = readFileSync(join(dir, f), 'utf8');
      for (const marca of ['Demo 12', 'Jugador', 'Seleccionador12', 'convocable', 'nombre']) assert.ok(!txt.includes(marca), `${f} contiene texto legible: ${marca}`);
    }
    const leida = leerCopia(join(dir, 'copia.json'), clave);
    assert.equal(leida.copia.datos.jugador.length, 3);
    assert.throws(() => leerCopia(join(dir, 'copia.json'), 'otra-clave-de-prueba-muy-larga-00000'));
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
