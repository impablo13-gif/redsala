// «＋ Apuntar»: una ventana para anotar al momento, con la observación de un jugador o varias cosas dictadas o escritas.
import { useState } from 'react'
import { ObservacionRapida } from './Busqueda.jsx'
import { NotasAudio } from './NotasAudio.jsx'

export default function ApunteRapido({ uid, sel, cerrar }) {
  const [tab, setTab] = useState('jugador')
  return (
    <div className="modal" onClick={cerrar}>
      <div className="tarjeta" onClick={(e) => e.stopPropagation()} role="dialog" aria-label="Apuntar">
        <div style={{ display: 'flex', justifyContent: 'space-between' }}><h2 style={{ margin: 0 }}>Apuntar</h2><button type="button" onClick={cerrar} aria-label="Cerrar">✕</button></div>
        <div className="pestanas" role="group" aria-label="Qué apuntar">
          <button type="button" className={tab === 'jugador' ? 'on' : ''} aria-pressed={tab === 'jugador'} onClick={() => setTab('jugador')}>Un jugador</button>
          <button type="button" className={tab === 'varias' ? 'on' : ''} aria-pressed={tab === 'varias'} onClick={() => setTab('varias')}>Varias cosas / voz</button>
        </div>
        {tab === 'jugador' ? <ObservacionRapida uid={uid} sel={sel} cerrar={cerrar} embebida /> : <NotasAudio uid={uid} sel={sel} compacto />}
      </div>
    </div>)
}
