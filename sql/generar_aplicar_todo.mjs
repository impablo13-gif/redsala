// Genera sql/aplicar_todo_en_supabase.sql (NO toca aplicar_todo_en_supabase.sql) concatenando las migraciones en orden (el 99 siempre el último). Uso: node sql/generar_aplicar_todo.mjs
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
const dir = dirname(fileURLToPath(import.meta.url));
const ficheros = readdirSync(dir).filter(f => /^(0[1245-9]|(1[1345679]|(2[0-9]|3[0-9]|4[0-8]))|99)_.*\.sql$/.test(f)).sort();
const cab = readFileSync(join(dir, 'aplicar_todo_en_supabase.sql'), 'utf8').split('\n').slice(0, 3);
const num = ficheros.map(f => f.slice(0, 2)).join(', ');
const barra = '-- =====================================================================';
const cuerpo = ficheros.map(f => `${barra}\n-- ${f}\n${barra}\n${readFileSync(join(dir, f), 'utf8')}`).join('\n\n');
cab[0] = `-- RedSala · migraciones ${num} en orden, para pegar en el editor SQL de Supabase (proyecto de PRUEBAS con datos sintéticos).`;
writeFileSync(join(dir, 'aplicar_todo_en_supabase.sql'), `${cab.join('\n')}\n\n\n\n${cuerpo}`);
console.log(ficheros.join(' '));
