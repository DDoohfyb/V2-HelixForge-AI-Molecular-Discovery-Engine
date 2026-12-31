import { Camera, RotateCcw } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { DockingPose3D, PocketDefinition, ProteinTarget, Vec3 } from '../lib/types';

export interface Viewer3DLayers {
  proteinRibbon: boolean;
  residues: boolean;
  pocketMesh: boolean;
  ligand: boolean;
  comparePose: boolean;
  pharmacophore: boolean;
  interactions: boolean;
  waters: boolean;
}

export interface Viewer3DSelection {
  kind: 'atom' | 'residue' | 'pharmacophore' | 'water';
  id: string;
  label: string;
  detail: string;
  position: Vec3;
}

interface ProteinViewer3DProps {
  target: ProteinTarget;
  pocket: PocketDefinition;
  pose: DockingPose3D;
  comparePose?: DockingPose3D | null;
  renderMode: 'sticks' | 'lines';
  layers: Viewer3DLayers;
  siteScale?: number; // 0.6 – 1.5
  theme?: 'dark' | 'light';
  heightClass?: string;
  onSelect?: (sel: Viewer3DSelection | null) => void;
  selectedResidueId?: string | null;
  showSnapshotButton?: boolean;
}

const CPK_COLOR: Record<string, number> = {
  C: 0x38bdf8,
  N: 0x3b82f6,
  O: 0xef4444,
  S: 0xfacc15,
  P: 0xf97316,
  F: 0x22c55e,
  Cl: 0x16a34a,
  Br: 0x991b1b,
  I: 0xa855f7,
  H: 0xf1f5f9,
  '*': 0x2dd4bf,
};

const PHARM_COLOR: Record<string, number> = {
  HBD: 0x06b6d4,
  HBA: 0xef4444,
  AROM: 0xf97316,
  HYD: 0x22c55e,
  POS: 0x3b82f6,
  NEG: 0xe11d48,
  CYCL: 0x6366f1,
};

const INT_COLOR: Record<string, number> = {
  'H-Bond': 0x38bdf8,
  'Salt Bridge': 0xa78bfa,
  'Pi-Stacking': 0x4ade80,
  Hydrophobic: 0x94a3b8,
  'Water Bridge': 0x22d3ee,
  'Steric Clash': 0xef4444,
};

export function ProteinViewer3D({
  target,
  pocket,
  pose,
  comparePose = null,
  renderMode,
  layers,
  siteScale = 1,
  theme = 'dark',
  heightClass = 'h-full min-h-[380px]',
  onSelect,
  selectedResidueId,
  showSnapshotButton = true,
}: ProteinViewer3DProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  // Store Three.js handles in refs to rebuild scene content without recreating WebGL context
  const apiRef = useRef<{
    renderer: THREE.WebGLRenderer;
    scene: THREE.Scene;
    camera: THREE.PerspectiveCamera;
    controls: OrbitControls;
    rootGroup: THREE.Group;
    pickables: THREE.Object3D[];
    requestRender: () => void;
    isSoftwareGl: boolean;
  } | null>(null);

  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  // Mount WebGLRenderer once
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: true,
        preserveDrawingBuffer: true,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglError('WebGL rendering is unavailable in this browser context.');
      return;
    }

    const gl = renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    const rendererStr = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoftwareGl = /swiftshader|llvmpipe|software|mesa offscreen/i.test(rendererStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = theme === 'dark' ? 1.15 : 1.05;

    const width = Math.max(200, container.clientWidth);
    const height = Math.max(200, container.clientHeight);
    renderer.setSize(width, height);
    renderer.domElement.style.display = 'block';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(theme === 'dark' ? 0x070a10 : 0xf8fafc);

    // Studio IBL environment for glossy CPK atoms and metallic bonds
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTarget = pmrem.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmrem.dispose();

    const camera = new THREE.PerspectiveCamera(42, width / height, 0.2, 240);
    camera.position.set(17.5, 10.5, 19.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = !isSoftwareGl;
    controls.dampingFactor = 0.06;
    controls.enablePan = true;
    controls.minDistance = 4;
    controls.maxDistance = 65;

    // Warm/cool scientific 3-point lighting rig
    const hemi = new THREE.HemisphereLight(0xdbeafe, 0x1e293b, theme === 'dark' ? 0.95 : 1.15);
    scene.add(hemi);
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.5);
    keyLight.position.set(18, 22, 16);
    scene.add(keyLight);
    const rimLight = new THREE.DirectionalLight(0x38bdf8, 0.85);
    rimLight.position.set(-16, -8, -14);
    scene.add(rimLight);

    const rootGroup = new THREE.Group();
    scene.add(rootGroup);

    // On-demand coalesced rendering loop (safe for software WebGL / headless Chromium)
    let rafId = 0;
    const renderFrame = () => {
      rafId = 0;
      renderer.render(scene, camera);
    };
    const requestRender = () => {
      if (isSoftwareGl) {
        if (!rafId) {
          rafId = window.setTimeout(() => renderFrame(), 0);
        }
      } else if (!rafId) {
        rafId = requestAnimationFrame(renderFrame);
      }
    };

    controls.addEventListener('change', requestRender);

    // Raycast click picking
    const raycaster = new THREE.Raycaster();
    const pointer = new THREE.Vector2();
    let downX = 0;
    let downY = 0;
    const onPointerDown = (e: PointerEvent) => {
      downX = e.clientX;
      downY = e.clientY;
    };
    const onPointerUp = (e: PointerEvent) => {
      if (Math.hypot(e.clientX - downX, e.clientY - downY) > 6) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointer, camera);
      const api = apiRef.current;
      if (!api) return;
      const hits = raycaster.intersectObjects(api.pickables, false);
      if (hits.length > 0) {
        const sel = hits[0].object.userData?.selection as Viewer3DSelection | undefined;
        if (sel) onSelectRef.current?.(sel);
      } else {
        onSelectRef.current?.(null);
      }
    };
    renderer.domElement.addEventListener('pointerdown', onPointerDown);
    renderer.domElement.addEventListener('pointerup', onPointerUp);

    // ResizeObserver for seamless split-pane resizing
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(120, Math.floor(entry.contentRect.width));
        const h = Math.max(120, Math.floor(entry.contentRect.height));
        camera.aspect = w / h;
        camera.updateProjectionMatrix();
        renderer.setSize(w, h);
        requestRender();
      }
    });
    ro.observe(container);

    apiRef.current = {
      renderer,
      scene,
      camera,
      controls,
      rootGroup,
      pickables: [],
      requestRender,
      isSoftwareGl,
    };

    const onContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('WebGL context lost. Switch tabs or reload to restore 3D view.');
    };
    renderer.domElement.addEventListener('webglcontextlost', onContextLost);

    return () => {
      if (rafId) {
        if (isSoftwareGl) window.clearTimeout(rafId);
        else cancelAnimationFrame(rafId);
      }
      ro.disconnect();
      controls.removeEventListener('change', requestRender);
      renderer.domElement.removeEventListener('pointerdown', onPointerDown);
      renderer.domElement.removeEventListener('pointerup', onPointerUp);
      renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
      disposeGroup(rootGroup);
      envTarget.dispose();
      controls.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
      apiRef.current = null;
    };
    // Theme intentionally recreated cleanly only if mounted fresh
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Update background when theme changes
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    api.scene.background = new THREE.Color(theme === 'dark' ? 0x070a10 : 0xf8fafc);
    api.renderer.toneMappingExposure = theme === 'dark' ? 1.15 : 1.05;
    api.requestRender();
  }, [theme]);

  // Rebuild molecular scene objects whenever data/layers/mode change
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;

    const { rootGroup, camera, controls, requestRender } = api;
    disposeGroup(rootGroup);
    api.pickables = [];

    const pocketCenter = new THREE.Vector3(...pocket.center);
    controls.target.copy(pocketCenter);

    // 1. Protein backbone ribbon tube
    if (layers.proteinRibbon && target.residues.length >= 3) {
      const backbonePts = target.residues
        .filter((r) => !r.inPocket)
        .map((r) => new THREE.Vector3(...r.ca));
      if (backbonePts.length >= 3) {
        const curve = new THREE.CatmullRomCurve3(backbonePts, true);
        const tubeGeo = new THREE.TubeGeometry(curve, Math.min(220, backbonePts.length * 4), 0.36, 8, true);
        const tubeMat = new THREE.MeshStandardMaterial({
          color: theme === 'dark' ? 0x64748b : 0x94a3b8,
          roughness: 0.45,
          metalness: 0.12,
          transparent: true,
          opacity: theme === 'dark' ? 0.58 : 0.48,
        });
        const ribbon = new THREE.Mesh(tubeGeo, tubeMat);
        rootGroup.add(ribbon);
      }
    }

    // 2. Pocket cavity mesh / dielectric shell
    if (layers.pocketMesh) {
      const shellGeo = new THREE.IcosahedronGeometry(pocket.radius * 0.88 * siteScale, 2);
      const wireMat = new THREE.MeshBasicMaterial({
        color: theme === 'dark' ? 0xd946ef : 0x64748b,
        wireframe: true,
        transparent: true,
        opacity: theme === 'dark' ? 0.18 : 0.16,
      });
      const wireMesh = new THREE.Mesh(shellGeo, wireMat);
      wireMesh.position.copy(pocketCenter);
      rootGroup.add(wireMesh);

      const shellSolidMat = new THREE.MeshStandardMaterial({
        color: theme === 'dark' ? 0x86198f : 0xcbd5e1,
        roughness: 0.35,
        metalness: 0.05,
        transparent: true,
        opacity: theme === 'dark' ? 0.12 : 0.14,
        side: THREE.BackSide,
        depthWrite: false,
      });
      const solidMesh = new THREE.Mesh(shellGeo.clone(), shellSolidMat);
      solidMesh.position.copy(pocketCenter);
      rootGroup.add(solidMesh);
    }

    // 3. Pocket lining residues (sticks or lines)
    if (layers.residues) {
      const pocketSet = new Set(pocket.residueIds);
      const resList = target.residues.filter((r) => pocketSet.has(r.id) || r.inPocket);
      const resNodeGeo = new THREE.SphereGeometry(renderMode === 'sticks' ? 0.24 : 0.14, 12, 12);

      for (const r of resList) {
        const isSel = selectedResidueId === r.id;
        const color = isSel
          ? 0xf59e0b
          : r.category === 'aromatic'
          ? 0x38bdf8
          : r.category === 'positive'
          ? 0x60a5fa
          : r.category === 'negative'
          ? 0xf87171
          : r.category === 'polar'
          ? 0x2dd4bf
          : theme === 'dark'
          ? 0x94a3b8
          : 0x64748b;

        const pA = new THREE.Vector3(...r.ca);
        const pB = new THREE.Vector3(...r.sideChainEnd);

        if (renderMode === 'sticks') {
          const stick = createCylinderBetween(pA, pB, isSel ? 0.16 : 0.11, color, 0.4, 0.2);
          stick.userData.selection = {
            kind: 'residue',
            id: r.id,
            label: `${r.resName} ${r.resSeq} (${r.chain})`,
            detail: `Category: ${r.category} · Side-chain distance ${pB.distanceTo(pocketCenter).toFixed(2)} Å`,
            position: r.sideChainEnd,
          } satisfies Viewer3DSelection;
          rootGroup.add(stick);
          api.pickables.push(stick);
        } else {
          const lineGeo = new THREE.BufferGeometry().setFromPoints([pA, pB]);
          const line = new THREE.Line(
            lineGeo,
            new THREE.LineBasicMaterial({ color, transparent: true, opacity: 0.9 })
          );
          rootGroup.add(line);
        }

        const tipMat = new THREE.MeshStandardMaterial({
          color,
          roughness: 0.35,
          metalness: 0.25,
          emissive: isSel ? 0x92400e : 0x000000,
          emissiveIntensity: isSel ? 0.6 : 0,
        });
        const tip = new THREE.Mesh(resNodeGeo, tipMat);
        tip.position.copy(pB);
        tip.userData.selection = {
          kind: 'residue',
          id: r.id,
          label: `${r.resName} ${r.resSeq} (${r.chain})`,
          detail: `Category: ${r.category} · Distance to pocket center: ${pB.distanceTo(pocketCenter).toFixed(2)} Å`,
          position: r.sideChainEnd,
        } satisfies Viewer3DSelection;
        rootGroup.add(tip);
        api.pickables.push(tip);
      }
    }

    // 4. Primary docked ligand (ball-and-stick or lines)
    if (layers.ligand) {
      addLigandGroup(rootGroup, pose, renderMode, api.pickables, false);
    }

    // 5. Optional comparison pose overlay (magenta translucent contrast)
    if (layers.comparePose && comparePose) {
      addLigandGroup(rootGroup, comparePose, renderMode, [], true);
    }

    // 6. Conserved pocket water molecules
    if (layers.waters) {
      const wGeo = new THREE.SphereGeometry(0.28, 16, 16);
      const wMat = new THREE.MeshStandardMaterial({
        color: 0xef4444,
        roughness: 0.22,
        metalness: 0.1,
        emissive: 0x7f1d1d,
        emissiveIntensity: 0.25,
      });
      for (const w of target.waters) {
        const mesh = new THREE.Mesh(wGeo, wMat);
        mesh.position.set(...w.position);
        mesh.userData.selection = {
          kind: 'water',
          id: w.id,
          label: `Water ${w.id}`,
          detail: w.conserved ? 'Conserved pocket water (candidate bridge/displacement)' : 'Solvent water molecule',
          position: w.position,
        } satisfies Viewer3DSelection;
        rootGroup.add(mesh);
        api.pickables.push(mesh);
      }
    }

    // 7. Pharmacophore spheres (wireframe + translucent core)
    if (layers.pharmacophore) {
      for (const pt of pocket.pharmacophores) {
        const col = PHARM_COLOR[pt.type] ?? 0x06b6d4;
        const r = pt.radius * 0.9 * siteScale;
        const sphGeo = new THREE.SphereGeometry(r, 16, 14);
        const wireMat = new THREE.MeshBasicMaterial({
          color: col,
          wireframe: true,
          transparent: true,
          opacity: 0.55,
        });
        const wire = new THREE.Mesh(sphGeo, wireMat);
        wire.position.set(...pt.position);
        rootGroup.add(wire);

        const coreGeo = new THREE.SphereGeometry(r * 0.94, 16, 14);
        const coreMat = new THREE.MeshStandardMaterial({
          color: col,
          transparent: true,
          opacity: pt.required ? 0.26 : 0.14,
          depthWrite: false,
          roughness: 0.3,
        });
        const core = new THREE.Mesh(coreGeo, coreMat);
        core.position.set(...pt.position);
        core.userData.selection = {
          kind: 'pharmacophore',
          id: pt.id,
          label: pt.label,
          detail: `${pt.required ? 'Required' : 'Optional'} pharmacophore feature · Ref ${pt.residueRef ?? 'pocket'}`,
          position: pt.position,
        } satisfies Viewer3DSelection;
        rootGroup.add(core);
        api.pickables.push(core);
      }
    }

    // 8. Non-covalent interaction dashed lines
    if (layers.interactions) {
      for (const int of pose.interactions) {
        const col = INT_COLOR[int.type] ?? 0x94a3b8;
        const pts = [new THREE.Vector3(...int.ligandPos), new THREE.Vector3(...int.residuePos)];
        const geo = new THREE.BufferGeometry().setFromPoints(pts);
        const mat = new THREE.LineDashedMaterial({
          color: col,
          dashSize: int.type === 'Steric Clash' ? 0.2 : 0.35,
          gapSize: 0.2,
          transparent: true,
          opacity: 0.95,
        });
        const line = new THREE.Line(geo, mat);
        line.computeLineDistances();
        rootGroup.add(line);
      }
    }

    // Fit camera gently near pocket center scaled by siteScale
    if (camera.position.distanceTo(pocketCenter) > 40) {
      camera.position.set(pocketCenter.x + 14.5, pocketCenter.y + 8.5, pocketCenter.z + 16);
    }
    controls.update();
    requestRender();
  }, [target, pocket, pose, comparePose, renderMode, layers, siteScale, theme, selectedResidueId]);

  const handleResetCamera = () => {
    const api = apiRef.current;
    if (!api) return;
    const c = new THREE.Vector3(...pocket.center);
    api.camera.position.set(c.x + 14.5, c.y + 8.5, c.z + 16.5);
    api.controls.target.copy(c);
    api.controls.update();
    api.requestRender();
  };

  const handleSnapshot = () => {
    const api = apiRef.current;
    if (!api) return;
    api.renderer.render(api.scene, api.camera);
    const dataUrl = api.renderer.domElement.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `helixforge_${target.pdbId}_${pose.candidateId}.png`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  if (webglError) {
    return (
      <div className={`flex flex-col items-center justify-center rounded border border-slate-300 bg-slate-900 text-slate-200 p-6 text-center ${heightClass}`}>
        <p className="text-sm font-semibold">3D Viewport Unavailable</p>
        <p className="text-xs text-slate-400 mt-1 max-w-sm">{webglError}</p>
      </div>
    );
  }

  return (
    <div className={`relative w-full overflow-hidden rounded border border-slate-300 ${theme === 'dark' ? 'bg-[#070a10]' : 'bg-[#f8fafc]'} ${heightClass}`}>
      <div ref={mountRef} className="w-full h-full cursor-grab active:cursor-grabbing" />

      {/* Minimal non-blurred HUD controls (avoid backdrop-filter over WebGL) */}
      <div className="absolute top-2.5 right-2.5 flex items-center gap-1.5 z-10">
        {showSnapshotButton && (
          <button
            type="button"
            onClick={handleSnapshot}
            title="Capture PNG snapshot"
            className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
              theme === 'dark'
                ? 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
                : 'bg-white/95 text-slate-700 border-slate-300 hover:bg-slate-100'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            PNG
          </button>
        )}
        <button
          type="button"
          onClick={handleResetCamera}
          title="Reset camera view"
          className={`inline-flex items-center gap-1 px-2 py-1 rounded text-[11px] font-medium border whitespace-nowrap shrink-0 cursor-pointer ${
            theme === 'dark'
              ? 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
              : 'bg-white/95 text-slate-700 border-slate-300 hover:bg-slate-100'
          }`}
        >
          <RotateCcw className="w-3.5 h-3.5" />
          Reset
        </button>
      </div>
    </div>
  );
}

function addLigandGroup(
  parent: THREE.Group,
  pose: DockingPose3D,
  renderMode: 'sticks' | 'lines',
  pickables: THREE.Object3D[],
  isCompareOverlay: boolean
) {
  const atomRadius = isCompareOverlay ? 0.23 : renderMode === 'sticks' ? 0.31 : 0.16;
  const bondRadius = isCompareOverlay ? 0.1 : renderMode === 'sticks' ? 0.145 : 0.06;
  const atomGeo = new THREE.SphereGeometry(atomRadius, 18, 16);

  for (const a of pose.atoms) {
    const color = isCompareOverlay ? 0xe879f9 : CPK_COLOR[a.element] ?? 0x38bdf8;
    const mat = new THREE.MeshStandardMaterial({
      color,
      roughness: 0.25,
      metalness: 0.18,
      transparent: isCompareOverlay,
      opacity: isCompareOverlay ? 0.72 : 1,
      emissive: isCompareOverlay ? 0x701a75 : a.element === 'N' || a.element === 'O' ? 0x0f172a : 0x000000,
      emissiveIntensity: isCompareOverlay ? 0.22 : 0.08,
    });
    const sphere = new THREE.Mesh(atomGeo, mat);
    sphere.position.set(...a.position);
    if (!isCompareOverlay) {
      sphere.userData.selection = {
        kind: 'atom',
        id: `lig-${a.id}`,
        label: `Ligand ${a.element}${a.id + 1}`,
        detail: `${a.aromatic ? 'Aromatic' : 'Aliphatic'} atom · Charge ${a.charge >= 0 ? '+' : ''}${a.charge} · (${a.position.map((v) => v.toFixed(1)).join(', ')}) Å`,
        position: a.position,
      } satisfies Viewer3DSelection;
      pickables.push(sphere);
    }
    parent.add(sphere);
  }

  for (const b of pose.bonds) {
    const a1 = pose.atoms[b.source];
    const a2 = pose.atoms[b.target];
    if (!a1 || !a2) continue;
    const p1 = new THREE.Vector3(...a1.position);
    const p2 = new THREE.Vector3(...a2.position);
    const mid = p1.clone().add(p2).multiplyScalar(0.5);

    if (renderMode === 'sticks' || isCompareOverlay) {
      const col1 = isCompareOverlay ? 0xd946ef : CPK_COLOR[a1.element] ?? 0x38bdf8;
      const col2 = isCompareOverlay ? 0xd946ef : CPK_COLOR[a2.element] ?? 0x38bdf8;
      parent.add(createCylinderBetween(p1, mid, bondRadius, col1, 0.28, 0.16, isCompareOverlay ? 0.72 : 1));
      parent.add(createCylinderBetween(mid, p2, bondRadius, col2, 0.28, 0.16, isCompareOverlay ? 0.72 : 1));
      if (b.order === 2 && !isCompareOverlay) {
        const perp = new THREE.Vector3(0, 1, 0).cross(p2.clone().sub(p1)).normalize().multiplyScalar(0.18);
        if (perp.lengthSq() < 0.001) perp.set(0.18, 0, 0);
        parent.add(createCylinderBetween(p1.clone().add(perp), p2.clone().add(perp), bondRadius * 0.6, col1, 0.28, 0.16, 0.9));
      }
    } else {
      const geo = new THREE.BufferGeometry().setFromPoints([p1, p2]);
      const line = new THREE.Line(
        geo,
        new THREE.LineBasicMaterial({ color: isCompareOverlay ? 0xe879f9 : 0x2dd4bf })
      );
      parent.add(line);
    }
  }
}

function createCylinderBetween(
  p1: THREE.Vector3,
  p2: THREE.Vector3,
  radius: number,
  color: number,
  roughness: number,
  metalness: number,
  opacity = 1
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(p2, p1);
  const len = Math.max(0.01, dir.length());
  const geo = new THREE.CylinderGeometry(radius, radius, len, 10, 1);
  const mat = new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    transparent: opacity < 1,
    opacity,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.copy(p1).add(p2).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return mesh;
}

function disposeGroup(group: THREE.Group): void {
  const disposedGeos = new Set<THREE.BufferGeometry>();
  const disposedMats = new Set<THREE.Material>();
  group.traverse((obj) => {
    const anyObj = obj as { geometry?: THREE.BufferGeometry; material?: THREE.Material | THREE.Material[] };
    if (anyObj.geometry && !disposedGeos.has(anyObj.geometry)) {
      disposedGeos.add(anyObj.geometry);
      anyObj.geometry.dispose();
    }
    if (anyObj.material) {
      const arr = Array.isArray(anyObj.material) ? anyObj.material : [anyObj.material];
      for (const m of arr) {
        if (!disposedMats.has(m)) {
          disposedMats.add(m);
          m.dispose();
        }
      }
    }
  });
  group.clear();
}
