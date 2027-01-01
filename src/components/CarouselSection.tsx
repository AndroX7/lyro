import { useEffect, useRef } from 'react'
import { useStore } from '../store'
import type { Carousel, CarouselFit, CarouselWind, ImageLayer } from '../types'
import { Icon } from './icons'
import { Swatch } from './Inspector'
import { CAROUSEL, CAROUSEL_FX, FX_GROUPS, carouselFxInfo, drawFx, editIndex, fxAt, itemOf } from '../lib/carousel'
import { addCarouselItems, endCarousel, moveCarouselItem, removeCarouselItem, selectCarouselItem, setCarousel } from '../lib/carouselActions'

const WINDS: { id: CarouselWind; label: string; hint: string }[] = [
  { id: 'right', label: 'To the right →', hint: 'The wind carries the glitter from left to right' },
  { id: 'left', label: '← To the left', hint: 'The wind carries the glitter from right to left' },
  { id: 'alt', label: '⇄ Both ways', hint: 'The wind turns round each time' },
]

const FITS: { id: CarouselFit; label: string; hint: string }[] = [
  { id: 'cover', label: 'Fill', hint: 'Each picture fills the box (cropped to it)' },
  { id: 'contain', label: 'Fit', hint: 'Each picture whole inside the box (the rest see-through)' },
  { id: 'stretch', label: 'Stretch', hint: 'Each picture stretched to the box' },
]

/**
 * A carousel's pictures (order, add, remove) and how they take turns: the transition (with a live preview),
 * its colours, how long each stays and how long the hand-over takes. In the inspector and in the Ads popup.
 */
export function CarouselSection({ l }: { l: ImageLayer & { carousel: Carousel } }) {
  const c = l.carousel
  const info = carouselFxInfo(c.fx)
  const n = c.items.length
  const commit = () => useStore.getState().commit()
  return <>
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Carousel · {n} {n === 1 ? 'picture' : 'pictures'}</span>{n > 1 && <span className="pill auto">Loops</span>}</div>
      <div className="car-items">
        {c.items.map((id, i) => <CarouselThumb key={id + i} id={id} i={i} n={n} layer={l.id} on={i === editIndex(c)} />)}
        {n < CAROUSEL.max && <button className="car-add" onClick={() => void addCarouselItems(l.id)} title="Add pictures, GIFs or videos (several at once)" aria-label="Add pictures"><Icon.plus /></button>}
      </div>
      <p className="help sub">{n < 2
        ? 'Add at least one more picture or video for them to take turns.'
        : <>Each picture has its own place and size. <b>Click one</b> to move or resize it on the canvas (it stays on screen while the carousel is selected; deselect to watch them take turns). They show in this order, then start over.</>}</p>
      <div className="mini-btns">
        <button className="btn" onClick={() => void addCarouselItems(l.id)}><Icon.image />Add pictures…</button>
        <button className="btn ghost" onClick={() => endCarousel(l.id)} title="Keep only the first picture">Single picture</button>
      </div>
    </div>
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Transition</span><span className="rmeta">{info.label}</span></div>
      <CarouselPreview l={l} />
      {FX_GROUPS.map(g => (
        <div key={g} className="car-group">
          <div className="car-gh">{g}</div>
          <div className="car-fx">
            {CAROUSEL_FX.filter(f => f.group === g).map(f => (
              <button key={f.id} className={c.fx === f.id ? 'on' : ''} aria-pressed={c.fx === f.id} onClick={() => setCarousel(l.id, { fx: f.id })}>{f.label}</button>
            ))}
          </div>
        </div>
      ))}
      {(info.color || info.color2) && <div className="field grid2 car-colors">
        {info.color && <div><div className="lbl">{info.color2 ? 'Colour' : 'Effect colour'}</div><Swatch label="Transition colour" value={c.color} onChange={color => setCarousel(l.id, { color }, false)} /></div>}
        {info.color2 && <div><div className="lbl">Second colour</div><Swatch label="Second transition colour" value={c.color2} onChange={color2 => setCarousel(l.id, { color2 }, false)} /></div>}
      </div>}
      {info.wind && <div className="field">
        <div className="lbl fx"><span title="How much glitter: more grains, and a wider, brighter stream">Dust amount</span><span className="mono dim">{Math.round((c.dust ?? 1) * 100)}%</span></div>
        <div className="range-row"><input type="range" min={CAROUSEL.dust.min * 100} max={CAROUSEL.dust.max * 100} step={5} value={Math.round((c.dust ?? 1) * 100)} aria-label="Dust amount"
          onChange={e => setCarousel(l.id, { dust: Number(e.target.value) / 100 }, false)} onPointerUp={commit} onKeyUp={commit} /></div>
      </div>}
      {info.wind && <div className="field">
        <div className="lbl">Glitter blows</div>
        <div className="seg sm">
          {WINDS.map(d => <button key={d.id} className={c.wind === d.id ? 'on' : ''} title={d.hint} onClick={() => setCarousel(l.id, { wind: d.id })}>{d.label}</button>)}
        </div>
      </div>}
      <div className="field">
        <div className="lbl fx"><span title="How long each picture stays before the next one comes in">Each picture stays</span><span className="mono dim">{c.hold.toFixed(1)} s</span></div>
        <div className="range-row"><input type="range" min={CAROUSEL.hold.min} max={20} step={0.5} value={Math.min(20, c.hold)} aria-label="Seconds each picture stays"
          onChange={e => setCarousel(l.id, { hold: Number(e.target.value) }, false)} onPointerUp={commit} onKeyUp={commit} /></div>
      </div>
      <div className="field">
        <div className="lbl fx"><span title="How long the hand-over from one picture to the next takes">Transition length</span><span className="mono dim">{c.dur.toFixed(1)} s</span></div>
        <div className="range-row"><input type="range" min={CAROUSEL.dur.min} max={CAROUSEL.dur.max} step={0.1} value={c.dur} aria-label="Transition length in seconds"
          onChange={e => setCarousel(l.id, { dur: Number(e.target.value) }, false)} onPointerUp={commit} onKeyUp={commit} /></div>
      </div>
      <div className="field">
        <div className="lbl">Pictures in the box</div>
        <div className="seg sm">
          {FITS.map(f => <button key={f.id} className={c.fit === f.id ? 'on' : ''} title={f.hint} onClick={() => setCarousel(l.id, { fit: f.id })}>{f.label}</button>)}
        </div>
      </div>
    </div>
  </>
}

function CarouselThumb({ id, i, n, layer, on }: { id: string; i: number; n: number; layer: string; on: boolean }) {
  const asset = useStore(s => s.assets[id])
  return (
    <div className={'car-thumb' + (on ? ' on' : '')} title={(asset?.name ?? 'Missing file') + (on ? ' · placing this one on the canvas' : ' · click to place and size it on the canvas')}
      role="button" tabIndex={0} aria-pressed={on} onClick={() => selectCarouselItem(layer, i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCarouselItem(layer, i) } }}>
      {asset ? <img src={asset.url} alt="" /> : <Icon.warn />}
      <span className="car-n">{i + 1}</span>
      <div className="car-tools" onClick={e => e.stopPropagation()}>
        <button disabled={i === 0} onClick={() => moveCarouselItem(layer, i, -1)} aria-label="Earlier" title="Earlier">‹</button>
        <button disabled={n < 2} onClick={() => removeCarouselItem(layer, i)} aria-label="Remove" title={n < 2 ? 'The last picture stays' : 'Remove'}>×</button>
        <button disabled={i === n - 1} onClick={() => moveCarouselItem(layer, i, 1)} aria-label="Later" title="Later">›</button>
      </div>
    </div>
  )
}

/** the transition playing over and over between the pictures, small (drawn only while it is on screen) */
function CarouselPreview({ l }: { l: ImageLayer & { carousel: Carousel } }) {
  const ref = useRef<HTMLCanvasElement>(null)
  const assets = useStore(s => s.assets)
  const c = l.carousel
  const aspect = Math.max(0.5, Math.min(3, l.w / Math.max(1, l.h)))
  useEffect(() => {
    const cv = ref.current
    if (!cv) return
    let raf = 0, seen = true
    const io = new IntersectionObserver(([en]) => { seen = en.isIntersecting })
    io.observe(cv)
    const t0 = performance.now(), rest = 0.6
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      const ctx = cv.getContext('2d')
      if (!ctx || !seen || document.hidden) return
      const dpr = window.devicePixelRatio || 1, cw = Math.round(cv.clientWidth * dpr)
      if (cw > 0 && cv.width !== cw) cv.width = cw
      const ch = Math.round(cv.width / aspect)
      if (cv.height !== ch) cv.height = ch
      ctx.setTransform(1, 0, 0, 1, 0, 0)
      ctx.clearRect(0, 0, cv.width, cv.height)
      const n = c.items.length, per = rest + c.dur, t = (now - t0) / 1000, k = Math.floor(t / per), ph = t - k * per
      const A = itemOf(assets[c.items[k % n]]), B = itemOf(assets[c.items[n < 2 ? 0 : (k + 1) % n]])
      drawFx(ctx, ph < rest ? 'fade' : fxAt(c, k), A, B, { x: 0, y: 0, w: cv.width, h: cv.height }, c, ph < rest ? 0 : Math.min(1, (ph - rest) / c.dur), k)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [c, assets, aspect])
  return <canvas ref={ref} className="car-preview" style={{ aspectRatio: `${aspect}` }} aria-label="Preview of the transition" />
}
