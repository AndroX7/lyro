import { createContext } from 'react'

/** Set by a popup showing a layer's inspector (the Ads popup): its group bar (select / ungroup the group) is left out. */
export const InPopup = createContext(false)
