// SOOW SIGMA brand assets, used literally from the provided brand kit.
// - /soow/soow-logo.png: the SOOW SIGMA lockup cropped from the brand board.
// - /soow/soow-mark.png: the original square mark asset.
// - /soow/soow-mark-tight.png: the mark cropped for compact UI surfaces.

export function LogoMark({ className = '' }: { className?: string }) {
  return (
    <img
      src="/soow/soow-mark-tight.png"
      alt=""
      aria-hidden
      draggable={false}
      className={`select-none object-contain ${className}`}
    />
  )
}

export function SoowLogo({ className = '' }: { className?: string }) {
  return (
    <img
      src="/soow/soow-logo.png"
      alt="SOOW SIGMA"
      draggable={false}
      className={`select-none object-contain ${className}`}
    />
  )
}
