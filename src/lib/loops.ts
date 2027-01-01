import type { Doc } from '../types'
import { docHasFx, fxLength } from './textfx'
import { WEATHER_LOOP, hasWeather } from './weather'
import { docHasImageFx, imageFxLength } from './imagefx'
import { marqueeLength } from './render'
import { scrolls, tableLoopLength, tableLoops } from './tableDraw'
import { GEN_LOOP, docHasGenFx } from './genFx'
import { bracketLoopLength, bracketNameFx } from './bracketDraw'
import { santaLoop } from './santa'
import { itemsLoopLength } from './itemsDraw'
import { carouselLength, hasCarousel } from './carousel'

/** a visible bracket replaying its results */
const bracketLoops = (doc: Doc) => doc.layers.some(l => l.kind === 'bracket' && bracketLoopLength(l) > 0)
/** a visible bracket whose team names have a looping text effect */
const bracketFx = (doc: Doc) => doc.layers.some(l => l.kind === 'bracket' && bracketNameFx(l) > 0)

/**
 * Things that keep moving on their own, forever (besides video / GIF media): looping text and
 * picture effects, and snow. The editor and OBS keep redrawing them (at 30 fps), and exports cover one full loop.
 */
export const hasEndlessLoops = (doc: Doc) => docHasFx(doc) || bracketFx(doc) || bracketLoops(doc) || docHasGenFx(doc) || docHasImageFx(doc) || hasWeather(doc) || hasMarquee(doc) || hasCarousel(doc) || doc.layers.some(l => (l.kind === 'table' && tableLoops(l)) || (l.kind === 'items' && itemsLoopLength(l) > 0))

/** motion that needs every frame to look smooth: running text, rolling tables, weather, generator sparks, bracket replays */
export const hasSmoothMotion = (doc: Doc) => hasMarquee(doc) || bracketLoops(doc) || docHasGenFx(doc) || hasWeather(doc) || doc.layers.some(l => l.kind === 'table' && l.visible && scrolls(l))

/** a visible running text */
export const hasMarquee = (doc: Doc) => doc.layers.some(l => l.kind === 'text' && l.visible && !!l.marquee && !!l.text.trim())

/** Seconds an export needs to show every endless loop at least once (0 if none). */
export const endlessLoopLength = (doc: Doc) => Math.max(fxLength(doc), imageFxLength(doc), carouselLength(doc), hasWeather(doc) ? Math.max(WEATHER_LOOP, santaLoop(doc.weather!)) : 0, docHasGenFx(doc) ? GEN_LOOP : 0, Math.min(60, marqueeLength(doc)), Math.min(60, Math.max(0, ...doc.layers.map(l => (l.kind === 'bracket' ? Math.max(bracketLoopLength(l), bracketNameFx(l)) : 0)))), Math.min(60, Math.max(0, ...doc.layers.map(l => (l.kind === 'table' && l.visible ? tableLoopLength(l) : l.kind === 'items' ? itemsLoopLength(l) : 0)))))
