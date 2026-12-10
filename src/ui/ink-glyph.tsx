import type { ComponentPropsWithoutRef, ReactNode } from 'react'

type InkGlyphProps = Omit<ComponentPropsWithoutRef<'svg'>, 'children'> & { size?: number | string }

export function inkGlyph(drawing: ReactNode) {
  return function InkGlyph({ size = 24, strokeWidth = 1.85, ...props }: InkGlyphProps) {
    return <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor"
      strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
      focusable="false" aria-hidden="true" {...props}>{drawing}</svg>
  }
}
