import { createRoot } from 'react-dom/client'
import './estilos.css'
import App from './App.jsx'

createRoot(document.getElementById('root')).render(<App />)

// Uso sin conexión estable: guarda en el navegador la propia aplicación (no los datos, que ya viven en el navegador). Solo en la versión publicada.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('./sw.js').catch(() => { /* sin soporte o bloqueado: la app funciona igual con conexión */ }) })
}
