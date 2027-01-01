import type { CSSProperties, InputHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { CloseIcon } from './icons'

type CardProps = {
  children: ReactNode
  className?: string
  style?: CSSProperties
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost'

type ButtonProps = {
  children: ReactNode
  className?: string
  type?: 'button' | 'submit' | 'reset'
  variant?: ButtonVariant
  disabled?: boolean
  onClick?: () => void
}

type ButtonLinkProps = {
  children: ReactNode
  className?: string
  variant?: ButtonVariant
} & Omit<LinkProps, 'className'>

type StatusBadgeProps = {
  children: ReactNode
  tone?: 'neutral' | 'success' | 'warning' | 'danger' | 'info'
}

type SearchBarProps = {
  label: string
  value: string
  placeholder?: string
  onChange: (value: string) => void
} & Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'>

export function Card({ children, className = '', style }: CardProps) {
  return <section className={`ui-card ${className}`.trim()} style={style}>{children}</section>
}

export function Button({ children, className = '', type = 'button', variant = 'primary', disabled = false, onClick }: ButtonProps) {
  return (
    <button
      type={type}
      className={`ui-button ui-button-${variant} ${className}`.trim()}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  )
}

export function ButtonLink({ children, className = '', variant = 'primary', ...props }: ButtonLinkProps) {
  return (
    <Link
      className={`ui-button ui-button-${variant} ${className}`.trim()}
      {...props}
    >
      {children}
    </Link>
  )
}

export function StatusBadge({ children, tone = 'neutral' }: StatusBadgeProps) {
  return <span className={`ui-status-badge ui-status-${tone}`}>{children}</span>
}

type ModalCloseButtonProps = {
  label?: string
  className?: string
  disabled?: boolean
  onClick: () => void
}

export function ModalCloseButton({
  label = 'Close',
  className = '',
  disabled = false,
  onClick,
}: ModalCloseButtonProps) {
  return (
    <button
      type="button"
      className={`modal-close ${className}`.trim()}
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
    >
      <CloseIcon />
    </button>
  )
}

export function SearchBar({ label, value, placeholder = 'Search', onChange, ...inputProps }: SearchBarProps) {
  return (
    <label className="ui-search-bar">
      <span>{label}</span>
      <input
        {...inputProps}
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  )
}
