/**
 * OBS Browser Source player for /obs/<id>: the live player (lib/deckPlayer.ts) on a transparent page.
 * /obs/<id>?slide=<number|name|id> always shows that one slide (for a second Browser Source), ignoring takes.
 */
import './fontFaces'
import { createPlayer } from './lib/deckPlayer'
import { supabase } from './lib/supabase'

const params = new URLSearchParams(location.search)
const id = /^\/obs\/([\w-]+)/.exec(location.pathname)?.[1] ?? params.get('id')

function mount(el: HTMLElement) {
  el.id = 'm'
  document.getElementById('m')!.replaceWith(el)
}

if (supabase && id) createPlayer({ id, mount, pinned: params.get('slide') })
