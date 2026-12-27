import { useRef, useLayoutEffect, type PointerEvent } from 'react'
import useRaf from '@rooks/use-raf'

export interface Renderable {
  (ctx: CanvasRenderingContext2D): void
  description?(): string
}

interface CanvasProps {
  width: number
  height: number
  top: number
  left: number
  renderables: Renderable[]
  presentationKey?: number
  onPresented?: (presentationKey: number) => void
  onPointerDown?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerMove?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerUp?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerCancel?: (e: PointerEvent<HTMLCanvasElement>) => void
  onPointerLeave?: (e: PointerEvent<HTMLCanvasElement>) => void
}

const Canvas = ({
  height,
  width,
  top,
  left,
  renderables,
  presentationKey,
  onPresented,
  onPointerDown,
  onPointerMove,
  onPointerUp,
  onPointerCancel,
  onPointerLeave,
}: CanvasProps) => {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  // Use ref to avoid stale closure in RAF callback
  const renderablesRef = useRef(renderables)
  const dimensionsRef = useRef({ width, height })
  const presentationRef = useRef({ presentationKey, onPresented })
  const presentedKeyRef = useRef<number | undefined>(undefined)
  useLayoutEffect(() => {
    renderablesRef.current = renderables
  }, [renderables])
  useLayoutEffect(() => {
    dimensionsRef.current = { width, height }
  }, [width, height])
  useLayoutEffect(() => {
    presentationRef.current = { presentationKey, onPresented }
    if (presentationKey !== presentedKeyRef.current) {
      presentedKeyRef.current = undefined
    }
  }, [onPresented, presentationKey])

  useRaf(() => {
    if (canvasRef.current) {
      try {
        const ctx = canvasRef.current.getContext('2d')
        if (ctx) {
          const { width: w, height: h } = dimensionsRef.current
          ctx.clearRect(0, 0, w, h)
          for (let render of renderablesRef.current) {
            render(ctx)
          }
          const pendingPresentation = presentationRef.current
          if (
            pendingPresentation.presentationKey !== undefined &&
            pendingPresentation.presentationKey !== presentedKeyRef.current
          ) {
            presentedKeyRef.current = pendingPresentation.presentationKey
            pendingPresentation.onPresented?.(
              pendingPresentation.presentationKey
            )
          }
        }
      } catch (e) {
        console.error('While running render loop', e)
      }
    }
  }, renderables.length > 0)
  return (
    <canvas
      data-testid="game-input"
      width={width}
      height={height}
      ref={canvasRef}
      onPointerUp={onPointerUp}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerCancel={onPointerCancel}
      onPointerLeave={onPointerLeave}
      onContextMenu={(event) => event.preventDefault()}
      style={{
        position: 'absolute',
        cursor: 'none',
        width: `${width}px`,
        height: `${height}px`,
        left: `${left}px`,
        top: `${top}px`,
        zIndex: 1,
        touchAction: 'none',
        userSelect: 'none',
        WebkitUserSelect: 'none',
        WebkitTouchCallout: 'none',
        WebkitTapHighlightColor: 'transparent',
      }}
    />
  )
}

export default Canvas
