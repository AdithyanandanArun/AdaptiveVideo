/** One static paper tile beneath the UI. No video filters or redraw loop. */
export function PaperTexture() {
  return <>
    <div className="paper-grain" aria-hidden="true" />
    <svg className="ink-filter-bank" width="0" height="0" aria-hidden="true" focusable="false">
      <defs>
        <filter id="stamp-fibre" x="-10%" y="-10%" width="120%" height="120%">
          <feTurbulence type="fractalNoise" baseFrequency=".095" numOctaves="2" seed="11" result="fibre" />
          <feDisplacementMap in="SourceGraphic" in2="fibre" scale="1.9" xChannelSelector="R" yChannelSelector="G" />
        </filter>
      </defs>
    </svg>
  </>
}
