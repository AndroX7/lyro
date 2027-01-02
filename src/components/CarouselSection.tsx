import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from '../store'
import type { Carousel, CarouselFit, CarouselWind, ImageLayer } from '../types'
import { Icon } from './icons'
import { Swatch } from './Inspector'
import { CAROUSEL, CAROUSEL_FX, FX_GROUPS, carTexts, carouselFxInfo, drawFx, editIndex, fxAt, itemFx, itemOf, keysOf } from '../lib/carousel'
import { addCarouselItems, addCarouselText, endCarousel, moveCarouselItem, removeCarouselItem, selectCarouselItem, setCarousel, setCarouselItemFx } from '../lib/carouselActions'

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
export function CarouselSection({ l, texts = true, onPickText }: {
  l: ImageLayer & { carousel: Carousel }
  /** offer texts on the pictures (where they can be picked and styled) */
  texts?: boolean
  /** a text picked in the list (default: selected in the editor) */
  onPickText?: (id: string) => void
}) {
  const c = l.carousel
  const n = c.items.length, e = editIndex(c)
  // the transition being set: every picture's, or only the one of the picture being placed (to the next one)
  const [scope, setScope] = useState<'all' | 'one'>(() => (c.fxs?.[e] ? 'one' : 'all'))
  const one = scope === 'one' && n > 1
  const own = c.fxs?.[e] ?? null
  const shown = one ? itemFx(c, e) : c.fx
  const info = carouselFxInfo(shown)
  const commit = () => useStore.getState().commit()
  const layers = useStore(s => s.doc.layers)
  const keys = keysOf(c)
  const allTexts = useMemo(() => carTexts({ layers }, l), [layers, l])
  const mine = allTexts.filter(t => t.car.item === keys[e]).reverse()
  const pickText = onPickText ?? ((id: string) => useStore.getState().select([id]))
  const pickFx = (fx: Carousel['fx']) => (one ? setCarouselItemFx(l.id, e, fx) : setCarousel(l.id, { fx }))
  return <>
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Carousel · {n} {n === 1 ? 'picture' : 'pictures'}</span>{n > 1 && <span className="pill auto">Loops</span>}</div>
      <div className="car-items">
        {c.items.map((id, i) => <CarouselThumb key={keys[i]} id={id} i={i} n={n} layer={l.id} on={i === e}
          texts={allTexts.filter(t => t.car.item === keys[i]).length} own={!!c.fxs?.[i]} />)}
        {n < CAROUSEL.max && <button className="car-add" onClick={() => void addCarouselItems(l.id)} title="Add pictures, GIFs or videos (several at once)" aria-label="Add pictures"><Icon.plus /></button>}
      </div>
      <p className="help sub">{n < 2
        ? 'Add at least one more picture or video for them to take turns.'
        : <>Each picture has its own place and size. <b>Click one</b> to move or resize it on the canvas (it stays on screen while the carousel is selected; deselect to watch them take turns). They show in this order, then start over.</>}</p>
      <div className="mini-btns">
        <button className="btn" onClick={() => void addCarouselItems(l.id)}><Icon.image />Add pictures…</button>
        <button className="btn ghost" onClick={() => endCarousel(l.id)} title="Keep only the picture being placed (its texts become texts of their own)">Single picture</button>
      </div>
    </div>
    {texts && <div className="sec">
      <div className="sec-h"><span className="eyebrow">Picture {e + 1} · texts</span>{mine.length > 0 && <span className="rmeta">{mine.length}</span>}</div>
      {mine.length > 0 && <div className="car-texts">
        {mine.map(t => (
          <div key={t.id} className="car-text">
            <button className="car-text-pick" onClick={() => pickText(t.id)} title="Pick it to style it: font, size, colours, effects…">
              <span className="car-text-t" style={{ fontFamily: `"${t.font}"` }}>{t.text.split('\n')[0] || ' '}</span>
              <span className="dim">{t.font} · {t.size}px</span>
            </button>
            <button className="btn icon danger" onClick={() => useStore.getState().removeLayers([t.id])} aria-label="Remove this text" title="Remove"><Icon.trash /></button>
          </div>
        ))}
      </div>}
      <p className="help sub">{mine.length
        ? 'Each picture has its own texts, styled on their own (pick one for its font, size, colours, effects…). They show only with their picture and go over to the next one with it. Moving or resizing the picture takes them along.'
        : 'Put a text with this picture: it shows only with it and goes over to the next one with it. Each picture’s texts have their own font, size and look.'}</p>
      <div className="mini-btns">
        <button className="btn" onClick={() => addCarouselText(l.id, e)}><Icon.plus />Add text to picture {e + 1}</button>
      </div>
    </div>}
    <div className="sec">
      <div className="sec-h"><span className="eyebrow">Transition</span><span className="rmeta">{info.label}</span></div>
      {n > 1 && <div className="seg sm car-scope">
        <button className={!one ? 'on' : ''} onClick={() => setScope('all')} title="The transition every picture uses (unless it has its own)">All pictures</button>
        <button className={one ? 'on' : ''} onClick={() => setScope('one')} title="A transition of its own for the picture being placed, to the next one">Picture {e + 1} → {(e + 1) % n + 1}</button>
      </div>}
      <CarouselPreview l={l} only={one ? e : null} />
      {one && <div className="car-fx car-own">
        <button className={!own ? 'on' : ''} aria-pressed={!own} onClick={() => setCarouselItemFx(l.id, e, null)} title="Use the transition all pictures use">Same as all ({carouselFxInfo(c.fx).label})</button>
      </div>}
      {FX_GROUPS.map(g => (
        <div key={g} className="car-group">
          <div className="car-gh">{g}</div>
          <div className="car-fx">
            {CAROUSEL_FX.filter(f => f.group === g).map(f => (
              <button key={f.id} className={(one ? own === f.id : c.fx === f.id) ? 'on' : ''} aria-pressed={one ? own === f.id : c.fx === f.id} onClick={() => pickFx(f.id)}>{f.label}</button>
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

function CarouselThumb({ id, i, n, layer, on, texts, own }: { id: string; i: number; n: number; layer: string; on: boolean; texts: number; own: boolean }) {
  const asset = useStore(s => s.assets[id])
  return (
    <div className={'car-thumb' + (on ? ' on' : '')} title={(asset?.name ?? 'Missing file') + (on ? ' · placing this one on the canvas' : ' · click to place and size it on the canvas')}
      role="button" tabIndex={0} aria-pressed={on} onClick={() => selectCarouselItem(layer, i)} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); selectCarouselItem(layer, i) } }}>
      {asset ? <img src={asset.url} alt="" /> : <Icon.warn />}
      <span className="car-n">{i + 1}</span>
      {(texts > 0 || own) && <span className="car-badges">{texts > 0 && <span title={`${texts} ${texts === 1 ? 'text' : 'texts'} on it`}>T{texts > 1 ? texts : ''}</span>}{own && <span title="Has its own transition">✦</span>}</span>}
      <div className="car-tools" onClick={e => e.stopPropagation()}>
        <button disabled={i === 0} onClick={() => moveCarouselItem(layer, i, -1)} aria-label="Earlier" title="Earlier">‹</button>
        <button disabled={n < 2} onClick={() => removeCarouselItem(layer, i)} aria-label="Remove" title={n < 2 ? 'The last picture stays' : 'Remove'}>×</button>
        <button disabled={i === n - 1} onClick={() => moveCarouselItem(layer, i, 1)} aria-label="Later" title="Later">›</button>
      </div>
    </div>
  )
}

/** the transition playing over and over between the pictures, small (drawn only while it is on screen); `only`: just picture `only`'s own */
function CarouselPreview({ l, only }: { l: ImageLayer & { carousel: Carousel }; only: number | null }) {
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
      const a = only ?? k % n
      const A = itemOf(assets[c.items[a]]), B = itemOf(assets[c.items[n < 2 ? 0 : (a + 1) % n]])
      // (a little room round it: the glitter and light reach past the picture)
      const m = Math.round(Math.min(cv.width, cv.height) * 0.08)
      drawFx(ctx, ph < rest ? 'fade' : fxAt(c, k, a), A, B, { x: m, y: m, w: cv.width - m * 2, h: cv.height - m * 2 }, c, ph < rest ? 0 : Math.min(1, (ph - rest) / c.dur), k)
    }
    raf = requestAnimationFrame(tick)
    return () => { cancelAnimationFrame(raf); io.disconnect() }
  }, [c, assets, aspect, only])
  return <canvas ref={ref} className="car-preview" style={{ aspectRatio: `${aspect}` }} aria-label="Preview of the transition" />
}
