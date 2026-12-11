import type { Weather } from '../types'
import { WeatherEngine, passesOf } from './weatherGl'
import { drawSnow } from './snow'

/**
 * Draws the weather onto the overlay: the back pass before the layers, the front pass after them
 * (see passesOf). WebGL does the work; without it, winter falls back to the 2D snow.
 */

let engine: WeatherEngine | null = null
const main = () => (engine ??= new WeatherEngine())

export function drawWeather(ctx: CanvasRenderingContext2D, W: number, H: number, w: Weather, clock: number, which: 'back' | 'front') {
  const e = main()
  if (!e.ok) {
    if (w.season !== 'winter') return
    const front = w.layer !== 'behind'
    if ((which === 'front') === front) drawSnow(ctx, W, H, { amount: w.amount, size: w.size, speed: w.speed, wind: w.wind, front }, clock)
    return
  }
  const pass = passesOf(w)[which]
  const c = e.render(w, W, H, clock, pass)
  if (c) ctx.drawImage(c, 0, 0, W, H)
}

/** A separate engine for small previews (the season picker), so the overlay's canvas is never resized for them. */
let preview: WeatherEngine | null = null
export function drawWeatherPreview(ctx: CanvasRenderingContext2D, W: number, H: number, w: Weather, clock: number) {
  const e = (preview ??= new WeatherEngine())
  if (!e.ok) return false
  for (const which of ['back', 'front'] as const) {
    const c = e.render(w, W, H, clock, passesOf(w)[which])
    if (c) ctx.drawImage(c, 0, 0, W, H)
  }
  return true
}
