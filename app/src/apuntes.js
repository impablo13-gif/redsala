// Apunte rápido: una frase escrita se convierte en el título y la fecha de vencimiento de un acuerdo del cuerpo técnico.
import { cuando } from './extraer.js'

export function tareaDeTexto(texto, hoy = new Date()) {
  const limpio = String(texto ?? '').replace(/\s+/g, ' ').trim().slice(0, 120)
  const titulo = limpio.charAt(0).toUpperCase() + limpio.slice(1)
  return titulo ? { titulo, vence: cuando(titulo, hoy).fecha } : null
}
