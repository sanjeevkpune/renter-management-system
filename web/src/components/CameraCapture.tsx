import { useEffect, useRef, useState } from 'react'
import ErrorNote from './ErrorNote'
import { plural } from '../lib/format'
import Icon from './Icon'

/**
 * Take a photo with the computer's webcam (phones use their own camera app
 * through the file picker instead). Gives back a JPEG file.
 */
export default function CameraCapture({ onPhoto, onClose }: { onPhoto: (f: File) => void; onClose: () => void }) {
  const video = useRef<HTMLVideoElement>(null)
  const [error, setError] = useState<string | null>(null)
  const [count, setCount] = useState(0)

  useEffect(() => {
    let stream: MediaStream | null = null
    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1920 } }, audio: false })
      .then((s) => {
        stream = s
        if (video.current) video.current.srcObject = s
      })
      .catch(() => setError('Could not open the camera. Allow camera access in the browser, or use "Choose files".'))
    if (!navigator.mediaDevices) setError('This browser cannot use the camera here. Use "Choose files" instead.')
    return () => stream?.getTracks().forEach((t) => t.stop())
  }, [])

  function snap() {
    const v = video.current
    if (!v || !v.videoWidth) return
    const c = document.createElement('canvas')
    c.width = v.videoWidth
    c.height = v.videoHeight
    c.getContext('2d')!.drawImage(v, 0, 0)
    c.toBlob(
      (b) => {
        if (!b) return
        const n = count + 1
        setCount(n)
        onPhoto(new File([b], `photo-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${n}.jpg`, { type: 'image/jpeg' }))
      },
      'image/jpeg',
      0.85,
    )
  }

  return (
    <div className="camera-overlay" role="dialog" aria-label="Take a photo">
      <div className="camera-box card stack">
        {error ? <ErrorNote>{error}</ErrorNote> : <video ref={video} autoPlay playsInline muted />}
        <p className="muted small">
          {count ? `${plural(count, 'photo')} taken. Take another page, or tap Done.` : 'Hold the document flat in good light, then tap Take photo.'}
        </p>
        <div className="actions">
          {!error && (
            <button type="button" onClick={snap}>
              <Icon name="camera" size={18} /> Take photo
            </button>
          )}
          <button type="button" className="secondary" onClick={onClose}>
            {count ? 'Done' : 'Cancel'}
          </button>
        </div>
      </div>
    </div>
  )
}
