import type { GroupFx as GroupFxT, ImageFx, ImageLook, LayerAnim as LayerAnimT, TextFx, KeyScreen, ScreenQuad} from '../types'
import { TEXT_SLIDE, normalizeCarousel } from './carousel'
import { IMAGE_FX_IDS } from './imagefx'
import { TEXT_FX_IDS } from './textfx'
import { ALIGNS } from './textAlign'
import type { ElimFx, ElimKeyMode, GenFx } from '../types'
import type { Align, AnimAfter, AnimEasing, AnimType, BracketDesign, BracketFill, BracketFormat, BracketLayer, BracketOrient, BracketResult, BracketSwitchFx, BracketView, BracketViewSize, ChatEnter, Marquee, MatchInfo, TableColumn, TableLayer, TableRowStyle, TableStyle, TableTheme, ChatLayer, ChatPlatforms, ChatSource, ChromaKey, Doc, Fill, FrameLayer, FrameShape, ImageLayer, ItemsLayer, Layer, TextLayer , ShapeForm, ShapeLayer, ShapePaint, SlotLook, ItemsAura, TableTextRole, TextLook, RowIntro } from '../types'
import { DEFAULT_STYLE, MAX_PLAYERS } from './bracket'
import { arrange, chainOf, unitsIn } from './groups'
import { MAX_COLUMNS, MAX_ROWS, THEMES, themeStyle } from './table'

export const DOTS = ['#ff6b3d', '#ffb547', '#4da3ff', '#3ddc97', '#c084fc', '#ff5d8f', '#5eead4']

export const uid = (prefix = 'L') => prefix + crypto.randomUUID().replace(/-/g, '').slice(0, 10)

const TEXT_DEFAULTS: Omit<TextLayer, 'id' | 'name' | 'dot'> = {
  kind: 'text',
  text: 'TEXT', x: null, y: null, w: 400,
  font: 'Bebas Neue', weight: 400, bold: false, size: 72, lh: 1.1, track: 0,
  align: 'center', fill: 'solid', c1: '#ffffff', c2: '#ffb547',
  glow: false, glowC: '#ffb547', glowB: 18, fx: 'none', fxSpeed: 2, fxC: '#ff6a00',
  stroke: false, strokeC: '#000000', strokeW: 3,
  visible: true, locked: false, group: null, anim: null,
}

const LOOK_DEFAULTS: ImageLook = {
  glow: false, glowC: '#ffb547', glowB: 24, stroke: false, strokeC: '#ffffff', strokeW: 4, ifx: 'none', ifxSpeed: 2, ifxC: '#ff6a00', ifxOp: 1, ifxDen: 1, rotation: 0,
}

const IMAGE_DEFAULTS: Omit<ImageLayer, 'id' | 'name' | 'dot' | 'assetId'> = {
  ...LOOK_DEFAULTS, kind: 'image', x: null, y: null, w: 200, h: 200, opacity: 1, lockAspect: true, visible: true, locked: false, group: null, key: null, anim: null,
}

const FRAME_DEFAULTS: Omit<FrameLayer, 'id' | 'name' | 'dot'> = {
  ...LOOK_DEFAULTS, kind: 'frame', x: null, y: null, w: 360, h: 360, shape: 'circle', radius: 48, assetId: '',
  zoom: 1, panX: 0, panY: 0, opacity: 1, lockAspect: true,
  border: false, borderC: '#ffffff', borderW: 8, key: null,
  visible: true, locked: false, group: null, anim: null,
}

/** a bracket's kept view sizes, the broken ones dropped */
function viewSizes(raw: unknown): BracketLayer['viewSize'] {
  const out: BracketLayer['viewSize'] = {}
  if (!raw || typeof raw !== 'object') return out
  for (const v of ['all', 'upper', 'lower'] as const) {
    const z = (raw as Record<string, unknown>)[v] as Record<string, unknown> | undefined
    const n = (x: unknown, lo: number, hi: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : null)
    const w = n(z?.w, 1, 100000), sx = n(z?.sx, 1, 6), sy = n(z?.sy, 1, 6), lw = n(z?.lw, 1, 1e6)
    if (w == null || sx == null || sy == null || lw == null) continue
    const z2: BracketViewSize = { w, sx, sy, lw }
    const pos = (p: unknown) => (p === null ? null : n(p, -1e6, 1e6))
    if (z && 'x' in z) z2.x = pos(z.x)
    if (z && 'y' in z) z2.y = pos(z.y)
    const ts = n(z?.textScale, 0.5, 3), cw = n(z?.cardW, 0.5, 3), ch = n(z?.cardH, 0.5, 3)
    if (ts != null) z2.textScale = ts
    if (cw != null) z2.cardW = cw
    if (ch != null) z2.cardH = ch
    if (typeof z?.fitNames === 'boolean') z2.fitNames = z.fitNames
    out[v] = z2
  }
  return out
}

const BRACKET_DEFAULTS: Omit<BracketLayer, 'id' | 'name' | 'dot'> = {
  kind: 'bracket', x: null, y: null, w: 1200, h: 600, lockAspect: true, visible: true, locked: false, group: null, anim: null,
  title: '', format: 'single', view: 'all', players: [], results: {}, third: false, reset: true, style: DEFAULT_STYLE,
  design: 'classic', orient: 'horizontal', logos: {}, info: {}, bestOf: 0, sx: 1, sy: 1, loop: false, loopHold: 2.5,
  tag: '', dates: '', note: '', eventLogo: '', split: '', fitNames: false, textScale: 1, cardW: 1, cardH: 1, travel: 'pill', travelImage: '', travelSize: 1, travelSpeed: 1, nameLook: null,
  viewSize: {}, switchFx: 'slide', switchDur: 0.6, upperLabel: 'UPPER BRACKET', lowerLabel: 'LOWER BRACKET', pathC: '', pathGlow: 1, pathLook: null,
}

export const CHAT_DEFAULTS: Omit<ChatLayer, 'id' | 'name' | 'dot'> = {
  kind: 'chat', x: null, y: null, w: 560, h: 520, lockAspect: false, visible: true, locked: false, group: null, anim: null,
  session: '', platforms: ['tiktok'], max: 6, life: 0, font: 'Inter', size: 26, nameC: '#ffd166', textC: '#ffffff', nameColors: true,
  bubble: true, bubbleC: '#0b0d12', bubbleA: 0.72, radius: 18, avatar: true, badge: true,
  opacity: 1, fadeOld: 0.4, topFade: true, enter: 'slide', highlight: true, highlightC: '#ffd166',
}

/** platforms with their own chat button, in the order they are offered */
export const CHAT_SOURCES: readonly ChatSource[] = ['tiktok', 'youtube', 'twitch', 'kick']

/** 'all', or a list of known platforms (older boxes stored a single 'tiktok') */
function normalizePlatforms(raw: unknown): ChatPlatforms {
  if (raw === 'all') return 'all'
  const list = (Array.isArray(raw) ? raw : [raw]).filter((p): p is ChatSource => CHAT_SOURCES.includes(p as ChatSource))
  return list.length ? [...new Set(list)] : ['tiktok']
}

export function newChatLayer(patch: Partial<ChatLayer>, index: number): ChatLayer {
  return { ...CHAT_DEFAULTS, name: 'TikTok chat', dot: DOTS[index % DOTS.length], ...patch, kind: 'chat', id: uid() }
}

export const TABLE_DEFAULTS: Omit<TableLayer, 'id' | 'name' | 'dot'> = {
  kind: 'table', x: null, y: null, w: 640, h: 400, lockAspect: true, visible: true, locked: false, group: null, anim: null,
  theme: 'neon', style: themeStyle('neon'), title: 'TOP SUPPORTERS', showTitle: true, header: true,
  columns: [{ label: 'Name', align: 'left', width: 3 }, { label: 'Amount', align: 'right', width: 2 }], rows: [],
  rank: true, medals: true, zebra: true, scale: 1, shown: 0, scroll: false, scrollSpeed: 0.6, shine: true, flash: true,
}

export function newTableLayer(patch: Partial<TableLayer>, index: number): TableLayer {
  return { ...TABLE_DEFAULTS, name: 'Table', dot: DOTS[index % DOTS.length], ...patch, kind: 'table', id: uid() }
}

export const SHAPE_DEFAULTS: Omit<ShapeLayer, 'id' | 'name' | 'dot'> = {
  kind: 'shape', x: null, y: null, w: 420, h: 240, form: 'rect', lockAspect: false, visible: true, locked: false, group: null, anim: null,
  paint: 'linear', c1: '#ff7a1a', c2: '#ff3d77', angle: 35, opacity: 1, radius: 24,
  stroke: false, strokeC: '#ffffff', strokeW: 4, dash: false, glow: false, glowC: '#ff7a1a', glowB: 24, shadow: false,
  rotation: 0, points: 5, inner: 0.45, skew: 0.25,
}
export const SHAPE_FORMS: readonly ShapeForm[] = ['rect', 'ellipse', 'pill', 'triangle', 'diamond', 'polygon', 'star', 'parallelogram', 'arrow', 'line']

export function newShapeLayer(patch: Partial<ShapeLayer>, index: number): ShapeLayer {
  return { ...SHAPE_DEFAULTS, name: 'Shape', dot: DOTS[index % DOTS.length], ...patch, kind: 'shape', id: uid() }
}

export const FRAME_SHAPES: readonly FrameShape[] = ['circle', 'rounded', 'rect', 'hexagon', 'diamond']

export function newTextLayer(patch: Partial<TextLayer>, index: number): TextLayer {
  return { ...TEXT_DEFAULTS, name: `Text ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'text', id: uid() }
}

/**
 * The slide's own overlay turned into a layer (like Photoshop's Background → Layer): an image layer
 * whose picture is the overlay itself, whatever it is (image, video, GIF), so it can be grouped,
 * moved and merged with the other layers. Its file stays the slide's overlay (nothing is copied).
 */
export const BG_ASSET = '@bg'
export const isBgLayer = (l: Layer): boolean => l.kind === 'image' && l.assetId === BG_ASSET
/** the overlay's layer, or a picture merged from it: the weather's back pass goes just over it */
export const isBaseLayer = (l: Layer): boolean => l.kind === 'image' && (l.assetId === BG_ASSET || !!l.base)

/** The overlay as a layer, bottom-most and covering the canvas exactly, so nothing looks different. */
export function overlayToLayer(doc: Doc): { doc: Doc; id: string } {
  const l = newImageLayer({ assetId: BG_ASSET, name: 'Background', x: 0, y: 0, w: doc.width, h: doc.height, key: doc.bgKey, base: true }, doc.layers.length)
  return { doc: { ...doc, bgKey: null, layers: [...doc.layers, l] }, id: l.id }
}

export function newImageLayer(patch: Partial<ImageLayer> & { assetId: string }, index: number): ImageLayer {
  return { ...IMAGE_DEFAULTS, name: `Image ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'image', id: uid() }
}

/** Player's Item: four players, a wide card for a landscape overlay, in the reference's blues and purple */
export const ITEMS_DEFAULTS: Omit<ItemsLayer, 'id' | 'name' | 'dot'> = {
  kind: 'items', x: null, y: null, w: 1760, h: 264, layout: 'bar', lockAspect: false, visible: true, locked: false, group: null, anim: null,
  slots: 4, pics: ['', '', '', ''], gear: ['', '', '', ''], tags: ['PLAYER 1', 'PLAYER 2', 'PLAYER 3', 'PLAYER 4'],
  panelC: '#0d2a6b', edgeC: '#2fd4ff', accentC: '#a24cff', barC: '#8fd0ff', inkC: '#0a1f4d', font: 'Montserrat', flames: true, opacity: 1,
  pop: { from: 'bottom', speed: 0.6, hold: 6, cue: 0, hideCue: 0 },
}
export const MAX_ITEM_SLOTS = 6

/** pictures' zoom / offset in their slots: kept only when something is moved */
function adjOf(key: 'picAdj' | 'gearAdj', v: unknown) {
  if (!Array.isArray(v)) return {}
  const n = (x: unknown, d: number, a: number, b: number) => (typeof x === 'number' && Number.isFinite(x) ? Math.min(b, Math.max(a, x)) : d)
  const list = Array.from({ length: MAX_ITEM_SLOTS }, (_, i) => {
    const o = (v[i] && typeof v[i] === 'object' ? v[i] : {}) as Record<string, unknown>
    const z = n(o.z, 1, 0.1, 6)
    return { z, x: n(o.x, 0, -2, 2), y: n(o.y, 0, -2, 2), w: n(o.w, z, 0.1, 6), h: n(o.h, z, 0.1, 6), ...(o.out === true ? { out: true } : {}) }
  })
  return list.some(a => a.w !== 1 || a.h !== 1 || a.x || a.y || a.out) ? { [key]: list } : {}
}

export function newItemsLayer(patch: Partial<ItemsLayer>, index: number): ItemsLayer {
  return { ...ITEMS_DEFAULTS, name: "Player's Item", dot: DOTS[index % DOTS.length], ...patch, kind: 'items', id: uid() }
}

export function newBracketLayer(patch: Partial<BracketLayer>, index: number): BracketLayer {
  return { ...BRACKET_DEFAULTS, name: `Bracket ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'bracket', id: uid() }
}

export function newFrameLayer(patch: Partial<FrameLayer>, index: number): FrameLayer {
  return { ...FRAME_DEFAULTS, name: `Frame ${index + 1}`, dot: DOTS[index % DOTS.length], ...patch, kind: 'frame', id: uid() }
}

export function cloneLayer<T extends Layer>(l: T, patch: Partial<T>): T {
  return { ...l, ...patch, id: uid() }
}

const num = (v: unknown, d: number, min = -Infinity, max = Infinity) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : d
const optNum = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : null)
const str = (v: unknown, d: string) => (typeof v === 'string' ? v : d)
const bool = (v: unknown, d: boolean) => (typeof v === 'boolean' ? v : d)
const color = (v: unknown, d: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : d)
const oneOf = <T extends string>(v: unknown, opts: readonly T[], d: T): T => (opts.includes(v as T) ? (v as T) : d)

/** Coerce untrusted chroma-key settings; anything unusable means "off". */
export function normalizeKey(raw: unknown): ChromaKey | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const screens = Array.isArray(r.screens) ? r.screens.map(normalizeScreen).filter((s): s is KeyScreen => !!s).slice(0, 8) : []
  return {
    color: color(r.color, '#00ff00'),
    similarity: num(r.similarity, 0.4, 0, 1),
    smoothness: num(r.smoothness, 0.08, 0, 1),
    spill: num(r.spill, 0.1, 0, 1),
    ...(r.fine === false ? { fine: false } : {}),
    ...(screens.length ? { screens } : {}),
  }
}

/** the eliminated effect, or null when there is none / no media for it */
export const DEFAULT_GEN_FX: GenFx = { fixAt: 0, style: 'glow', gearC: '#9aa4b4', glowC: '#39ff7a', sparkC: '#ffb02e', smoke: 0.7, sparks: 0.7, size: 1 }

export function normalizeGenFx(raw: unknown): GenFx {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const d = DEFAULT_GEN_FX
  const num = (v: unknown, def: number, min: number, max: number) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(max, Math.max(min, v)) : def)
  const col = (v: unknown, def: string) => (typeof v === 'string' && /^#[0-9a-f]{6}$/i.test(v) ? v : def)
  return {
    fixAt: Math.round(num(r.fixAt, d.fixAt, 0, 999)), style: r.style === 'gears' ? 'gears' : 'glow', gearC: col(r.gearC, d.gearC), glowC: col(r.glowC, d.glowC), sparkC: col(r.sparkC, d.sparkC),
    smoke: num(r.smoke, d.smoke, 0, 1), sparks: num(r.sparks, d.sparks, 0, 1), size: num(r.size, d.size, 0.5, 2),
  }
}

export function normalizeElimFx(raw: unknown): ElimFx | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.assetId !== 'string' || !r.assetId) return null
  const k = normalizeKey(r.green)
  const b = (r.black && typeof r.black === 'object' ? r.black : {}) as Record<string, unknown>
  return {
    assetId: r.assetId.slice(0, 64),
    key: oneOf<ElimKeyMode>(r.key, ['none', 'green', 'black'], 'black'),
    green: { color: k?.color ?? '#00ff00', similarity: k?.similarity ?? 0.4, smoothness: k?.smoothness ?? 0.08, spill: k?.spill ?? 0.1 },
    black: { threshold: num(b.threshold, 0.06, 0, 1), softness: num(b.softness, 0.12, 0, 1) },
    place: oneOf<ElimFx['place']>(r.place, ['card', 'screen'], 'screen'),
    fit: oneOf<ElimFx['fit']>(r.fit, ['cover', 'contain'], 'cover'),
    scale: num(r.scale, 1, 0.2, 4),
    opacity: num(r.opacity, 1, 0, 1),
    loop: bool(r.loop, false),
    skull: bool(r.skull, true),
    sound: bool(r.sound, true),
    volume: num(r.volume, 1, 0, 1),
    ...(typeof r.cue === 'number' && Number.isFinite(r.cue) && r.cue > 0 ? { cue: Math.floor(r.cue) } : {}),
    ...(r.cueArea && typeof r.cueArea === 'object' ? { cueArea: cueAreaOf(r.cueArea as Record<string, unknown>) } : {}),
  }
}

/** Play now's area: inside the canvas, at least 5% of it */
export function cueAreaOf(r: Record<string, unknown>) {
  const w = num(r.w, 0.4, 0.05, 1), h = num(r.h, 0.4, 0.05, 1)
  return { w, h, x: num(r.x, (1 - w) / 2, 0, 1 - w), y: num(r.y, (1 - h) / 2, 0, 1 - h) }
}

function normalizeScreen(raw: unknown, i: number): KeyScreen | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const q = Array.isArray(r.quad) && r.quad.length === 4 ? r.quad.map(p => (Array.isArray(p) ? [num(p[0], 0, -1, 2), num(p[1], 0, -1, 2)] : null)) : null
  if (!q || q.some(p => !p)) return null
  return {
    id: typeof r.id === 'string' && /^[\w-]{1,32}$/.test(r.id) ? r.id : `K${i}`,
    name: typeof r.name === 'string' && r.name.trim() ? r.name.slice(0, 40) : `Screen ${i + 1}`,
    quad: q as ScreenQuad,
    assetId: typeof r.assetId === 'string' ? r.assetId.slice(0, 64) : '',
    fit: r.fit === 'contain' || r.fit === 'stretch' ? r.fit : 'cover',
    opacity: num(r.opacity, 1, 0, 1),
  }
}

/** Media shown on a key's screens. */
export const keyAssetIds = (k: ChromaKey | null | undefined) => (k?.screens ?? []).map(s => s.assetId).filter(Boolean)

const ANIM_TYPE_IDS: readonly AnimType[] = ['fade', 'fly-left', 'fly-right', 'fly-up', 'fly-down', 'zoom', 'pop', 'bounce', 'wipe', 'typewriter']

/** Coerce untrusted animation settings; anything unusable means "no animation". */
export function normalizeAnim(raw: unknown): LayerAnimT | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (!ANIM_TYPE_IDS.includes(r.type as AnimType)) return null
  return {
    type: r.type as AnimType,
    duration: num(r.duration, 0.6, 0.05, 30),
    delay: num(r.delay, 0, 0, 120),
    easing: oneOf<AnimEasing>(r.easing, ['linear', 'ease-out', 'ease-in-out', 'back'], 'ease-out'),
    after: oneOf<AnimAfter>(r.after, ['stay', 'exit', 'loop'], 'stay'),
    hold: num(r.hold, 3, 0, 600),
  }
}

export function normalizeGroupFx(raw: unknown): GroupFxT | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  const anim = normalizeAnim(r.anim)
  const loop = typeof r.loop === 'number' && Number.isFinite(r.loop) ? Math.min(600, Math.max(0, r.loop)) : null
  if (anim?.after === 'loop') anim.after = 'stay'
  return anim || loop != null ? { anim, loop } : null
}

/** Coerce untrusted/older layer data into a valid Layer, filling defaults. Layers without `kind` are text (v1). */
const TABLE_ROLES: readonly TableTextRole[] = ['title', 'head', 'name', 'amount', 'cell']

function normalizeLooks(raw: Record<string, unknown>): Partial<Record<TableTextRole, TextLook>> {
  const out: Partial<Record<TableTextRole, TextLook>> = {}
  for (const role of TABLE_ROLES) {
    const r = raw[role]
    if (!r || typeof r !== 'object') continue
    out[role] = normalizeLook(r as Record<string, unknown>)
  }
  return out
}

/** one styled text's look (a table part's, a bracket's team names) */
/** a picture's look (glow, outline, effect) without the picture: a Player's Item slot's, a bracket's winner's path */
function slotLook(k: Record<string, unknown>): SlotLook {
  const d = LOOK_DEFAULTS
  return {
    glow: bool(k.glow, d.glow), glowC: color(k.glowC, d.glowC), glowB: num(k.glowB, d.glowB, 0, 200),
    stroke: bool(k.stroke, d.stroke), strokeC: color(k.strokeC, d.strokeC), strokeW: num(k.strokeW, d.strokeW, 0, 100),
    ifx: oneOf<ImageFx>(k.ifx, IMAGE_FX_IDS, d.ifx), ifxSpeed: num(k.ifxSpeed, d.ifxSpeed, 0.3, 20), ifxC: color(k.ifxC, d.ifxC),
    ifxOp: num(k.ifxOp, d.ifxOp, 0, 1), ifxDen: num(k.ifxDen, d.ifxDen, 0.25, 2),
  }
}

/** a Player's Item's per-slot picture looks (only slots that have one) */
function slotLooks(key: 'picLook' | 'gearLook', v: unknown): { picLook?: (SlotLook | null)[]; gearLook?: (SlotLook | null)[] } {
  if (!Array.isArray(v)) return {}
  const list = Array.from({ length: MAX_ITEM_SLOTS }, (_, i): SlotLook | null => {
    const r = v[i]
    return r && typeof r === 'object' ? slotLook(r as Record<string, unknown>) : null
  })
  return list.some(Boolean) ? { [key]: list } : {}
}

/** a Player's Item picture's look to begin with: nothing on (the picture layers' defaults) */
export const SLOT_LOOK: SlotLook = {
  glow: LOOK_DEFAULTS.glow, glowC: LOOK_DEFAULTS.glowC, glowB: LOOK_DEFAULTS.glowB, stroke: LOOK_DEFAULTS.stroke, strokeC: LOOK_DEFAULTS.strokeC, strokeW: LOOK_DEFAULTS.strokeW,
  ifx: LOOK_DEFAULTS.ifx, ifxSpeed: LOOK_DEFAULTS.ifxSpeed, ifxC: LOOK_DEFAULTS.ifxC, ifxOp: LOOK_DEFAULTS.ifxOp, ifxDen: LOOK_DEFAULTS.ifxDen,
}

function normalizeLook(k: Record<string, unknown>): TextLook {
  return {
    font: str(k.font, 'Inter').slice(0, 80), weight: Math.round(num(k.weight, 600, 100, 900)), bold: bool(k.bold, false),
    size: num(k.size, 18, 4, 300), track: num(k.track, 0, -20, 60), upper: bool(k.upper, false),
    fill: oneOf<Fill>(k.fill, ['solid', 'gradient'], 'solid'), c1: color(k.c1, '#ffffff'), c2: color(k.c2, '#ffffff'),
    glow: bool(k.glow, false), glowC: color(k.glowC, '#ffffff'), glowB: num(k.glowB, 12, 0, 200),
    stroke: bool(k.stroke, false), strokeC: color(k.strokeC, '#000000'), strokeW: num(k.strokeW, 3, 0, 60),
    fx: oneOf<TextFx>(k.fx, TEXT_FX_IDS, 'none'), fxSpeed: num(k.fxSpeed, 2, 0.3, 20), fxC: color(k.fxC, '#ffffff'),
  }
}

/** a table's alignments per part: only valid ones */
function normalizeAligns(v: unknown): { aligns?: Partial<Record<TableTextRole, Align>> } {
  if (!v || typeof v !== 'object') return {}
  const out: Partial<Record<TableTextRole, Align>> = {}
  for (const [k, a] of Object.entries(v)) if (['title', 'head', 'name', 'amount', 'cell'].includes(k) && ALIGNS.includes(a as Align)) out[k as TableTextRole] = a as Align
  return Object.keys(out).length ? { aligns: out } : {}
}

const normalizeIntro = (r: Record<string, unknown>): RowIntro => ({
  type: oneOf<RowIntro['type']>(r.type, ['fade', 'slide', 'rise', 'pop'], 'slide'),
  stagger: num(r.stagger, 0.12, 0, 3), duration: num(r.duration, 0.5, 0.05, 5), delay: num(r.delay, 0.2, 0, 30),
})

export function normalizeLayer(raw: unknown, index: number): Layer {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const base = {
    id: typeof r.id === 'string' && r.id ? r.id : uid(),
    x: optNum(r.x), y: optNum(r.y),
    visible: bool(r.visible, true), locked: bool(r.locked, false),
    dot: color(r.dot, DOTS[index % DOTS.length]),
    group: typeof r.group === 'string' && r.group ? r.group : null,
    anim: normalizeAnim(r.anim),
    ...(r.dead === true ? { dead: true } : {}),
    ...(typeof r.link === 'string' && r.link ? { link: r.link } : {}),
    ...(typeof r.ad === 'string' && r.ad ? { ad: r.ad } : {}),
  }
  const look = (): ImageLook => {
    const d = LOOK_DEFAULTS
    return {
      glow: bool(r.glow, d.glow), glowC: color(r.glowC, d.glowC), glowB: num(r.glowB, d.glowB, 0, 200),
      stroke: bool(r.stroke, d.stroke), strokeC: color(r.strokeC, d.strokeC), strokeW: num(r.strokeW, d.strokeW, 0, 100),
      ifx: oneOf<ImageFx>(r.ifx, IMAGE_FX_IDS, d.ifx), ifxSpeed: num(r.ifxSpeed, d.ifxSpeed, 0.3, 20), ifxC: color(r.ifxC, d.ifxC),
      ifxOp: num(r.ifxOp, d.ifxOp, 0, 1), ifxDen: num(r.ifxDen, d.ifxDen, 0.25, 2),
      rotation: num(r.rotation, d.rotation, -360, 360),
    }
  }
  if (r.kind === 'items') {
    const d = ITEMS_DEFAULTS
    const slots = Math.round(num(r.slots, d.slots, 1, MAX_ITEM_SLOTS))
    const list = (v: unknown, fill: (i: number) => string) => Array.from({ length: MAX_ITEM_SLOTS }, (_, i) => (Array.isArray(v) && typeof v[i] === 'string' ? (v[i] as string).slice(0, 200) : fill(i)))
    return {
      ...base, kind: 'items',
      name: str(r.name, "Player's Item").slice(0, 80),
      // cards saved before the bar layout existed stay cards
      layout: r.layout === 'bar' ? 'bar' : 'card',
      w: num(r.w, d.w, 20, 100000), h: num(r.h, d.h, 20, 100000), lockAspect: bool(r.lockAspect, d.lockAspect),
      slots, pics: list(r.pics, () => ''), gear: list(r.gear, () => ''), tags: list(r.tags, i => `PLAYER ${i + 1}`),
      ...adjOf('picAdj', r.picAdj), ...adjOf('gearAdj', r.gearAdj),
      panelC: color(r.panelC, d.panelC), edgeC: color(r.edgeC, d.edgeC), accentC: color(r.accentC, d.accentC),
      barC: color(r.barC, d.barC), inkC: color(r.inkC, d.inkC), font: str(r.font, d.font).slice(0, 80),
      flames: bool(r.flames, d.flames), opacity: num(r.opacity, d.opacity, 0, 1),
      ...slotLooks('picLook', r.picLook), ...slotLooks('gearLook', r.gearLook),
      ...(r.nameLook && typeof r.nameLook === 'object' ? { nameLook: normalizeLook(r.nameLook as Record<string, unknown>) } : {}),
      ...(r.aura && typeof r.aura === 'object' ? (() => {
        const k = r.aura as Record<string, unknown>
        return { aura: { kind: oneOf<ItemsAura['kind']>(k.kind, ['aura', 'fire', 'water', 'wind'], 'aura'), size: num(k.size, 1, 0.3, 2), amount: num(k.amount, 1, 0.2, 1.5), speed: num(k.speed, 1, 0.25, 3) } }
      })() : {}),
      pop: (() => {
        const p = (r.pop && typeof r.pop === 'object' ? r.pop : {}) as Record<string, unknown>
        const dp = d.pop
        return {
          from: oneOf<ItemsLayer['pop']['from']>(p.from, ['top', 'bottom', 'left', 'right'], dp.from),
          speed: num(p.speed, dp.speed, 0.15, 3), hold: num(p.hold, dp.hold, 0, 600),
          cue: Math.round(num(p.cue, 0, 0, 1e9)), hideCue: Math.round(num(p.hideCue, 0, 0, 1e9)),
        }
      })(),
      // it shows with its own fly in / out (Show), not an entrance animation
      anim: null,
    }
  }
  if (r.kind === 'shape') {
    const d = SHAPE_DEFAULTS
    return {
      ...base, kind: 'shape',
      name: str(r.name, 'Shape').slice(0, 80),
      form: oneOf<ShapeForm>(r.form, SHAPE_FORMS, d.form),
      w: num(r.w, d.w, 1, 100000), h: num(r.h, d.h, 1, 100000), lockAspect: bool(r.lockAspect, d.lockAspect),
      paint: oneOf<ShapePaint>(r.paint, ['none', 'solid', 'linear', 'radial', 'image'], d.paint),
      ...(typeof r.img === 'string' && r.img ? { img: r.img } : {}),
      ...(typeof r.block === 'string' && r.block ? { block: r.block.slice(0, 60) } : {}),
      ...(r.imgFit === 'contain' ? { imgFit: 'contain' as const } : {}),
      c1: color(r.c1, d.c1), c2: color(r.c2, d.c2), angle: num(r.angle, d.angle, -360, 360), opacity: num(r.opacity, d.opacity, 0, 1),
      radius: num(r.radius, d.radius, 0, 100000),
      stroke: bool(r.stroke, d.stroke), strokeC: color(r.strokeC, d.strokeC), strokeW: num(r.strokeW, d.strokeW, 0, 500), dash: bool(r.dash, d.dash),
      glow: bool(r.glow, d.glow), glowC: color(r.glowC, d.glowC), glowB: num(r.glowB, d.glowB, 0, 300), shadow: bool(r.shadow, d.shadow),
      rotation: num(r.rotation, d.rotation, -360, 360), points: Math.round(num(r.points, d.points, 3, 12)),
      inner: num(r.inner, d.inner, 0.1, 0.95), skew: num(r.skew, d.skew, 0, 0.9),
    }
  }
  if (r.kind === 'frame') {
    const d = FRAME_DEFAULTS
    return {
      ...base, kind: 'frame',
      name: str(r.name, `Frame ${index + 1}`),
      assetId: str(r.assetId, ''),
      w: num(r.w, d.w, 1, 100000), h: num(r.h, d.h, 1, 100000),
      shape: oneOf<FrameShape>(r.shape, FRAME_SHAPES, d.shape),
      radius: num(r.radius, d.radius, 0, 100000),
      zoom: num(r.zoom, d.zoom, 1, 10),
      panX: num(r.panX, d.panX, -1, 1), panY: num(r.panY, d.panY, -1, 1),
      opacity: num(r.opacity, d.opacity, 0, 1),
      lockAspect: bool(r.lockAspect, d.lockAspect),
      border: bool(r.border, d.border), borderC: color(r.borderC, d.borderC), borderW: num(r.borderW, d.borderW, 0, 500),
      key: normalizeKey(r.key),
      ...look(),
    }
  }
  if (r.kind === 'bracket') {
    const d = BRACKET_DEFAULTS
    const st = (r.style && typeof r.style === 'object' ? r.style : {}) as Record<string, unknown>
    const res: Record<string, BracketResult> = {}
    if (r.results && typeof r.results === 'object') {
      for (const [id, v] of Object.entries(r.results as Record<string, unknown>)) {
        const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
        const sc = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) ? Math.max(0, Math.min(999, Math.round(x))) : null)
        res[id] = { s1: sc(o.s1), s2: sc(o.s2), win: o.win === 1 || o.win === 2 ? o.win : null }
      }
    }
    return {
      ...base, kind: 'bracket',
      name: str(r.name, `Bracket ${index + 1}`),
      w: num(r.w, d.w, 1, 100000), h: num(r.h, d.h, 1, 100000),
      lockAspect: true,
      title: str(r.title, ''),
      format: oneOf<BracketFormat>(r.format, ['single', 'double'], d.format),
      view: oneOf<BracketView>(r.view, ['all', 'upper', 'lower'], d.view),
      players: Array.isArray(r.players) ? r.players.slice(0, MAX_PLAYERS).map(p => (typeof p === 'string' ? p.slice(0, 60) : '')) : [],
      results: res,
      third: bool(r.third, d.third), reset: bool(r.reset, d.reset),
      style: {
        font: str(st.font, DEFAULT_STYLE.font), card: color(st.card, DEFAULT_STYLE.card), text: color(st.text, DEFAULT_STYLE.text),
        muted: color(st.muted, DEFAULT_STYLE.muted), accent: color(st.accent, DEFAULT_STYLE.accent), line: color(st.line, DEFAULT_STYLE.line),
        nameFont: str(st.nameFont, DEFAULT_STYLE.nameFont), win: color(st.win, DEFAULT_STYLE.win),
        cardFill: oneOf<BracketFill>(st.cardFill, ['solid', 'gradient'], DEFAULT_STYLE.cardFill), card2: color(st.card2, DEFAULT_STYLE.card2),
        cardAngle: num(st.cardAngle, DEFAULT_STYLE.cardAngle, 0, 360),
        // older brackets: the losers' names were the names' colour, dimmed
        lose: color(st.lose, color(st.text, DEFAULT_STYLE.text)),
        outlineW: num(st.outlineW, DEFAULT_STYLE.outlineW, 0, 12), outlineC: color(st.outlineC, DEFAULT_STYLE.outlineC), winOutlineC: color(st.winOutlineC, DEFAULT_STYLE.winOutlineC),
        lineW: num(st.lineW, DEFAULT_STYLE.lineW, 0.5, 16), pathW: num(st.pathW, DEFAULT_STYLE.pathW, 0.5, 20),
      },
      sx: num(r.sx, d.sx, 1, 6), sy: num(r.sy, d.sy, 1, 6), loop: bool(r.loop, d.loop), loopHold: num(r.loopHold, d.loopHold, 0, 15),
      design: oneOf<BracketDesign>(r.design, ['classic', 'esports', 'broadcast', 'neon'], d.design),
      orient: oneOf<BracketOrient>(r.orient, ['horizontal', 'vertical'], d.orient),
      logos: Object.fromEntries(Object.entries(r.logos && typeof r.logos === 'object' ? r.logos as Record<string, unknown> : {})
        .filter((e): e is [string, string] => typeof e[1] === 'string' && !!e[1]).map(([k, v]) => [k.trim().slice(0, 60), v])),
      info: Object.fromEntries(Object.entries(r.info && typeof r.info === 'object' ? r.info as Record<string, unknown> : {}).map(([id, v]): [string, MatchInfo] => {
        const o = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>
        return [id, {
          date: typeof o.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.date) ? o.date : '',
          time: typeof o.time === 'string' && /^\d{2}:\d{2}$/.test(o.time) ? o.time : '',
          bo: typeof o.bo === 'number' && Number.isFinite(o.bo) ? Math.max(0, Math.min(99, Math.round(o.bo))) : null,
        }]
      })),
      bestOf: Math.round(num(r.bestOf, d.bestOf, 0, 99)),
      tag: str(r.tag, '').slice(0, 60), dates: str(r.dates, '').slice(0, 60), note: str(r.note, '').slice(0, 120),
      eventLogo: typeof r.eventLogo === 'string' ? r.eventLogo : '',
      split: typeof r.split === 'string' ? r.split.slice(0, 40) : '',
      // brackets saved before these existed keep their fixed card width and the design's own names
      fitNames: bool(r.fitNames, false),
      textScale: num(r.textScale, d.textScale, 0.5, 3), cardW: num(r.cardW, d.cardW, 0.5, 3), cardH: num(r.cardH, d.cardH, 0.5, 3),
      travel: oneOf<BracketLayer['travel']>(r.travel, ['pill', 'image'], d.travel),
      travelImage: typeof r.travelImage === 'string' ? r.travelImage : '', travelSize: num(r.travelSize, d.travelSize, 0.3, 4),
      travelSpeed: num(r.travelSpeed, d.travelSpeed, 0.25, 4),
      nameLook: r.nameLook && typeof r.nameLook === 'object' ? normalizeLook(r.nameLook as Record<string, unknown>) : null,
      viewSize: viewSizes(r.viewSize),
      switchFx: oneOf<BracketSwitchFx>(r.switchFx, ['none', 'fade', 'slide', 'zoom', 'flip'], d.switchFx),
      switchDur: num(r.switchDur, d.switchDur, 0.15, 3),
      upperLabel: str(r.upperLabel, d.upperLabel).slice(0, 60), lowerLabel: str(r.lowerLabel, d.lowerLabel).slice(0, 60),
      pathC: r.pathC === '' ? '' : color(r.pathC, d.pathC), pathGlow: num(r.pathGlow, d.pathGlow, 0, 3),
      pathLook: r.pathLook && typeof r.pathLook === 'object' ? slotLook(r.pathLook as Record<string, unknown>) : null,
    }
  }
  if (r.kind === 'table') {
    const d = TABLE_DEFAULTS
    const theme = oneOf<TableTheme>(r.theme, THEMES.map(t => t.id), d.theme)
    const base0 = themeStyle(theme)
    const st = (r.style && typeof r.style === 'object' ? r.style : {}) as Record<string, unknown>
    const style: TableStyle = {
      font: str(st.font, base0.font), headFont: str(st.headFont, base0.headFont),
      panel: color(st.panel, base0.panel), panelA: num(st.panelA, base0.panelA, 0, 1),
      row: color(st.row, base0.row), rowA: num(st.rowA, base0.rowA, 0, 1),
      title: color(st.title, base0.title), head: color(st.head, base0.head), text: color(st.text, base0.text),
      muted: color(st.muted, base0.muted), accent: color(st.accent, base0.accent), line: color(st.line, base0.line),
      radius: num(st.radius, base0.radius, 0, 60),
      rowStyle: oneOf<TableRowStyle>(st.rowStyle, ['flat', 'cards', 'pills'], base0.rowStyle),
      titleAlign: oneOf<Align>(st.titleAlign, ALIGNS, base0.titleAlign),
      // custom design: only what was set
      ...(st.panelFill === 'solid' || st.panelFill === 'linear' || st.panelFill === 'radial' ? { panelFill: st.panelFill } : {}),
      ...(st.panel2 != null ? { panel2: color(st.panel2, base0.accent) } : {}),
      ...(st.panelAngle != null ? { panelAngle: num(st.panelAngle, 90, -360, 360) } : {}),
      ...(typeof st.panelImg === 'string' && st.panelImg ? { panelImg: st.panelImg.slice(0, 64), panelImgA: num(st.panelImgA, 1, 0, 1) } : {}),
      ...(typeof st.border === 'boolean' ? { border: st.border, borderC: color(st.borderC, base0.accent), borderW: num(st.borderW, 2, 0.5, 40) } : {}),
      ...(typeof st.glow === 'boolean' ? { glow: st.glow, glowC: color(st.glowC, base0.accent), glowB: num(st.glowB, 24, 0, 200) } : {}),
      ...(st.shadow === true ? { shadow: true } : {}),
      ...(st.rowFill === 'linear' ? { rowFill: 'linear' as const, row2: color(st.row2, base0.accent) } : {}),
      ...(st.rowBorder === true ? { rowBorder: true } : {}),
      ...(typeof st.headBar === 'string' ? { headBar: color(st.headBar, base0.accent) } : {}),
      ...(st.gap != null ? { gap: num(st.gap, 8, 0, 60) } : {}),
    }
    const columns: TableColumn[] = (Array.isArray(r.columns) ? r.columns : d.columns).slice(0, MAX_COLUMNS).map((c, i) => {
      const o = (c && typeof c === 'object' ? c : {}) as Record<string, unknown>
      return { label: str(o.label, `Column ${i + 1}`).slice(0, 40), align: oneOf<Align>(o.align, ALIGNS, 'left'), width: num(o.width, 1, 0.3, 10) }
    })
    if (!columns.length) columns.push({ label: 'Column 1', align: 'left', width: 1 })
    const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, MAX_ROWS)
      .map(row => columns.map((_, i) => (Array.isArray(row) && typeof row[i] === 'string' ? (row[i] as string).slice(0, 200) : '')))
    return {
      ...base, kind: 'table',
      name: str(r.name, 'Table'),
      w: num(r.w, d.w, 40, 100000), h: num(r.h, d.h, 20, 100000), lockAspect: true,
      theme, style, columns, rows,
      title: str(r.title, d.title).slice(0, 80), showTitle: bool(r.showTitle, d.showTitle), header: bool(r.header, d.header),
      rank: bool(r.rank, d.rank), medals: bool(r.medals, d.medals), zebra: bool(r.zebra, d.zebra),
      scale: num(r.scale, d.scale, 0.5, 2), shown: Math.round(num(r.shown, d.shown, 0, MAX_ROWS)),
      scroll: bool(r.scroll, d.scroll), scrollSpeed: num(r.scrollSpeed, d.scrollSpeed, 0.05, 5),
      shine: bool(r.shine, d.shine), flash: bool(r.flash, d.flash),
      ...(typeof r.unit === 'number' && r.unit > 0 ? { unit: num(r.unit, 1, 0.02, 50) } : {}),
      ...(typeof r.rowH === 'number' ? { rowH: num(r.rowH, 54, 22, 400) } : {}),
      ...(r.looks && typeof r.looks === 'object' ? { looks: normalizeLooks(r.looks as Record<string, unknown>) } : {}),
      ...(r.rowIntro && typeof r.rowIntro === 'object' ? { rowIntro: normalizeIntro(r.rowIntro as Record<string, unknown>) } : {}),
      ...normalizeAligns(r.aligns),
    }
  }
  if (r.kind === 'chat') {
    const d = CHAT_DEFAULTS
    return {
      ...base, kind: 'chat',
      name: str(r.name, 'TikTok chat'),
      w: num(r.w, d.w, 40, 100000), h: num(r.h, d.h, 40, 100000),
      lockAspect: bool(r.lockAspect, d.lockAspect),
      session: typeof r.session === 'string' ? r.session.trim().slice(0, 80) : '',
      platforms: normalizePlatforms(r.platforms),
      max: Math.round(num(r.max, d.max, 1, 30)),
      life: num(r.life, d.life, 0, 600),
      font: str(r.font, d.font),
      size: num(r.size, d.size, 8, 200),
      nameC: color(r.nameC, d.nameC), textC: color(r.textC, d.textC), nameColors: bool(r.nameColors, d.nameColors),
      bubble: bool(r.bubble, d.bubble), bubbleC: color(r.bubbleC, d.bubbleC), bubbleA: num(r.bubbleA, d.bubbleA, 0, 1),
      radius: num(r.radius, d.radius, 0, 200),
      avatar: bool(r.avatar, d.avatar), badge: bool(r.badge, d.badge),
      opacity: num(r.opacity, d.opacity, 0.1, 1), fadeOld: num(r.fadeOld, d.fadeOld, 0, 1), topFade: bool(r.topFade, d.topFade),
      enter: oneOf<ChatEnter>(r.enter, ['slide', 'pop', 'side', 'fade'], d.enter),
      highlight: bool(r.highlight, d.highlight), highlightC: color(r.highlightC, d.highlightC),
      ...(ALIGNS.includes(r.align as Align) && r.align !== 'left' ? { align: r.align as Align } : {}),
    }
  }
  if (r.kind === 'image') {
    const d = IMAGE_DEFAULTS
    return {
      ...base, kind: 'image',
      name: str(r.name, `Image ${index + 1}`),
      assetId: str(r.assetId, ''),
      w: num(r.w, d.w, 1, 100000), h: num(r.h, d.h, 1, 100000),
      opacity: num(r.opacity, d.opacity, 0, 1),
      lockAspect: bool(r.lockAspect, d.lockAspect),
      key: normalizeKey(r.key),
      ...(r.base === true ? { base: true } : {}),
      ...(() => { const carousel = normalizeCarousel(r.carousel); return carousel ? { carousel } : {} })(),
      ...look(),
    }
  }
  const d = TEXT_DEFAULTS
  return {
    ...base, kind: 'text',
    name: str(r.name, `Text ${index + 1}`),
    text: str(r.text, d.text),
    w: num(r.w, d.w, 10, 100000),
    font: str(r.font, d.font),
    weight: num(r.weight, d.weight, 100, 900),
    bold: bool(r.bold, d.bold),
    ...(typeof r.countFrom === 'number' && Number.isFinite(r.countFrom) ? { countFrom: Math.max(0, Math.min(999, Math.round(r.countFrom))) } : {}),
    ...(r.countMode === 'roman' ? { countMode: 'roman' as const } : {}),
    ...(r.countMode !== 'roman' && r.genFx && typeof r.genFx === 'object' ? { genFx: normalizeGenFx(r.genFx) } : {}),
    // strike / strikeC: the names of the first version (a slash at III), now claw marks
    ...(r.claw === true || r.strike === true ? { claw: true } : {}),
    ...(typeof (r.clawC ?? r.strikeC) === 'string' && /^#[0-9a-f]{3,8}$/i.test(String(r.clawC ?? r.strikeC)) ? { clawC: String(r.clawC ?? r.strikeC) } : {}),
    size: num(r.size, d.size, 4, 2000),
    lh: num(r.lh, d.lh, 0.5, 3),
    track: num(r.track, d.track, -50, 200),
    align: oneOf<Align>(r.align, ALIGNS, d.align),
    fill: oneOf<Fill>(r.fill, ['solid', 'gradient'], d.fill),
    c1: color(r.c1, d.c1), c2: color(r.c2, d.c2),
    glow: bool(r.glow, d.glow), glowC: color(r.glowC, d.glowC), glowB: num(r.glowB, d.glowB, 0, 200),
    // glowFx / glowSpeed: the names used before the effect list grew (pulse, flicker, shine)
    fx: oneOf<TextFx>(r.fx ?? r.glowFx, TEXT_FX_IDS, d.fx), fxSpeed: num(r.fxSpeed ?? r.glowSpeed, d.fxSpeed, 0.3, 20), fxC: color(r.fxC, d.fxC),
    stroke: bool(r.stroke, d.stroke), strokeC: color(r.strokeC, d.strokeC), strokeW: num(r.strokeW, d.strokeW, 0, 60),
    ...(normalizeMarquee(r.marquee) ? { marquee: normalizeMarquee(r.marquee) } : {}),
    ...(() => {
      const c = r.car as Record<string, unknown> | undefined
      return c && typeof c === 'object' && typeof c.id === 'string' && c.id && typeof c.item === 'string' && c.item ? { car: { id: c.id, item: c.item } } : {}
    })(),
  }
}

export const DEFAULT_MARQUEE: Marquee = { speed: 120, dir: 'left', gap: 120, fade: true }

function normalizeMarquee(raw: unknown): Marquee | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  return {
    speed: num(r.speed, DEFAULT_MARQUEE.speed, 5, 2000),
    dir: r.dir === 'right' ? 'right' : 'left',
    gap: num(r.gap, DEFAULT_MARQUEE.gap, 0, 4000),
    fade: bool(r.fade, DEFAULT_MARQUEE.fade),
  }
}

/** Font families a layer draws with (for loading, saving and uploading the custom ones). */
export function layerFonts(l: Layer): string[] {
  if (l.kind === 'items') return [l.font, ...(l.nameLook ? [l.nameLook.font] : [])]
  if (l.kind === 'text' || l.kind === 'chat') return [l.font]
  if (l.kind === 'bracket') return [...(l.design === 'classic' ? [l.style.font] : [l.style.font, l.style.nameFont]), ...(l.nameLook ? [l.nameLook.font] : [])]
  if (l.kind === 'table') return [l.style.font, l.style.headFont, ...Object.values(l.looks ?? {}).map(k => k!.font)]
  return []
}

/** Images used by a doc: its layers' and the background's screens. */
export const docAssetIds = (d: { layers: Layer[]; bgKey: ChromaKey | null; elimFx?: { assetId: string } | null; ads?: Doc['ads'] }) => [
  ...d.layers.flatMap(layerAssetIds), ...keyAssetIds(d.bgKey), ...(d.elimFx?.assetId ? [d.elimFx.assetId] : []),
  // the pictures of the ads not on show (saved and uploaded too, so switching to them works live)
  ...(d.ads?.variants ?? []).flatMap(v => Object.values(v.pics)).filter(Boolean),
]

/** Images used by a layer: an image layer's picture, a filled frame's, a bracket's team logos. */
export function layerAssetIds(l: Layer): string[] {
  if (l.kind === 'image' && l.carousel) return [...new Set([...(l.assetId && l.assetId !== BG_ASSET ? [l.assetId] : []), ...l.carousel.items.filter(id => id !== TEXT_SLIDE)])].concat(keyAssetIds(l.key))
  if (l.kind === 'image' || l.kind === 'frame') return [...(l.assetId && l.assetId !== BG_ASSET ? [l.assetId] : []), ...keyAssetIds(l.key)]
  if (l.kind === 'bracket') return [...Object.values(l.logos), ...(l.eventLogo ? [l.eventLogo] : []), ...(l.travelImage ? [l.travelImage] : [])]
  if (l.kind === 'table') return l.style.panelImg ? [l.style.panelImg] : []
  if (l.kind === 'shape') return l.img ? [l.img] : []
  if (l.kind === 'items') return [...l.pics, ...l.gear].filter(Boolean)
  return []
}

/**
 * Scale a layer by `k` around (ox, oy). `x`/`y` are its resolved position (auto-centred layers get fixed).
 * Text scales its box and font (and effects); images and frames scale their box.
 */
export function scaleLayer(l: Layer, k: number, x: number, y: number, ox: number, oy: number): Layer {
  const pos = { x: Math.round(ox + (x - ox) * k), y: Math.round(oy + (y - oy) * k) }
  if (l.kind === 'text') {
    return {
      ...l, ...pos, w: Math.max(10, Math.round(l.w * k)), size: Math.max(4, Math.round(l.size * k)),
      track: Math.round(l.track * k * 10) / 10, strokeW: Math.round(l.strokeW * k * 10) / 10, glowB: Math.round(l.glowB * k),
    }
  }
  if (l.kind === 'bracket') {
    const at = (p: number | null | undefined, o: number) => (p == null ? p : Math.round(o + (p - o) * k))
    const viewSize = Object.fromEntries(Object.entries(l.viewSize).map(([v, z]) => [v, { ...z, w: Math.max(1, Math.round(z.w * k)), x: at(z.x, ox), y: at(z.y, oy) }]))
    return { ...l, ...pos, w: Math.max(1, Math.round(l.w * k)), h: Math.max(1, Math.round(l.h * k)), viewSize }
  }
  if (l.kind === 'table') return { ...l, ...pos, w: Math.max(40, Math.round(l.w * k)), h: Math.max(20, Math.round(l.h * k)), ...(l.unit != null ? { unit: l.unit * k } : {}) }
  if (l.kind === 'chat') return { ...l, ...pos, w: Math.max(40, Math.round(l.w * k)), h: Math.max(40, Math.round(l.h * k)), size: Math.max(8, Math.round(l.size * k)), radius: Math.round(l.radius * k) }
  if (l.kind === 'items') return { ...l, ...pos, w: Math.max(20, Math.round(l.w * k)), h: Math.max(20, Math.round(l.h * k)), ...(l.nameLook ? { nameLook: { ...l.nameLook, size: Math.max(4, Math.round(l.nameLook.size * k)), strokeW: Math.round(l.nameLook.strokeW * k * 10) / 10, glowB: Math.round(l.nameLook.glowB * k) } } : {}) }
  if (l.kind === 'shape') return { ...l, ...pos, w: Math.max(1, Math.round(l.w * k)), h: Math.max(1, Math.round(l.h * k)), radius: Math.round(l.radius * k), strokeW: Math.round(l.strokeW * k * 10) / 10, glowB: Math.round(l.glowB * k) }
  const box = { w: Math.max(1, Math.round(l.w * k)), h: Math.max(1, Math.round(l.h * k)), glowB: Math.round(l.glowB * k), strokeW: Math.round(l.strokeW * k * 10) / 10 }
  if (l.kind === 'image') {
    // a carousel's other pictures scale with it, each in its own place
    const boxes = l.carousel?.boxes?.map(b => (b ? { x: Math.round(ox + (b.x - ox) * k), y: Math.round(oy + (b.y - oy) * k), w: Math.max(1, Math.round(b.w * k)), h: Math.max(1, Math.round(b.h * k)) } : null))
    return { ...l, ...pos, ...box, ...(l.carousel && boxes ? { carousel: { ...l.carousel, boxes } } : {}) }
  }
  return { ...l, ...pos, ...box, radius: Math.round(l.radius * k), borderW: Math.round(l.borderW * k * 10) / 10 }
}

/**
 * Split the layer list into top-level units: each top-level group's block (sub-groups included) is one
 * unit, every loose layer a unit of its own. Returns [start, end) index pairs.
 */
export function layerUnits(layers: Layer[], doc: Pick<Doc, 'groupParent'> = {}): [number, number][] {
  return unitsIn(doc, layers, null).map(([a, b]) => [a, b])
}

/**
 * Drop groups nobody uses any more (a group may hold a single layer, e.g. a one-element template) and
 * their animations; a sub-group whose parent went away moves up to the next one. Then every group is
 * made one block again (see arrange).
 */
export function tidyGroups(doc: Doc): Doc {
  const used = new Set<string>()
  for (const l of doc.layers) for (const g of chainOf(doc, l.group)) used.add(g)
  const groups: Record<string, string> = {}
  for (const g of used) groups[g] = doc.groups[g] ?? 'Group'
  const groupParent: Record<string, string> = {}
  for (const g of used) {
    // the nearest ancestor still in use
    const up = chainOf(doc, g).slice(1).find(p => used.has(p))
    if (up) groupParent[g] = up
  }
  // a loop in a broken file (a group inside itself): cut where it closes
  let cut = false
  for (const g of Object.keys(groupParent)) {
    const seen = new Set([g])
    for (let p: string | undefined = groupParent[g]; p; p = groupParent[p]) {
      // back at itself: it is in the loop, which is cut here; a loop further up is cut at one of its own
      if (p === g) { delete groupParent[g]; cut = true; break }
      if (seen.has(p)) break
      seen.add(p)
    }
  }
  const groupFx: Doc['groupFx'] = {}
  for (const g of used) if (doc.groupFx?.[g]) groupFx[g] = doc.groupFx[g]
  const next = { ...doc, groups, groupParent, groupFx }
  // after a cut, once more: groups that were only reachable through the loop are dropped
  return cut ? tidyGroups(next) : { ...next, layers: arrange(next, doc.layers) }
}
