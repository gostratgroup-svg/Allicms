import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'

export type BreadcrumbItem = {
  label: string
  to?: string
}

type PageHeaderProps = {
  title?: string
  description?: string
  breadcrumbs?: BreadcrumbItem[]
  actions?: ReactNode
}

export function PageHeader({ title, description, breadcrumbs = [], actions }: PageHeaderProps) {
  const showHeading = Boolean(title || description || actions)

  return (
    <header className="page-header">
      {breadcrumbs.length > 0 && (
        <nav className="page-breadcrumbs" aria-label="Breadcrumb">
          <ol>
            {breadcrumbs.map((item) => (
              <li key={`${item.label}-${item.to ?? 'current'}`}>
                {item.to ? <Link to={item.to}>{item.label}</Link> : <span>{item.label}</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}

      {showHeading && (
        <div className="page-header-main">
          <div>
            {title && <h2>{title}</h2>}
            {description && <p>{description}</p>}
          </div>
          {actions && <div className="page-header-actions">{actions}</div>}
        </div>
      )}
    </header>
  )
}
