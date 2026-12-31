import { synthBank } from './fireworksSynth'

/** Synthesises the fireworks' sounds off the main thread: gets the sample rate, sends back every clip's channels. */
self.onmessage = (e: MessageEvent<number>) => {
  const bank = synthBank(e.data)
  const clips = [...bank.boom, bank.crackle, bank.whistle, bank.whoosh, bank.fuse, bank.thump]
  ;(self as unknown as Worker).postMessage(bank, clips.flat().map(d => d.buffer))
}
