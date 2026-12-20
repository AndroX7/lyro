import type { Weather } from '../types'
import { WeatherEngine, passesOf } from './weatherGl'
import { drawSnow } from './snow'
import { drawSanta, santaOn } from './santa'

/**
 * Draws the weather onto the overlay: the back pass before the layers, the front pass after them
 * (see passesOf). WebGL does the work; without it, winter falls back to the 2D snow.
 */

let engine: WeatherEngine | null = null
const main = () => (engine ??= new WeatherEngine())

/** `instant`: an export, drawn completely right away */
export function drawWeather(ctx: CanvasRenderingContext2D, W: number, H: number, w: Weather, clock: number, which: 'back' | 'front', instant = false) {
  const e = main()
  if (!e.ok) {
    if (w.season !== 'winter') return
    const front = w.layer !== 'behind'
    if ((which === 'front') === front) drawSnow(ctx, W, H, { amount: w.amount, size: w.size, speed: w.speed, wind: w.wind, front }, clock)
  } else {
    const pass = passesOf(w)[which]
    const c = e.render(w, W, H, clock, instant ? { ...pass, instant } : pass)
    if (c) ctx.drawImage(c, 0, 0, W, H)
  }
  // Santa flies over the snow: over the text too, unless the snow stays behind it
  if (santaOn(w) && (which === 'front') === (w.layer !== 'behind')) drawSanta(ctx, W, H, w, clock)
}

/**
 * Separate engines for the small previews (the season picker), so the overlay's canvas is never
 * resized for them: one per preview size, because resizing a WebGL canvas reallocates its buffers
 * (and the mist's texture), which done several times a frame costs far more than the drawing.
 */
const previews = new Map<string, WeatherEngine>()
export function drawWeatherPreview(ctx: CanvasRenderingContext2D, W: number, H: number, w: Weather, clock: number) {
  const key = `${W}x${H}`
  let e = previews.get(key)
  if (!e) { e = new WeatherEngine(); previews.set(key, e) }
  if (!e.ok) return false
  for (const which of ['back', 'front'] as const) {
    const c = e.render(w, W, H, clock, passesOf(w)[which])
    if (c) ctx.drawImage(c, 0, 0, W, H)
  }
  return true
}
