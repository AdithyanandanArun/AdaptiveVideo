import { useId } from 'react'

// The print keeps its warm stock and dark keylines when the surrounding theme changes.
const stock = 'color-mix(in srgb, var(--media-text) 91%, var(--panel))'
const ink = 'color-mix(in srgb, var(--on-action) 94%, var(--text))'
const skin = `color-mix(in srgb, var(--action) 28%, ${stock})`
const vermilion = 'var(--action)'
const cobalt = 'var(--second)'

export function WorkoutPoster() {
  const id = useId()
  const screen = `url(#${id}-screen)`

  return (
    <svg className="poster-art" viewBox="0 0 720 390" role="img" focusable="false"
      aria-labelledby={`${id}-title`}>
      <title id={`${id}-title`}>Squat: a side-view study of an athlete sitting back with arms extended and heels planted.</title>
      <defs>
        <pattern id={`${id}-screen`} width="4.4" height="4.4" patternUnits="userSpaceOnUse"
          patternTransform="rotate(-21)">
          <circle cx="2.2" cy="2.2" r="1.05" fill={ink} />
        </pattern>
        <filter id={`${id}-fibres`} x="0" y="0" width="100%" height="100%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency=".68 .49" numOctaves="2" seed="21" stitchTiles="stitch" />
          <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.8 0 0 0 -1.22" />
          <feComposite in="SourceGraphic" operator="in" />
        </filter>
        <pattern id={`${id}-grain`} width="80" height="80" patternUnits="userSpaceOnUse">
          <rect width="80" height="80" fill={ink} filter={`url(#${id}-fibres)`} />
        </pattern>
        <path id={`${id}-disc`} d="M436 172c0 67-53 122-122 123-66 2-122-50-124-117-3-69 49-126 117-128 70-3 128 49 129 122Z" />
        <clipPath id={`${id}-disc-cut`}><use href={`#${id}-disc`} /></clipPath>
        <path id={`${id}-jersey`} d="M383 103c5 6 12 10 23 11l9 17c-8 17-18 28-32 39l-16 20-3 12c-20-1-43-10-62-22l8-10c16-20 21-34 36-49 12-13 22-19 37-18Z" />
      </defs>

      <rect width="720" height="390" fill={stock} />
      <use href={`#${id}-disc`} fill={vermilion} />
      <g clipPath={`url(#${id}-disc-cut)`}>
        <path d="M166 167c13 70 64 104 129 98 66-7 116-56 133-124l27 33-15 137-263-1Z"
          fill={screen} opacity=".53" />
      </g>

      {/* The receding edge of the mat sets both shoes on the same floor. */}
      <path d="m199 349 111-44 341-4-107 44Z" fill={cobalt} opacity=".21" />
      <path d="m208 347 334-4 91-36-91 40-339 4Z" fill={cobalt} />
      <path d="m302 335 55-15 93-4 40-11 72 5-51 14-57 2-62 10Z" fill={screen} opacity=".6" />

      <g stroke={ink} strokeLinejoin="round" strokeLinecap="round">
        {/* Far arm and leg are on the blue separation. */}
        <path fill={cobalt} strokeWidth="2.4"
          d="M391 111c12-5 23-2 38 2l49 4c16-1 31-4 48-6l16-3 12-6c3-1 5 0 4 3l-5 4 13-2 12-1c3 0 4 2 1 4l-18 6-18 2-19 4-45 9c-8 1-14 1-20 0l-52-2c-11-1-20-7-16-18Z" />
        <path fill={cobalt} strokeWidth="2.6"
          d="M363 182c27-4 63-9 99-8 17-1 31 1 36 10 5 8 2 19-1 29l-12 47-10 40-17-1c1-18 1-38 6-58l9-31c-24 4-54 12-83 11l-30-18Z" />
        <path fill={ink} stroke="none" d="M464 207c8-3 17-6 23-12-2 8-4 12-10 17l-10 28 6-30-17 3Zm-3 69 14 5 6-16-4 19-17-3Z" />
        <path fill={stock} strokeWidth="2.3"
          d="m460 276 19 4-5 18 10 5 17 1c8 0 13 4 13 10l-8 4-55 1c-4-5-4-10-1-16l7-6Z" />
        <path fill={cobalt} strokeWidth="2" d="m452 298 8 5 13-7 14 7 14 1c8 0 12 4 13 9l-56 3-9-2Z" />
        <path fill="none" strokeWidth="2" d="m460 282 16 3m-16 1 14 3m1 12 8 4m-4-7 8 5" />

        {/* Near thigh, bent knee and calf are one continuous cut. */}
        <path fill={skin} strokeWidth="2.8"
          d="M392 193c18-4 38-7 50-6 12 0 21 4 24 12 3 9 0 18-6 27l-12 29c-5 16-16 39-21 56l-22-1c2-12 1-24 4-40 3-17 10-28 17-42-11 3-26 4-42 3Z" />
        <path fill={vermilion} stroke="none"
          d="M427 219c10 0 17-4 24-9-1 8-6 19-12 27-7 11-12 24-16 35l-11 15c1-27 8-40 16-60l-12 2Z" />
        <path fill={screen} stroke="none"
          d="M437 225c-9 15-16 27-19 41l-8 28c-2-15 1-38 9-54l8-13ZM448 188c11 0 16 7 17 13-5-3-12-5-20-5Z" />
        <path fill="none" strokeWidth="1.8" d="M452 199c6 2 7 6 6 11m-33 33c-5 8-8 16-10 25" />

        <path fill={ink} strokeWidth="2.7"
          d="m312 163 56 18-2 7c20 0 37-4 57-3l11 39-14 8c-23 3-47 7-70 9-22 2-43-2-50-17-8-16-4-38 12-61Z" />
        <path fill={cobalt} stroke="none"
          d="M308 183c11 7 24 12 39 15-14 10-23 23-26 34l-9-4c4-12 12-24 24-32-11-2-22-7-28-13Z" />
        <path fill="none" stroke={stock} strokeWidth="1.6"
          d="M349 201c-11 9-17 16-22 25m38 8 24-3c16-2 29-4 38-8m-67-18 13-7" />

        {/* A ribbed crew sock and flat, weight-bearing shoe. */}
        <path fill={stock} strokeWidth="2.3"
          d="m406 282 28 6-8 23 5 6-25 6-7-8 5-15Z" />
        <path fill="none" stroke={cobalt} strokeWidth="3" d="m406 288 25 6m-26-1 25 6" />
        <path fill={stock} strokeWidth="2.8"
          d="M398 307c5 2 8 6 15 6l12-7 6 2 9 10 13 5 14 1c7 1 11 5 12 12-16 6-48 6-77 6l-11-3 1-13Z" />
        <path fill={cobalt} strokeWidth="1.8" d="m398 309 6 5-3 13 16 2 16-12 7 4-14 13-33-2 1-11Z" />
        <path fill="none" strokeWidth="1.8" d="M393 334c23 4 55 4 84-1m-52-20 6 3m-4 1 7 3m-4 1 7 3" />

        {/* Neck and face in profile, with a paper headband cut through the hair. */}
        <path fill={skin} strokeWidth="2.6"
          d="M394 67c4-14 25-20 38-9 8 6 9 15 8 23l6 9-6 3-1 7-3 5c-2 2-7 2-12 0l-8 12-16 2-20-15 15-17Z" />
        <path fill={vermilion} stroke="none"
          d="M401 88c4 1 8 3 11 7l12 9-9 12-12-4 5-8-10-11Z" />
        <path fill={ink} strokeWidth="1.6"
          d="M397 91c-6 0-10-5-11-11-6 0-9-4-8-9-5-3-5-10 0-13-4-6 0-13 7-14 0-6 7-11 13-8 4-5 11-5 15-1 6-4 14-1 15 4 8-1 13 5 11 10 8 4 7 11 2 15l-8 4c-6-2-8-5-11-7l-8 8-7 7-1 8-4-3Z" />
        <path fill={stock} stroke="none" d="M386 75c10-6 23-15 31-19 9-5 16-5 24-4l-1 6c-8-1-15 1-22 5l-28 18Z" />
        <path fill={skin} strokeWidth="1.7" d="M407 79c-5-6-10-1-7 5 1 3 4 5 7 5" />
        <path fill="none" strokeWidth="1.7" d="m403 81 2 4m23-9 7-1m-4 6 3 1m3 15 3-1" />
        <path fill="none" stroke={stock} strokeWidth="1.5" d="m389 52 5-3m12-7 5 1m-30 22 4-3" />

        {/* Separate colour plate: the orange edge peeks past the blue jersey. */}
        <use href={`#${id}-jersey`} transform="translate(-3.5 2)" fill={vermilion} stroke="none" />
        <use href={`#${id}-jersey`} fill={cobalt} strokeWidth="2.7" />
        <path fill={screen} stroke="none"
          d="M304 179c19 6 34 4 48-2 20-9 35-27 45-43l12 5c-8 15-18 22-28 32l-15 20-3 10c-22-2-41-10-59-22Z" />
        <path fill="none" stroke={stock} strokeWidth="2"
          d="M378 106c5 8 14 13 24 14m-91 58c11 7 29 14 43 17m-22-42 12-16m-11 25 5-7" />
        <path fill={ink} stroke="none" d="M347 170c12-2 23-6 34-13-6 8-13 12-21 14Zm1 8 18-4-13 6Z" />

        {/* Near arm: a soft elbow, narrowing wrist and relaxed, stacked fingers. */}
        <path fill={skin} strokeWidth="2.6"
          d="M393 119c5-8 16-10 25-5 12 7 27 11 46 13 7 0 14-1 22-2l45 1 18-2 13-5c4-2 6 0 3 3l-6 4 23-2 10 1c3 1 2 3-1 4l-17 4-15 4-15 1-12 2c-17 3-31 6-48 6l-22 1c-22 0-39-2-57-7-12-4-16-11-12-21Z" />
        <path fill={vermilion} stroke="none"
          d="M396 126c7 6 15 10 28 12l27 1c-4 3-12 5-21 5l-23-5c-6-2-10-5-11-13Zm78 12c19-1 37-4 54-6l-15 7-29 4-18 1Z" />
        <path fill="none" strokeWidth="1.5" d="m463 140 9-3m72-2 10-2m8-1 15-4" />
        <path fill={cobalt} strokeWidth="2.5" d="M382 113c7-6 18-7 25-1 6 4 10 7 15 9l-12 22c-8-1-19-5-27-9" />
        <path fill="none" stroke={stock} strokeWidth="1.9" d="m416 121-10 17m-2-25-8-1" />
      </g>

      {/* Hand-cut condensed lettering, printed separately from the figure. */}
      <g transform="translate(48 219) skewX(-5)" fill={ink} fillRule="evenodd">
        <path d="m31 2-1 9-17-1-2 3v5l16 3 4 6-1 15-6 5-25-1 1-9 18 1 2-3v-6L5 26l-5-5L1 7l6-6Z" />
        <path d="m42 1 18-1 7 7-1 31-5 6 8 4-5 6-11-8-12 1-6-6 1-33Zm4 11-1 23 3 3h6l3-3 1-24-3-2h-6Z" />
        <path d="m73 1 10 1-1 33 2 3 8-1 2-3 1-33 10-1-1 37-7 9-18 1-8-7Z" />
        <path d="m122 0 13 1 9 45-11 1-1-9-12 1-3 8-10-1Zm4 13-4 17 9-1-3-16Z" />
        <path d="m144 1 34-1-1 10-11 1-1 35-11 1 2-37-12 1Z" />
      </g>
      <text x="48" y="204" fill={ink} fontFamily="var(--type-mono)" fontSize="11" fontWeight="700"
        letterSpacing="2.1">MOVEMENT STUDY</text>
      <g fill="none" strokeWidth="1.2" opacity=".65">
        <path stroke={cobalt} d="M41 37h14m-7-7v14" />
        <path stroke={vermilion} d="M43 35h14m-7-7v14" />
        <path stroke={ink} d="M665 348h14m-7-7v14" />
      </g>
      <rect width="720" height="390" fill={`url(#${id}-grain)`} opacity=".36" pointerEvents="none" />
    </svg>
  )
}
