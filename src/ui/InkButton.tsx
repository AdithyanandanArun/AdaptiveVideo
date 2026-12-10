import type { ComponentProps } from 'react'

type Props = ComponentProps<'button'> & {
  variant?: 'primary' | 'quiet'
}

/** Riso button: native behavior, with the action plate opt-in. */
export function InkButton({ variant = 'quiet', type = 'button', className = '', ...props }: Props) {
  return <button type={type} className={`button button-${variant}${className ? ` ${className}` : ''}`} {...props} />
}
