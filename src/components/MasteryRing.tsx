import { cn } from '../lib/utils';

interface MasteryRingProps {
  value: number;
  size?: number;
  stroke?: number;
  label?: string;
  className?: string;
  tone?: 'auto' | 'jade' | 'amber' | 'red';
}

export function MasteryRing({ value, size = 52, stroke = 4, label, className, tone = 'auto' }: MasteryRingProps) {
  const safe = Math.max(0, Math.min(100, value));
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const offset = circumference * (1 - safe / 100);
  const color =
    tone === 'jade'
      ? 'var(--jade)'
      : tone === 'amber'
        ? 'var(--amber)'
        : tone === 'red'
          ? 'var(--red)'
          : safe >= 70
            ? 'var(--jade)'
            : safe >= 35
              ? 'var(--amber)'
              : 'var(--red)';
  return (
    <span
      className={cn('mastery-ring', className)}
      style={{ width: size, height: size }}
      role="img"
      aria-label={label ?? `记忆强度 ${Math.round(safe)}%`}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle cx={size / 2} cy={size / 2} r={radius} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dashoffset 600ms cubic-bezier(.22,1,.36,1)' }}
        />
      </svg>
      <span className="mastery-ring-label">
        {Math.round(safe)}
        <small>%</small>
      </span>
    </span>
  );
}
