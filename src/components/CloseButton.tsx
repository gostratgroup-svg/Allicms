import type { ButtonHTMLAttributes } from 'react'
import { CloseIcon } from './icons'

export type CloseButtonSize = 'md' | 'sm'

export type CloseButtonProps = {
  label?: string
  title?: string
  size?: CloseButtonSize
  className?: string
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'>

export function CloseButton({
  label = 'Close',
  title,
  size = 'md',
  className = '',
  type = 'button',
  disabled = false,
  ...props
}: CloseButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`close-button${size === 'sm' ? ' close-button-sm' : ''} ${className}`.trim()}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
    >
      <CloseIcon size={size === 'sm' ? 14 : 16} />
    </button>
  )
}
