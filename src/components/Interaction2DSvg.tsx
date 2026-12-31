import { useMemo } from 'react';
import type { DockingPose3D, LigandInteraction } from '../lib/types';
import { Molecule2DSvg } from './Molecule2DSvg';

interface Interaction2DSvgProps {
  smiles: string;
  pose: DockingPose3D;
  targetPdbId: string;
  onSelectResidue?: (resId: string) => void;
  selectedResidueId?: string | null;
}

const INTERACTION_STYLE: Record<
  LigandInteraction['type'],
  { color: string; dash: string; badge: string }
> = {
  'H-Bond': { color: '#0284c7', dash: '4 3', badge: 'H' },
  'Salt Bridge': { color: '#7c3aed', dash: '5 2', badge: 'S' },
  'Pi-Stacking': { color: '#16a34a', dash: '3 3', badge: 'π' },
  Hydrophobic: { color: '#64748b', dash: '2 4', badge: 'C' },
  'Water Bridge': { color: '#0891b2', dash: '2 2', badge: 'W' },
  'Steric Clash': { color: '#dc2626', dash: '6 2', badge: '!' },
};

/**
 * 2D Protein-Ligand Interaction Designer diagram inspired by industry SAR/docking views.
 * Shows ligand inside a pocket contour spline surrounded by green protein segment arcs,
 * residue boxes, dashed interaction connectors, and a clear legend.
 */
export function Interaction2DSvg({
  smiles,
  pose,
  targetPdbId,
  onSelectResidue,
  selectedResidueId,
}: Interaction2DSvgProps) {
  const layout = useMemo(() => {
    const cx = 270;
    const cy = 190;
    const rx = 185;
    const ry = 132;
    const items = pose.interactions.slice(0, 10);
    const nodes = items.map((int, idx) => {
      const ang = -Math.PI * 0.72 + (idx / Math.max(1, items.length)) * Math.PI * 2;
      const x = cx + Math.cos(ang) * rx;
      const y = cy + Math.sin(ang) * ry;
      // Anchor point on pocket contour edge
      const px = cx + Math.cos(ang) * 96;
      const py = cy + Math.sin(ang) * 66;
      return { int, x, y, px, py, ang };
    });
    return { cx, cy, nodes };
  }, [pose.interactions]);

  return (
    <div className="relative flex flex-col w-full h-full bg-white rounded border border-slate-200 overflow-hidden">
      <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-200 bg-slate-50">
        <span className="text-[11px] font-semibold text-slate-700 tracking-wide uppercase">
          2D Interaction Map · {targetPdbId}
        </span>
        <span className="text-[11px] font-mono tabular-nums text-slate-500">
          {pose.interactions.length} contacts · Fit {(pose.pharmacophoreFit * 100).toFixed(0)}%
        </span>
      </div>

      <div className="relative flex-1 min-h-[340px]">
        <svg viewBox="42 54 636 278" className="w-full h-full" preserveAspectRatio="xMidYMid meet">
          {/* Outer green protein segment arcs */}
          <path
            d="M 105 110 A 195 140 0 0 1 395 85"
            fill="none"
            stroke="#4ade80"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M 435 125 A 195 140 0 0 1 420 285"
            fill="none"
            stroke="#4ade80"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.7"
          />
          <path
            d="M 355 322 A 195 140 0 0 1 118 282"
            fill="none"
            stroke="#4ade80"
            strokeWidth="3"
            strokeLinecap="round"
            opacity="0.7"
          />

          {/* Pocket contour spline */}
          <path
            d="M 162 155 Q 158 110 225 108 Q 290 95 348 120 Q 395 142 384 198 Q 392 252 330 268 Q 268 288 205 268 Q 148 250 154 202 Z"
            fill="#f8fafc"
            stroke="#334155"
            strokeWidth="1.25"
            strokeLinejoin="round"
          />

          {/* Solvent accessibility soft halo */}
          <circle cx={layout.cx - 42} cy={layout.cy + 28} r={22} fill="#38bdf8" opacity="0.16" />
          <circle cx={layout.cx + 38} cy={layout.cy - 24} r={18} fill="#38bdf8" opacity="0.14" />

          {/* Ligand 2D structure embedded cleanly in center */}
          <foreignObject x={layout.cx - 88} y={layout.cy - 60} width="176" height="120">
            <div className="w-full h-full flex items-center justify-center">
              <Molecule2DSvg smiles={smiles} className="w-full h-full" />
            </div>
          </foreignObject>

          {/* Dashed interaction connectors and residue boxes */}
          {layout.nodes.map(({ int, x, y, px, py }) => {
            const st = INTERACTION_STYLE[int.type];
            const isSel = selectedResidueId === int.residueId;
            const mx = (x + px) / 2;
            const my = (y + py) / 2;
            return (
              <g
                key={int.id}
                className="cursor-pointer"
                onClick={() => onSelectResidue?.(int.residueId)}
              >
                <line
                  x1={px}
                  y1={py}
                  x2={x}
                  y2={y}
                  stroke={st.color}
                  strokeWidth={isSel ? 2.1 : 1.3}
                  strokeDasharray={st.dash}
                />
                <circle cx={mx} cy={my} r={8.5} fill="#ffffff" stroke={st.color} strokeWidth={1.2} />
                <text
                  x={mx}
                  y={my + 3}
                  textAnchor="middle"
                  fill={st.color}
                  fontSize="8.5"
                  fontWeight={700}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {st.badge}
                </text>

                {/* Residue box */}
                <rect
                  x={x - 30}
                  y={y - 16}
                  width={60}
                  height={32}
                  rx={4}
                  fill={isSel ? '#eff6ff' : '#ffffff'}
                  stroke={isSel ? '#2563eb' : '#94a3b8'}
                  strokeWidth={isSel ? 1.8 : 1}
                />
                <text
                  x={x}
                  y={y - 2}
                  textAnchor="middle"
                  fill="#0f172a"
                  fontSize="9.5"
                  fontWeight={600}
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {int.residueLabel}
                </text>
                <text
                  x={x}
                  y={y + 10}
                  textAnchor="middle"
                  fill="#64748b"
                  fontSize="8"
                  fontFamily="IBM Plex Mono, monospace"
                >
                  {int.distance.toFixed(1)} Å
                </text>
              </g>
            );
          })}

          {/* Right Legend box */}
          <g transform="translate(505, 86)">
            <rect x="0" y="0" width="162" height="196" rx={5} fill="#ffffff" stroke="#cbd5e1" strokeWidth="1" />
            <text x="12" y="20" fontSize="9.5" fontWeight={700} fill="#334155" fontFamily="Plus Jakarta Sans, sans-serif">
              INTERACTION LEGEND
            </text>
            <line x1="12" y1="27" x2="150" y2="27" stroke="#e2e8f0" />

            <path d="M 12 42 Q 20 38 28 42" fill="none" stroke="#334155" strokeWidth="1.4" />
            <text x="36" y="45" fontSize="9" fill="#475569">Pocket contour</text>

            <line x1="12" y1="60" x2="28" y2="60" stroke="#4ade80" strokeWidth="3" strokeLinecap="round" />
            <text x="36" y="63" fontSize="9" fill="#475569">Protein segment</text>

            <circle cx="20" cy="77" r="5" fill="#38bdf8" opacity="0.4" />
            <text x="36" y="80" fontSize="9" fill="#475569">Solvent exposure</text>

            {(Object.keys(INTERACTION_STYLE) as LigandInteraction['type'][]).map((type, idx) => {
              const st = INTERACTION_STYLE[type];
              const rowY = 98 + idx * 16;
              return (
                <g key={type}>
                  <line x1="12" y1={rowY} x2="28" y2={rowY} stroke={st.color} strokeWidth="1.6" strokeDasharray={st.dash} />
                  <text x="36" y={rowY + 3} fontSize="9" fill="#475569">
                    {type} ({st.badge})
                  </text>
                </g>
              );
            })}
          </g>
        </svg>
      </div>
    </div>
  );
}
