import { useId, useRef, useState, type ChangeEvent } from 'react'

export function FileUploadField({
  label,
  accept,
  disabled = false,
  helper,
  fileName,
  onFile,
  className = '',
}: {
  label: string
  accept?: string
  disabled?: boolean
  helper?: string
  fileName?: string
  onFile: (file: File | null) => void
  className?: string
}) {
  const inputId = useId()
  const inputRef = useRef<HTMLInputElement>(null)
  const [localName, setLocalName] = useState('')
  const shownName = fileName || localName

  const handleChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null
    setLocalName(file?.name ?? '')
    onFile(file)
  }

  return (
    <div className={`ui-file-upload ${className}`.trim()}>
      <span className="ui-file-upload-label" id={`${inputId}-label`}>{label}</span>
      <div className="ui-file-upload-box">
        <button
          type="button"
          className="ui-button ui-button-secondary ui-file-upload-button"
          disabled={disabled}
          aria-labelledby={`${inputId}-label`}
          onClick={() => inputRef.current?.click()}
        >
          Choose file
        </button>
        <span className="ui-file-upload-name">{shownName || 'No file chosen'}</span>
        <input
          ref={inputRef}
          id={inputId}
          className="ui-file-upload-input"
          type="file"
          accept={accept}
          disabled={disabled}
          onChange={handleChange}
        />
      </div>
      {helper && <small className="field-helper">{helper}</small>}
    </div>
  )
}
