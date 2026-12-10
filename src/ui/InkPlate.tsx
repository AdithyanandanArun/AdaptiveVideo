import type { ReactNode } from 'react'

// A slightly uneven printing block patterned after the reference's stacked ink plates.
const cut = 'M7 10 17 7 34 8 46 5 62 7 79 6 91 10 95 20 92 33 94 46 86 49 70 47 53 50 37 48 21 49 8 45 6 36 8 25Z'

export function InkPlate({ children, registered = false }: { children: ReactNode; registered?: boolean }) {
  return <span className={`ink-plate${registered ? ' ink-plate-registered' : ''}`} aria-hidden="true">
    <svg className="ink-plate-paper" viewBox="0 0 100 56" preserveAspectRatio="none" aria-hidden="true">
      {registered && <path className="ink-plate-offset" d={cut} transform="translate(3 -2)" />}
      <path className="ink-plate-face" d={cut} />
    </svg>
    <span className="ink-plate-glyph">{children}</span>
  </span>
}

// Use ordinary text to size and name the stamp. The printed layer is decorative.
export function InkText({ children }: { children: string }) {
  return <span className="ink-impression">
    <InkPlate registered>{null}</InkPlate>
    {children}
  </span>
}
