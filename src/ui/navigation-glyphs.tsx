import { inkGlyph } from './ink-glyph'

// Small, hand-drawn plate marks for navigation and utility actions. The open
// silhouettes and little offset strokes are designed to stay clear at 16px.
export const Activity = inkGlyph(<>
  <path d="m3.5 8.3 3.6 1.2 2.7-3.2 4.5 5 4.8 1.4c1.2.3 1.9 1.4 1.9 2.7v1.3c-2.6 1.3-9.2 1.9-17.7.9L2.7 15Z" />
  <path d="M3.4 14.3c5 1.2 12.8 1.1 17.2-.4M9.7 10.2l1.8-1m.6 3 1.8-1" strokeWidth="1.4" />
</>)
export const ArrowLeft = inkGlyph(<><path d="M20 12H5.2M11.5 5.8 5 12l6.5 6.2"/><path d="m7.2 9.8-2.1 2.2 2.1 2.1"/></>)
export const ArrowRight = inkGlyph(<><path d="M4 12h14.8m-6.3-6.2L19 12l-6.5 6.2"/><path d="m16.8 9.8 2.1 2.2-2.1 2.1"/></>)
export const ArrowUpRight = inkGlyph(<><path d="M6 18 18 6M8.2 6H18v9.8"/><path d="M5 14v5h5"/></>)
export const Calendar = inkGlyph(<><path d="M4 6.5h16v14H4zM7.5 3.5v5M16.5 3.5v5M4 10h16"/><path d="M7.5 13h2m3 0h2m-7 3.5h2m3 0h2"/></>)
export const Check = inkGlyph(<><path d="m4.5 12.5 4.2 4.1L19.5 6"/><path d="m5.1 14.3 3.5 3.4"/></>)
export const CheckCircle2 = inkGlyph(<><path d="M20.4 11.1a8.5 8.5 0 1 1-4.6-7.4"/><path d="m8 11.9 3.1 3.1 8.4-9.2"/><path d="m9.1 13.4 2 2"/></>)
export const CircleAlert = inkGlyph(<><path d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z"/><path d="M12 7.4v5.7m0 3.2v.3"/><path d="M13.3 7.7v4.9"/></>)
export const Clock3 = inkGlyph(<><path d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z"/><path d="M12 6.8v5.6l4.3 2.4"/><path d="m12.9 13.1 3.1 1.8"/></>)
export const Download = inkGlyph(<><path d="M12 3.5v11.2m-4.4-4.1 4.4 4.4 4.4-4.4M4 16v4h16v-4"/><path d="m10 12.3 2 2 2-2"/></>)
export const Film = inkGlyph(<>
  <path d="m2.5 5.5 18.7-.7.3 13.6-18.7.7Z" />
  <path d="m6.3 5.9.2 12.1m10.8-12.5.3 12.2M3 9.5l3.3-.1M3.1 14l3.3-.1m11-4.9 3.6-.1m-3.5 4.6 3.6-.1" strokeWidth="1.3" />
  <path d="m10 8.4 5.2 3.3-5 3.3Z" fill="currentColor" stroke="none" />
</>)
export const FolderOpen = inkGlyph(<><path d="M3 7V5h7l2 2h9v12H3zM3.5 10h17l-2 7H3z"/><path d="m5 11 1-1h12"/></>)
export const History = inkGlyph(<><path d="M4.3 8.2A8.6 8.6 0 1 1 3.6 13M4 4v5h5"/><path d="M12 7v5l3.7 2.2"/><path d="m12.9 12.8 2.6 1.5"/></>)
export const Info = inkGlyph(<><path d="M12 3.2a8.8 8.8 0 1 0 0 17.6 8.8 8.8 0 0 0 0-17.6Z"/><path d="M12 10.8v5.5m0-8.6v.4"/><path d="M13.1 11v4.9"/></>)
export const LayoutGrid = inkGlyph(<>
  <path d="m3.5 4.3 8.6-.4.1 8.5-8.6.4Z" fill="currentColor" stroke="none" />
  <path d="m15.5 4.2 4.7-.2.1 4.9-4.7.2Zm.1 8.2 4.7-.2.1 7.2-4.8.3ZM4 16.1l7.5-.3.1 4-7.5.3Z" />
</>)
export const LibraryBig = inkGlyph(<>
  <path d="m3 5.1 4.7-.3.4 14.5-4.7.4Zm7.2-1.3 4.6.2-.7 15.4-4.5-.2Zm6.1 3.8 3.4-.9 3 11.3-3.5 1Z" />
  <path d="m3.8 9 3.6-.2m3.3 6.7 3 .1" strokeWidth="1.4" />
</>)
export const Minus = inkGlyph(<><path d="M4 12h16"/><path d="M6 13h12"/></>)
export const Plus = inkGlyph(<><path d="M12 4v16M4 12h16"/><path d="M13 6v12M6 11h12"/></>)
export const Save = inkGlyph(<><path d="M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h9v6"/><path d="M10 5v3m0 8h5"/></>)
export const Scissors = inkGlyph(<><circle cx="6" cy="6" r="2.4"/><circle cx="6" cy="18" r="2.4"/><path d="m8 7.4 11 9.4M8 16.6l11-9.4M11 12l2.2-1.9"/><path d="m17.5 7.5 2-1.7m-2 12.7 2 1.7"/></>)
export const Shield = inkGlyph(<><path d="M12 3 20 6v5.2c0 4.7-3.2 8.1-8 9.8-4.8-1.7-8-5.1-8-9.8V6z"/><path d="M12 5v13.3m-5.4-10L12 6.2l5.4 2.1"/></>)
export const ShieldCheck = inkGlyph(<><path d="M12 3 20 6v5.2c0 4.7-3.2 8.1-8 9.8-4.8-1.7-8-5.1-8-9.8V6z"/><path d="m7.7 11.8 2.8 2.8 5.8-6"/><path d="m8.5 13 2 2"/></>)
export const Trash2 = inkGlyph(<><path d="M4 6h16M9 6V4h6v2m3 0-1 14H7L6 6m3 4v7m6-7v7"/><path d="M10 11v5m4-5v5"/></>)
export const Upload = inkGlyph(<><path d="M12 15V3.8m-4.5 4.5L12 3.5l4.5 4.8M4 15v5h16v-5"/><path d="m10 6 2-2 2 2"/></>)
export const X = inkGlyph(<><path d="m5 5 14 14M19 5 5 19"/><path d="m7 5 12 12"/></>)
