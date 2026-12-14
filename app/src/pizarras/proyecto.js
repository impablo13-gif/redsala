// Documento que agrupa las pizarras (2D, porteros y 3D). Adaptado de model.js de Atalaya (noia-longomatch): solo la parte de pizarras.
import { normalizeBoards } from './board3d/boardModel.js'
import { splitBoards2d } from './board2d/boardModel.js'

export function createProject(name = 'Pizarras') {
  return {
    id: (globalThis.crypto?.randomUUID?.() ?? 'p' + Date.now().toString(36)),
    name,
    createdAt: Date.now(),
    boards2d: [],   // pizarras 2D: fichas y muñecos articulados
    boardsGk: [],   // pizarras de porteros: plano de portería frontal/cenital con goles y paradas (mismo formato que boards2d)
    boards3d: [],   // pizarras tácticas 3D
  }
}

// Completa con valores por defecto lo que falte y descarta lo corrupto: abre sin pérdida documentos de versiones anteriores.
export function normalizeProject(p) {
  return { ...p, ...splitBoards2d(p.boards2d, p.boardsGk), boards3d: normalizeBoards(p.boards3d) }
}
