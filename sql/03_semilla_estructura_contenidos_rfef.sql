-- Semilla: estructura de contenidos del fútbol sala según los apuntes RFEF Nacional B (títulos de apartados).
-- Es una TAXONOMÍA de contenidos (qué existe y cómo se agrupa), NO el modelo de juego de las selecciones gallegas, que se construye encima.
-- Todo entra como 'pendiente_validacion': solo administración puede pasarlo a 'comun'. Sin texto de los apuntes (© RFEF): solo títulos propios de los apartados.
-- Fuentes (campo referencia): CJE = Nacional B · Conocer al Jugador y el Entorno; MJ = Nacional B · Módulo Jugadores; MD = Nacional B · Metodología y Didáctica.
-- Se ejecuta como propietario (migración), no como usuario final.

do $$
declare r record; ref text;
begin
  for r in select * from (values
    -- código, padre, nivel, título, fuente
    ('RFEF',            null,         'modelo',         'Estructura de contenidos del fútbol sala (apuntes RFEF Nacional B)', 'CJE'),

    ('RFEF.JI',         'RFEF',       'principio',      'Desarrollo del jugador inteligente', 'CJE'),
    ('RFEF.JI.1',       'RFEF.JI',    'subprincipio',   'Factores: dominio del campo visual, patrones perceptivos, variedad técnica, iniciativa táctica, análisis de la situación', 'CJE'),
    ('RFEF.JI.2',       'RFEF.JI',    'subprincipio',   'Recomendaciones metodológicas para entrenar la toma de decisiones', 'CJE'),

    ('RFEF.TIO',        'RFEF',       'principio',      'Táctica individual ofensiva', 'CJE'),
    ('RFEF.TIO.PD',     'RFEF.TIO',   'subprincipio',   'Fundamentos perceptivo-decisionales', 'CJE'),
    ('RFEF.TIO.PD.CV',  'RFEF.TIO.PD','comportamiento', 'Dominio del campo visual', 'CJE'),
    ('RFEF.TIO.PD.OC',  'RFEF.TIO.PD','comportamiento', 'Orientación corporal', 'CJE'),
    ('RFEF.TIO.TEC',    'RFEF.TIO',   'subprincipio',   'Uso de los fundamentos técnicos', 'CJE'),
    ('RFEF.TIO.TEC.LA', 'RFEF.TIO.TEC','comportamiento','Dominio de la lateralidad', 'CJE'),
    ('RFEF.TIO.TEC.PN', 'RFEF.TIO.TEC','comportamiento','Uso y manejo de la pierna no dominante', 'CJE'),
    ('RFEF.TIO.TEC.DM', 'RFEF.TIO.TEC','comportamiento','Dominio espacial respecto al marcaje', 'CJE'),
    ('RFEF.TIO.TEC.FR', 'RFEF.TIO.TEC','comportamiento','Fijar al rival', 'CJE'),
    ('RFEF.TIO.FIN',    'RFEF.TIO',   'subprincipio',   'Fintas ofensivas', 'CJE'),
    ('RFEF.TIO.FIN.1',  'RFEF.TIO.FIN','concepto',      'Finta de apoyo (va y viene)', 'CJE'),
    ('RFEF.TIO.FIN.2',  'RFEF.TIO.FIN','concepto',      'Finta para fijar a la ayuda', 'CJE'),
    ('RFEF.TIO.FIN.3',  'RFEF.TIO.FIN','concepto',      'Finta de desmarque de ruptura', 'CJE'),
    ('RFEF.TIO.FIN.4',  'RFEF.TIO.FIN','concepto',      'Finta de finalización', 'CJE'),
    ('RFEF.TIO.FIN.5',  'RFEF.TIO.FIN','concepto',      'Puerta atrás en el pívot', 'CJE'),
    ('RFEF.TIO.FIN.6',  'RFEF.TIO.FIN','concepto',      'Fintas en las jugadas a balón parado', 'CJE'),
    ('RFEF.TIO.FIN.7',  'RFEF.TIO.FIN','concepto',      'Fintas con balón (técnicas)', 'CJE'),
    ('RFEF.TIO.ESP',    'RFEF.TIO',   'subprincipio',   'Creación-ocupación-aprovechamiento de espacios', 'CJE'),
    ('RFEF.TIO.ESP.LP', 'RFEF.TIO.ESP','comportamiento','Creación y búsqueda de líneas de pase', 'CJE'),
    ('RFEF.TIO.ESP.DM', 'RFEF.TIO.ESP','comportamiento','Desmarques: apoyo y ruptura', 'CJE'),
    ('RFEF.TIO.ESP.MS', 'RFEF.TIO.ESP','comportamiento','Movilidad sin balón', 'CJE'),
    ('RFEF.TIO.ESP.CO', 'RFEF.TIO.ESP','comportamiento','Cambio de orientación del juego', 'CJE'),
    ('RFEF.TIO.ESP.TO', 'RFEF.TIO.ESP','comportamiento','Temporización ofensiva', 'CJE'),
    ('RFEF.TIO.ESP.BL', 'RFEF.TIO.ESP','comportamiento','Bloqueo', 'CJE'),
    ('RFEF.TIO.ESP.PA', 'RFEF.TIO.ESP','comportamiento','Pantalla', 'CJE'),

    ('RFEF.TID',        'RFEF',       'principio',      'Táctica individual defensiva', 'CJE'),
    ('RFEF.TID.PD',     'RFEF.TID',   'subprincipio',   'Fundamentos perceptivo-decisionales (campo visual, orientación corporal, uso de segmentos)', 'CJE'),
    ('RFEF.TID.MQ',     'RFEF.TID',   'subprincipio',   'Aspectos individuales del marcaje (respecto al oponente directo y al balón)', 'CJE'),
    ('RFEF.TID.11',     'RFEF.TID',   'subprincipio',   'Defensa 1 contra 1', 'CJE'),
    ('RFEF.TID.11.1',   'RFEF.TID.11','comportamiento', 'Orientación corporal y posición básica defensiva', 'CJE'),
    ('RFEF.TID.11.2',   'RFEF.TID.11','comportamiento', 'Desplazamientos defensivos, laterales y giros', 'CJE'),
    ('RFEF.TID.11.3',   'RFEF.TID.11','comportamiento', 'Entrada y acciones técnicas defensivas sobre el balón', 'CJE'),
    ('RFEF.TID.11.4',   'RFEF.TID.11','comportamiento', 'Dominio de la lateralidad defensiva', 'CJE'),
    ('RFEF.TID.CB',     'RFEF.TID',   'comportamiento', 'Cierre-bloqueo de líneas de pase', 'CJE'),
    ('RFEF.TID.DE',     'RFEF.TID',   'comportamiento', 'Dominio del espacio', 'CJE'),
    ('RFEF.TID.CO',     'RFEF.TID',   'subprincipio',   'Fundamentos de cooperación: ayudas, coberturas y permutas', 'CJE'),
    ('RFEF.TID.FL',     'RFEF.TID',   'comportamiento', 'Flotación', 'CJE'),
    ('RFEF.TID.TE',     'RFEF.TID',   'comportamiento', 'Temporización defensiva', 'CJE'),
    ('RFEF.TID.FD',     'RFEF.TID',   'comportamiento', 'Fintas defensivas', 'CJE'),
    ('RFEF.TID.RP',     'RFEF.TID',   'comportamiento', 'Repliegue individual (recuperación del espacio defensivo)', 'CJE'),
    ('RFEF.TID.SI',     'RFEF.TID',   'comportamiento', 'Salto al impar', 'CJE'),
    ('RFEF.TID.CM',     'RFEF.TID',   'comportamiento', 'Cambio de marca', 'CJE'),

    ('RFEF.TGO',        'RFEF',       'principio',      'Táctica grupal ofensiva', 'CJE'),
    ('RFEF.TGO.2',      'RFEF.TGO',   'subprincipio',   'Medios tácticos de 2 jugadores', 'CJE'),
    ('RFEF.TGO.2.1',    'RFEF.TGO.2', 'concepto',       'Dualidad', 'CJE'),
    ('RFEF.TGO.2.2',    'RFEF.TGO.2', 'concepto',       'Pase y va / pase, va y viene (pared)', 'CJE'),
    ('RFEF.TGO.2.3',    'RFEF.TGO.2', 'concepto',       'Puerta atrás', 'CJE'),
    ('RFEF.TGO.2.4',    'RFEF.TGO.2', 'concepto',       'Sobreposición', 'CJE'),
    ('RFEF.TGO.2.5',    'RFEF.TGO.2', 'concepto',       'Paralela y diagonal', 'CJE'),
    ('RFEF.TGO.2.6',    'RFEF.TGO.2', 'concepto',       'Dividir y doblar el pase', 'CJE'),
    ('RFEF.TGO.2.7',    'RFEF.TGO.2', 'concepto',       'Pantalla o interposición', 'CJE'),
    ('RFEF.TGO.2.8',    'RFEF.TGO.2', 'concepto',       'Juego de 2 con pívot', 'CJE'),
    ('RFEF.TGO.3',      'RFEF.TGO',   'subprincipio',   'Medios tácticos de 3 jugadores', 'CJE'),
    ('RFEF.TGO.3.1',    'RFEF.TGO.3', 'concepto',       'Triángulo ofensivo y línea de 3', 'CJE'),
    ('RFEF.TGO.3.2',    'RFEF.TGO.3', 'concepto',       'Corte sin balón para liberar la línea de pase', 'CJE'),
    ('RFEF.TGO.3.3',    'RFEF.TGO.3', 'concepto',       'Acciones indirectas para la dualidad y bloqueo indirecto', 'CJE'),
    ('RFEF.TGO.3.4',    'RFEF.TGO.3', 'concepto',       'Juego de 3 (paralelas y diagonales) y juego de 3 con pívot', 'CJE'),
    ('RFEF.TGO.3.5',    'RFEF.TGO.3', 'concepto',       'Giro ofensivo de 3 jugadores y acción conjunta de aclarado', 'CJE'),

    ('RFEF.TGD',        'RFEF',       'principio',      'Táctica grupal defensiva', 'CJE'),
    ('RFEF.TGD.2',      'RFEF.TGD',   'subprincipio',   'Medios tácticos de 2 jugadores', 'CJE'),
    ('RFEF.TGD.2.1',    'RFEF.TGD.2', 'concepto',       'Línea de presión de 2 defensores', 'CJE'),
    ('RFEF.TGD.2.2',    'RFEF.TGD.2', 'concepto',       'Permuta (giro defensivo de 2) y cambio de marca', 'CJE'),
    ('RFEF.TGD.2.3',    'RFEF.TGD.2', 'concepto',       'Defensa de la dualidad / pared', 'CJE'),
    ('RFEF.TGD.2.4',    'RFEF.TGD.2', 'concepto',       'Defensa de bloqueos y continuaciones', 'CJE'),
    ('RFEF.TGD.2.5',    'RFEF.TGD.2', 'concepto',       'Cobertura, flotación, presión y orientación defensiva', 'CJE'),
    ('RFEF.TGD.3',      'RFEF.TGD',   'subprincipio',   'Medios tácticos de 3 jugadores', 'CJE'),
    ('RFEF.TGD.3.1',    'RFEF.TGD.3', 'concepto',       'Triángulo defensivo', 'CJE'),
    ('RFEF.TGD.3.2',    'RFEF.TGD.3', 'concepto',       'Defensa del juego de 3 con pívot', 'CJE'),

    ('RFEF.TEO',        'RFEF',       'principio',      'Táctica de equipo ofensiva', 'MJ'),
    ('RFEF.TEO.OBJ',    'RFEF.TEO',   'subprincipio',   'Objetivos: conservar, progresar, finalizar', 'MJ'),
    ('RFEF.TEO.FAS',    'RFEF.TEO',   'subprincipio',   'Fases del ataque', 'MJ'),
    ('RFEF.TEO.FAS.AP', 'RFEF.TEO.FAS','comportamiento','Apertura (paso de la defensa al ataque; puesta en juego tras recuperar con juego parado)', 'MJ'),
    ('RFEF.TEO.FAS.EL', 'RFEF.TEO.FAS','comportamiento','Elaboración o desarrollo (a veces se salta)', 'MJ'),
    ('RFEF.TEO.FAS.FI', 'RFEF.TEO.FAS','comportamiento','Finalización', 'MJ'),
    ('RFEF.TEO.MED',    'RFEF.TEO',   'subprincipio',   'Medios tácticos de equipo', 'MJ'),
    ('RFEF.TEO.MED.CI', 'RFEF.TEO.MED','concepto',      'Circulación de balón', 'MJ'),
    ('RFEF.TEO.MED.OR', 'RFEF.TEO.MED','concepto',      'Ocupación racional del espacio ofensivo: profundidad y amplitud', 'MJ'),
    ('RFEF.TEO.MED.CA', 'RFEF.TEO.MED','concepto',      'Creación-ocupación-aprovechamiento del espacio', 'MJ'),
    ('RFEF.TEO.MED.AR', 'RFEF.TEO.MED','concepto',      'Alternancia y equilibrio entre apoyos y desmarques de ruptura', 'MJ'),
    ('RFEF.TEO.P4',     'RFEF.TEO',   'subprincipio',   'Procedimientos tácticos de 4 jugadores', 'MJ'),
    ('RFEF.TEO.FJ',     'RFEF.TEO',   'subprincipio',   'Formas de juego ofensivas (prefabricado frente a toma de decisiones)', 'MJ'),
    ('RFEF.TEO.SIS',    'RFEF.TEO',   'subprincipio',   'Sistemas de juego ofensivos', 'MJ'),
    ('RFEF.TEO.SIS.22', 'RFEF.TEO.SIS','concepto',      'Sistema 2-2', 'MJ'),
    ('RFEF.TEO.SIS.31', 'RFEF.TEO.SIS','concepto',      'Sistema 3-1 (pívot fijo, móvil y falso pívot; rotaciones y trenzas)', 'MJ'),
    ('RFEF.TEO.SIS.40', 'RFEF.TEO.SIS','concepto',      'Sistema 4-0', 'MJ'),

    ('RFEF.TED',        'RFEF',       'principio',      'Táctica de equipo defensiva', 'MJ'),
    ('RFEF.TED.OBJ',    'RFEF.TED',   'subprincipio',   'Objetivos: recuperar, evitar la progresión, evitar la finalización', 'MJ'),
    ('RFEF.TED.MED',    'RFEF.TED',   'subprincipio',   'Medios tácticos colectivos defensivos', 'MJ'),
    ('RFEF.TED.MED.RP', 'RFEF.TED.MED','concepto',      'Repliegue colectivo (posicional y aposicional)', 'MJ'),
    ('RFEF.TED.MED.OD', 'RFEF.TED.MED','concepto',      'Organización defensiva', 'MJ'),
    ('RFEF.TED.MED.OE', 'RFEF.TED.MED','concepto',      'Ocupación racional del espacio defensivo', 'MJ'),
    ('RFEF.TED.FAS',    'RFEF.TED',   'subprincipio',   'Fases del juego defensivas', 'MJ'),
    ('RFEF.TED.P4',     'RFEF.TED',   'subprincipio',   'Procedimientos tácticos defensivos de 4 jugadores', 'MJ'),
    ('RFEF.TED.TIP',    'RFEF.TED',   'subprincipio',   'Construcción de la defensa y tipos de defensa (individual, zonal, mixta; alta, 3/4, media pista, cerrada)', 'MJ'),
    ('RFEF.TED.SIS',    'RFEF.TED',   'subprincipio',   'Sistemas de juego defensivos', 'MJ'),

    ('RFEF.TR',         'RFEF',       'principio',      'Transiciones', 'MJ'),
    ('RFEF.TR.TO',      'RFEF.TR',    'subprincipio',   'Transición ofensiva', 'MJ'),
    ('RFEF.TR.TO.SUP',  'RFEF.TR.TO', 'comportamiento', 'Superioridades numéricas básicas', 'MJ'),
    ('RFEF.TR.TO.IGU',  'RFEF.TR.TO', 'comportamiento', 'Igualdades numéricas', 'MJ'),
    ('RFEF.TR.TD',      'RFEF.TR',    'subprincipio',   'Transición defensiva', 'MJ'),
    ('RFEF.TR.TD.INF',  'RFEF.TR.TD', 'comportamiento', 'Inferioridades numéricas básicas', 'MJ'),
    ('RFEF.TR.TD.IGU',  'RFEF.TR.TD', 'comportamiento', 'Igualdades numéricas', 'MJ'),

    ('RFEF.ABP',        'RFEF',       'principio',      'Acciones a balón parado (ABP)', 'MJ'),
    ('RFEF.ABP.TIP',    'RFEF.ABP',   'subprincipio',   'Tipología y conceptos básicos (según situación en el campo, desarrollo y tipo de defensa)', 'MJ'),
    ('RFEF.ABP.OF',     'RFEF.ABP',   'subprincipio',   'ABP ofensivas: fundamentos de la estrategia y diseño de jugadas', 'MJ'),
    ('RFEF.ABP.DF',     'RFEF.ABP',   'subprincipio',   'Defensa de ABP (individual, zonal, mixta, alternativa)', 'MJ'),
    ('RFEF.ABP.FOR',    'RFEF.ABP',   'subprincipio',   'ABP en las etapas de formación: estructuras 1c1, 2c2 y 3c3 con sacador; sin especialización temprana', 'MJ'),

    ('RFEF.SE',         'RFEF',       'principio',      'Situaciones especiales del juego posicional', 'MJ'),
    ('RFEF.SE.A54',     'RFEF.SE',    'subprincipio',   'Ataque 5 contra 4', 'MJ'),
    ('RFEF.SE.A43',     'RFEF.SE',    'subprincipio',   'Ataque 4 contra 3', 'MJ'),
    ('RFEF.SE.D45',     'RFEF.SE',    'subprincipio',   'Defensa 4 contra 5', 'MJ'),
    ('RFEF.SE.D34',     'RFEF.SE',    'subprincipio',   'Defensa 3 contra 4', 'MJ'),

    ('RFEF.POR',        'RFEF',       'principio',      'Acciones del portero en relación con el juego colectivo', 'MJ'),
    ('RFEF.POR.OF',     'RFEF.POR',   'subprincipio',   'Acciones ofensivas del portero', 'MJ'),
    ('RFEF.POR.DF',     'RFEF.POR',   'subprincipio',   'Acciones defensivas del portero', 'MJ'),

    ('RFEF.GT',         'RFEF',       'principio',      'Aplicación de los gestos técnicos al juego', 'CJE'),
    ('RFEF.GT.OF',      'RFEF.GT',    'subprincipio',   'Gestos técnicos ofensivos (dominar espacialmente al defensor, asegurar la posesión)', 'CJE'),
    ('RFEF.GT.DF',      'RFEF.GT',    'subprincipio',   'Gestos técnicos defensivos', 'CJE')
  ) as t(codigo, padre, nivel, titulo, fuente)
  loop
    ref := 'RFEF Nacional B · ' || case r.fuente when 'CJE' then 'Conocer al Jugador y el Entorno' when 'MJ' then 'Módulo Jugadores' else 'Metodología y Didáctica' end;
    insert into contenido_metodologico (codigo, padre_id, nivel, titulo, estado, referencia, autor_id)
    values (r.codigo, (select id from contenido_metodologico where codigo = r.padre), r.nivel, r.titulo, 'pendiente_validacion', ref, null);
  end loop;
end $$;
