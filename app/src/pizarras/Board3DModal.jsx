import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpRight, Camera, Circle, Copy, Film, Layers, MousePointer2, Pause, Play, Plus, Redo2, Repeat, RotateCcw, Trash2, Undo2, Video, X,
} from 'lucide-react'
import { CAMERA_PRESETS, TacticsScene } from './board3d/TacticsScene.js'
import {
  FORMATIONS, FORMATION_IDS, addArrow, addKeyframeAfter, addPiece, applyFormation, createBoard, createPiece, movementsBetween,
  movePieceInKeyframe, positionsAt, removeKeyframe, removePiece, timeOfKeyframe, totalDuration, KIND_LABEL,
} from './board3d/boardModel.js'

const fileSafe = (s) => String(s || 'pizarra').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'pizarra'

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

// Pizarra tactica 3D: pista a escala real, sistemas, fotogramas con animacion, flechas y exportacion.
export default function Board3DModal({ boards, onChange, onClose, projectName }) {
  const boxRef = useRef(null)
  const sceneRef = useRef(null)
  const [activeId, setActiveId] = useState(boards[0]?.id || null)
  const [kf, setKf] = useState(0)
  const [selectedId, setSelectedId] = useState(null)
  const [tool, setTool] = useState('move')
  const [playing, setPlaying] = useState(false)
  const [time, setTime] = useState(0)
  const [zones, setZones] = useState(false)
  const [trails, setTrails] = useState(true)
  const [view, setView] = useState('tribuna')
  const [msg, setMsg] = useState('')
  const [recording, setRecording] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [loop, setLoop] = useState(false)
  const [, setTick] = useState(0)
  const hist = useRef({ past: [], future: [] })

  const board = boards.find((b) => b.id === activeId) || null
  const latest = useRef({})
  latest.current = { boards, board, kf, onChange, speed, loop }

  // Todo cambio de las pizarras pasa por aqui: guarda el estado anterior para poder deshacer
  const commit = useCallback((next) => {
    hist.current.past.push(latest.current.boards)
    if (hist.current.past.length > 100) hist.current.past.shift()
    hist.current.future = []
    latest.current.onChange(next)
    setTick((n) => n + 1)
  }, [])
  const undo = useCallback(() => {
    const prev = hist.current.past.pop()
    if (!prev) return
    hist.current.future.push(latest.current.boards)
    latest.current.onChange(prev)
    setTick((n) => n + 1)
  }, [])
  const redo = useCallback(() => {
    const next = hist.current.future.pop()
    if (!next) return
    hist.current.past.push(latest.current.boards)
    latest.current.onChange(next)
    setTick((n) => n + 1)
  }, [])

  // crea una primera pizarra si no hay ninguna (la 3D arranca con los dos equipos colocados)
  useEffect(() => {
    if (!boards.length) {
      const b = createBoard('Pizarra 1')
      onChange([b])
      setActiveId(b.id)
    } else if (!boards.some((b) => b.id === activeId)) setActiveId(boards[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boards.length])

  const update = useCallback((fn) => {
    const { boards: list, board: b } = latest.current
    if (!b) return
    const next = fn(b)
    commit(list.map((x) => (x.id === b.id ? next : x)))
  }, [commit])

  // ---- escena ----
  useEffect(() => {
    const scene = new TacticsScene(boxRef.current, {
      onSelect: (id) => setSelectedId(id),
      onMovePiece: (id, x, z) => update((b) => movePieceInKeyframe(b, latest.current.kf, id, x, z)),
      onArrow: (kind, from, to) => update((b) => addArrow(b, kind, from, to)),
    })
    sceneRef.current = scene
    return () => { scene.dispose(); sceneRef.current = null }
  }, [update])

  const kfCount = board?.keyframes.length || 1
  const kfSafe = Math.min(kf, kfCount - 1)
  useEffect(() => { if (kf !== kfSafe) setKf(kfSafe) }, [kf, kfSafe])

  // dibujar la pizarra (sin reproducir)
  useEffect(() => {
    const s = sceneRef.current
    if (!s || !board) return
    s.setBoard(board)
    s.setArrows(board.arrows)
    if (!playing) {
      const pos = {}
      const cur = board.keyframes[kfSafe]
      for (const p of board.pieces) pos[p.id] = { x: cur.pos[p.id]?.x ?? p.x, z: cur.pos[p.id]?.z ?? p.z, rot: positionsAt(board, timeOfKeyframe(board, kfSafe))[p.id]?.rot }
      s.setPositions(pos)
      setTime(timeOfKeyframe(board, kfSafe))
    }
    const last = board.keyframes.length - 1
    s.setTrails(trails ? movementsBetween(board, kfSafe < last ? kfSafe + 1 : kfSafe) : [])
    s.setSelected(selectedId)
  }, [board, kfSafe, playing, trails, selectedId])

  useEffect(() => { sceneRef.current?.setTool(tool) }, [tool])
  useEffect(() => { sceneRef.current?.setZonesVisible(zones) }, [zones])
  useEffect(() => { sceneRef.current?.setView(view) }, [view])

  // ---- reproduccion ----
  const total = board ? totalDuration(board) : 0
  const stopRef = useRef(null)
  const play = useCallback((from = 0, onEnd, { fixed = false } = {}) => {
    const s = sceneRef.current
    const b = latest.current.board
    if (!s || !b) return
    if (b.keyframes.length < 2) { setMsg('Añade un segundo fotograma y mueve las piezas para animar.'); return }
    setPlaying(true)
    setSelectedId(null)
    s.setSelected(null)
    s.setTrails([])
    const rate = fixed ? 1 : latest.current.speed
    const t0 = performance.now() - from / rate
    const T = totalDuration(b)
    let raf = 0
    let lastUi = 0
    const tick = () => {
      const t = Math.min(T, (performance.now() - t0) * rate)
      s.setPositions(positionsAt(b, t))
      if (t - lastUi > 40 || t >= T) { setTime(t); lastUi = t }
      if (t >= T) {
        if (!fixed && latest.current.loop) { play(0) ; return }
        setPlaying(false); stopRef.current = null; onEnd?.(); return
      }
      raf = requestAnimationFrame(tick)
    }
    stopRef.current = () => { cancelAnimationFrame(raf); setPlaying(false); stopRef.current = null }
    raf = requestAnimationFrame(tick)
  }, [])
  useEffect(() => () => stopRef.current?.(), [])

  const scrub = (t) => {
    if (!board) return
    stopRef.current?.()
    setTime(t)
    sceneRef.current?.setPositions(positionsAt(board, t))
  }

  // ---- exportar ----
  async function exportPng() {
    const blob = await sceneRef.current.snapshot()
    saveBlob(blob, `${fileSafe(board.name)}_3D.png`)
    setMsg('Imagen guardada (la vista actual).')
  }

  function exportVideo() {
    const s = sceneRef.current
    if (!s || !board || board.keyframes.length < 2) { setMsg('Para grabar un vídeo hacen falta al menos 2 fotogramas.'); return }
    if (typeof MediaRecorder === 'undefined' || !s.canvas.captureStream) { setMsg('Tu navegador no permite grabar vídeo (usa Chrome o Edge).'); return }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))
    const rec = new MediaRecorder(s.canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 8_000_000 })
    const chunks = []
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    rec.onstop = () => {
      setRecording(false)
      saveBlob(new Blob(chunks, { type: 'video/webm' }), `${fileSafe(board.name)}_3D.webm`)
      setMsg('Vídeo grabado en tiempo real (WebM).')
    }
    setRecording(true)
    setMsg('Grabando la animación en tiempo real…')
    rec.start()
    play(0, () => setTimeout(() => rec.stop(), 250), { fixed: true })
  }

  // ---- acciones de pizarra ----
  const patchBoard = (patch) => update((b) => ({ ...b, ...patch }))
  const selected = board?.pieces.find((p) => p.id === selectedId) || null

  function newPiece(kind, team) {
    update((b) => {
      const n = b.pieces.filter((p) => p.team === team && p.kind === 'player').length + 2
      const piece = createPiece(kind, team, team === 'b' ? 3 : -3, 0, kind === 'player' ? n : kind === 'gk' ? 1 : null)
      setSelectedId(piece.id)
      return movePieceInKeyframe(addPiece(b, piece), 0, piece.id, piece.x, piece.z)
    })
  }

  function setFormation(team, f) {
    update((b) => {
      const moved = applyFormation(b, team, f)
      let out = b
      for (const p of moved) {
        const old = b.pieces.find((q) => q.id === p.id)
        if (old && (old.x !== p.x || old.z !== p.z)) out = movePieceInKeyframe(out, kfSafe, p.id, p.x, p.z)
      }
      return out
    })
  }

  function addBoard() {
    const nb = createBoard(`Pizarra ${boards.length + 1}`)
    commit([...boards, nb])
    setActiveId(nb.id)
    setKf(0)
  }
  function dupBoard() {
    if (!board) return
    const copy = JSON.parse(JSON.stringify(board))
    copy.id = `${board.id}-c${Date.now().toString(36)}`
    copy.name = `${board.name} (copia)`
    commit([...boards, copy])
    setActiveId(copy.id)
  }
  function delBoard() {
    if (!board || !window.confirm(`¿Borrar la pizarra «${board.name}»?`)) return
    const rest = boards.filter((b) => b.id !== board.id)
    commit(rest)
    setActiveId(rest[0]?.id || null)
    setKf(0)
  }

  useEffect(() => {
    function onKey(e) {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
      if (e.key === 'Escape') { onClose(); e.stopPropagation() }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && latest.current.board && selectedRef.current) {
        e.preventDefault()
        update((b) => removePiece(b, selectedRef.current))
        setSelectedId(null)
      }
      if (e.code === 'Space') { e.preventDefault(); if (stopRef.current) stopRef.current(); else play(0) }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, play, update, undo, redo])
  const selectedRef = useRef(null)
  selectedRef.current = selectedId

  const kfList = useMemo(() => board?.keyframes || [], [board])

  if (!board) return <div className="lm-b3d" />

  return (
    <div className="lm-b3d" role="dialog" aria-label="Pizarra táctica 3D">
      <div className="lm-b3d-top">
        <strong>Pizarra táctica 3D</strong>
        <select className="lm-select" value={board.id} onChange={(e) => { setActiveId(e.target.value); setKf(0); setSelectedId(null) }}>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <input className="lm-input lm-b3d-name" value={board.name} onChange={(e) => patchBoard({ name: e.target.value })} title="Nombre de la pizarra" />
        <button className="lm-icon-btn" onClick={addBoard} title="Pizarra nueva"><Plus size={16} /></button>
        <button className="lm-icon-btn" onClick={dupBoard} title="Duplicar esta pizarra"><Copy size={16} /></button>
        <button className="lm-icon-btn lm-icon-btn-danger" onClick={delBoard} title="Borrar esta pizarra"><Trash2 size={16} /></button>
        <button className="lm-icon-btn" disabled={!hist.current.past.length} onClick={undo} title="Deshacer (Ctrl+Z)"><Undo2 size={16} /></button>
        <button className="lm-icon-btn" disabled={!hist.current.future.length} onClick={redo} title="Rehacer (Ctrl+Mayús+Z)"><Redo2 size={16} /></button>
        <span className="lm-b3d-sp" />
        <button className="lm-btn lm-btn-sm" onClick={exportPng} title="Guarda la vista actual como imagen"><Camera size={14} /> Imagen</button>
        <button className="lm-btn lm-btn-sm lm-btn-primary" disabled={recording} onClick={exportVideo} title="Graba la animación en tiempo real (WebM)"><Video size={14} /> {recording ? 'Grabando…' : 'Vídeo'}</button>
        <button className="lm-icon-btn" onClick={onClose} title="Cerrar (Esc)"><X size={18} /></button>
      </div>

      <div className="lm-b3d-body">
        <aside className="lm-b3d-side">
          <h4>Herramientas</h4>
          <div className="lm-b3d-tools">
            <button className={tool === 'move' ? 'on' : ''} onClick={() => setTool('move')} title="Mover y seleccionar piezas (arrastra una pieza). Girar la vista: arrastra el suelo; zoom: rueda; desplazar: botón derecho"><MousePointer2 size={16} /> Mover</button>
            <button className={tool === 'arrow-player' ? 'on' : ''} onClick={() => setTool('arrow-player')} title="Flecha de movimiento: arrastra sobre la pista"><ArrowUpRight size={16} /> Movimiento</button>
            <button className={tool === 'arrow-ball' ? 'on lm-b3d-ball' : ''} onClick={() => setTool('arrow-ball')} title="Flecha de pase / balón: arrastra sobre la pista"><Circle size={16} /> Pase</button>
          </div>
          {board.arrows.length > 0 && (
            <button className="lm-btn lm-btn-sm lm-btn-ghost" onClick={() => patchBoard({ arrows: [] })}><Trash2 size={12} /> Borrar las {board.arrows.length} flechas</button>
          )}

          <h4>Cámara</h4>
          <div className="lm-b3d-views">
            {Object.entries(CAMERA_PRESETS).map(([id, v]) => (
              <button key={id} className={view === id ? 'on' : ''} onClick={() => { setView(id); sceneRef.current?.setView(id) }}>{v.label}</button>
            ))}
          </div>
          <label className="lm-teletb-check"><input type="checkbox" checked={zones} onChange={(e) => setZones(e.target.checked)} /> <Layers size={12} /> Zonas 1-2-3 del modelo de juego</label>
          <label className="lm-teletb-check"><input type="checkbox" checked={trails} onChange={(e) => setTrails(e.target.checked)} /> Mostrar el siguiente movimiento</label>

          <h4>Colocar equipo</h4>
          {['a', 'b'].map((t) => (
            <div key={t} className="lm-b3d-team">
              <input type="color" value={board.teams[t].color} onChange={(e) => patchBoard({ teams: { ...board.teams, [t]: { ...board.teams[t], color: e.target.value } } })} title="Color de la camiseta" />
              <input className="lm-input" value={board.teams[t].name} onChange={(e) => patchBoard({ teams: { ...board.teams, [t]: { ...board.teams[t], name: e.target.value } } })} />
              <select className="lm-select" value="" onChange={(e) => e.target.value && setFormation(t, e.target.value)} title="Colocar a este equipo en un sistema (en el fotograma actual)">
                <option value="">Sistema…</option>
                {FORMATION_IDS.map((f) => <option key={f} value={f}>{FORMATIONS[f].label}</option>)}
              </select>
            </div>
          ))}
          <h4>Añadir pieza</h4>
          <div className="lm-b3d-add">
            <button onClick={() => newPiece('player', 'a')}>+ Jugador {board.teams.a.name.slice(0, 8)}</button>
            <button onClick={() => newPiece('player', 'b')}>+ Jugador {board.teams.b.name.slice(0, 8)}</button>
            <button onClick={() => newPiece('gk', 'a')}>+ Portero A</button>
            <button onClick={() => newPiece('gk', 'b')}>+ Portero B</button>
            <button onClick={() => newPiece('ball')}>+ Balón</button>
            <button onClick={() => newPiece('cone')}>+ Cono</button>
          </div>

          {selected && (
            <div className="lm-b3d-sel">
              <h4>{KIND_LABEL[selected.kind]} seleccionado</h4>
              {(selected.kind === 'player' || selected.kind === 'gk') && (
                <>
                  <label>Dorsal <input className="lm-input lm-input-num" type="number" min={0} max={99} value={selected.number ?? ''} onChange={(e) => update((b) => ({ ...b, pieces: b.pieces.map((p) => (p.id === selected.id ? { ...p, number: e.target.value === '' ? null : Number(e.target.value) } : p)) }))} /></label>
                  <label>Equipo
                    <select className="lm-select" value={selected.team} onChange={(e) => update((b) => ({ ...b, pieces: b.pieces.map((p) => (p.id === selected.id ? { ...p, team: e.target.value } : p)) }))}>
                      <option value="a">{board.teams.a.name}</option>
                      <option value="b">{board.teams.b.name}</option>
                    </select>
                  </label>
                </>
              )}
              <button className="lm-btn lm-btn-sm lm-btn-danger" onClick={() => { update((b) => removePiece(b, selected.id)); setSelectedId(null) }}><Trash2 size={12} /> Quitar pieza (Supr)</button>
            </div>
          )}
          {msg && <p className="lm-b3d-msg">{msg}</p>}
        </aside>

        <div className="lm-b3d-canvas" ref={boxRef} />
      </div>

      <div className="lm-b3d-bottom">
        <button className="lm-btn lm-btn-primary" onClick={() => (playing ? stopRef.current?.() : play(0))} title="Reproducir la animación (Espacio)">
          {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Parar' : 'Reproducir'}
        </button>
        <button className="lm-icon-btn" onClick={() => { stopRef.current?.(); setKf(0); scrub(0) }} title="Volver al principio"><RotateCcw size={15} /></button>
        <input className="lm-b3d-scrub" type="range" min={0} max={Math.max(1, total)} value={Math.min(time, total)} onChange={(e) => scrub(Number(e.target.value))} />
        <select className="lm-select lm-b3d-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title="Velocidad de la reproducción (el vídeo exportado siempre va a 1×)">
          {[0.25, 0.5, 1, 1.5, 2].map((v) => <option key={v} value={v}>{v}×</option>)}
        </select>
        <button className={`lm-icon-btn ${loop ? 'lm-icon-btn-on' : ''}`} onClick={() => setLoop((l) => !l)} title="Repetir la animación en bucle"><Repeat size={15} /></button>
        <span className="lm-b3d-time">{(time / 1000).toFixed(1)} / {(total / 1000).toFixed(1)} s</span>
        <span className="lm-b3d-kfs">
          <Film size={13} />
          {kfList.map((k, i) => (
            <button key={k.id} className={i === kfSafe ? 'on' : ''} onClick={() => { stopRef.current?.(); setKf(i) }} title={i === 0 ? 'Posición inicial' : `Posición ${i + 1}`}>{i + 1}</button>
          ))}
          <button className="lm-b3d-add-kf" onClick={() => { update((b) => addKeyframeAfter(b, kfSafe)); setKf(kfSafe + 1) }} title="Nuevo fotograma a partir de este: mueve las piezas para marcar el siguiente momento"><Plus size={13} /> Fotograma</button>
          {kfCount > 1 && <button onClick={() => { update((b) => removeKeyframe(b, kfSafe)); setKf(Math.max(0, kfSafe - 1)) }} title="Quitar este fotograma"><Trash2 size={12} /></button>}
          {kfSafe > 0 && (
            <label className="lm-b3d-dur" title="Cuánto tarda en llegar a este fotograma desde el anterior">
              tarda <input className="lm-input lm-input-num" type="number" min={0.3} max={20} step={0.1} value={(kfList[kfSafe].durationMs / 1000).toFixed(1)}
                onChange={(e) => update((b) => ({ ...b, keyframes: b.keyframes.map((k, i) => (i === kfSafe ? { ...k, durationMs: Math.max(300, Number(e.target.value) * 1000 || 1600) } : k)) }))} /> s
            </label>
          )}
        </span>
      </div>
    </div>
  )
}
