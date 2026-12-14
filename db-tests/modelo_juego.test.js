// Constructor del modelo de juego: versiones, elementos, publicación inmutable, vínculos con tareas y cobertura (sql/29)
import test from 'node:test';
import assert from 'node:assert/strict';
import { nuevaBD, como, U } from './harness.js';

const q = (db, u, sql, p = []) => como(db, u, d => d.query(sql, p));
const nuevoModelo = async (db, u = U.s12) => (await q(db, u, `insert into modelo_juego (seleccion_id,temporada_id,titulo,identidad,estilo) values ('u17','2026-27','Modelo de prueba','Identidad de prueba','Estilo de prueba') returning id, version`)).rows[0];
const elem = (db, mid, tipo, titulo, extra = {}) => q(db, U.s12,
  `insert into modelo_elemento (modelo_id,tipo,momento,padre_id,titulo,descripcion,puesto,medida,fuente_dato) values ($1,$2,$3,$4,$5,$6,$7,$8,$9) returning id`,
  [mid, tipo, extra.momento || 'of_posicional', extra.padre || null, titulo, extra.desc || null, extra.puesto || null, extra.medida || null, extra.fuente || null]).then(r => r.rows[0].id);

test('borrador: lo crea quien edita el modelo; versión automática; solo un borrador por selección y temporada', async () => {
  const db = await nuevaBD();
  const m = await nuevoModelo(db);
  assert.equal(m.version, 1);
  await assert.rejects(nuevoModelo(db), /modelo_un_borrador|duplicate|unique/);
  await assert.rejects(nuevoModelo(db, U.ana12), /row-level security/);              // analista: sin permiso de edición del modelo
  await assert.rejects(q(db, U.s14, `insert into modelo_juego (seleccion_id,temporada_id,titulo) values ('u17','2026-27','Intruso uno')`), /row-level security/);
  await assert.rejects(q(db, U.s12, `insert into modelo_juego (seleccion_id,temporada_id,titulo,estado) values ('u17','2026-27','Ya publicado','publicado')`), /permission denied/);
  await assert.rejects(como(db, null, d => d.query('select 1 from modelo_juego')), /permission denied/);
});

test('el borrador solo lo ven quien lo edita y la coordinación; el resto de la selección no', async () => {
  const db = await nuevaBD();
  await nuevoModelo(db);
  const ve = async u => (await q(db, u, 'select id from modelo_juego')).rows.length;
  assert.equal(await ve(U.s12), 1); assert.equal(await ve(U.coord), 1); assert.equal(await ve(U.admin), 1);
  assert.equal(await ve(U.ana12), 0); assert.equal(await ve(U.s14), 0);
});

test('elementos: coherencia por tipo, jerarquía válida y sin datos de salud', async () => {
  const db = await nuevaBD(); const { id: mid } = await nuevoModelo(db);
  const p = await elem(db, mid, 'principio', 'Ocupar los espacios libres');
  await elem(db, mid, 'subprincipio', 'Amplitud con las alas', { padre: p });
  await elem(db, mid, 'rol', 'Función del pívot', { puesto: 'pivot' });
  await elem(db, mid, 'indicador', 'Tiros tras recuperación', { medida: 'Conteo en la hoja de partido', fuente: 'estadistica_partido' });
  await assert.rejects(elem(db, mid, 'rol', 'Rol sin puesto'), /check/);                       // el rol exige puesto
  await assert.rejects(elem(db, mid, 'indicador', 'Indicador sin medida'), /check/);           // el indicador exige medida y fuente
  await assert.rejects(elem(db, mid, 'subprincipio', 'Subprincipio huérfano'), /check/);       // cuelga de un principio
  const rol = (await q(db, U.s12, `select id from modelo_elemento where tipo='rol'`)).rows[0].id;
  await assert.rejects(elem(db, mid, 'subprincipio', 'Cuelga de un rol', { padre: rol }), /principio del mismo modelo/);
  await assert.rejects(q(db, U.ana12, `insert into modelo_elemento (modelo_id,tipo,titulo) values ($1,'principio','Intruso dos')`, [mid]), /row-level security/);
});

test('publicar exige identidad y un principio; el publicado no se edita ni se borra; el resto de la selección lo ve', async () => {
  const db = await nuevaBD();
  const vacio = (await q(db, U.s12, `insert into modelo_juego (seleccion_id,temporada_id,titulo) values ('u17','2026-27','Sin identidad') returning id`)).rows[0].id;
  await assert.rejects(q(db, U.s12, `select publicar_modelo($1)`, [vacio]), /identidad/);
  await q(db, U.s12, `update modelo_juego set identidad='Equipo valiente' where id=$1`, [vacio]);
  await assert.rejects(q(db, U.s12, `select publicar_modelo($1)`, [vacio]), /al menos un principio/);
  const p = await elem(db, vacio, 'principio', 'Presionar tras pérdida');
  await assert.rejects(q(db, U.ana12, `select publicar_modelo($1)`, [vacio]), /no puedes publicar/);
  await q(db, U.s12, `select publicar_modelo($1,'Primera versión','Acta 3/2026')`, [vacio]);
  const pub = (await q(db, U.ana12, `select estado, version, publicado_por, acta_ref from modelo_juego`)).rows[0];
  assert.equal(pub.estado, 'publicado'); assert.equal(pub.acta_ref, 'Acta 3/2026'); assert.ok(pub.publicado_por);
  assert.equal((await q(db, U.ana12, `select 1 from modelo_elemento`)).rows.length, 1);       // el analista lo lee
  assert.equal((await q(db, U.s14, `select 1 from modelo_juego`)).rows.length, 0);            // otra selección no
  assert.equal((await q(db, U.s12, `update modelo_juego set identidad='Cambio' where id=$1`, [vacio])).affectedRows, 0);   // RLS: solo se edita el borrador
  await assert.rejects(q(db, U.s12, `update modelo_elemento set titulo='Otro título' where id=$1`, [p]), /solo se edita el borrador/);
  await assert.rejects(q(db, U.s12, `insert into modelo_elemento (modelo_id,tipo,titulo) values ($1,'principio','Añadido tarde')`, [vacio]), /solo se edita el borrador/);
  assert.equal((await q(db, U.s12, `delete from modelo_juego where id=$1`, [vacio])).affectedRows, 0);
  await assert.rejects(q(db, U.s12, `select publicar_modelo($1)`, [vacio]), /solo se publica un borrador/);
  const aud = (await db.query(`select count(*)::int n from auditoria where accion='PUBLICAR' and tabla='modelo_juego'`)).rows[0].n;
  assert.equal(aud, 1);
});

test('nueva versión: copia elementos, jerarquía y vínculos; al publicarla archiva la anterior; el archivado queda inmutable', async () => {
  const db = await nuevaBD(); const { id: m1 } = await nuevoModelo(db);
  const p = await elem(db, m1, 'principio', 'Ocupar espacios');
  await elem(db, m1, 'subprincipio', 'Amplitud', { padre: p });
  const t = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Rondo 4c2','Pase','u17','seleccion') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [p, t]);
  await assert.rejects(q(db, U.s12, `select nueva_version_modelo($1)`, [m1]), /ya es un borrador/);
  await q(db, U.s12, `select publicar_modelo($1)`, [m1]);
  const m2 = (await q(db, U.s12, `select nueva_version_modelo($1) as id`, [m1])).rows[0].id;
  await assert.rejects(q(db, U.s12, `select nueva_version_modelo($1)`, [m1]), /ya hay un borrador/);
  const v2 = (await q(db, U.s12, `select version, estado from modelo_juego where id=$1`, [m2])).rows[0];
  assert.deepEqual([v2.version, v2.estado], [2, 'borrador']);
  assert.equal((await q(db, U.s12, `select 1 from modelo_elemento where modelo_id=$1`, [m2])).rows.length, 2);
  const sub = (await q(db, U.s12, `select padre_id from modelo_elemento where modelo_id=$1 and tipo='subprincipio'`, [m2])).rows[0];
  const pad = (await q(db, U.s12, `select id from modelo_elemento where modelo_id=$1 and tipo='principio'`, [m2])).rows[0].id;
  assert.equal(sub.padre_id, pad);                                                              // la jerarquía apunta a la copia, no al original
  assert.notEqual(pad, p);
  assert.equal((await q(db, U.s12, `select 1 from modelo_elemento_tarea where elemento_id=$1`, [pad])).rows.length, 1);   // vínculos copiados
  await q(db, U.s12, `select publicar_modelo($1,'Ajustamos la salida')`, [m2]);
  const est = (await q(db, U.s12, `select version, estado from modelo_juego order by version`)).rows.map(r => r.estado);
  assert.deepEqual(est, ['archivado', 'publicado']);
  await assert.rejects(q(db, U.s12, `update modelo_juego set estado='borrador' where id=$1`, [m1]), /permission denied|row-level|no se modifica/);
  await assert.rejects(q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) select id,$2 from modelo_elemento where modelo_id=$1 limit 1`, [m1, t]), /archivado|duplicate/);
});

test('vínculos con tareas y cobertura: solo tareas visibles; cuenta tareas y sesiones de la selección', async () => {
  const db = await nuevaBD(); const { id: mid } = await nuevoModelo(db);
  const p = await elem(db, mid, 'principio', 'Presionar tras pérdida');
  const q2 = await elem(db, mid, 'principio', 'Salida con portero');
  const t = (await q(db, U.s12, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Presión 3c3','Presionar','u17','seleccion') returning id`)).rows[0].id;
  const tAjena = (await q(db, U.s14, `insert into tarea (nombre,objetivo,seleccion_id,visibilidad) values ('Tarea de otra selección','Otra','u18','seleccion') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [p, t]);
  await assert.rejects(q(db, U.s12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [p, tAjena]), /row-level security/);   // no ve esa tarea
  await assert.rejects(q(db, U.ana12, `insert into modelo_elemento_tarea (elemento_id,tarea_id) values ($1,$2)`, [q2, t]), /row-level security/);
  const s = (await q(db, U.s12, `insert into sesion (seleccion_id,objetivo_principal,visibilidad) values ('u17','Presión','seleccion') returning id`)).rows[0].id;
  await q(db, U.s12, `insert into sesion_tarea (sesion_id,tarea_id,orden) values ($1,$2,1)`, [s, t]);
  const cob = Object.fromEntries((await q(db, U.s12, `select * from cobertura_modelo($1)`, [mid])).rows.map(r => [r.elemento_id, [r.tareas, r.sesiones]]));
  assert.deepEqual(cob[p], [1, 1]); assert.deepEqual(cob[q2], [0, 0]);                         // 0 = principio todavía sin entrenar
  await assert.rejects(como(db, null, d => d.query(`select * from cobertura_modelo($1)`, [mid])), /permission denied/);
  // borrar el borrador entero arrastra sus elementos y vínculos
  await q(db, U.s12, `delete from modelo_juego where id=$1`, [mid]);
  assert.equal((await db.query(`select count(*)::int n from modelo_elemento`)).rows[0].n, 0);
  assert.equal((await db.query(`select count(*)::int n from modelo_elemento_tarea`)).rows[0].n, 0);
});

// ---------------------------------------------------------------- Marco nacional y derivación por etapa
async function marcoPublicado(db) {
  await q(db, U.admin, `select admin_grupo_alta($1,'mdj')`, [U.s14]);                 // el seleccionador U-18 forma parte del grupo de trabajo del modelo de juego
  const m = (await q(db, U.s14, `insert into modelo_juego (ambito,temporada_id,titulo,identidad,estilo) values ('nacional','2026-27','Marco nacional','Identidad común','Estilo común') returning id`)).rows[0].id;
  const el = (tipo, titulo, extra = {}) => q(db, U.s14, `insert into modelo_elemento (modelo_id,tipo,momento,padre_id,titulo,etapa_desde) values ($1,$2,'of_posicional',$3,$4,$5) returning id`, [m, tipo, extra.padre || null, titulo, extra.etapa || null]).then(r => r.rows[0].id);
  const p1 = await el('principio', 'Ocupar espacios');                                  // todas las etapas
  await el('subprincipio', 'Amplitud', { padre: p1 });
  const p2 = await el('principio', 'Juego de pívot', { etapa: 'tecnificacion' });       // se introduce en tecnificación
  await el('subprincipio', 'Dualidad con el pívot', { padre: p2 });
  await el('principio', 'Bloqueos y permutas', { etapa: 'perfeccionamiento' });
  await q(db, U.s14, `select publicar_modelo($1)`, [m]);
  return m;
}

test('marco nacional: solo lo edita el grupo de trabajo o administración; lo ve todo el personal; las selecciones no lo editan', async () => {
  const db = await nuevaBD();
  await assert.rejects(q(db, U.s12, `insert into modelo_juego (ambito,temporada_id,titulo) values ('nacional','2026-27','Intruso marco')`), /row-level security/);   // seleccionador fuera del grupo
  await q(db, U.admin, `insert into modelo_juego (ambito,temporada_id,titulo,identidad) values ('nacional','2026-27','Marco de administración','Identidad')`);
  await assert.rejects(q(db, U.admin, `insert into modelo_juego (ambito,temporada_id,titulo) values ('nacional','2026-27','Segundo borrador')`), /modelo_un_borrador|duplicate|unique/);
  await assert.rejects(q(db, U.admin, `insert into modelo_juego (ambito,seleccion_id,temporada_id,titulo) values ('nacional','u17','2026-27','Marco con selección')`), /check|row-level security/);
  assert.equal((await q(db, U.s12, `select 1 from modelo_juego`)).rows.length, 0);     // el borrador del marco no lo ve el cuerpo técnico
  const db2 = await nuevaBD(); const m = await marcoPublicado(db2);
  assert.equal((await q(db2, U.ana12, `select 1 from modelo_juego where id=$1`, [m])).rows.length, 1);   // personal de otra selección: lo lee
  assert.equal((await q(db2, U.s12, `select 1 from modelo_elemento where modelo_id=$1`, [m])).rows.length, 5);
  assert.equal((await q(db2, U.s12, `update modelo_elemento set titulo='Cambiado' where modelo_id=$1`, [m])).affectedRows, 0);   // no es del grupo: RLS
  await assert.rejects(como(db2, null, d => d.query('select 1 from modelo_juego')), /permission denied/);
});

test('derivar del marco: exige marco publicado y etapa validada; copia solo lo de su etapa y deja trazabilidad', async () => {
  const db = await nuevaBD();
  await assert.rejects(q(db, U.s12, `select derivar_modelo_desde_marco('u17','2026-27')`), /marco nacional publicado/);
  const marco = await marcoPublicado(db);
  await assert.rejects(q(db, U.s12, `select derivar_modelo_desde_marco('u17','2026-27')`), /asignar la etapa/);
  await assert.rejects(q(db, U.s12, `select admin_asignar_etapa('u17','desarrollo')`), /solo administración/);
  await q(db, U.admin, `select admin_asignar_etapa('u17','desarrollo','Propuesta pendiente de revisión')`);
  await assert.rejects(q(db, U.ana12, `select derivar_modelo_desde_marco('u17','2026-27')`), /no puedes crear/);                 // el analista no edita el modelo
  await assert.rejects(q(db, U.s14, `select derivar_modelo_desde_marco('u17','2026-27')`), /no puedes crear/);                  // otra selección
  const r = (await q(db, U.s12, `select derivar_modelo_desde_marco('u17','2026-27') as r`)).rows[0].r;
  assert.deepEqual([r.copiados, r.omitidos], [2, 3]);                                       // desarrollo: «Ocupar espacios» y «Amplitud»; fuera pívot (2) y bloqueos
  const m = (await q(db, U.s12, `select ambito, seleccion_id, marco_id, estado, identidad from modelo_juego where id=$1`, [r.id])).rows[0];
  assert.deepEqual([m.ambito, m.seleccion_id, m.marco_id, m.estado, m.identidad], ['seleccion', 'u17', marco, 'borrador', 'Identidad común']);
  const els = (await q(db, U.s12, `select titulo, origen_id, padre_id, id from modelo_elemento where modelo_id=$1 order by titulo`, [r.id])).rows;
  assert.deepEqual(els.map(e => e.titulo), ['Amplitud', 'Ocupar espacios']);
  assert.ok(els.every(e => e.origen_id));                                                   // cada copia apunta a su elemento del marco
  assert.equal(els[0].padre_id, els[1].id);                                                 // la jerarquía se conserva
  await assert.rejects(q(db, U.s12, `select derivar_modelo_desde_marco('u17','2026-27')`), /ya hay un borrador/);
  // una selección en etapa superior recibe más contenido
  await q(db, U.admin, `select admin_asignar_etapa('u18','perfeccionamiento')`);
  const r2 = (await q(db, U.s14, `select derivar_modelo_desde_marco('u18','2026-27') as r`)).rows[0].r;
  assert.deepEqual([r2.copiados, r2.omitidos], [5, 0]);
  // lo derivado es editable y el marco no cambia
  await q(db, U.s12, `update modelo_elemento set descripcion='Versión simplificada para la etapa' where id=$1`, [els[1].id]);
  assert.equal((await q(db, U.s14, `select descripcion from modelo_elemento where modelo_id=$1 and titulo='Ocupar espacios'`, [marco])).rows[0].descripcion, null);
  const aud = (await db.query(`select count(*)::int n from auditoria where accion in ('DERIVAR_DEL_MARCO','ASIGNAR_ETAPA')`)).rows[0].n;
  assert.equal(aud, 4);
});

test('etapas: solo administración las asigna; quitar la etapa bloquea derivar', async () => {
  const db = await nuevaBD(); await marcoPublicado(db);
  await assert.rejects(q(db, U.admin, `select admin_asignar_etapa('u17','inexistente')`), /inexistente/);
  await q(db, U.admin, `select admin_asignar_etapa('u17','iniciacion')`);
  await q(db, U.admin, `select admin_asignar_etapa('u17','tecnificacion')`);               // reasignar sustituye, no acumula
  assert.equal((await q(db, U.s12, `select count(*)::int n from seleccion_etapa where seleccion_id='u17'`)).rows[0].n, 1);
  await q(db, U.admin, `select admin_quitar_etapa('u17')`);
  await assert.rejects(q(db, U.s12, `select derivar_modelo_desde_marco('u17','2026-27')`), /etapa/);
  await assert.rejects(q(db, U.s12, `select admin_quitar_etapa('u17')`), /solo administración/);
});
