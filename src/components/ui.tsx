import type { ButtonHTMLAttributes, CSSProperties, HTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { Link, type LinkProps } from 'react-router-dom'
import { CloseIcon } from './icons'

type CardProps = {
  children: ReactNode
  className?: string
  style?: CSSProperties
} & Pick<HTMLAttributes<HTMLElement>, 'aria-label'>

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

type TabItem<T extends string> = {
  id: T
  label: ReactNode
}

type TabsProps<T extends string> = {
  label: string
  items: Array<TabItem<T>>
  value: T
  onChange: (id: T) => void
  className?: string
}

export function Card({ children, className = '', style, 'aria-label': ariaLabel }: CardProps) {
  return <section className={`ui-card ${className}`.trim()} style={style} aria-label={ariaLabel}>{children}</section>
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

type IconButtonProps = {
  label: string
  title?: string
  spinning?: boolean
  className?: string
  children: ReactNode
} & Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children' | 'aria-label' | 'title'>

export function IconButton({
  label,
  title,
  spinning = false,
  className = '',
  children,
  disabled = false,
  type = 'button',
  ...props
}: IconButtonProps) {
  return (
    <button
      {...props}
      type={type}
      className={`ui-icon-action ${spinning ? 'is-spinning' : ''} ${className}`.trim()}
      aria-label={label}
      title={title ?? label}
      disabled={disabled}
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

export function Tabs<T extends string>({ label, items, value, onChange, className = '' }: TabsProps<T>) {
  return (
    <div className={`segmented ui-tabs ${className}`.trim()} role="tablist" aria-label={label}>
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          className={value === item.id ? 'active' : ''}
          role="tab"
          aria-selected={value === item.id}
          onClick={() => onChange(item.id)}
        >
          {item.label}
        </button>
      ))}
    </div>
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
