import type { ReactNode } from 'react'

const I = ({ children, size = 16 }: { children: ReactNode; size?: number }) => (
  <svg className="ico" viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">{children}</svg>
)

export const Icon = {
  undo: () => <I><path d="M9 14 4 9l5-5" /><path d="M4 9h11a5 5 0 0 1 0 10h-3" /></I>,
  redo: () => <I><path d="m15 14 5-5-5-5" /><path d="M20 9H9a5 5 0 0 0 0 10h3" /></I>,
  file: () => <I><path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z" /><path d="M14 3v6h6" /></I>,
  folder: () => <I><path d="M3 7v12a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-7l-2-3H5a2 2 0 0 0-2 2z" /></I>,
  save: () => <I><path d="M12 3v12m0 0 4-4m-4 4-4-4M4 17v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" /></I>,
  image: () => <I><rect x="3" y="3" width="18" height="18" rx="2" /><circle cx="9" cy="9" r="2" /><path d="m21 15-5-5L5 21" /></I>,
  chevron: () => <I size={12}><path d="m6 9 6 6 6-6" /></I>,
  back: () => <I><path d="m15 18-6-6 6-6" /></I>,
  eye: () => <I><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" /></I>,
  eyeOff: () => <I><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3.2 4.2M6.6 6.6A17 17 0 0 0 2 12s3.5 7 10 7a9.7 9.7 0 0 0 5.4-1.6" /></I>,
  lock: () => <I><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></I>,
  unlock: () => <I><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 7.5-2" /></I>,
  text: () => <I><path d="M4 7V4h16v3M9 20h6M12 4v16" /></I>,
  cursor: () => <I><path d="m4 4 7 17 2.5-7.5L21 11z" /></I>,
  plus: () => <I><path d="M12 5v14M5 12h14" /></I>,
  minus: () => <I><path d="M5 12h14" /></I>,
  grid: () => <I><rect x="3" y="3" width="18" height="18" rx="2" /><path d="M3 12h18M12 3v18" /></I>,
  skull: () => <I><path d="M12 3a7 7 0 0 0-7 7c0 2.3 1.1 4.1 2.5 5.2V18a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1v-2.8C17.9 14.1 19 12.3 19 10a7 7 0 0 0-7-7z" /><circle cx="9.2" cy="10.5" r="1.5" /><circle cx="14.8" cy="10.5" r="1.5" /><path d="M10.5 19v2M13.5 19v2" /></I>,
  bold: () => <I><path d="M7 4h6a4 4 0 0 1 0 8H7zM7 12h7a4 4 0 0 1 0 8H7z" /></I>,
  trash: () => <I><path d="M4 7h16M10 11v6M14 11v6M5 7l1 13a1 1 0 0 0 1 1h10a1 1 0 0 0 1-1l1-13M9 7V4h6v3" /></I>,
  copy: () => <I><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></I>,
  up: () => <I><path d="m6 15 6-6 6 6" /></I>,
  down: () => <I><path d="m6 9 6 6 6-6" /></I>,
  upload: () => <I size={26}><path d="M12 16V4m0 0-4 4m4-4 4 4" /><path d="M4 16v3a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-3" /></I>,
  alignLeft: () => <I><path d="M4 6h16M4 12h10M4 18h13" /></I>,
  alignCenter: () => <I><path d="M4 6h16M7 12h10M5.5 18h13" /></I>,
  alignRight: () => <I><path d="M4 6h16M10 12h10M7 18h13" /></I>,
  reset: () => <I><path d="M3 12a9 9 0 1 0 3-6.7L3 8" /><path d="M3 3v5h5" /></I>,
  play: () => <I><path d="M7 4v16l13-8z" /></I>,
  pause: () => <I><path d="M8 4v16M16 4v16" /></I>,
  frame: () => <I><circle cx="12" cy="12" r="8.5" /><path d="m6.5 17.5 4-4 2.5 2.5 2-2 2.5 2.5" /><circle cx="14.5" cy="9.5" r="1.3" /></I>,
  template: () => <I><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><path d="M17.5 14v7M14 17.5h7" /></I>,
  group: () => <I><rect x="3" y="3" width="18" height="18" rx="2" strokeDasharray="3 3" /><rect x="7" y="7" width="6" height="6" rx="1" /><rect x="11" y="11" width="6" height="6" rx="1" /></I>,
  book: () => <I><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" /><path d="M4 20.5A2.5 2.5 0 0 0 6.5 23H20v-5" /></I>,
  logout: () => <I><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l-5-5 5-5M5 12h11" /></I>,
  warn: () => <I><path d="M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" /></I>,
}
