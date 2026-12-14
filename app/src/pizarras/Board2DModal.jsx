import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import {
  ArrowUpRight, Camera, Copy, Film, FlipHorizontal2, Pause, Play, Plus, Redo2, Repeat, Square, Trash2, Type, Undo2, X, MousePointer2, ChevronsUp, ChevronsDown, RotateCcw, Video,
} from 'lucide-react'
import {
  ARROW_KINDS, BACKGROUNDS, BOARD_MODES, FIN_GRIDS, GOAL_GRIDS, finishingStats, TOKEN_STYLES, TOKEN_STYLE_IDS, addItem, applyPosePreset, arrowControl, createBoard, createItem, createPuppet,
  addFrameAfter, angleToward, applyFrame, duplicateItem, moveInStack, moveItemTo, removeFrame, removeItem, rotateItemTo, setFrameDuration, setPuppetPose, stateAt, syncFrame,
  timeOfFrame, totalDuration, updateItem,
} from './board2d/boardModel.js'
import { DEFAULT_POSE, POSES, POSE_IDS, mirrorPose, solveHandle } from './board2d/puppet.js'
import { CourtBackground, FinishZones, ItemShape, StaticBoard, itemTransform } from './board2d/render.jsx'

const fileSafe = (s) => String(s || 'pizarra').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w\- ]+/g, '').trim().replace(/\s+/g, '_').slice(0, 50) || 'pizarra'

function saveBlob(blob, name) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1500)
}

const TOOLS = [
  { id: 'select', label: 'Mover', icon: MousePointer2 },
  ...Object.entries(ARROW_KINDS).map(([k, v]) => ({ id: `arrow:${k}`, label: v.label, icon: ArrowUpRight })),
  { id: 'zone', label: 'Zona', icon: Square },
  { id: 'text', label: 'Texto', icon: Type },
]

// Pizarra 2D y Pizarra Porteros (mismo editor, dos modos): fichas de varios estilos, balon, marcas, flechas, zonas,
// textos y muñecos articulados. El modo «porteros» trabaja sobre el plano de porteria (frontal o cenital).
export default function Board2DModal({ boards, onChange, onClose, mode = '2d' }) {
  const gk = mode === 'porteros'
  const modeCfg = BOARD_MODES[mode] || BOARD_MODES['2d']
  const svgRef = useRef(null)
  const [activeId, setActiveId] = useState(boards[0]?.id || null)
  const [selectedId, setSelectedId] = useState(null)
  const [tool, setTool] = useState('select')
  const [tokenStyle, setTokenStyle] = useState('partida')
  const [live, setLive] = useState(null) // tablero en edicion durante un gesto (sin historial)
  const [, setTick] = useState(0)
  const [msg, setMsg] = useState('')
  const [frameIdx, setFrameIdx] = useState(0)
  const [preview, setPreview] = useState(null) // instante (ms) que se esta viendo al reproducir o arrastrar la barra
  const [playing, setPlaying] = useState(false)
  const [speed, setSpeed] = useState(1)
  const [loop, setLoop] = useState(false)
  const [recording, setRecording] = useState(false)
  const stopRef = useRef(null)
  const drag = useRef(null)
  const hist = useRef({ past: [], future: [] })

  const stored = boards.find((b) => b.id === activeId) || null
  const board = live || stored
  const latest = useRef({})
  latest.current = { boards, stored, board, onChange, tool, selectedId, tokenStyle, frameIdx, speed, loop }

  useEffect(() => {
    if (!boards.length) {
      const b = createBoard('Pizarra 1', modeCfg.defaultBg)
      onChange([b])
      setActiveId(b.id)
    } else if (!boards.some((b) => b.id === activeId)) setActiveId(boards[0].id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [boards.length])

  // ---- historial deshacer / rehacer (de todo el conjunto de pizarras) ----
  const commit = useCallback((next) => {
    hist.current.past.push(latest.current.boards)
    if (hist.current.past.length > 100) hist.current.past.shift()
    hist.current.future = []
    latest.current.onChange(next)
    setTick((n) => n + 1)
  }, [])
  const commitBoard = useCallback((nb) => {
    const { boards: list, stored: s, frameIdx: fi } = latest.current
    if (!s) return
    setPreview(null)
    // si hay animacion, lo que se edita se anota en el fotograma activo
    commit(list.map((b) => (b.id === s.id ? (nb.frames?.length ? syncFrame(nb, fi) : nb) : b)))
  }, [commit])
  const undo = useCallback(() => {
    const prev = hist.current.past.pop()
    if (!prev) return
    hist.current.future.push(latest.current.boards)
    latest.current.onChange(prev)
    setSelectedId(null)
    setTick((n) => n + 1)
  }, [])
  const redo = useCallback(() => {
    const next = hist.current.future.pop()
    if (!next) return
    hist.current.past.push(latest.current.boards)
    latest.current.onChange(next)
    setSelectedId(null)
    setTick((n) => n + 1)
  }, [])

  const view = board ? BACKGROUNDS[board.bg].view : BACKGROUNDS.pista.view
  const selected = board?.items.find((i) => i.id === selectedId) || null
  const shownItems = board && preview != null ? stateAt(board, preview) : board?.items || []
  const frames = stored?.frames || []
  const total = stored ? totalDuration(stored) : 0

  // ---- coordenadas ----
  const toBoard = (e) => {
    const svg = svgRef.current
    const pt = svg.createSVGPoint()
    pt.x = e.clientX
    pt.y = e.clientY
    const p = pt.matrixTransform(svg.getScreenCTM().inverse())
    return { x: p.x, y: p.y }
  }
  const toLocal = (it, p) => ({ x: (p.x - it.x) / (it.scale * (it.flip ? -1 : 1)), y: (p.y - it.y) / it.scale })

  // ---- gestos ----
  function capture(e) {
    try { svgRef.current.setPointerCapture(e.pointerId) } catch { /* puntero sintetico */ }
  }

  function onItemDown(e, it) {
    if (latest.current.tool !== 'select') return
    e.stopPropagation()
    capture(e)
    setSelectedId(it.id)
    const p = toBoard(e)
    const anchor = it.type === 'arrow' ? { x: (it.from.x + it.to.x) / 2, y: (it.from.y + it.to.y) / 2 } : { x: it.x, y: it.y }
    drag.current = { kind: 'move', id: it.id, dx: anchor.x - p.x, dy: anchor.y - p.y, moved: false, base: latest.current.stored }
  }

  function onHandleDown(e, it, handle) {
    e.stopPropagation()
    capture(e)
    drag.current = { kind: 'joint', id: it.id, handle, moved: false, base: latest.current.stored }
  }
  function onArrowHandleDown(e, it, which) {
    e.stopPropagation()
    capture(e)
    drag.current = { kind: 'arrowEnd', id: it.id, which, moved: false, base: latest.current.stored }
  }
  function onRotateDown(e, it) {
    e.stopPropagation()
    capture(e)
    drag.current = { kind: 'rotate', id: it.id, moved: false, base: latest.current.stored }
  }
  function onZoneHandleDown(e, it) {
    e.stopPropagation()
    capture(e)
    drag.current = { kind: 'zoneSize', id: it.id, moved: false, base: latest.current.stored }
  }

  function onBgDown(e) {
    const { tool: t, stored: s } = latest.current
    if (!s) return
    const p = toBoard(e)
    if (t === 'select') { setSelectedId(null); return }
    capture(e)
    if (t.startsWith('arrow:')) {
      const item = createItem('arrow', { kind: t.slice(6), from: p, to: p })
      drag.current = { kind: 'newArrow', id: item.id, moved: false, base: s, item }
      setLive(addItem(s, item))
    } else if (t === 'zone') {
      const item = createItem('zone', { x: p.x, y: p.y, w: 0.1, h: 0.1 })
      drag.current = { kind: 'newZone', id: item.id, moved: false, base: s, item }
      setLive(addItem(s, item))
    } else if (t === 'text') {
      const item = createItem('text', { x: p.x, y: p.y, text: 'Texto' })
      commitBoard(addItem(s, item))
      setSelectedId(item.id)
      setTool('select')
    }
  }

  function onMove(e) {
    const d = drag.current
    if (!d) return
    const p = toBoard(e)
    const base = d.base
    d.moved = true
    const it = base.items.find((x) => x.id === d.id) || d.item
    if (d.kind === 'move') setLive(moveItemTo(base, d.id, p.x + d.dx, p.y + d.dy))
    else if (d.kind === 'joint') setLive(setPuppetPose(base, d.id, solveHandle(it.pose, d.handle, toLocal(it, p)), null))
    else if (d.kind === 'arrowEnd') {
      if (d.which === 'bend') {
        const dx = it.to.x - it.from.x
        const dy = it.to.y - it.from.y
        const len2 = dx * dx + dy * dy || 1
        const mx = (it.from.x + it.to.x) / 2
        const my = (it.from.y + it.to.y) / 2
        // el punto de control se proyecta sobre la normal: bend = componente / longitud^2
        const bend = ((p.x - mx) * -dy + (p.y - my) * dx) / len2
        setLive(updateItem(base, d.id, { bend: Math.max(-1.5, Math.min(1.5, bend * 2)) }))
      } else setLive(updateItem(base, d.id, { [d.which]: p }))
    } else if (d.kind === 'rotate') {
      // pasos de 7,5 grados; con Mayus se gira libremente
      setLive(rotateItemTo(base, d.id, angleToward(it, p), e.shiftKey ? 0 : Math.PI / 24))
    } else if (d.kind === 'zoneSize') setLive(updateItem(base, d.id, { w: p.x - it.x, h: p.y - it.y }))
    else if (d.kind === 'newArrow') setLive(addItem(base, { ...d.item, to: e.shiftKey ? snap(d.item.from, p) : p }))
    else if (d.kind === 'newZone') setLive(addItem(base, { ...d.item, w: p.x - d.item.x, h: p.y - d.item.y }))
  }

  function onUp(e) {
    try { svgRef.current.releasePointerCapture(e.pointerId) } catch { /* ya liberado */ }
    const d = drag.current
    drag.current = null
    if (!d) return
    const cur = latest.current.board
    if (d.kind === 'newArrow' || d.kind === 'newZone') {
      const it = cur?.items.find((x) => x.id === d.id)
      const tiny = !it || (d.kind === 'newArrow' ? Math.hypot(it.to.x - it.from.x, it.to.y - it.from.y) < 0.8 : Math.hypot(it.w, it.h) < 0.8)
      setLive(null)
      if (!tiny) { commitBoard(cur); setSelectedId(d.id) }
      return
    }
    setLive(null)
    if (d.moved && cur) commitBoard(cur)
  }

  const snap = (a, b) => {
    const ang = Math.round(Math.atan2(b.y - a.y, b.x - a.x) / (Math.PI / 4)) * (Math.PI / 4)
    const len = Math.hypot(b.x - a.x, b.y - a.y)
    return { x: a.x + Math.cos(ang) * len, y: a.y + Math.sin(ang) * len }
  }

  // ---- añadir elementos ----
  function place(item) {
    const s = latest.current.stored
    const n = s.items.length
    const [vx, vy, vw, vh] = BACKGROUNDS[s.bg].view
    let x = vx + vw / 2 + ((n % 5) - 2) * 2.3
    let y = vy + vh / 2 + (Math.floor(n / 5) % 4) * 2.4 - 3
    if (s.bg === 'porteria') {
      // en el plano frontal de la porteria: el muñeco centrado sobre el suelo y las marcas de tiro DENTRO del marco (3 x 2 m)
      const shots = s.items.filter((i) => i.type === 'mark' && (i.style === 'gol' || i.style === 'parada')).length
      const puppets = s.items.filter((i) => i.type === 'puppet').length
      if (item.type === 'puppet') { x = [0, -2.2, 2.2, -3, 3][puppets % 5]; y = item.y }
      else if (item.type === 'mark' && (item.style === 'gol' || item.style === 'parada')) { x = -1.1 + (shots % 3) * 1.1; y = -0.4 - (Math.floor(shots / 3) % 3) * 0.6 }
      else { x = ((n % 5) - 2) * 1.2; y = -1 }
    } else if (s.bg === 'lateral') {
      // de perfil: x = distancia a la linea de fondo (m) e y = altura (negativa hacia arriba); lo nuevo arranca a 6 m del fondo
      const shots = s.items.filter((i) => i.type === 'mark' && (i.style === 'gol' || i.style === 'parada')).length
      if (item.type === 'mark' && (item.style === 'gol' || item.style === 'parada')) { x = 6 + (shots % 4) * 1.5; y = -0.6 - (Math.floor(shots / 4) % 3) * 0.6 }
      else if (item.type === 'ball') { x = 6; y = -0.2 }
      else { x = 2 + (n % 6) * 1.6; y = -1.2 }
    } else if (item.type === 'shotangle') { x = item.x; y = item.y }
    const placed = item.type === 'arrow' ? item : { ...item, x, y }
    commitBoard(addItem(s, placed))
    setSelectedId(placed.id)
    setTool('select')
  }
  const addToken = (team, gk = false) => place(createItem('token', { style: latest.current.tokenStyle, team, gk, number: gk ? 1 : null }))
  const addPuppet = (role, team) => {
    const s = latest.current.stored
    place(createPuppet(s.bg, role, team, 0))
  }

  // ---- animacion por fotogramas ----
  const goFrame = (i) => {
    const { boards: list, stored: s } = latest.current
    stopRef.current?.()
    setPreview(null)
    setSelectedId(null)
    setFrameIdx(i)
    latest.current.onChange(list.map((b) => (b.id === s.id ? applyFrame(b, i) : b))) // cambiar de fotograma no es un paso del historial
  }
  const newFrame = () => {
    const s = latest.current.stored
    const at = s.frames?.length ? latest.current.frameIdx : 0
    commitBoard(addFrameAfter(s, at))
    setFrameIdx(s.frames?.length ? at + 1 : 1)
  }
  const dropFrame = () => {
    const { boards: list, stored: s, frameIdx: fi } = latest.current
    const rest = removeFrame(s, fi)
    const next = Math.max(0, Math.min(fi, (rest.frames?.length || 1) - 1))
    commit(list.map((b) => (b.id === s.id ? (rest.frames?.length ? applyFrame(rest, next) : rest) : b)))
    setFrameIdx(next)
  }
  const play = useCallback((fixed = false, onEnd) => {
    const s = latest.current.stored
    if (!s || (s.frames?.length || 0) < 2) { setMsg('Añade un segundo fotograma y mueve piezas o cambia poses para animar.'); return }
    setPlaying(true)
    setSelectedId(null)
    const T = totalDuration(s)
    const rate = fixed ? 1 : latest.current.speed
    const start = performance.now()
    let raf = 0
    const tick = () => {
      const t = Math.min(T, (performance.now() - start) * rate)
      setPreview(t)
      if (t >= T) {
        if (!fixed && latest.current.loop) { play(false); return }
        setPlaying(false); setPreview(null); stopRef.current = null; onEnd?.(); return
      }
      raf = requestAnimationFrame(tick)
    }
    stopRef.current = () => { cancelAnimationFrame(raf); setPlaying(false); setPreview(null); stopRef.current = null }
    raf = requestAnimationFrame(tick)
  }, [])
  useEffect(() => () => stopRef.current?.(), [])
  const scrub = (t) => { stopRef.current?.(); setPreview(t) }

  // Video WebM de la animacion: cada fotograma se dibuja como SVG sobre un lienzo y se graba en tiempo real
  async function exportVideo() {
    const s = latest.current.stored
    if (!s || (s.frames?.length || 0) < 2) { setMsg('Para grabar un vídeo hacen falta al menos 2 fotogramas.'); return }
    if (typeof MediaRecorder === 'undefined') { setMsg('Tu navegador no permite grabar vídeo (usa Chrome o Edge).'); return }
    stopRef.current?.()
    const [, , vw, vh] = BACKGROUNDS[s.bg].view
    const W = 1280
    const H = Math.round((W * vh) / vw)
    const canvas = document.createElement('canvas')
    canvas.width = W
    canvas.height = H
    const ctx = canvas.getContext('2d')
    const draw = async (t) => {
      const svg = renderToStaticMarkup(<StaticBoard board={s} items={stateAt(s, t)} view={BACKGROUNDS[s.bg].view} width={W} height={H} />)
      const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }))
      try {
        const img = new Image()
        img.src = url
        await img.decode()
        ctx.drawImage(img, 0, 0, W, H)
      } finally { URL.revokeObjectURL(url) }
    }
    await draw(0)
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'].find((m) => MediaRecorder.isTypeSupported(m))
    const rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6_000_000 })
    const chunks = []
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data) }
    rec.onstop = () => { setRecording(false); saveBlob(new Blob(chunks, { type: 'video/webm' }), `${fileSafe(s.name)}_2D.webm`); setMsg('Vídeo grabado (WebM).') }
    setRecording(true)
    setMsg('Grabando la animación…')
    rec.start()
    const T = totalDuration(s)
    const t0 = performance.now()
    let busy = false
    const tick = async () => {
      const t = Math.min(T, performance.now() - t0)
      if (!busy) { busy = true; await draw(t); busy = false }
      if (t >= T) { await draw(T); setTimeout(() => rec.stop(), 300) } else requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  }

  // ---- teclado ----
  useEffect(() => {
    function onKey(e) {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return
      const ctrl = e.ctrlKey || e.metaKey
      if (e.key === 'Escape') { onClose(); e.stopPropagation(); return }
      if (e.code === 'Space') { e.preventDefault(); if (stopRef.current) stopRef.current(); else play(); return }
      if (ctrl && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return }
      if (ctrl && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); return }
      if ((e.key === 'Delete' || e.key === 'Backspace') && latest.current.selectedId) {
        e.preventDefault()
        commitBoard(removeItem(latest.current.stored, latest.current.selectedId))
        setSelectedId(null)
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose, undo, redo, commitBoard, play])

  // ---- exportar PNG ----
  async function exportPng() {
    const svg = svgRef.current
    const [, , vw, vh] = view
    const W = 2200
    const H = Math.round((W * vh) / vw)
    const clone = svg.cloneNode(true)
    clone.querySelectorAll('[data-ui]').forEach((n) => n.remove())
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
    clone.setAttribute('width', W)
    clone.setAttribute('height', H)
    const url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(clone)], { type: 'image/svg+xml;charset=utf-8' }))
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      const c = document.createElement('canvas')
      c.width = W
      c.height = H
      c.getContext('2d').drawImage(img, 0, 0, W, H)
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'))
      saveBlob(blob, `${fileSafe(board.name)}_2D.png`)
      setMsg('Imagen guardada.')
    } catch (err) {
      setMsg('No se pudo generar la imagen: ' + (err?.message || err))
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  // ---- gestion de pizarras ----
  function addBoard() {
    const b = createBoard(`Pizarra ${boards.length + 1}`, board?.bg || modeCfg.defaultBg)
    commit([...boards, b])
    setActiveId(b.id)
    setSelectedId(null)
  }
  function dupBoard() {
    const copy = JSON.parse(JSON.stringify(stored))
    copy.id = `${stored.id}-c${Date.now().toString(36)}`
    copy.name = `${stored.name} (copia)`
    commit([...boards, copy])
    setActiveId(copy.id)
  }
  function delBoard() {
    if (!window.confirm(`¿Borrar la pizarra «${stored.name}»?`)) return
    const rest = boards.filter((b) => b.id !== stored.id)
    commit(rest)
    setActiveId(rest[0]?.id || null)
  }

  const patch = (p) => commitBoard(updateItem(stored, selectedId, p))
  const hasPast = hist.current.past.length > 0
  const hasFuture = hist.current.future.length > 0
  const poseGroups = useMemo(() => ({ gk: POSE_IDS.filter((id) => POSES[id].kind === 'gk'), player: POSE_IDS.filter((id) => POSES[id].kind === 'player') }), [])

  if (!board) return <div className="lm-b3d" />
  const teams = board.teams

  const fichasBlock = (
    <>
          <h4>Fichas (vistas desde arriba)</h4>
          <select className="lm-select" value={tokenStyle} onChange={(e) => { setTokenStyle(e.target.value); if (selected?.type === 'token') patch({ style: e.target.value }) }} title="Estilo de ficha">
            {TOKEN_STYLE_IDS.map((s) => <option key={s} value={s}>{TOKEN_STYLES[s].label}</option>)}
          </select>
          <div className="lm-b3d-add">
            <button onClick={() => addToken('a')}>+ {teams.a.name.slice(0, 9)}</button>
            <button onClick={() => addToken('b')}>+ {teams.b.name.slice(0, 9)}</button>
            <button onClick={() => addToken('n')}>+ Neutral</button>
            <button onClick={() => addToken('a', true)}>+ Portero A</button>
            <button onClick={() => addToken('b', true)}>+ Portero B</button>
            <button onClick={() => place(createItem('ball'))}>+ Balón</button>
            <button onClick={() => place(createItem('mark', { style: 'dot' }))}>+ Punto</button>
            <button onClick={() => place(createItem('mark', { style: 'cone' }))}>+ Cono</button>
          </div>

    </>
  )
  const FIN_SIDE = BACKGROUNDS[board.bg]?.goalSide || 0 // vistas de pista con porteria a un lado: admiten zonas de finalizacion
  const finStats = FIN_SIDE ? finishingStats(board.items, stored.finGrid || 'none', FIN_SIDE * 20) : null
  const goalBlock = (
    <>
          <h4>Plano de portería: goles y paradas</h4>
          <p className="lm-b3d-hint">
            {stored.bg === 'porteria' && <>Vista <strong>frontal</strong> (3 × 2 m con medidas y zonas de tiro): coloca al muñeco y marca <strong>por dónde entra</strong> cada gol o dónde para el portero.</>}
            {stored.bg === 'lateral' && <>Vista <strong>lateral</strong>: perfil de la portería con distancias (6 m = área, 10 m = 2.º penalti) y alturas. Úsala con balón, marcas, flechas de tiro y textos para dibujar la trayectoria y la altura; los muñecos son de frente y aquí no encajan.</>}
            {FIN_SIDE !== 0 && <>Vista de <strong>pista</strong>: marca <strong>de dónde sale</strong> cada tiro. Activa las zonas de finalización para contar goles y paradas por zona.</>}
            {' '}El fondo se cambia arriba, en el selector.
          </p>
          {FIN_SIDE !== 0 && (
            <>
              <label className="lm-b2d-line">Zonas de finalización
                <select className="lm-select" value={stored.finGrid || 'none'} onChange={(e) => commitBoard({ ...stored, finGrid: e.target.value })}>
                  {['none', '6', '9'].map((k) => <option key={k} value={k}>{FIN_GRIDS[k].label}</option>)}
                </select>
              </label>
              {stored.finGrid !== 'none' && finStats && (
                <div className="lm-b2d-fin">
                  {finStats.zones.filter((z) => z.goals + z.saves > 0).map((z) => (
                    <div key={z.n}>Zona {z.n}: <strong>{z.goals} G</strong> · {z.saves} P{z.goals + z.saves > 0 ? ` · ${Math.round((z.saves / (z.goals + z.saves)) * 100)} % paradas` : ''}</div>
                  ))}
                  {finStats.zones.every((z) => z.goals + z.saves === 0) && <div>Coloca marcas de gol y parada dentro de las zonas para contarlas.</div>}
                  {finStats.outside > 0 && <div>{finStats.outside} fuera de las zonas (lejos de la portería)</div>}
                  <em>Zonas numeradas desde la línea de fondo hacia fuera y de arriba abajo. Reparto geométrico genérico, no el catálogo del club.</em>
                </div>
              )}
            </>
          )}
          {stored.bg === 'lateral' && (
            <label className="lm-teletb-check"><input type="checkbox" checked={stored.rulers !== false} onChange={(e) => commitBoard({ ...stored, rulers: e.target.checked })} /> Reglas con medidas (m)</label>
          )}
          {stored.bg === 'porteria' && (
            <>
              <label className="lm-b2d-line">Zonas de tiro
                <select className="lm-select" value={stored.goalGrid || 'none'} onChange={(e) => commitBoard({ ...stored, goalGrid: e.target.value })}>
                  {['none', '6', '9'].map((k) => <option key={k} value={k}>{GOAL_GRIDS[k].label}</option>)}
                </select>
              </label>
              <label className="lm-teletb-check"><input type="checkbox" checked={stored.rulers !== false} onChange={(e) => commitBoard({ ...stored, rulers: e.target.checked })} /> Reglas con medidas (m)</label>
            </>
          )}
          <div className="lm-b3d-add">
            <button onClick={() => place(createItem('mark', { style: 'gol', label: String(stored.items.filter((i) => i.type === 'mark' && (i.style === 'gol' || i.style === 'parada')).length + 1) }))} title="Marca dónde entra un disparo (con su número)">+ Gol</button>
            <button onClick={() => place(createItem('mark', { style: 'parada', label: String(stored.items.filter((i) => i.type === 'mark' && (i.style === 'gol' || i.style === 'parada')).length + 1) }))} title="Marca dónde para el portero (con su número)">+ Parada</button>
            <button onClick={() => place(createItem('shotangle', { x: (FIN_SIDE || 1) * 14, y: 0 }))} title="Punto de disparo con el ángulo que deja a la portería (úsalo en las vistas de pista)">+ Ángulo de tiro</button>
          </div>
          {(() => {
            const goals = stored.items.filter((i) => i.type === 'mark' && i.style === 'gol').length
            const saves = stored.items.filter((i) => i.type === 'mark' && i.style === 'parada').length
            return goals + saves > 0 ? <p className="lm-b3d-msg">Goles: {goals} · Paradas: {saves}{' · ' + Math.round((saves / (goals + saves)) * 100) + ' % de paradas'}</p> : null
          })()}

    </>
  )
  const puppetsBlock = (
    <>
          <h4>Muñecos articulados</h4>
          <div className="lm-b3d-add">
            <button onClick={() => addPuppet('gk', 'a')}>+ Portero A</button>
            <button onClick={() => addPuppet('gk', 'b')}>+ Portero B</button>
            <button onClick={() => addPuppet('player', 'a')}>+ Jugador A</button>
            <button onClick={() => addPuppet('player', 'b')}>+ Jugador B</button>
          </div>
          <p className="lm-b3d-hint">Selecciona un muñeco y arrastra sus articulaciones (puntos verdes): cada uno gira solo su segmento. Elige una pose de partida en el panel.</p>

    </>
  )

  return (
    <div className="lm-b3d" role="dialog" aria-label={modeCfg.title}>
      <div className="lm-b3d-top">
        <strong>{modeCfg.title}</strong>
        <select className="lm-select" value={board.id} onChange={(e) => { setActiveId(e.target.value); setSelectedId(null) }}>
          {boards.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </select>
        <input className="lm-input lm-b3d-name" value={stored.name} onChange={(e) => commitBoard({ ...stored, name: e.target.value })} title="Nombre de la pizarra" />
        <select className="lm-select" value={stored.bg} onChange={(e) => commitBoard({ ...stored, bg: e.target.value })} title="Fondo">
          {modeCfg.backgrounds.map((id) => <option key={id} value={id}>{BACKGROUNDS[id].label}</option>)}
        </select>
        <button className="lm-icon-btn" onClick={addBoard} title="Pizarra nueva"><Plus size={16} /></button>
        <button className="lm-icon-btn" onClick={dupBoard} title="Duplicar"><Copy size={16} /></button>
        <button className="lm-icon-btn lm-icon-btn-danger" onClick={delBoard} title="Borrar esta pizarra"><Trash2 size={16} /></button>
        <button className="lm-icon-btn" disabled={!hasPast} onClick={undo} title="Deshacer (Ctrl+Z)"><Undo2 size={16} /></button>
        <button className="lm-icon-btn" disabled={!hasFuture} onClick={redo} title="Rehacer (Ctrl+Mayús+Z)"><Redo2 size={16} /></button>
        <span className="lm-b3d-sp" />
        <button className="lm-btn lm-btn-sm" disabled={recording || frames.length < 2} onClick={exportVideo} title="Graba la animación como vídeo (WebM)"><Video size={14} /> {recording ? 'Grabando…' : 'Vídeo'}</button>
        <button className="lm-btn lm-btn-sm lm-btn-primary" onClick={exportPng} title="Guarda la pizarra como imagen PNG"><Camera size={14} /> Imagen</button>
        <button className="lm-icon-btn" onClick={onClose} title="Cerrar (Esc)"><X size={18} /></button>
      </div>

      <div className="lm-b3d-body">
        <aside className="lm-b3d-side">
          <h4>Herramientas</h4>
          <div className="lm-b3d-tools">
            {TOOLS.map((t) => {
              const Icon = t.icon
              return <button key={t.id} className={tool === t.id ? 'on' : ''} onClick={() => setTool(t.id)} title={t.id === 'select' ? 'Mover y seleccionar' : t.id.startsWith('arrow:') ? `${t.label}: arrastra sobre la pizarra (Mayús = ángulos de 45°)` : t.label}><Icon size={15} /> {t.label}</button>
            })}
          </div>

          {gk ? <>{goalBlock}{puppetsBlock}{fichasBlock}</> : <>{fichasBlock}{puppetsBlock}</>}

          <h4>Equipos</h4>
          {['a', 'b'].map((t) => (
            <div key={t} className="lm-b3d-team lm-b2d-team">
              <input type="color" value={teams[t].color} onChange={(e) => commitBoard({ ...stored, teams: { ...stored.teams, [t]: { ...stored.teams[t], color: e.target.value } } })} title="Color principal" />
              <input type="color" value={teams[t].color2} onChange={(e) => commitBoard({ ...stored, teams: { ...stored.teams, [t]: { ...stored.teams[t], color2: e.target.value } } })} title="Segundo color (mitad de la ficha partida)" />
              <input className="lm-input" value={teams[t].name} onChange={(e) => commitBoard({ ...stored, teams: { ...stored.teams, [t]: { ...stored.teams[t], name: e.target.value } } })} />
            </div>
          ))}

          {selected && (
            <div className="lm-b3d-sel">
              <h4>Seleccionado: {({ token: 'ficha', ball: 'balón', mark: 'marca', arrow: 'flecha', zone: 'zona', text: 'texto', puppet: selected.role === 'gk' ? 'portero' : 'muñeco', shotangle: 'ángulo de tiro' })[selected.type]}</h4>
              {selected.type === 'token' && (
                <>
                  <label>Estilo <select className="lm-select" value={selected.style} onChange={(e) => patch({ style: e.target.value })}>{TOKEN_STYLE_IDS.map((s) => <option key={s} value={s}>{TOKEN_STYLES[s].label}</option>)}</select></label>
                  <label>Equipo <select className="lm-select" value={selected.team} onChange={(e) => patch({ team: e.target.value })}><option value="a">{teams.a.name}</option><option value="b">{teams.b.name}</option><option value="n">Neutral</option></select></label>
                  <label>Dorsal <input className="lm-input lm-input-num" type="number" min={0} max={99} value={selected.number ?? ''} onChange={(e) => patch({ number: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  <label className="lm-teletb-check"><input type="checkbox" checked={selected.gk} onChange={(e) => patch({ gk: e.target.checked })} /> Es portero (color propio)</label>
                  <label>Tamaño <input type="range" min={0.5} max={2} step={0.1} value={selected.size} onChange={(e) => patch({ size: Number(e.target.value) })} /></label>
                  <label>Orientación <input type="range" min={-180} max={180} step={5} value={Math.round(((selected.rot || 0) * 180) / Math.PI)} onChange={(e) => patch({ rot: (Number(e.target.value) * Math.PI) / 180 })} /> <em className="lm-b2d-deg">{Math.round(((selected.rot || 0) * 180) / Math.PI)}°</em></label>
                  <div className="lm-b2d-row" title="Hacia dónde mira la ficha">
                    {[['→', 0], ['↘', 45], ['↓', 90], ['↙', 135], ['←', 180], ['↖', -135], ['↑', -90], ['↗', -45]].map(([t, a]) => (
                      <button key={t} className="lm-b2d-dir" onClick={() => patch({ rot: (a * Math.PI) / 180 })}>{t}</button>
                    ))}
                  </div>
                </>
              )}
              {selected.type === 'puppet' && (
                <>
                  <label>Pose
                    <select className="lm-select" value={selected.poseId || ''} onChange={(e) => e.target.value && commitBoard(applyPosePreset(stored, selected.id, e.target.value))}>
                      <option value="">Personalizada</option>
                      <optgroup label="Portero">{poseGroups.gk.map((id) => <option key={id} value={id}>{POSES[id].label}</option>)}</optgroup>
                      <optgroup label="Jugador">{poseGroups.player.map((id) => <option key={id} value={id}>{POSES[id].label}</option>)}</optgroup>
                    </select>
                  </label>
                  <div className="lm-b2d-row">
                    <button className="lm-btn lm-btn-sm lm-btn-ghost" onClick={() => commitBoard(setPuppetPose(stored, selected.id, mirrorPose(selected.pose), null))} title="Intercambia izquierda y derecha"><FlipHorizontal2 size={13} /> Espejo de la pose</button>
                    <button className="lm-btn lm-btn-sm lm-btn-ghost" onClick={() => patch({ flip: !selected.flip })} title="Gira el muñeco entero"><FlipHorizontal2 size={13} /> Girar</button>
                    <button className="lm-btn lm-btn-sm lm-btn-ghost" onClick={() => commitBoard(setPuppetPose(stored, selected.id, DEFAULT_POSE, 'neutral'))}><RotateCcw size={13} /> De pie</button>
                  </div>
                  <label>Rol <select className="lm-select" value={selected.role} onChange={(e) => patch({ role: e.target.value })}><option value="player">Jugador</option><option value="gk">Portero (guantes)</option></select></label>
                  <label>Equipo <select className="lm-select" value={selected.team} onChange={(e) => patch({ team: e.target.value })}><option value="a">{teams.a.name}</option><option value="b">{teams.b.name}</option></select></label>
                  <label>Dorsal <input className="lm-input lm-input-num" type="number" min={0} max={99} value={selected.number ?? ''} onChange={(e) => patch({ number: e.target.value === '' ? null : Number(e.target.value) })} /></label>
                  <label>Tamaño <input type="range" min={0.4} max={4} step={0.1} value={selected.scale} onChange={(e) => patch({ scale: Number(e.target.value) })} /></label>
                </>
              )}
              {selected.type === 'mark' && (selected.style === 'gol' || selected.style === 'parada') && (
                <>
                  <label>Tipo <select className="lm-select" value={selected.style} onChange={(e) => patch({ style: e.target.value })}><option value="gol">Gol</option><option value="parada">Parada</option></select></label>
                  <label>Nº de tiro <input className="lm-input lm-input-num" value={selected.label} maxLength={3} onChange={(e) => patch({ label: e.target.value })} /></label>
                </>
              )}
              {selected.type === 'shotangle' && (
                <label>Porteria <select className="lm-select" value={selected.goal} onChange={(e) => patch({ goal: e.target.value })}><option value="auto">La más cercana</option><option value="right">Derecha</option><option value="left">Izquierda</option></select></label>
              )}
              {selected.type === 'arrow' && (
                <>
                  <label>Tipo <select className="lm-select" value={selected.kind} onChange={(e) => patch({ kind: e.target.value, color: null })}>{Object.entries(ARROW_KINDS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</select></label>
                  <label>Curvatura <input type="range" min={-1} max={1} step={0.05} value={selected.bend || 0} onChange={(e) => patch({ bend: Number(e.target.value) })} /></label>
                  <label>Color <input type="color" value={selected.color || ARROW_KINDS[selected.kind].color} onChange={(e) => patch({ color: e.target.value })} /></label>
                </>
              )}
              {selected.type === 'zone' && (
                <>
                  <label>Forma <select className="lm-select" value={selected.shape} onChange={(e) => patch({ shape: e.target.value })}><option value="rect">Rectángulo</option><option value="ellipse">Elipse</option></select></label>
                  <label>Color <input type="color" value={selected.color} onChange={(e) => patch({ color: e.target.value })} /></label>
                  <label className="lm-teletb-check"><input type="checkbox" checked={selected.fill} onChange={(e) => patch({ fill: e.target.checked })} /> Con relleno</label>
                </>
              )}
              {selected.type === 'text' && (
                <>
                  <label>Texto <input className="lm-input" value={selected.text} onChange={(e) => patch({ text: e.target.value })} /></label>
                  <label>Tamaño <input type="range" min={0.5} max={4} step={0.1} value={selected.size} onChange={(e) => patch({ size: Number(e.target.value) })} /></label>
                  <label>Color <input type="color" value={selected.color} onChange={(e) => patch({ color: e.target.value })} /></label>
                </>
              )}
              <div className="lm-b2d-row">
                <button className="lm-btn lm-btn-sm lm-btn-ghost" onClick={() => commitBoard(duplicateItem(stored, selected.id))}><Copy size={12} /> Duplicar</button>
                <button className="lm-icon-btn" onClick={() => commitBoard(moveInStack(stored, selected.id, 'front'))} title="Traer al frente"><ChevronsUp size={14} /></button>
                <button className="lm-icon-btn" onClick={() => commitBoard(moveInStack(stored, selected.id, 'back'))} title="Enviar al fondo"><ChevronsDown size={14} /></button>
                <button className="lm-btn lm-btn-sm lm-btn-danger" onClick={() => { commitBoard(removeItem(stored, selected.id)); setSelectedId(null) }}><Trash2 size={12} /> Quitar</button>
              </div>
            </div>
          )}
          {msg && <p className="lm-b3d-msg">{msg}</p>}
        </aside>

        <div className="lm-b2d-main">
        <div className="lm-b2d-stage">
          <svg
            ref={svgRef}
            className="lm-b2d-svg"
            viewBox={view.join(' ')}
            preserveAspectRatio="xMidYMid meet"
            onPointerDown={onBgDown}
            onPointerMove={onMove}
            onPointerUp={onUp}
            onPointerCancel={onUp}
            style={{ cursor: tool === 'select' ? 'default' : 'crosshair', touchAction: 'none', pointerEvents: playing || recording ? 'none' : 'auto' }}
          >
            <CourtBackground bg={board.bg} view={view} goalGrid={board.goalGrid} rulers={board.rulers} />
            <FinishZones board={board} items={shownItems} />
            {shownItems.map((it) => (
              <g key={it.id} transform={itemTransform(it)} onPointerDown={(e) => onItemDown(e, it)} style={{ cursor: tool === 'select' ? 'grab' : undefined }}>
                <ItemShape it={it} teams={teams} handles={preview == null && it.id === selectedId && tool === 'select'} onHandleDown={(e, h) => onHandleDown(e, it, h)} />
              </g>
            ))}
            {/* ayudas de seleccion (no salen en la imagen exportada) */}
            {selected && tool === 'select' && preview == null && (
              <g data-ui="1">
                {(selected.type === 'token' || selected.type === 'ball' || selected.type === 'mark' || selected.type === 'shotangle') && (
                  <circle cx={selected.x} cy={selected.y} r={(selected.type === 'token' ? 1.4 : 0.5) * (selected.size || 1) + 0.35} fill="none" stroke="#45e9ad" strokeWidth={0.12} strokeDasharray="0.4 0.3" pointerEvents="none" />
                )}
                {selected.type === 'token' && (() => {
                  const d = 1.9 * 0.85 * (selected.size || 1) + 0.9
                  const hx = selected.x + Math.cos(selected.rot || 0) * d
                  const hy = selected.y + Math.sin(selected.rot || 0) * d
                  return (
                    <g>
                      <line x1={selected.x} y1={selected.y} x2={hx} y2={hy} stroke="#45e9ad" strokeWidth={0.1} strokeOpacity={0.8} pointerEvents="none" />
                      <circle cx={hx} cy={hy} r={0.36} fill="#ffd400" stroke="#0b1220" strokeWidth={0.07} style={{ cursor: 'grab' }} onPointerDown={(e) => onRotateDown(e, selected)}><title>Arrastra para girar la ficha</title></circle>
                    </g>
                  )
                })()}
                {selected.type === 'arrow' && (() => {
                  const c = arrowControl(selected)
                  return (
                    <g>
                      {[['from', selected.from], ['to', selected.to]].map(([k, q]) => <circle key={k} cx={q.x} cy={q.y} r={0.34} fill="#45e9ad" stroke="#0b1220" strokeWidth={0.06} style={{ cursor: 'grab' }} onPointerDown={(e) => onArrowHandleDown(e, selected, k)} />)}
                      <circle cx={c.x} cy={c.y} r={0.28} fill="#ffd400" stroke="#0b1220" strokeWidth={0.06} style={{ cursor: 'grab' }} onPointerDown={(e) => onArrowHandleDown(e, selected, 'bend')}><title>Curvar</title></circle>
                    </g>
                  )
                })()}
                {selected.type === 'zone' && <circle cx={selected.x + selected.w} cy={selected.y + selected.h} r={0.36} fill="#45e9ad" stroke="#0b1220" strokeWidth={0.06} style={{ cursor: 'nwse-resize' }} onPointerDown={(e) => onZoneHandleDown(e, selected)} />}
                {selected.type === 'text' && <rect x={selected.x - 0.2} y={selected.y - 0.2} width={Math.max(2, selected.text.length * 0.75 * selected.size) + 0.4} height={1.6 * selected.size} fill="none" stroke="#45e9ad" strokeWidth={0.1} strokeDasharray="0.4 0.3" pointerEvents="none" />}
              </g>
            )}
          </svg>
        </div>
        <div className="lm-b3d-bottom lm-b2d-bottom">
          <button className="lm-btn lm-btn-primary" disabled={recording} onClick={() => (playing ? stopRef.current?.() : play())} title="Reproducir la animación (Espacio)">
            {playing ? <Pause size={15} /> : <Play size={15} />} {playing ? 'Parar' : 'Animar'}
          </button>
          {frames.length >= 2 && (
            <>
              <input className="lm-b3d-scrub" type="range" min={0} max={Math.max(1, total)} value={Math.min(preview ?? timeOfFrame(stored, frameIdx), total)} onChange={(e) => scrub(Number(e.target.value))} />
              <select className="lm-select lm-b3d-speed" value={speed} onChange={(e) => setSpeed(Number(e.target.value))} title="Velocidad (el vídeo exportado va siempre a 1×)">
                {[0.25, 0.5, 1, 1.5, 2].map((v) => <option key={v} value={v}>{v}×</option>)}
              </select>
              <button className={`lm-icon-btn ${loop ? 'lm-icon-btn-on' : ''}`} onClick={() => setLoop((l) => !l)} title="Repetir en bucle"><Repeat size={15} /></button>
              <span className="lm-b3d-time">{((preview ?? timeOfFrame(stored, frameIdx)) / 1000).toFixed(1)} / {(total / 1000).toFixed(1)} s</span>
            </>
          )}
          <span className="lm-b3d-kfs">
            <Film size={13} />
            {frames.map((fr, i) => (
              <button key={fr.id} className={i === frameIdx ? 'on' : ''} onClick={() => goFrame(i)} title={i === 0 ? 'Posición inicial' : `Posición ${i + 1}`}>{i + 1}</button>
            ))}
            <button className="lm-b3d-add-kf" disabled={playing || recording} onClick={newFrame} title={frames.length ? 'Nuevo fotograma a partir de este: mueve fichas, gira o cambia la pose de los muñecos' : 'Empieza una animación: se guarda el estado actual como posición inicial y se crea el siguiente'}><Plus size={13} /> {frames.length ? 'Fotograma' : 'Crear animación'}</button>
            {frames.length > 1 && <button disabled={playing || recording} onClick={dropFrame} title="Quitar este fotograma"><Trash2 size={12} /></button>}
            {frames.length > 1 && <button disabled={playing || recording} onClick={() => commitBoard({ ...stored, frames: [] })} title="Quitar toda la animación (se queda el fotograma activo)">Quitar animación</button>}
            {frameIdx > 0 && frames.length > 1 && (
              <label className="lm-b3d-dur" title="Cuánto tarda en llegar a este fotograma desde el anterior">
                tarda <input className="lm-input lm-input-num" type="number" min={0.3} max={20} step={0.1} value={(frames[frameIdx].durationMs / 1000).toFixed(1)} onChange={(e) => commitBoard(setFrameDuration(stored, frameIdx, (Number(e.target.value) || 1.6) * 1000))} /> s
              </label>
            )}
          </span>
        </div>
        </div>
      </div>
    </div>
  )
}
