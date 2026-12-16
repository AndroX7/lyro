/** Benchmark access to internals; only bundled when built with VITE_BENCH=1 (never in a normal build). */
import { useStore } from './store'
import { drawScene } from './lib/render'
import { ensureFonts } from './lib/fonts'
import { createFrameReader } from './lib/background'
import { exportAnimation } from './lib/exportAnim'
import { createBracket, pickWinner, updateBracket } from './lib/bracketActions'
import { resolve } from './lib/bracket'

Object.assign(window, { __lyro: { useStore, drawScene, ensureFonts, createFrameReader, exportAnimation, createBracket, pickWinner, updateBracket, resolve } })
