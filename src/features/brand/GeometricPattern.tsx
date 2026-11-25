// Original, lightweight geometric units for AL-Dafter.
// Constructions: square grid (Square Kufic logic), two overlapping squares
// (rub el hizb octagram), and an eight-fold radial division of a circle.
// No external images, no remote fonts, no religious text.

export type PatternVariant = 'rub' | 'kufic' | 'rosette';

interface Props {
  variant: PatternVariant;
  size?: number;
  opacity?: number;
  className?: string;
}

function Rub(): React.ReactElement {
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1" strokeLinejoin="miter">
      <rect x="10" y="10" width="20" height="20" />
      <rect x="10" y="10" width="20" height="20" transform="rotate(45 20 20)" />
      <rect x="10" y="10" width="20" height="20" transform="rotate(22.5 20 20)" opacity="0.45" />
      <circle cx="20" cy="20" r="3" opacity="0.5" />
    </g>
  );
}

function Kufic(): React.ReactElement {
  const lines = [4, 12, 20, 28, 36];
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="square">
      {lines.map((v, i) => (
        <path key={i} d={`M${v} 2 V${i % 2 === 0 ? 22 : 14} M2 ${v} H${i % 2 === 0 ? 22 : 14}`} />
      ))}
      <path d="M20 20 H36 V36 H20 Z M20 28 H28 V36" opacity="0.5" />
      <path d="M28 4 H36 V12" opacity="0.5" />
    </g>
  );
}

function Rosette(): React.ReactElement {
  const rays = Array.from({ length: 8 }, (_, i) => {
    const angle = (i * Math.PI) / 4;
    return (
      <line key={i} x1={20 + Math.cos(angle) * 6} y1={20 + Math.sin(angle) * 6}
        x2={20 + Math.cos(angle) * 18} y2={20 + Math.sin(angle) * 18} />
    );
  });
  return (
    <g fill="none" stroke="currentColor" strokeWidth="1">
      <circle cx="20" cy="20" r="18" />
      <circle cx="20" cy="20" r="11" opacity="0.6" />
      <polygon points="20,2 32.7,7.3 38,20 32.7,32.7 20,38 7.3,32.7 2,20 7.3,7.3" />
      {rays}
    </g>
  );
}

export function GeometricPattern({ variant, size = 40, opacity = 0.12, className = '' }: Props): React.ReactElement {
  return (
    <svg className={`geo-pattern ${className}`} width={size} height={size} viewBox="0 0 40 40"
      aria-hidden="true" style={{ opacity, color: 'var(--geo-ink, currentColor)' }} focusable="false">
      {variant === 'rub' && <Rub />}
      {variant === 'kufic' && <Kufic />}
      {variant === 'rosette' && <Rosette />}
    </svg>
  );
}
