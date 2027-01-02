/** justify: a line's words spread to fill its box from edge to edge */
export type Align = 'left' | 'center' | 'right' | 'justify'
export type Fill = 'solid' | 'gradient'
export type Tool = 'select' | 'text'
export type ExportFormat = 'png' | 'gif' | 'mp4'
export type ResetMode = 'keep-overlay' | 'blank'

/** looping text effect (see lib/textfx.ts) */
export type TextFx = 'none' | 'pulse' | 'flicker' | 'shine' | 'glitter' | 'fire' | 'blood' | 'gore' | 'electric'
  | 'rainbow' | 'flow' | 'hologram' | 'chase' | 'wave' | 'shake' | 'heartbeat' | 'glitch'

/** looping effect on a picture / frame's glow and outline (see lib/imagefx.ts) */
export type ImageFx = 'none' | 'pulse' | 'flicker' | 'rainbow' | 'shine' | 'glitter' | 'prism' | 'scan'
  | 'burning' | 'burned' | 'blood' | 'gore' | 'splatter' | 'electric' | 'frost' | 'toxic' | 'smoke'
  | 'holy' | 'shadow' | 'ripple' | 'heartbeat' | 'float' | 'shake' | 'swing' | 'spin' | 'bounce' | 'glitch'

/** Glow and outline around a picture or frame, following its shape (transparent parts included). */
export interface ImageLook {
  glow: boolean
  glowC: string
  /** glow size (blur) in px */
  glowB: number
  stroke: boolean
  strokeC: string
  strokeW: number
  /** looping effect */
  ifx: ImageFx
  /** seconds per effect cycle */
  ifxSpeed: number
  /** colour used by effects that have one (fire, blood, frost…) */
  ifxC: string
  /** the effect's own opacity 0..1 (the picture keeps the layer's opacity) */
  ifxOp: number
  /** how much of the effect: particles, drips, bolts, sparkles, motion (0.25..2, 1 = as designed) */
  ifxDen: number
  /** degrees, clockwise around its centre (the picture, its glow and effects turn together) */
  rotation: number
}

export type AnimType = 'fade' | 'fly-left' | 'fly-right' | 'fly-up' | 'fly-down' | 'zoom' | 'pop' | 'bounce' | 'wipe' | 'typewriter'
export type AnimEasing = 'linear' | 'ease-out' | 'ease-in-out' | 'back'
/** after the entrance: stay on screen, leave again after `hold`, or keep repeating in → hold → out */
export type AnimAfter = 'stay' | 'exit' | 'loop'

/** Entrance animation of a layer (PowerPoint style). Times are in seconds. */
export interface LayerAnim {
  type: AnimType
  duration: number
  delay: number
  easing: AnimEasing
  after: AnimAfter
  /** seconds fully visible before leaving (exit / loop) */
  hold: number
}

/** Animation of a whole group / template, on top of its elements' own animations. */
export interface GroupFx {
  /** entrance of the group as one block (after: stay or exit; repeating is done by `loop`) */
  anim: LayerAnim | null
  /** repeat everything in the group (block + elements) like a GIF: pause in seconds before each repeat; null = no loop */
  loop: number | null
}

interface LayerBase {
  id: string
  name: string
  /** null = auto-centred horizontally */
  x: number | null
  /** null = auto-centred vertically */
  y: number | null
  w: number
  visible: boolean
  locked: boolean
  dot: string
  /** id of the group this layer belongs to (members are kept next to each other in the list) */
  group: string | null
  /** entrance animation, null = none */
  anim: LayerAnim | null
  /** marked as eliminated: greyed out, nearly black, with a skull on top (absent = no) */
  dead?: boolean
  /** generator counter: the icon (frame) and its count (text) share this id; each can sit anywhere */
  link?: string
  /** an ad's own text / picture / video placed freely in the ad break: shown only while that ad (AdContent id) is on */
  ad?: string
}

/**
 * A generator's repair effects, drawn around its icon: until the count reaches `fixAt` the machine is
 * broken (sparks and smoke); once it does, it glows up bright green.
 */
/** generator repair effect: smoke & sparks then a glow-up, or the same with three jammed gears that start turning */
export type GenFxStyle = 'glow' | 'gears'

export interface GenFx {
  /** the count at which the generator is fixed (counting down from a higher start, or up from a lower one) */
  fixAt: number
  style: GenFxStyle
  /** the gears' metal (style 'gears') */
  gearC: string
  /** the glow when fixed */
  glowC: string
  /** the sparks while broken */
  sparkC: string
  /** 0..1 how much smoke */
  smoke: number
  /** 0..1 how many sparks */
  sparks: number
  /** size of the effects around the icon, multiplier */
  size: number
}

/** Running text (news-ticker style): the text scrolls through its box on one line, endlessly. */
export interface Marquee {
  /** pixels per second */
  speed: number
  /** the way the text moves */
  dir: 'left' | 'right'
  /** space between the end of the text and its next repeat, in px */
  gap: number
  /** fade the text out at both ends of the box */
  fade: boolean
}

export interface TextLayer extends LayerBase {
  kind: 'text'
  /** running text, null / absent = off */
  marquee?: Marquee | null
  text: string
  font: string
  weight: number
  /** counter: the value Reset goes back to (the count itself lives in the text) */
  countFrom?: number
  /** counter style: absent = a number counting down (generator); 'roman' = empty → I → III counting up (hook counter) */
  countMode?: 'roman'
  /** drawn as three blood-red claw marks instead of its letters (a hook counter at III); same box, so nothing moves */
  claw?: boolean
  /** colour of the claw marks */
  clawC?: string
  /** generator: repair effects (broken machine until the count reaches its target, then a green glow-up); absent = off */
  genFx?: GenFx | null
  /** bold: the font's real bold weight when it has one, else a thickened outline in the fill colour */
  bold: boolean
  size: number
  lh: number
  track: number
  align: Align
  fill: Fill
  c1: string
  c2: string
  glow: boolean
  glowC: string
  glowB: number
  /** looping text effect */
  fx: TextFx
  /** seconds per effect cycle */
  fxSpeed: number
  /** colour used by effects that have one (fire, blood, electric…) */
  fxC: string
  stroke: boolean
  strokeC: string
  strokeW: number
  /** a carousel's own text: shown with one of its pictures only, and handed over with it (absent = a text of its own) */
  car?: CarText
}

/** which carousel (image layer id) and which of its pictures (its key, see Carousel.keys) a text goes with */
export interface CarText { id: string; item: string }

/** Green-screen removal settings (OBS-style chroma key). Values are 0..1. */
export interface ChromaKey {
  /** colour to remove */
  color: string
  /** how close to the key colour a pixel must be to disappear */
  similarity: number
  /** width of the soft edge */
  smoothness: number
  /** how much leftover key colour is washed out of the edges */
  spill: number
  /** keep thin bright details (white logos, lines, small text, hair) the 3×3 average would remove; absent = on */
  fine?: boolean
  /** separate screens of the key colour, each optionally showing its own media (absent = none) */
  screens?: KeyScreen[]
}

/** four corners in 0..1 of the keyed picture: top-left, top-right, bottom-right, bottom-left */
export type ScreenQuad = [[number, number], [number, number], [number, number], [number, number]]
/** cover: fill and crop · contain: all of it, black bars · stretch: to the corners */
export type ScreenFit = 'cover' | 'contain' | 'stretch'

/** One green screen of a keyed picture, and what it shows (warped onto its corners, under the picture). */
export interface KeyScreen {
  id: string
  name: string
  quad: ScreenQuad
  /** image / GIF / video from the asset library; '' = nothing (the screen stays see-through) */
  assetId: string
  fit: ScreenFit
  /** 0..1 */
  opacity: number
}

/** A picture, video or animated GIF placed on top of the background (logo, badge, sticker…). */
export interface ImageLayer extends LayerBase, ImageLook {
  kind: 'image'
  /** key into the asset library; the binary lives outside the (undoable) doc */
  assetId: string
  h: number
  /** 0..1 */
  opacity: number
  lockAspect: boolean
  /** green-screen removal, null = off */
  key: ChromaKey | null
  /** the overlay (or a picture merged from it): the weather's back pass is drawn just over it */
  base?: boolean
  /** a carousel: several pictures / videos taking turns in this box (absent = a single picture, `assetId`) */
  carousel?: Carousel
}

/** how one carousel picture gives way to the next */
export type CarouselFx =
  | 'glitter-fade' | 'glow-dust' | 'fade' | 'dip' | 'flash' | 'light-leak'
  | 'slide-left' | 'slide-right' | 'slide-up' | 'slide-down'
  | 'push-left' | 'push-right' | 'push-up' | 'push-down'
  | 'wipe-left' | 'wipe-right' | 'wipe-up' | 'wipe-down' | 'wipe-diagonal' | 'clock'
  | 'iris' | 'diamond' | 'heart' | 'star' | 'ripple'
  | 'blinds' | 'blinds-v' | 'bars' | 'tiles' | 'pixelate' | 'glitch' | 'shatter'
  | 'zoom-in' | 'zoom-out' | 'spin' | 'flip' | 'flip-v' | 'cube'
  | 'sparkle' | 'confetti' | 'random'

/** cover: fills the box, cropped · contain: all of it, the rest see-through · stretch: to the box */
export type CarouselFit = 'cover' | 'contain' | 'stretch'

/** Pictures / videos shown one after the other in an image layer's box, each handing over with a transition. */
export interface Carousel {
  /** asset ids in order (the layer's `assetId` is the first one) */
  items: string[]
  /** seconds each one stays before the next comes in */
  hold: number
  /** seconds the transition takes */
  dur: number
  fx: CarouselFx
  /** the transition's colour (glitter, the dip, the flash, wipe edges, confetti…) */
  color: string
  /** its second colour (glitter, confetti, light leak) */
  color2: string
  fit: CarouselFit
  /** which way the wind blows the glitter (Glitter fade): right, left, or turning each time */
  wind: CarouselWind
  /** how much dust (Glowing dust, Glitter fade): 1 = as designed, 0.25..3 */
  dust: number
  /**
   * each picture's own place and size on the slide (absent / null = the layer's box). The picture being
   * edited (`edit`) lives in the layer's own x / y / w / h instead, so moving and sizing the layer moves it.
   */
  boxes?: (CarouselBox | null)[]
  /** the picture placed in the layer's box, the one dragged and sized on the canvas (default 0) */
  edit?: number
  /** each picture's lasting key (its texts point to it; absent = made from the order) */
  keys?: string[]
  /** each picture's own transition to the next one (absent / null = the carousel's `fx`) */
  fxs?: (CarouselFx | null)[]
}

export interface CarouselBox { x: number; y: number; w: number; h: number }

export type CarouselWind = 'right' | 'left' | 'alt'

export type FrameShape = 'circle' | 'rounded' | 'rect' | 'hexagon' | 'diamond'

/** A shaped placeholder: a dropped image is scaled to cover the shape and clipped to it. */
export interface FrameLayer extends LayerBase, ImageLook {
  kind: 'frame'
  h: number
  shape: FrameShape
  /** corner radius for 'rounded', in px */
  radius: number
  /** '' = empty frame (shows a placeholder in the editor only) */
  assetId: string
  /** 1 = the image just covers the frame */
  zoom: number
  /** -1..1: which part of the image shows when it overflows (0 = centre) */
  panX: number
  panY: number
  opacity: number
  lockAspect: boolean
  border: boolean
  borderC: string
  borderW: number
  /** green-screen removal on the frame's image, null = off */
  key: ChromaKey | null
}

export type BracketFormat = 'single' | 'double'
/** which part of a double-elimination bracket is shown */
export type BracketView = 'all' | 'upper' | 'lower'
/** how switching the view (Both / Upper only / Lower only) animates */
export type BracketSwitchFx = 'none' | 'fade' | 'slide' | 'zoom' | 'flip'
/**
 * a view's own size, kept while another view is on: its width and stretch, the layout's own width then, its place
 * and its cards' size (absent in brackets saved before: the view then takes the element's as they are)
 */
export interface BracketViewSize {
  w: number; sx: number; sy: number; lw: number
  x?: number | null; y?: number | null
  textScale?: number; cardW?: number; cardH?: number; fitNames?: boolean
}

/** A played (or partly entered) match: scores, and which side won (1 = top, 2 = bottom). */
export interface BracketResult {
  s1: number | null
  s2: number | null
  win: 1 | 2 | null
}

export interface BracketStyle {
  font: string
  /** match card */
  card: string
  /** names, scores */
  text: string
  /** seeds, round titles, losers, empty slots */
  muted: string
  /** the winner's row, matches being played, the champion */
  accent: string
  /** connector lines */
  line: string
  /** team names (esports design: a tall condensed font reads best) */
  nameFont: string
  /** the winner's name (esports design) */
  win: string
  /** match cards: one colour, or a gradient from `card` to `card2` */
  cardFill: BracketFill
  card2: string
  /** gradient direction in degrees (0 = left → right, 90 = top → bottom) */
  cardAngle: number
  /** the losers' names (and scores), dimmed as they lose */
  lose: string
  /** team names' outline: width in design px (0 = none), colour, and the winner's outline colour */
  outlineW: number
  outlineC: string
  winOutlineC: string
  /** connector lines' thickness, and the winner's lit path's */
  lineW: number
  pathW: number
}

export type BracketFill = 'solid' | 'gradient'

/** classic: compact cards; esports: logo, big team name and a separate score box, with the match label and date above */
export type BracketDesign = 'classic' | 'esports' | 'broadcast' | 'neon'
/** horizontal: rounds left → right; vertical: rounds top → bottom */
export type BracketOrient = 'horizontal' | 'vertical'

/** Schedule of one match, shown on its card. */
export interface MatchInfo {
  /** YYYY-MM-DD ('' = none) */
  date: string
  /** HH:MM ('' = none) */
  time: string
  /** best of N for this match (null = the bracket's default) */
  bo: number | null
}

/**
 * A tournament bracket (single or double elimination). The matches are derived from the players
 * (in seed order) and the format; only the results are stored, keyed by match id (lib/bracket.ts).
 */
export interface BracketLayer extends LayerBase {
  kind: 'bracket'
  h: number
  lockAspect: boolean
  title: string
  format: BracketFormat
  view: BracketView
  /** names in seed order (1st = seed 1) */
  players: string[]
  results: Record<string, BracketResult>
  /** single elimination: a match for 3rd place */
  third: boolean
  /** double elimination: a second grand final when the lower-bracket player wins the first */
  reset: boolean
  style: BracketStyle
  design: BracketDesign
  orient: BracketOrient
  /** team logos: player name → assetId (by name, so shuffling the seeds keeps them) */
  logos: Record<string, string>
  /** per match id: date, time, best of */
  info: Record<string, MatchInfo>
  /** best of N shown on every match ("M1 - BO5"); 0 = not shown */
  bestOf: number
  /** stretched wider / taller than its natural shape (≥ 1): the extra room spreads the rounds and matches apart */
  sx: number
  sy: number
  /** replay the results over and over: round by round, winners travel on and losers dim, then it starts again */
  loop: boolean
  /** seconds the finished bracket stays before the replay starts again */
  loopHold: number
  /** broadcast design: the banner's small texts left and right of the title (e.g. "SEASON 4", "OCT 15 - 18") */
  tag: string
  dates: string
  /** broadcast design: the strip under the bracket (e.g. "ALL SERIES ARE BEST OF 5") */
  note: string
  /** broadcast design: the event's logo in the banner (and on the slots still to be decided); an asset id or '' */
  eventLogo: string
  /**
   * a double-elimination bracket split into two elements (its upper and its lower half, `view`), each moved
   * and sized on its own: they share this id and keep their data (players, results, look…) in sync; '' = whole
   */
  split: string
  /** the cards as wide as the longest team name needs (narrower or wider than the design's own width) */
  fitNames: boolean
  /** every card's text (names, scores, schedule), relative to the design's own size (1 = as designed) */
  textScale: number
  /** every card's width and height, relative to the design's own (1 = as designed; the text keeps its size) */
  cardW: number
  cardH: number
  /** how a winner travels to the next match: a pill with its logo and name, or a picture dragging sparks */
  travel: 'pill' | 'image'
  /** the travelling picture (an asset id; '' = none yet, the pill is used) */
  travelImage: string
  /** the travelling picture's size, relative to its default height (1) */
  travelSize: number
  /** how fast a winner travels to the next match (1 = as designed, 2 = twice as fast) */
  travelSpeed: number
  /**
   * the team names' text style, like a text box's (font, weight, case, spacing, colour / gradient, glow,
   * outline, effect); its `size` is not used: each design keeps its own name size. null = the design's own
   */
  nameLook: TextLook | null
  /** each view's own size, place and card size, kept while another one is on: switching Upper / Lower only never changes them */
  viewSize: Partial<Record<BracketView, BracketViewSize>>
  /** switching the view animates: how, and how long (seconds) */
  switchFx: BracketSwitchFx
  switchDur: number
  /** double elimination: the titles over the upper and the lower bracket ('' = none, and no room kept for it) */
  upperLabel: string
  lowerLabel: string
  /** the winner's lit path: its colour ('' = the design's own), and how strong its soft glow is (0 = none, 1 = as designed) */
  pathC: string
  pathGlow: number
  /** the winner's lit path: glow, outline and looping effect, like a picture's (null = none) */
  pathLook: SlotLook | null
}

/** how a new comment arrives */
export type ChatEnter = 'slide' | 'pop' | 'side' | 'fade'

/** platforms with their own chat button */
export type ChatSource = 'tiktok' | 'youtube' | 'twitch' | 'kick'
/** which platforms a chat box shows: some of them, or every platform Social Stream Ninja captures */
export type ChatPlatforms = 'all' | ChatSource[]

/**
 * Live comments from a stream (TikTok, YouTube, and any platform Social Stream Ninja captures), received
 * from Social Stream Ninja's API server by session id. The editor and the OBS page both connect.
 */
export interface ChatLayer extends LayerBase {
  kind: 'chat'
  h: number
  lockAspect: boolean
  /** Social Stream Ninja session id ('' = not set up yet) */
  session: string
  platforms: ChatPlatforms
  /** most comments on screen at once */
  max: number
  /** seconds a comment stays before fading out (0 = until pushed out) */
  life: number
  font: string
  size: number
  nameC: string
  textC: string
  /** use the colour the platform gives a name, when there is one */
  nameColors: boolean
  bubble: boolean
  bubbleC: string
  /** 0..1 */
  bubbleA: number
  radius: number
  avatar: boolean
  /** small platform label next to the name (when showing every platform) */
  badge: boolean
  /** the whole box, 0.1..1 */
  opacity: number
  /** how see-through the oldest comment gets (newest = 100%); 1 = no fading */
  fadeOld: number
  /** comments fade out softly as they reach the top of the box */
  topFade: boolean
  enter: ChatEnter
  /** the newest comment lights up for a moment */
  highlight: boolean
  highlightC: string
  /** where comments sit in the box and how their text lines up (absent = left) */
  align?: Align
}

/** a table's look, from its template (every colour can be changed after) */
export type TableTheme = 'neon' | 'gold' | 'glass' | 'esports' | 'minimal' | 'candy'
/** flat: one panel with lines; cards: a rounded card per row; pills: fully rounded rows */
export type TableRowStyle = 'flat' | 'cards' | 'pills'

export interface TableColumn {
  label: string
  align: Align
  /** share of the width (relative to the other columns) */
  width: number
}

export interface TableStyle {
  font: string
  /** title and header */
  headFont: string
  /** the panel behind everything */
  panel: string
  panelA: number
  /** rows */
  row: string
  rowA: number
  title: string
  head: string
  text: string
  muted: string
  /** amounts, the first row, highlights */
  accent: string
  line: string
  radius: number
  rowStyle: TableRowStyle
  titleAlign: Align
  /* ---- custom design (absent = the template's own look) ---- */
  /** panel paint: solid, or a gradient from `panel` to `panel2` */
  panelFill?: 'solid' | 'linear' | 'radial'
  panel2?: string
  /** degrees, for the linear gradient */
  panelAngle?: number
  /** a picture behind everything in the panel (asset id), covering it */
  panelImg?: string
  /** 0..1 */
  panelImgA?: number
  /** the panel's outline: on with its colour and width (absent = the template's) */
  border?: boolean
  borderC?: string
  borderW?: number
  /** a coloured glow around the panel */
  glow?: boolean
  glowC?: string
  glowB?: number
  /** a soft shadow under the panel */
  shadow?: boolean
  /** rows: solid, or a left → right gradient from `row` to `row2` */
  rowFill?: 'solid' | 'linear'
  row2?: string
  /** a thin outline around each row (in `line` colour) */
  rowBorder?: boolean
  /** a coloured bar behind the column headers (absent / null = none) */
  headBar?: string | null
  /** space between rows in design units (absent: the template's) */
  gap?: number
}

/** The parts of a table whose text can be styled on its own. */
export type TableTextRole = 'title' | 'head' | 'name' | 'amount' | 'cell'

/** A text box's look, for one part of a table (sizes in the table's design units: px at 100%). */
export interface TextLook {
  font: string
  weight: number
  bold: boolean
  size: number
  track: number
  upper: boolean
  fill: Fill
  c1: string
  c2: string
  glow: boolean
  glowC: string
  glowB: number
  stroke: boolean
  strokeC: string
  strokeW: number
  fx: TextFx
  fxSpeed: number
  fxC: string
}

/** Rows coming in one after another when the slide goes on air. */
export interface RowIntro {
  type: 'fade' | 'slide' | 'rise' | 'pop'
  /** seconds between two rows */
  stagger: number
  /** seconds each row takes */
  duration: number
  /** seconds before the first row */
  delay: number
}

/**
 * A table on the overlay (donors, top supporters, a leaderboard…): a title, column headers and rows
 * of text, drawn from a template. Its height follows its rows; `shown` + `scroll` turn a long list
 * into a rolling one.
 */
export interface TableLayer extends LayerBase {
  kind: 'table'
  h: number
  lockAspect: boolean
  theme: TableTheme
  style: TableStyle
  title: string
  showTitle: boolean
  header: boolean
  columns: TableColumn[]
  /** cell texts, one array per row (as long as `columns`) */
  rows: string[][]
  /** a #1, #2… column on the left */
  rank: boolean
  /** gold / silver / bronze for the top three */
  medals: boolean
  /** alternate row shading */
  zebra: boolean
  /** text and row size, 1 = normal */
  scale: number
  /** rows visible at once (0 = all) */
  shown: number
  /** more rows than shown: roll through them like credits */
  scroll: boolean
  /** rows per second while rolling */
  scrollSpeed: number
  /** a light sweeps over the first row now and then */
  shine: boolean
  /** a row that was just added slides in and lights up */
  flash: boolean
  /**
   * px per design unit (the size of its text and spacing). Absent: it follows the width (the table
   * scales like a picture). Set once the table is stretched one way, so text keeps its size.
   */
  unit?: number
  /** row height in design units (absent: 54 × scale); dragging a row line or the bottom handle sets it */
  rowH?: number
  /** custom text looks per part (absent = the template's) */
  looks?: Partial<Record<TableTextRole, TextLook>>
  /** rows' entrance on air (absent / null = none) */
  rowIntro?: RowIntro | null
  /** alignment per part, over the columns' own (and the template's title) */
  aligns?: Partial<Record<TableTextRole, Align>>
}

export type ShapeForm = 'rect' | 'ellipse' | 'pill' | 'triangle' | 'diamond' | 'polygon' | 'star' | 'parallelogram' | 'arrow' | 'line'
/** none: outline only · solid · linear / radial gradient from c1 to c2 */
export type ShapePaint = 'none' | 'solid' | 'linear' | 'radial' | 'image'

/** A vector shape (panel, badge, divider, star…), drawn fresh at any size. */
export interface ShapeLayer extends LayerBase {
  kind: 'shape'
  form: ShapeForm
  h: number
  lockAspect: boolean
  paint: ShapePaint
  c1: string
  c2: string
  /** gradient direction, degrees (0 = left → right) */
  angle: number
  /** 0..1 */
  opacity: number
  /** corner rounding in px (rect, triangle, polygon, star…); a line: round ends when > 0 */
  radius: number
  stroke: boolean
  strokeC: string
  strokeW: number
  dash: boolean
  glow: boolean
  glowC: string
  glowB: number
  /** soft drop shadow under it */
  shadow: boolean
  /** degrees, around its centre */
  rotation: number
  /** polygon sides / star points */
  points: number
  /** star: inner radius as a share of the outer one */
  inner: number
  /** parallelogram slant / arrow head size, 0..1 */
  skew: number
  /** paint 'image': the picture filling the shape (asset id), cropped to cover it */
  img?: string
  /** a game set's ad block: its name in the Ad break card, where its background is picked */
  block?: string
  /** paint 'image': 'cover' (absent) fills the shape, cropping the picture; 'contain' shows the whole picture inside it */
  imgFit?: 'cover' | 'contain'
}

/**
 * Player's Item: a framed card for a team, one column per player: their picture on top, their name
 * on a bar, and the item they carry below. Drawn by Lyro (frame, flames, bars) around the pictures, it
 * is one layer: it moves, scales and animates as a whole, everything in it following.
 */
export interface ItemsLayer extends LayerBase {
  kind: 'items'
  h: number
  lockAspect: boolean
  /** bar: one long strip, each player's picture and name with their item beside it (flames at the ends);
   *  card: a taller card, pictures on top, names, items below (flames up the sides) */
  layout: 'bar' | 'card'
  /** players across, 1..6 */
  slots: number
  /** per player: their picture, the item they carry (asset ids, '' = empty) and their name */
  pics: string[]
  gear: string[]
  tags: string[]
  /** how each picture sits in its slot: zoom and offset (absent = as it fits) */
  picAdj?: SlotAdj[]
  gearAdj?: SlotAdj[]
  /** colours: the panel, its glowing edges, the flames and corner accents, the name bars, the names */
  panelC: string
  edgeC: string
  accentC: string
  barC: string
  inkC: string
  font: string
  /** the flames along the sides (and their horns at the top) */
  flames: boolean
  /** 0..1 */
  opacity: number
  /** off screen until shown: Show flies it in, it stays a while, then it sinks back the way it came */
  pop: ItemsPop
  /** per slot: the picture's glow, outline and looping effect, like any picture's (absent / null = none) */
  picLook?: (SlotLook | null)[]
  gearLook?: (SlotLook | null)[]
  /** the names drawn like text boxes: font, size, fill, glow, outline, looping effect (absent / null = the card's own) */
  nameLook?: TextLook | null
  /** an effect wrapped round the whole card, in its edge and flame colours (absent / null = none) */
  aura?: ItemsAura | null
}

/** A Player's Item's card effect (WebGL, 3D-lit), coloured by the card's edges and flames. */
export interface ItemsAura {
  kind: 'aura' | 'fire' | 'water' | 'wind'
  /** how far it reaches out of the card, multiplier (0.3..2) */
  size: number
  /** how strong / opaque it is (0.2..1.5) */
  amount: number
  /** how fast it moves, multiplier (0.25..3) */
  speed: number
}

/** A Player's Item picture's look: the same glow, outline and effect a picture layer has. */
export type SlotLook = Pick<ImageLook, 'glow' | 'glowC' | 'glowB' | 'stroke' | 'strokeC' | 'strokeW' | 'ifx' | 'ifxSpeed' | 'ifxC' | 'ifxOp' | 'ifxDen'>

/**
 * How a picture sits in its slot: its offset, as shares of the slot (-1..1), and its size (1 = as it fits:
 * players cover their slot, items fit inside): `w` and `h` apart, or `z` for both (older cards).
 * `out`: not cut to the slot but drawn over the card, so it can stand out of it (an avatar popping out).
 */
export interface SlotAdj { z: number; x: number; y: number; w?: number; h?: number; out?: boolean }

/** How a Player's Item shows: where it flies in from (and leaves to), how fast, how long it stays. */
export interface ItemsPop {
  from: 'top' | 'bottom' | 'left' | 'right'
  /** seconds to fly in (and out) */
  speed: number
  /** seconds it stays; 0 = until Hide */
  hold: number
  /** counts the Show presses (each new one plays it); `hideCue` the Hide presses */
  cue: number
  hideCue: number
}

export type Layer = TextLayer | ImageLayer | FrameLayer | BracketLayer | ChatLayer | TableLayer | ShapeLayer | ItemsLayer

/** Fields that can be patched on any layer (all kinds share x/y/w/name/…). */
export type LayerPatch = Partial<Omit<TextLayer, 'id' | 'kind'> & Omit<ImageLayer, 'id' | 'kind'> & Omit<FrameLayer, 'id' | 'kind'> & Omit<ChatLayer, 'id' | 'kind'> & Omit<TableLayer, 'id' | 'kind' | 'style'> & Omit<ShapeLayer, 'id' | 'kind'> & Omit<ItemsLayer, 'id' | 'kind'>>

export interface Doc {
  name: string
  width: number
  height: number
  /** index 0 is the top-most layer */
  layers: Layer[]
  /** group id → group name */
  groups: Record<string, string>
  /** group id → the group it sits in (nested groups); top-level groups have no entry */
  groupParent?: Record<string, string>
  /** green-screen removal on the overlay/background, null = off */
  bgKey: ChromaKey | null
  /** group id → group animation / loop (absent = none) */
  groupFx: Record<string, GroupFx>
  /** falling snow over the overlay (absent / null = off); older projects only, read into `weather` */
  snow?: Snow | null
  /** season effect (winter, fall, spring, summer) and mist over the overlay (absent / null = off) */
  weather?: Weather | null
  /** a video / GIF effect played when something is marked eliminated (absent / null = none) */
  elimFx?: ElimFx | null
  /** ad break: the ad panels shown around the shrunk main picture (absent / null = none) */
  ads?: AdBreak | null
}

/**
 * Ad break (a game set's ads): while on, everything but the ad panels shrinks into the top-right
 * corner and the panels (a column on the left, a band along the bottom) come in; off, it all grows
 * back to fill the canvas. Drawn as a transform, so the layers themselves never move.
 */
export interface AdBreak {
  /** the group holding the ad panels */
  group: string
  on: boolean
  /** how much of the canvas the shrunk picture keeps, 0.6..0.95 */
  scale: number
  /** seconds the resize takes */
  duration: number
  /**
   * The ads it switches between: the same blocks, each ad with its own texts and pictures. The ad on
   * show is `current`; its content lives in the layers themselves (edited like any layer), the others'
   * here, keyed by layer id. Older breaks have none: one ad, the layers.
   */
  variants?: AdContent[]
  current?: number
  /**
   * 'template' (absent): the ready-made blocks, each ad filling in their texts and pictures. 'custom':
   * plain blocks (Block 1…11) the operator lays out, each ad with texts and media of its own placed freely.
   */
  layout?: 'template' | 'custom'
}

/** One ad's content: the texts of the ad blocks' text layers and the pictures of their frames, by layer id. */
export interface AdContent {
  id: string
  name: string
  texts: Record<string, string>
  pics: Record<string, string>
}

/** How an eliminated effect's background is removed: not at all, a green (or any colour) screen, or black. */
export type ElimKeyMode = 'none' | 'green' | 'black'

/** The effect shown when a player / card is marked eliminated. */
export interface ElimFx {
  /** the video, GIF or animated WebP (asset id) */
  assetId: string
  key: ElimKeyMode
  /** green screen settings (colour, similarity…) */
  green: ChromaKey
  /** black screen: brightness below `threshold` (0..1) is removed, fading in over `softness` */
  black: { threshold: number; softness: number }
  /** over each eliminated card (clipped to it), or once over the whole screen */
  place: 'card' | 'screen'
  /** cover the area (cropping the effect) or fit inside it whole */
  fit: 'cover' | 'contain'
  /** size relative to the area, 1 = exactly cover / fit */
  scale: number
  /** 0..1 */
  opacity: number
  /** keep playing while eliminated; off = play once, then gone */
  loop: boolean
  /** the skull pops up too */
  skull: boolean
  /** play the video's sound once each time a card is eliminated */
  sound: boolean
  /** 0..1 */
  volume: number
  /** Play now (without eliminating anything): counts up each time it is pressed; the editor and OBS play it once on each change */
  cue?: number
  /** where Play now shows it, in fractions of the canvas (absent = the whole overlay) */
  cueArea?: { x: number; y: number; w: number; h: number } | null
}

export type Season = 'winter' | 'fall' | 'spring' | 'summer'
/** behind: under the text and elements; front: over everything; depth: far particles behind, near ones in front */
export type WeatherLayer = 'behind' | 'depth' | 'front'
export type LeafPalette = 'mixed' | 'red' | 'gold'
export type FlowerKind = 'sakura' | 'daisy' | 'plumeria' | 'lavender'
export type SunSide = 'left' | 'center' | 'right'
/** where mist gathers */
export type MistCover = 'edges' | 'bottom' | 'full'

/** Mist / fog: added on top of any season (or on its own). */
export interface Mist {
  on: boolean
  /** gradient colours, bottom → top (or outside → in) */
  c1: string
  c2: string
  c3: string
  /** 0..1 */
  density: number
  cover: MistCover
  /** drift speed multiplier */
  speed: number
  /** how far in it reaches, 0..1: edges → a band from the edges; ground → its height; everywhere → 1 = no clear centre */
  reach: number
  /** 0..1 how soft its inner boundary is */
  feather: number
  /** 0..1 thin and wispy (lots of clear gaps) → thick and heavy (the gaps fill in) */
  thickness: number
  /** over the text too */
  front: boolean
}

/** where an aurora rises highest: at the sides (a valley), evenly, or in the middle (a hill) */
export type AuroraShape = 'sides' | 'even' | 'center'

/** Aurora wave: glossy ribbons of light flowing along the bottom (an add-on, like mist). */
export interface Aurora {
  on: boolean
  /** gradient colours, left → middle → right */
  c1: string
  c2: string
  c3: string
  /** how high it rises, 0..1 of the screen */
  reach: number
  shape: AuroraShape
  /** 0..1 how soft the ribbons' edges are */
  feather: number
  /** 0..1 shine on the crests and the glow above them */
  glow: number
  /** flow speed multiplier */
  speed: number
  /** 0..1 */
  intensity: number
  /** over the text too */
  front: boolean
}

/** where along the top the lightning strikes */
export type ThunderZone = 'across' | 'sides' | 'left' | 'center' | 'right'

/** Thunderstorm: lightning bolts striking down from the top edge (no clouds); an add-on, like mist. */
export interface Thunder {
  on: boolean
  /** gradient colours: the bolt's core → its glow → the haze around it (and the far bolts) */
  c1: string
  c2: string
  c3: string
  zone: ThunderZone
  /** how far down the bolts reach, 0..1 of the screen */
  reach: number
  /** strikes per loop (1..48): above 16 they come in clusters */
  rate: number
  /** 0..1 how many forks */
  branches: number
  /** bolt thickness multiplier */
  width: number
  /** 0..1 the glow around the bolts */
  glow: number
  /** 0..1 how much each strike lights up the top of the screen */
  flash: number
  /** 0..1 */
  intensity: number
  /** over the text too */
  front: boolean
}

/** a firework shell's burst shape */
export type FireworkKind = 'peony' | 'chrysanthemum' | 'ring' | 'willow' | 'palm' | 'heart'
/** where along the bottom the rockets go up */
export type FireworkZone = 'across' | 'sides' | 'center'
/** evenly spread through the loop, or in volleys (several shells close together, then a breath) */
export type FireworkPattern = 'steady' | 'volleys'

/**
 * Fireworks: rockets rising from the bottom, a moment of anticipation at the top, then a burst with a
 * shockwave, living sparks (flipbook sprites) and light that colours the sky and the drifting smoke;
 * with sound (launch, whistle, boom, crackle) timed to the same clock. An add-on, like the aurora.
 */
export interface Fireworks {
  on: boolean
  /** colours: each shell takes two of them (multi-colour shells mix them) */
  c1: string
  c2: string
  c3: string
  /** shells per loop (16 s), 1..36 */
  rate: number
  pattern: FireworkPattern
  /** size multiplier */
  size: number
  /** 0..1 how much the shells' sizes differ */
  variety: number
  /** how high they burst, 0..1 of the screen */
  height: number
  zone: FireworkZone
  /** the burst shapes used (at least one) */
  kinds: FireworkKind[]
  /** sparks crackle and glitter as they burn out */
  crackle: boolean
  /** rockets rising with a trail (off: the shells burst out of the sky) */
  rockets: boolean
  /** 0..1 how much each burst lights up the sky and the smoke */
  light: number
  /** 0..1 the smoke left behind */
  smoke: number
  /** 0..1 */
  intensity: number
  /** over the text too */
  front: boolean
  sound: boolean
  /** 0..1 */
  volume: number
  /** each sound on its own: on or off, and its level (0..1.5, 1 = as designed) on top of the volume */
  mix: Record<FireworkSound, FireworkSoundMix>
  /** the grand firework: the biggest, most colourful shell (once a loop; a timed show's finale) */
  big: boolean
  /** at runtime only (never saved): the show started from the Replace tab, on the renderer's clock (s); dur Infinity = until stopped */
  show?: { start: number; dur: number }
}

/**
 * Start / Stop from the Replace tab: the season and effects show once started (and stop when stopped);
 * the fireworks then run for their own length. Off (`onStart` false): always on, as before.
 */
export interface WeatherRun {
  onStart: boolean
  running: boolean
  /** when it was last started: Date.now(), so OBS and a reloaded page agree on how far the show is */
  at: number
  /** how long the fireworks show lasts once started (s); 0 = until stopped */
  fwDur: number
}

/** the fireworks' sounds: the mortar's thump, the whistle (or whoosh) on the way up, the fuse and the boom, the crackle */
export type FireworkSound = 'launch' | 'whistle' | 'boom' | 'crackle'
export interface FireworkSoundMix { on: boolean; vol: number }

/** which way Santa flies: left to right, right to left, or turning round every pass */
export type SantaDir = 'ltr' | 'rtl' | 'alt'

/** winter: Santa's sleigh crossing the top now and then, gold glitter and falling stars trailing down behind it */
export interface Santa {
  on: boolean
  /** seconds from one pass to the next */
  every: number
  /** seconds one crossing takes (smaller = faster) */
  duration: number
  /** how high it flies: 0..1 of the screen from the top */
  height: number
  /** size multiplier */
  size: number
  dir: SantaDir
  /** how far down the glitter and stars fall before fading out: 0..1 of the screen from the top */
  fall: number
  /** 0..1 how much glitter and how many stars */
  glitter: number
}

/**
 * Weather effects over the overlay: one season at a time (or none) plus mist. Drawn with WebGL;
 * every particle's position is a pure function of the clock, so the editor, OBS and exports match
 * and loops are seamless.
 */
export interface Weather {
  season: Season | null
  /** 0..1 how much */
  amount: number
  /** size multiplier */
  size: number
  /** speed multiplier */
  speed: number
  /** -1..1 sideways (negative = to the left) */
  wind: number
  /** 0..1 */
  opacity: number
  layer: WeatherLayer
  /** winter: a snowstorm now and then, with the wind turning */
  storms: boolean
  /** winter: Santa flying past */
  santa: Santa
  /** fall: gusts that swirl the leaves around */
  gusts: boolean
  leaves: LeafPalette
  /** spring: which flowers */
  flowers: FlowerKind[]
  /** spring: flowers blooming along the bottom edge */
  garden: boolean
  /** summer */
  sun: SunSide
  rays: boolean
  clouds: boolean
  motes: boolean
  mist: Mist
  aurora: Aurora
  thunder: Thunder
  fireworks: Fireworks
  run: WeatherRun
}

/** Falling snow settings. */
export interface Snow {
  /** 0..1 how many flakes */
  amount: number
  /** flake size multiplier */
  size: number
  /** fall speed multiplier */
  speed: number
  /** -1..1 sideways drift (negative = to the left) */
  wind: number
  /** true = over the text and elements, false = only over the background */
  front: boolean
}

export interface Asset {
  id: string
  name: string
  blob: Blob
  /** still picture: the image itself, or the first frame of a video / animation */
  url: string
  img: HTMLImageElement
  /** set for videos and animated GIF / WebP */
  media?: Media
}

export interface CustomFont {
  family: string
  fileName: string
  data: ArrayBuffer
}

export type { Background } from './lib/background'
import type { Media } from './lib/media'

/* ---------- slides & transitions ---------- */

export type TransitionKind = 'cut' | 'fade' | 'fade-color' | 'swipe' | 'slide' | 'zoom' | 'luma' | 'shader' | 'stinger' | 'scene'
export type TransitionDir = 'left' | 'right' | 'up' | 'down'
export type TransitionEasing = 'linear' | 'ease-in-out' | 'ease-out'
/** built-in wipe shapes (luma maps drawn by the app) */
export type LumaPattern = 'linear' | 'diagonal' | 'iris' | 'diamond' | 'clock' | 'blinds' | 'checker' | 'noise'
/** GPU effects (lib/transitionFx.ts) */
export type ShaderFx = 'pixelate' | 'zoom-blur' | 'glitch' | 'ripple' | 'burn' | 'spin'

/**
 * How one slide replaces another (OBS style). Files (stinger video, luma image, sound) live in the
 * deck's file library (`tfiles`), referenced by id.
 */
export interface TransitionPreset {
  id: string
  name: string
  kind: TransitionKind
  /** seconds; a stinger lasts as long as its video */
  duration: number
  easing: TransitionEasing
  /** swipe / slide / linear & diagonal wipes */
  dir: TransitionDir
  /** fade-color: the colour passed through; burn: the edge glow */
  color: string
  /** luma: built-in shape, ignored when `file` is set */
  pattern: LumaPattern
  /** luma: soft edge 0..1 */
  softness: number
  /** luma: reveal in reverse order */
  invert: boolean
  shader: ShaderFx
  /** luma: custom wipe image; stinger: the video */
  file: string | null
  /** stinger / scene: seconds into the transition where the slides switch */
  point: number
  /** stinger: green-screen removal on the video */
  key: ChromaKey | null
  /** stinger: volume of the video's own audio, 0..1 */
  volume: number
  /** scene: the transition slide drawn on top */
  slide: string | null
  /** extra sound played with the transition (any kind) */
  sound: string | null
  soundVolume: number
}

/** A file used by transitions: stinger video, luma image or sound. */
export interface TFile {
  id: string
  name: string
  blob: Blob
  url: string
}

/** 'slide': can go on air; 'transition': a designed transition (used by a "scene" transition), never on air by itself. */
export type SlideRole = 'slide' | 'transition'

/**
 * An extra live link of the project: its slides go to an OBS link of their own, with its own slide on
 * air. Slides not on one of these are on the project's main link (output '').
 */
export interface LiveOutput {
  id: string
  name: string
}

/** A slide that is not being edited right now (the edited one lives in the store's doc / bg / history). */
export interface ParkedSlide {
  id: string
  role: SlideRole
  /** the live link it is shown on: '' = the main one, else a LiveOutput id (designed transitions: always '') */
  output: string
  /** transition played when this slide starts (goes on air); null = none of its own */
  transIn: string | null
  /** transition played when this slide ends (another slide replaces it); null = none of its own */
  transOut: string | null
  doc: Doc
  bg: Background | null
  past: string[]
  future: string[]
  lastSnap: string
  committedDoc: Doc
}
import type { Background } from './lib/background'
