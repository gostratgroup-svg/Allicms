import { useEffect, useRef, type PointerEvent } from 'react'

type PatientLinkSignaturePadProps = {
  value: string
  disabled?: boolean
  onChange: (signaturePng: string) => void
}

type Point = { x: number; y: number }

export function PatientLinkSignaturePad({ value, disabled = false, onChange }: PatientLinkSignaturePadProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const drawingRef = useRef(false)
  const lastPointRef = useRef<Point | null>(null)
  const inkRef = useRef(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const resize = () => paintCanvas(canvas, value)
    resize()
    window.addEventListener('resize', resize)
    return () => window.removeEventListener('resize', resize)
  }, [value])

  function pointFromEvent(event: PointerEvent<HTMLCanvasElement>): Point {
    const canvas = canvasRef.current
    if (!canvas) return { x: 0, y: 0 }
    const rect = canvas.getBoundingClientRect()
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
    }
  }

  function strokeTo(point: Point) {
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    const previous = lastPointRef.current
    if (!canvas || !context || !previous) return
    context.strokeStyle = getComputedStyle(canvas).getPropertyValue('--patient-link-primary').trim() || '#1a1a1a'
    context.lineWidth = 2.4
    context.lineCap = 'round'
    context.lineJoin = 'round'
    context.beginPath()
    context.moveTo(previous.x, previous.y)
    context.lineTo(point.x, point.y)
    context.stroke()
    lastPointRef.current = point
    inkRef.current = true
  }

  function finishStroke() {
    const canvas = canvasRef.current
    drawingRef.current = false
    lastPointRef.current = null
    if (!canvas || !canvasHasInk(canvas)) {
      inkRef.current = false
      onChange('')
      return
    }
    inkRef.current = true
    onChange(canvas.toDataURL('image/png'))
  }

  return (
    <div className="external-patient-link-signature">
      <div className="external-patient-link-signature-pad">
        <canvas
          ref={canvasRef}
          aria-label="Signature pad"
          onPointerDown={(event) => {
            if (disabled) return
            event.preventDefault()
            event.currentTarget.setPointerCapture(event.pointerId)
            drawingRef.current = true
            lastPointRef.current = pointFromEvent(event)
            strokeTo(pointFromEvent(event))
          }}
          onPointerMove={(event) => {
            if (!drawingRef.current || disabled) return
            event.preventDefault()
            strokeTo(pointFromEvent(event))
          }}
          onPointerUp={finishStroke}
          onPointerCancel={finishStroke}
        />
        <span className="external-patient-link-signature-line" aria-hidden="true" />
      </div>
      <div className="external-patient-link-signature-actions">
        <button
          type="button"
          disabled={disabled || !value}
          onClick={() => {
            const canvas = canvasRef.current
            if (canvas) paintCanvas(canvas, '')
            inkRef.current = false
            onChange('')
          }}
        >
          Clear
        </button>
      </div>
    </div>
  )
}

function canvasHasInk(canvas: HTMLCanvasElement) {
  const context = canvas.getContext('2d')
  if (!context) return false
  const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data
  let ink = 0
  for (let index = 3; index < pixels.length; index += 4) {
    if (pixels[index] > 12) {
      ink += 1
      if (ink >= 24) return true
    }
  }
  return false
}

function paintCanvas(canvas: HTMLCanvasElement, value: string) {
  const rect = canvas.getBoundingClientRect()
  const ratio = window.devicePixelRatio || 1
  const width = Math.max(1, Math.round(rect.width))
  const height = Math.max(1, Math.round(rect.height))
  canvas.width = Math.round(width * ratio)
  canvas.height = Math.round(height * ratio)
  const context = canvas.getContext('2d')
  if (!context) return
  context.setTransform(ratio, 0, 0, ratio, 0, 0)
  context.clearRect(0, 0, width, height)
  if (!value) return
  const image = new Image()
  image.onload = () => {
    context.drawImage(image, 0, 0, width, height)
  }
  image.src = value
}
