-- Semilla (opcional, como la 12): dimensiones de evaluación y formación del portero. PROPUESTA derivada del encargo (§7.12 y §17), NO validada.
-- Todo entra como 'pendiente_validacion'; el grupo de trabajo decide. Solo títulos y descripciones propias, sin texto de fuentes protegidas.
insert into contenido_metodologico (codigo, nivel, titulo, descripcion, estado, referencia) values
  ('POR', 'modelo', 'El portero como jugador', 'Estructura de conocimiento propia del portero, conectada con el juego colectivo.', 'pendiente_validacion', 'PROP · encargo §7.12/§17');
insert into contenido_metodologico (codigo, padre_id, nivel, titulo, descripcion, estado, referencia)
select t.codigo, (select id from contenido_metodologico where codigo = 'POR'), 'principio', t.titulo, t.descr, 'pendiente_validacion', 'PROP · encargo §7.12/§17'
from (values
  ('POR.POS', 'Posicionamiento y orientación', 'Dónde se sitúa y cómo se orienta respecto al balón, la portería y los rivales.'),
  ('POR.DES', 'Desplazamientos', 'Cómo se mueve en la portería y fuera de ella.'),
  ('POR.INT', 'Intervenciones', 'Blocaje, desvío y rechace: elección y ejecución.'),
  ('POR.ANT', 'Anticipación y defensa de la profundidad', 'Lectura del juego rival y salidas para cerrar espacios a su espalda.'),
  ('POR.PIE', 'Juego de pies y pase', 'Control, conducción y pase con el pie, bajo presión y sin ella.'),
  ('POR.INI', 'Iniciación ofensiva y apoyo', 'Cómo inicia el ataque y se ofrece como apoyo en la circulación.'),
  ('POR.COM', 'Comunicación y organización defensiva', 'Información e indicaciones a los compañeros; ajuste de la línea defensiva.'),
  ('POR.TRA', 'Transiciones', 'Reacción tras pérdida y tras recuperación.'),
  ('POR.PJ', 'Portero-jugador', 'Decisión de incorporarse al ataque, función y retorno.'),
  ('POR.DEC', 'Toma de decisiones', 'Percepción, selección de respuesta y velocidad de decisión.')
) as t(codigo, titulo, descr);
