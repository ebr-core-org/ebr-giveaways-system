import { useId, type ComponentProps, type ReactNode } from 'react'
import chevronIcon from '../../assets/icons/chevron-down.svg'
import Icon from './Icon'
import './TextField.css'

// A native <select> and <textarea> that look like TextField.

interface SelectFieldProps extends ComponentProps<'select'> {
  label?: ReactNode
  hint?: ReactNode
  error?: ReactNode
  options: (string | { value: string; label: string })[]
  // The first, empty choice ("All types"); none when not given.
  placeholder?: string
}

export function SelectField({ label, hint, error, options, placeholder, required, className = '', ...props }: SelectFieldProps) {
  const id = useId()
  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      {label && (
        <label className="field-label" htmlFor={id}>
          {label}
          {required && <span className="field-required"> *</span>}
        </label>
      )}
      <div className="field-control">
        <select id={id} className="field-input field-select" required={required} aria-invalid={!!error} {...props}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => {
            const { value, label: text } = typeof o === 'string' ? { value: o, label: o } : o
            return (
              <option key={value} value={value}>
                {text}
              </option>
            )
          })}
        </select>
        <div className="field-adornment field-adornment-icon" aria-hidden="true">
          <Icon src={chevronIcon} size={20} />
        </div>
      </div>
      {error ? <p className="field-error">{error}</p> : hint && <p className="field-hint">{hint}</p>}
    </div>
  )
}

interface TextAreaFieldProps extends ComponentProps<'textarea'> {
  label?: ReactNode
  error?: ReactNode
}

export function TextAreaField({ label, error, required, className = '', ...props }: TextAreaFieldProps) {
  const id = useId()
  return (
    <div className={`field ${error ? 'has-error' : ''} ${className}`}>
      {label && (
        <label className="field-label" htmlFor={id}>
          {label}
          {required && <span className="field-required"> *</span>}
        </label>
      )}
      <textarea id={id} className="field-input field-textarea" rows={3} required={required} aria-invalid={!!error} {...props} />
      {error && <p className="field-error">{error}</p>}
    </div>
  )
}
