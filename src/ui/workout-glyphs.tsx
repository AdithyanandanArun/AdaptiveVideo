import { inkGlyph } from './ink-glyph';

// Small, hand-drawn-feeling marks for the workout controls. The doubled
// strokes and imperfect contours are intentional: these should read like
// little ink cuts, not a uniform icon font.
export const Bluetooth = inkGlyph(<>
  <path d="M7 6.5 17 17l-5 4V3l5 4L7 17.5" />
  <path d="M5 9.2 9 12l-4 2.8" />
</>);
export const BluetoothConnected = inkGlyph(<>
  <path d="M7 6.5 17 17l-5 4V3l5 4L7 17.5" />
  <path d="M5 9.2 9 12l-4 2.8M19 8l2 2m-2 4 2-2" />
</>);
export const Camera = inkGlyph(<>
  <path d="M3.5 8.2c0-.8.6-1.4 1.4-1.4h3l1.5-2h5.2l1.5 2h3.9c.8 0 1.5.6 1.5 1.4v9.6c0 .8-.7 1.4-1.5 1.4H4.9c-.8 0-1.4-.6-1.4-1.4z" />
  <circle cx="12" cy="12.7" r="3.2" /><path d="m5.5 8.8.8-.8m11.2 1 .7.7" />
</>);
export const CameraOff = inkGlyph(<>
  <path d="M4 7.8c.2-.6.6-1 1.2-1h2.7l1.5-2h4.1M16 6.8h2.8c.8 0 1.4.6 1.4 1.4v9.3c0 .8-.6 1.4-1.4 1.4H6" />
  <path d="M3 3 21 21M9.2 9.7a3.2 3.2 0 0 0 4.9 4.1" />
</>);
export const Flame = inkGlyph(<>
  <path d="M13.7 3.5c.6 3.2-2.5 4.1-1.6 7 .6-.8 1.2-1.2 2-1.5 2.9 2.2 4.2 4.5 3.3 7.5-.7 2.5-2.9 4-5.6 4-3.2 0-5.7-2.1-5.7-5.2 0-2.8 1.7-4.4 3.5-6.5-.1 2.1.4 3.2 1.2 3.9-.1-3.6 2.8-5.1 2.9-9.2Z" />
  <path d="M11.9 15.2c-1.6 1.8-1.2 4 1 4.7" />
</>);
export const Flag = inkGlyph(<>
  <path d="M5.2 21V3.5m.4 1c4-2.1 7.2 2.2 12.8-.2v10.2c-5.3 2.4-8.5-1.8-12.8.3" />
  <path d="M6 5.7c3.7-1.7 6.7 2 11.5.2" />
</>);
export const Gauge = inkGlyph(<>
  <path d="M4.1 18a9 9 0 1 1 15.8 0" /><path d="M12 13.4 16.2 8M6.2 17.2h11.6" />
  <circle cx="12" cy="13.5" r="1.1" />
</>);
export const Hand = inkGlyph(<>
  <path d="M7.1 12V6.4a1.4 1.4 0 0 1 2.8 0v4.1-6a1.4 1.4 0 0 1 2.8 0v5.8-4.7a1.4 1.4 0 0 1 2.8 0v5-3.4a1.4 1.4 0 0 1 2.8 0v7.1c0 3.5-2 5.7-5.4 5.7h-1.4c-2.1 0-3.1-.9-4.1-2.5l-2.1-3.1a1.5 1.5 0 0 1 2.3-1.9L9 14" />
</>);
export const HeartPulse = inkGlyph(<>
  <path d="M12 20s-7.8-4.7-8.4-9.4C3 5.7 8.5 3.6 12 7.8c3.5-4.2 9-2.1 8.4 2.8C19.8 15.3 12 20 12 20Z" />
  <path d="M5.7 12h3l1.5-2.5 2.2 5 1.4-2.5h4.4" />
</>);
export const Maximize = inkGlyph(<>
  <path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5" />
  <path d="M8 8 4.5 4.5M16 8l3.5-3.5M8 16l-3.5 3.5M16 16l3.5 3.5" />
</>);
export const Moon = inkGlyph(<>
  <path d="M19.3 15.2A8.2 8.2 0 0 1 8.8 4.7 8.5 8.5 0 1 0 19.3 15.2Z" />
  <path d="m15.6 5 .5 1.4 1.4.5-1.4.5-.5 1.4-.5-1.4-1.4-.5 1.4-.5z" />
</>);
export const Pause = inkGlyph(<>
  <path d="M7 4.5h3.5v15H7zM13.5 4.5H17v15h-3.5z" />
  <path d="M7 4.5h1.1m5.4 0h1.1" />
</>);
export const Play = inkGlyph(<>
  <path d="M6.5 4.5 19 12 6.5 19.5z" /><path d="m6.5 4.5 1 1.2v12.6l-1 1.2" />
</>);
export const RefreshCw = inkGlyph(<>
  <path d="M19.4 8A8 8 0 0 0 5 6L3.5 8.5" /><path d="M3.5 4.5v4h4" />
  <path d="M4.6 16A8 8 0 0 0 19 18l1.5-2.5" /><path d="M20.5 19.5v-4h-4" />
</>);
export const RotateCcw = inkGlyph(<>
  <path d="M5.2 8.2A8 8 0 1 1 4 13" /><path d="M4 4.5v4.2h4.2" />
  <path d="M12 7.4v5l3 1.9" />
</>);
export const SkipBack = inkGlyph(<>
  <path d="M5 5v14M19 5 8 12l11 7z" /><path d="M8 12 19 5v2" />
</>);
export const SkipForward = inkGlyph(<>
  <path d="M19 5v14M5 5l11 7-11 7z" /><path d="m16 12-11-7v2" />
</>);
export const Sparkles = inkGlyph(<>
  <path d="m11.8 3 1.7 5.6 5.5 1.8-5.5 1.7-1.7 5.6-1.8-5.6-5.5-1.7L10 8.6z" />
  <path d="m19 15 .8 2.2 2.2.8-2.2.8L19 21l-.8-2.2-2.2-.8 2.2-.8zM5 3l.6 1.5L7 5l-1.4.6L5 7l-.6-1.4L3 5l1.4-.5z" />
</>);
export const Sun = inkGlyph(<>
  <circle cx="12" cy="12" r="3.7" /><path d="M12 2.5v2M12 19.5v2M4.6 4.6 6 6m12 12 1.4 1.4M2.5 12h2m15 0h2M4.6 19.4 6 18m12-12 1.4-1.4" />
</>);
export const Timer = inkGlyph(<>
  <circle cx="12" cy="13" r="8" /><path d="M9.5 3h5M12 5v2m0 6 3.3-2.1M17.7 7.3 19 6" />
</>);
export const Unplug = inkGlyph(<>
  <path d="m8 8 8 8m-5-11v5m-4-4 4-4m5 9v5m4-4-4 4M5 19 3 21m5-5-3 3m14-6-3 3" />
</>);
export const Volume2 = inkGlyph(<>
  <path d="M4 9h3.5L13 5v14l-5.5-4H4z" /><path d="M16 9a4.5 4.5 0 0 1 0 6m2-9a8 8 0 0 1 0 12" />
</>);
export const VolumeX = inkGlyph(<>
  <path d="M4 9h3.5L13 5v14l-5.5-4H4z" /><path d="m16 9 5 6m0-6-5 6" />
</>);
