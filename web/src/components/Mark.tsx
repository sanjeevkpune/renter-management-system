/** The app's mark: a building with one light on. Same drawing as the app icon. */
export default function Mark({ size = 36 }: { size?: number }) {
  return (
    <svg className="mark" width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <rect width="64" height="64" rx="14" fill="#0b4f5c" />
      <path d="M28 9h8v4h9a2 2 0 0 1 2 2v40H36v-8h-8v8H17V15a2 2 0 0 1 2-2h9z" fill="#f4f7f6" />
      <path d="M22 18h8v7h-8zM22 28h8v7h-8zM34 28h8v7h-8zM22 38h8v6h-8zM34 38h8v6h-8z" fill="#0b4f5c" />
      <path d="M34 18h8v7h-8z" fill="#f5b02e" />
    </svg>
  )
}
