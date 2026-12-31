import { useMemo } from 'react';
import { parseSmiles } from '../lib/chemistry';

interface Molecule2DSvgProps {
  smiles: string;
  className?: string;
  dark?: boolean;
  showAtomLabels?: boolean;
  highlightColor?: string;
}

const ELEMENT_COLORS_LIGHT: Record<string, string> = {
  C: '#1e293b',
  N: '#1d4ed8',
  O: '#dc2626',
  S: '#ca8a04',
  P: '#ea580c',
  F: '#16a34a',
  Cl: '#15803d',
  Br: '#991b1b',
  I: '#7e22ce',
  '*': '#0f766e',
};

const ELEMENT_COLORS_DARK: Record<string, string> = {
  C: '#cbd5e1',
  N: '#60a5fa',
  O: '#f87171',
  S: '#facc15',
  P: '#fb923c',
  F: '#4ade80',
  Cl: '#34d399',
  Br: '#fb7185',
  I: '#c084fc',
  '*': '#2dd4bf',
};

export function Molecule2DSvg({
  smiles,
  className = 'w-full h-full',
  dark = false,
  highlightColor,
}: Molecule2DSvgProps) {
  const parsed = useMemo(() => parseSmiles(smiles), [smiles]);

  const geometry = useMemo(() => {
    if (!parsed.valid || parsed.atoms.length === 0) return null;
    const xs = parsed.atoms.map((a) => a.x);
    const ys = parsed.atoms.map((a) => a.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const pad = 1.65;
    const width = Math.max(3.6, maxX - minX + pad * 2);
    const height = Math.max(3.2, maxY - minY + pad * 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    return {
      viewBox: `${cx - width / 2} ${cy - height / 2} ${width} ${height}`,
      strokeWidth: Math.max(0.08, Math.min(0.16, Math.max(width, height) * 0.0115)),
      fontSize: Math.max(0.62, Math.min(0.95, Math.max(width, height) * 0.055)),
    };
  }, [parsed]);

  if (!parsed.valid || !geometry) {
    return (
      <div className={`flex items-center justify-center text-[11px] font-mono text-slate-400 ${className}`}>
        Invalid SMILES
      </div>
    );
  }

  const palette = dark ? ELEMENT_COLORS_DARK : ELEMENT_COLORS_LIGHT;
  const bondDefault = highlightColor ?? (dark ? '#94a3b8' : '#334155');
  const bgFill = dark ? '#0b1120' : '#ffffff';

  return (
    <svg
      viewBox={geometry.viewBox}
      className={className}
      role="img"
      aria-label={`2D chemical structure of ${smiles}`}
      preserveAspectRatio="xMidYMid meet"
    >
      {/* Aromatic ring inner circles for clean Kekule-free readability */}
      {parsed.rings.map((ring, rIdx) => {
        const isArom = ring.length >= 5 && ring.every((id) => parsed.atoms[id].aromatic);
        if (!isArom) return null;
        const cx = ring.reduce((s, id) => s + parsed.atoms[id].x, 0) / ring.length;
        const cy = ring.reduce((s, id) => s + parsed.atoms[id].y, 0) / ring.length;
        const avgR =
          ring.reduce(
            (s, id) => s + Math.hypot(parsed.atoms[id].x - cx, parsed.atoms[id].y - cy),
            0
          ) / ring.length;
        return (
          <circle
            key={`ar-${rIdx}`}
            cx={cx}
            cy={cy}
            r={avgR * 0.61}
            fill="none"
            stroke={bondDefault}
            strokeOpacity={0.55}
            strokeWidth={geometry.strokeWidth * 0.8}
          />
        );
      })}

      {/* Bonds */}
      {parsed.bonds.map((b) => {
        const a1 = parsed.atoms[b.source];
        const a2 = parsed.atoms[b.target];
        const dx = a2.x - a1.x;
        const dy = a2.y - a1.y;
        const len = Math.hypot(dx, dy) || 1;
        const nx = -dy / len;
        const ny = dx / len;
        const off = geometry.strokeWidth * 1.65;
        const c1 = palette[a1.element] ?? bondDefault;
        const c2 = palette[a2.element] ?? bondDefault;
        const color1 = a1.element === 'C' ? bondDefault : c1;
        const color2 = a2.element === 'C' ? bondDefault : c2;
        const mx = (a1.x + a2.x) / 2;
        const my = (a1.y + a2.y) / 2;

        if (b.order === 2) {
          return (
            <g key={`b-${b.id}`}>
              <line x1={a1.x + nx * off} y1={a1.y + ny * off} x2={mx + nx * off} y2={my + ny * off} stroke={color1} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
              <line x1={mx + nx * off} y1={my + ny * off} x2={a2.x + nx * off} y2={a2.y + ny * off} stroke={color2} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
              <line x1={a1.x - nx * off} y1={a1.y - ny * off} x2={mx - nx * off} y2={my - ny * off} stroke={color1} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
              <line x1={mx - nx * off} y1={my - ny * off} x2={a2.x - nx * off} y2={a2.y - ny * off} stroke={color2} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
            </g>
          );
        }
        if (b.order === 3) {
          const off3 = geometry.strokeWidth * 2.1;
          return (
            <g key={`b-${b.id}`}>
              <line x1={a1.x} y1={a1.y} x2={a2.x} y2={a2.y} stroke={bondDefault} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
              <line x1={a1.x + nx * off3} y1={a1.y + ny * off3} x2={a2.x + nx * off3} y2={a2.y + ny * off3} stroke={bondDefault} strokeWidth={geometry.strokeWidth * 0.85} strokeLinecap="round" />
              <line x1={a1.x - nx * off3} y1={a1.y - ny * off3} x2={a2.x - nx * off3} y2={a2.y - ny * off3} stroke={bondDefault} strokeWidth={geometry.strokeWidth * 0.85} strokeLinecap="round" />
            </g>
          );
        }
        return (
          <g key={`b-${b.id}`}>
            <line x1={a1.x} y1={a1.y} x2={mx} y2={my} stroke={color1} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
            <line x1={mx} y1={my} x2={a2.x} y2={a2.y} stroke={color2} strokeWidth={geometry.strokeWidth} strokeLinecap="round" />
          </g>
        );
      })}

      {/* Heteroatom and attachment-point labels */}
      {parsed.atoms.map((a) => {
        if (a.element === 'C' && a.charge === 0) return null;
        const fill = palette[a.element] ?? (dark ? '#e2e8f0' : '#0f172a');
        const hText =
          a.element !== '*' && a.implicitH > 0 && !a.aromatic
            ? a.implicitH === 1
              ? 'H'
              : `H${a.implicitH}`
            : a.element === 'N' && a.aromatic && a.implicitH > 0
            ? 'H'
            : '';
        const label = a.element === '*' ? (a.isotope ? `[${a.isotope}*]` : 'R*') : `${a.element}${hText}`;
        const boxW = geometry.fontSize * (label.length * 0.65 + 0.25);
        return (
          <g key={`a-${a.id}`}>
            <circle
              cx={a.x}
              cy={a.y}
              r={Math.max(geometry.fontSize * 0.56, boxW * 0.42)}
              fill={bgFill}
              fillOpacity={0.94}
            />
            <text
              x={a.x}
              y={a.y + geometry.fontSize * 0.34}
              textAnchor="middle"
              fill={fill}
              fontSize={geometry.fontSize}
              fontWeight={600}
              fontFamily="IBM Plex Mono, monospace"
            >
              {label}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
