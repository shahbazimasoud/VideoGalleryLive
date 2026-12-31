import React from 'react';
import { Heart } from 'lucide-react';

const HEART_BURST_PARTICLES: {
  x: number;
  y: number;
  s: number;
  r: number;
  c: string;
  heart: boolean;
}[] = [
  { x: 0, y: -38, s: 1.05, r: -10, c: '#f43f5e', heart: true },
  { x: 26, y: -30, s: 0.9, r: 22, c: '#ec4899', heart: true },
  { x: 36, y: -4, s: 0.85, r: 35, c: '#fb7185', heart: false },
  { x: 26, y: 24, s: 0.95, r: 18, c: '#e11d48', heart: true },
  { x: 2, y: 34, s: 0.75, r: -15, c: '#f472b6', heart: false },
  { x: -25, y: 26, s: 0.9, r: -28, c: '#f43f5e', heart: true },
  { x: -37, y: 0, s: 0.8, r: -40, c: '#c084fc', heart: false },
  { x: -27, y: -28, s: 1.0, r: -18, c: '#fb7185', heart: true },
  { x: 14, y: -46, s: 0.65, r: 12, c: '#fda4af', heart: false },
  { x: -14, y: -44, s: 0.7, r: -12, c: '#f9a8d4', heart: true },
];

export const HeartBurstEffect: React.FC<{ burstKey: number }> = ({ burstKey }) => {
  if (burstKey <= 0) return null;
  return (
    <span
      key={burstKey}
      className="pointer-events-none absolute inset-0 overflow-visible z-20"
      aria-hidden="true"
    >
      <span className="podcast-heart-ring" />
      {HEART_BURST_PARTICLES.map((p, idx) => (
        <span
          key={idx}
          className="podcast-heart-particle"
          style={
            {
              '--hb-x': `${p.x}px`,
              '--hb-y': `${p.y}px`,
              '--hb-s': p.s,
              '--hb-r': `${p.r}deg`,
              color: p.c,
            } as React.CSSProperties
          }
        >
          {p.heart ? (
            <Heart className="w-3 h-3 fill-current drop-shadow-sm" />
          ) : (
            <span
              className="block w-1.5 h-1.5 rounded-full"
              style={{ backgroundColor: p.c }}
            />
          )}
        </span>
      ))}
    </span>
  );
};
