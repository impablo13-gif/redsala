// Comprueba la integridad de la taxonomía: ids únicos, previos existentes, sin ciclos, previos de nivel no superior y campos completos.
import test from 'node:test';
import assert from 'node:assert/strict';
import { NODOS, NIVELES, FASES, AREAS } from './taxonomia_fs.mjs';

const porId = new Map(NODOS.map(x => [x.id, x]));

test('ids únicos', () => assert.equal(porId.size, NODOS.length));

test('campos completos y valores válidos', () => {
  for (const x of NODOS) {
    for (const c of ['nombre', 'definicion', 'evaluacion', 'ensenanza']) assert.ok(x[c] && x[c].length > 2, `${x.id}: falta ${c}`);
    assert.ok(x.observables.length && x.errores.length, `${x.id}: faltan observables o errores`);
    assert.ok(NIVELES[x.nivel], `${x.id}: nivel inválido`);
    assert.ok(FASES.includes(x.fase), `${x.id}: fase inválida`);
    assert.ok(AREAS[x.area], `${x.id}: área inválida`);
  }
});

test('previos existen y no apuntan a un nivel superior', () => {
  for (const x of NODOS) for (const p of x.previos) {
    assert.ok(porId.has(p), `${x.id}: previo inexistente ${p}`);
    assert.ok(porId.get(p).nivel <= x.nivel, `${x.id}: previo ${p} de nivel superior`);
  }
});

test('sin ciclos', () => {
  const estado = new Map();
  const visita = (id, ruta) => {
    if (estado.get(id) === 2) return;
    assert.notEqual(estado.get(id), 1, `ciclo: ${[...ruta, id].join(' → ')}`);
    estado.set(id, 1);
    for (const p of porId.get(id).previos) visita(p, [...ruta, id]);
    estado.set(id, 2);
  };
  NODOS.forEach(x => visita(x.id, []));
});

test('todo nivel (1 a 8) tiene al menos un nodo', () => {
  for (const k of Object.keys(NIVELES)) assert.ok(NODOS.some(x => x.nivel === +k), `nivel ${k} vacío`);
});
