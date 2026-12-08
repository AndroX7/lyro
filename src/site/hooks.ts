import { useEffect, useRef, useState } from 'react'

/** Fades `.reveal` elements in as they scroll into view (a data attribute, so React re-renders keep it). */
export function useReveal() {
  useEffect(() => {
    const io = new IntersectionObserver(entries => {
      for (const e of entries) if (e.isIntersecting) { (e.target as HTMLElement).dataset.in = ''; io.unobserve(e.target) }
    }, { rootMargin: '0px 0px -8% 0px' })
    const watch = () => document.querySelectorAll<HTMLElement>('.reveal:not([data-in])').forEach(el => io.observe(el))
    watch()
    const mo = new MutationObserver(watch)
    mo.observe(document.body, { childList: true, subtree: true })
    return () => { io.disconnect(); mo.disconnect() }
  }, [])
}

/** Counts up to `to` once the element is on screen. */
export function useCountUp(to: number, ms = 1400) {
  const ref = useRef<HTMLElement>(null)
  const [v, setV] = useState(0)
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let raf = 0
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return
      io.disconnect()
      const t0 = performance.now()
      const tick = (now: number) => {
        const p = Math.min(1, (now - t0) / ms)
        setV(to * (1 - (1 - p) ** 3))
        if (p < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    })
    io.observe(el)
    return () => { io.disconnect(); cancelAnimationFrame(raf) }
  }, [to, ms])
  return [ref, v] as const
}
