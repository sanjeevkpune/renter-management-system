import { friendlyError } from '../lib/errors'

/** An error the user can act on, announced by screen readers. */
export default function ErrorNote({ children, className = '' }: { children: string; className?: string }) {
  return (
    <p className={`error ${className}`} role="alert">
      {friendlyError(children)}
    </p>
  )
}
