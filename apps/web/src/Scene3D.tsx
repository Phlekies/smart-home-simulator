import { useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Edges, Grid, Html, Line, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { CoverageLayer } from './editor/coverage';
import {
  COVERAGE_COLORS_3D,
  coverageClassColor3D,
  coveragePlaneTransform,
  deviceSummary3D,
  directionalConeParams,
  linkColor3D,
  linkWallIntersections3D,
  material3DPalette,
  sceneBounds3D,
} from './editor/scene3dGeometry';
import type { DirectionalConeParams, SceneBounds3D } from './editor/scene3dGeometry';
import type { Device, Material, Point, Project, Wall } from './generated/project';
import type { LinkResult, SimulationResult } from './generated/simulation-result';
import './scene3d.css';

export type Scene3DPin = {
  id: string;
  rank: number;
  label: string;
  position: Point;
  worstMarginDb: number | null;
  coverageClass?: string | null;
};

export type Scene3DProps = {
  project: Project;
  selected: string;
  onSelect: (id: string) => void;
  selectedWallId: string | null;
  onSelectWall: (id: string) => void;
  result?: SimulationResult | null;
  coverageLayer?: CoverageLayer | null;
  highlightedLinkId?: string | null;
  placementPins?: Scene3DPin[];
  hoveredPinId?: string | null;
  onSelectPin?: (id: string) => void;
};

type CameraPreset = 'isometric' | 'top';

type CameraGoal = {
  position: THREE.Vector3;
  target: THREE.Vector3;
};

function presetGoal(preset: CameraPreset, bounds: SceneBounds3D): CameraGoal {
  const [cx, , cz] = bounds.center;
  const span = bounds.span;
  if (preset === 'top') {
    return {
      position: new THREE.Vector3(cx, Math.max(span * 1.28, bounds.maxZ + 12), cz + 0.02),
      target: new THREE.Vector3(cx, 0, cz),
    };
  }
  return {
    position: new THREE.Vector3(
      cx + span * 0.86,
      Math.max(span * 0.74, bounds.maxZ + 10),
      cz + span * 0.92,
    ),
    target: new THREE.Vector3(cx, Math.min(bounds.maxZ * 0.35, 1.4), cz),
  };
}

function CameraRig({
  bounds,
  buildingKey,
  preset,
  presetTrigger,
}: {
  bounds: SceneBounds3D;
  buildingKey: string;
  preset: CameraPreset;
  presetTrigger: number;
}) {
  const { camera } = useThree();
  const controlsRef = useRef<OrbitControlsImpl | null>(null);
  const goalRef = useRef<CameraGoal | null>(null);
  const boundsRef = useRef(bounds);
  boundsRef.current = bounds;
  const lastBuildingKeyRef = useRef<string | null>(null);

  useEffect(() => {
    const goal = presetGoal(preset, boundsRef.current);
    if (lastBuildingKeyRef.current !== buildingKey) {
      lastBuildingKeyRef.current = buildingKey;
      camera.position.copy(goal.position);
      camera.lookAt(goal.target);
      if (controlsRef.current) {
        controlsRef.current.target.copy(goal.target);
        controlsRef.current.update();
      }
      goalRef.current = null;
      return;
    }
    goalRef.current = goal;
  }, [preset, presetTrigger, buildingKey, camera]);

  useFrame((_, delta) => {
    const goal = goalRef.current;
    const controls = controlsRef.current;
    if (!goal || !controls) return;

    const alpha = 1 - Math.exp(-Math.min(delta, 0.1) * 7.5);
    camera.position.lerp(goal.position, alpha);
    controls.target.lerp(goal.target, alpha);
    controls.update();

    if (
      camera.position.distanceToSquared(goal.position) < 0.01 &&
      controls.target.distanceToSquared(goal.target) < 0.01
    ) {
      camera.position.copy(goal.position);
      controls.target.copy(goal.target);
      controls.update();
      goalRef.current = null;
    }
  });

  return (
    <OrbitControls
      ref={controlsRef}
      makeDefault
      enableDamping
      dampingFactor={0.08}
      minDistance={2.5}
      maxDistance={Math.max(bounds.span * 4, 140)}
      maxPolarAngle={Math.PI / 2.03}
      onStart={() => {
        goalRef.current = null;
      }}
    />
  );
}

function ArchitecturalWall({
  wall,
  material,
  selected,
  onSelectWall,
}: {
  wall: Wall;
  material: Material | undefined;
  selected: boolean;
  onSelectWall: (id: string) => void;
}) {
  const dx = wall.end.x - wall.start.x;
  const dy = wall.end.y - wall.start.y;
  const length = Math.hypot(dx, dy);
  if (length < 1e-6) return null;

  const angle = -Math.atan2(dy, dx);
  const cx = (wall.start.x + wall.end.x) / 2;
  const cy = wall.start.z + wall.height_m / 2;
  const cz = (wall.start.y + wall.end.y) / 2;
  const thickness = Math.max(0.04, wall.thickness_m);
  const palette = material3DPalette(material);

  const isOpenDoor = wall.door === 'open';
  const isUnknownDoor = wall.door === 'unknown';

  const bodyColor = selected
    ? '#f59e0b'
    : isOpenDoor
      ? '#38bdf8'
      : isUnknownDoor
        ? '#a78bfa'
        : palette.color;
  const bodyOpacity = isOpenDoor
    ? 0.12
    : isUnknownDoor
      ? 0.54
      : selected
        ? Math.max(palette.opacity, 0.88)
        : palette.opacity;
  const isTransparent = bodyOpacity < 0.99;

  const capColor = selected
    ? '#fde68a'
    : isUnknownDoor
      ? '#ddd6fe'
      : '#dce6e2';

  const edgeColor = selected
    ? '#fde68a'
    : isOpenDoor
      ? '#22d3ee'
      : isUnknownDoor
        ? '#c4b5fd'
        : palette.opacity < 0.5
          ? '#bae6fd'
          : '#33484a';

  return (
    <group position={[cx, cy, cz]} rotation-y={angle}>
      <mesh
        onClick={event => {
          event.stopPropagation();
          onSelectWall(wall.id);
        }}
      >
        <boxGeometry args={[length, wall.height_m, thickness]} />
        <meshStandardMaterial
          color={bodyColor}
          roughness={isOpenDoor ? 0.15 : isUnknownDoor ? 0.52 : palette.roughness}
          metalness={isOpenDoor || isUnknownDoor ? 0.08 : palette.metalness}
          transparent={isTransparent}
          opacity={bodyOpacity}
          depthWrite={!isOpenDoor && bodyOpacity > 0.6}
          emissive={selected ? '#d97706' : isUnknownDoor ? '#4c1d95' : '#000000'}
          emissiveIntensity={selected ? 0.25 : isUnknownDoor ? 0.18 : 0}
        />
        {(selected || isOpenDoor || isUnknownDoor || palette.opacity < 0.5) && (
          <Edges threshold={15} color={edgeColor} />
        )}
      </mesh>
      {!isOpenDoor && (
        <mesh position={[0, wall.height_m / 2 + 0.018, 0]}>
          <boxGeometry args={[length + 0.01, 0.036, thickness + 0.014]} />
          <meshStandardMaterial
            color={capColor}
            roughness={0.55}
            metalness={0.12}
            transparent={bodyOpacity < 0.5}
            opacity={bodyOpacity < 0.5 ? 0.55 : 0.94}
          />
        </mesh>
      )}
    </group>
  );
}

function CoveragePlane3D({
  layer,
  opacity,
}: {
  layer: CoverageLayer;
  opacity: number;
}) {
  const [texture, setTexture] = useState<THREE.Texture | null>(null);
  const transform = useMemo(() => coveragePlaneTransform(layer.result), [layer.result]);
  const [repeatX, repeatY] = transform.repeat;
  const [offsetX, offsetY] = transform.offset;

  useEffect(() => {
    let cancelled = false;
    let activeTexture: THREE.Texture | null = null;
    const image = new Image();

    image.onload = () => {
      if (cancelled) return;
      const next = new THREE.Texture(image);
      next.colorSpace = THREE.SRGBColorSpace;
      next.magFilter = THREE.NearestFilter;
      next.minFilter = THREE.LinearFilter;
      next.generateMipmaps = false;
      next.wrapS = THREE.ClampToEdgeWrapping;
      next.wrapT = THREE.ClampToEdgeWrapping;
      next.repeat.set(repeatX, repeatY);
      next.offset.set(offsetX, offsetY);
      next.needsUpdate = true;
      activeTexture = next;
      setTexture(next);
    };

    image.onerror = () => {
      if (!cancelled) setTexture(null);
    };

    image.src = layer.imageUrl;

    return () => {
      cancelled = true;
      if (activeTexture) {
        activeTexture.dispose();
        activeTexture = null;
      }
      setTexture(null);
    };
  }, [layer.imageUrl, repeatX, repeatY, offsetX, offsetY]);

  const borderPoints = useMemo<[number, number, number][]>(() => {
    const hw = transform.width / 2;
    const hd = transform.depth / 2;
    return [
      [-hw, 0.008, -hd],
      [hw, 0.008, -hd],
      [hw, 0.008, hd],
      [-hw, 0.008, hd],
      [-hw, 0.008, -hd],
    ];
  }, [transform.width, transform.depth]);

  if (!texture || opacity <= 0.001) return null;

  return (
    <group position={transform.position}>
      <mesh rotation-x={-Math.PI / 2} renderOrder={2}>
        <planeGeometry args={[transform.width, transform.depth]} />
        <meshBasicMaterial
          map={texture}
          transparent
          opacity={opacity}
          side={THREE.DoubleSide}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <Line
        points={borderPoints}
        color="#38bdf8"
        lineWidth={1.2}
        transparent
        opacity={Math.min(0.75, opacity + 0.15)}
      />
    </group>
  );
}

function DirectionalLobe3D({
  position,
  cone,
}: {
  position: [number, number, number];
  cone: DirectionalConeParams;
}) {
  const axisPoints = useMemo<[number, number, number][]>(
    () => [
      [0, 0, 0],
      [cone.coneHeight * 1.06, 0, 0],
    ],
    [cone.coneHeight],
  );

  return (
    <group position={position} rotation={[0, cone.yawRad, 0]}>
      <mesh position={[cone.coneHeight / 2, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
        <coneGeometry args={[cone.coneRadius, cone.coneHeight, 32, 1, true]} />
        <meshStandardMaterial
          color="#38bdf8"
          emissive="#0284c7"
          emissiveIntensity={0.45}
          transparent
          opacity={0.22}
          side={THREE.DoubleSide}
          depthWrite={false}
          roughness={0.35}
        />
      </mesh>
      <mesh position={[cone.coneHeight, 0, 0]} rotation={[0, Math.PI / 2, 0]}>
        <torusGeometry args={[cone.coneRadius, 0.028, 12, 48]} />
        <meshBasicMaterial color="#7dd3fc" transparent opacity={0.62} />
      </mesh>
      <Line points={axisPoints} color="#bae6fd" lineWidth={1.5} transparent opacity={0.85} />
    </group>
  );
}

function DeviceNode3D({
  device,
  project,
  result,
  selected,
  showLabel,
  onSelect,
}: {
  device: Device;
  project: Project;
  result?: SimulationResult | null;
  selected: boolean;
  showLabel: boolean;
  onSelect: (id: string) => void;
}) {
  const isNetworkHub =
    device.role === 'access-point' ||
    device.role === 'controller' ||
    device.role === 'router' ||
    device.role === 'bridge';
  const isPrimaryHub = device.role === 'access-point' || device.role === 'controller';
  const summary = useMemo(
    () => deviceSummary3D(device, project, result),
    [device, project, result],
  );
  const firstDirectional = useMemo(
    () =>
      device.radios
        .map(radio => directionalConeParams(radio))
        .find((cone): cone is DirectionalConeParams => cone !== null) ?? null,
    [device.radios],
  );
  const directionalCones = useMemo(
    () =>
      selected
        ? device.radios
            .map(radio => directionalConeParams(radio))
            .filter((cone): cone is DirectionalConeParams => cone !== null)
        : [],
    [device.radios, selected],
  );

  const pos: [number, number, number] = [device.position.x, device.position.z, device.position.y];
  const accentColor = isPrimaryHub
    ? '#f59e0b'
    : isNetworkHub
      ? '#38bdf8'
      : summary.coverageClass
        ? summary.color
        : '#34d399';
  const marginLabel =
    summary.limitingMarginDb !== null
      ? `${summary.limitingMarginDb >= 0 ? '+' : ''}${summary.limitingMarginDb.toFixed(1)} dB`
      : isPrimaryHub
        ? 'AP'
        : null;

  const dropPoints = useMemo<[number, number, number][]>(
    () => [
      [0, 0, 0],
      [0, -device.position.z, 0],
    ],
    [device.position.z],
  );

  return (
    <>
      <group position={pos}>
        {isNetworkHub ? (
          <group
            onClick={event => {
              event.stopPropagation();
              onSelect(device.id);
            }}
          >
            {/* Router / AP chassis */}
            <mesh position={[0, -0.06, 0]}>
              <cylinderGeometry args={[0.42, 0.48, 0.16, 24]} />
              <meshStandardMaterial
                color={selected ? '#fef3c7' : '#26353a'}
                roughness={0.35}
                metalness={0.55}
              />
            </mesh>
            {/* Glowing LED status collar */}
            <mesh position={[0, 0.03, 0]} rotation={[Math.PI / 2, 0, 0]}>
              <torusGeometry args={[0.36, 0.045, 12, 32]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={selected ? 1.3 : 0.8}
                roughness={0.25}
              />
            </mesh>
            {/* Dual stylized antennas */}
            {[-0.22, 0.22].map((offset, idx) => (
              <group key={idx} position={[offset, 0.28, 0]}>
                <mesh>
                  <cylinderGeometry args={[0.032, 0.045, 0.56, 12]} />
                  <meshStandardMaterial color="#cbd5e1" roughness={0.35} metalness={0.65} />
                </mesh>
                <mesh position={[0, 0.3, 0]}>
                  <sphereGeometry args={[0.055, 14, 14]} />
                  <meshStandardMaterial
                    color={accentColor}
                    emissive={accentColor}
                    emissiveIntensity={1.1}
                  />
                </mesh>
              </group>
            ))}
          </group>
        ) : firstDirectional ? (
          <group
            rotation={[0, firstDirectional.yawRad, 0]}
            onClick={event => {
              event.stopPropagation();
              onSelect(device.id);
            }}
          >
            {/* Directional camera / directional endpoint body */}
            <mesh>
              <boxGeometry args={[0.42, 0.24, 0.26]} />
              <meshStandardMaterial
                color={selected ? '#ffffff' : '#2b3d42'}
                roughness={0.35}
                metalness={0.45}
              />
            </mesh>
            {/* Forward lens barrel */}
            <mesh position={[0.26, 0, 0]} rotation={[0, 0, Math.PI / 2]}>
              <cylinderGeometry args={[0.095, 0.12, 0.16, 18]} />
              <meshStandardMaterial
                color={accentColor}
                emissive={accentColor}
                emissiveIntensity={selected ? 1.1 : 0.55}
                roughness={0.2}
                metalness={0.35}
              />
            </mesh>
          </group>
        ) : (
          <group
            onClick={event => {
              event.stopPropagation();
              onSelect(device.id);
            }}
          >
            {/* Sensor housing */}
            <mesh>
              <dodecahedronGeometry args={[0.28, 1]} />
              <meshStandardMaterial
                color={selected ? '#ffffff' : accentColor}
                emissive={accentColor}
                emissiveIntensity={selected ? 0.85 : 0.35}
                roughness={0.3}
                metalness={0.2}
              />
            </mesh>
            {/* Base pedestal collar */}
            <mesh position={[0, -0.2, 0]}>
              <cylinderGeometry args={[0.22, 0.26, 0.1, 18]} />
              <meshStandardMaterial color="#1e2d31" roughness={0.5} metalness={0.45} />
            </mesh>
          </group>
        )}

        {/* Selection halo & vertical projection drop-line */}
        {selected && (
          <>
            <mesh position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[0.58, 0.76, 36]} />
              <meshBasicMaterial
                color="#fbbf24"
                transparent
                opacity={0.85}
                side={THREE.DoubleSide}
                depthWrite={false}
              />
            </mesh>
            {device.position.z > 0.05 && (
              <>
                <Line
                  points={dropPoints}
                  color="#fbbf24"
                  lineWidth={1.2}
                  transparent
                  opacity={0.55}
                />
                <mesh position={[0, -device.position.z + 0.015, 0]} rotation={[-Math.PI / 2, 0, 0]}>
                  <ringGeometry args={[0.14, 0.24, 24]} />
                  <meshBasicMaterial
                    color="#fbbf24"
                    transparent
                    opacity={0.65}
                    side={THREE.DoubleSide}
                    depthWrite={false}
                  />
                </mesh>
              </>
            )}
          </>
        )}

        {/* Floating HTML badge */}
        {showLabel && (
          <Html
            position={[0, isNetworkHub ? 0.88 : 0.62, 0]}
            center
            zIndexRange={[1, 20]}
            style={{ pointerEvents: 'auto' }}
          >
            <button
              type="button"
              className={`scene3d-label ${selected ? 'is-selected' : ''}`}
              onClick={event => {
                event.stopPropagation();
                onSelect(device.id);
              }}
            >
              <span className="scene3d-label-dot" style={{ backgroundColor: accentColor }} />
              <span>{device.name}</span>
              {marginLabel && <span className="scene3d-label-margin">· {marginLabel}</span>}
            </button>
          </Html>
        )}
      </group>

      {directionalCones.map((cone, index) => (
        <DirectionalLobe3D key={`${device.id}-cone-${index}`} position={pos} cone={cone} />
      ))}
    </>
  );
}

function LinkRay3D({
  source,
  target,
  walls,
  linkResult,
  isHighlighted,
  isDimmed,
}: {
  source: Point;
  target: Point;
  walls: Wall[];
  linkResult?: LinkResult;
  isHighlighted: boolean;
  isDimmed: boolean;
}) {
  const color = linkColor3D(linkResult);
  const points = useMemo<[number, number, number][]>(
    () => [
      [source.x, source.z, source.y],
      [target.x, target.z, target.y],
    ],
    [source.x, source.y, source.z, target.x, target.y, target.z],
  );
  const intersections = useMemo(
    () => linkWallIntersections3D(source, target, walls),
    [source, target, walls],
  );
  const markerColor = color === COVERAGE_COLORS_3D.insufficient ? '#f87171' : '#fbbf24';

  return (
    <group>
      <Line
        points={points}
        color={color}
        lineWidth={isHighlighted ? 3.2 : 1.7}
        transparent
        opacity={isDimmed ? 0.24 : isHighlighted ? 0.98 : 0.72}
      />
      {intersections.map((hit, idx) => (
        <group key={`${hit.wallId}-${idx}`} position={[hit.x, hit.z, hit.y]}>
          <mesh>
            <sphereGeometry args={[isHighlighted ? 0.14 : 0.1, 14, 14]} />
            <meshStandardMaterial
              color={markerColor}
              emissive={markerColor}
              emissiveIntensity={isHighlighted ? 1.4 : 0.95}
              roughness={0.2}
            />
          </mesh>
          <mesh>
            <sphereGeometry args={[isHighlighted ? 0.26 : 0.18, 14, 14]} />
            <meshBasicMaterial
              color={markerColor}
              transparent
              opacity={isDimmed ? 0.12 : isHighlighted ? 0.34 : 0.22}
              depthWrite={false}
            />
          </mesh>
        </group>
      ))}
    </group>
  );
}

function PlacementPin3D({
  pin,
  hovered,
  onSelectPin,
}: {
  pin: Scene3DPin;
  hovered: boolean;
  onSelectPin?: (id: string) => void;
}) {
  const color = pin.coverageClass ? coverageClassColor3D(pin.coverageClass) : '#38bdf8';
  const pinY = Math.max(0.5, pin.position.z);
  const stemPoints = useMemo<[number, number, number][]>(
    () => [
      [0, -pinY, 0],
      [0, 0, 0],
    ],
    [pinY],
  );

  return (
    <group position={[pin.position.x, pinY, pin.position.y]}>
      <Line points={stemPoints} color={color} lineWidth={hovered ? 2.6 : 1.6} transparent opacity={0.85} />
      <mesh
        position={[0, -pinY + 0.02, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <ringGeometry args={[0.18, 0.32, 24]} />
        <meshBasicMaterial color={color} transparent opacity={hovered ? 0.9 : 0.55} side={THREE.DoubleSide} />
      </mesh>
      <mesh
        onClick={event => {
          event.stopPropagation();
          onSelectPin?.(pin.id);
        }}
      >
        <octahedronGeometry args={[hovered ? 0.34 : 0.26, 0]} />
        <meshStandardMaterial
          color={color}
          emissive={color}
          emissiveIntensity={hovered ? 1.2 : 0.65}
          roughness={0.25}
          metalness={0.25}
        />
      </mesh>
      <Html position={[0, 0.55, 0]} center zIndexRange={[2, 22]} style={{ pointerEvents: 'auto' }}>
        <button
          type="button"
          className={`scene3d-pin-badge ${hovered ? 'is-hovered' : ''}`}
          style={{ borderColor: color }}
          title={pin.label}
          onClick={event => {
            event.stopPropagation();
            onSelectPin?.(pin.id);
          }}
        >
          <span>#{pin.rank}</span>
          {pin.worstMarginDb !== null && (
            <span className="scene3d-pin-margin">
              {pin.worstMarginDb >= 0 ? '+' : ''}
              {pin.worstMarginDb.toFixed(1)} dB
            </span>
          )}
        </button>
      </Html>
    </group>
  );
}

export default function Scene3D({
  project,
  selected,
  onSelect,
  selectedWallId,
  onSelectWall,
  result,
  coverageLayer,
  highlightedLinkId,
  placementPins,
  hoveredPinId,
  onSelectPin,
}: Scene3DProps) {
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [presetTrigger, setPresetTrigger] = useState(0);
  const [showLabels, setShowLabels] = useState(true);
  const [showLinks, setShowLinks] = useState(true);
  const [showCoverage, setShowCoverage] = useState(true);
  const [coverageOpacity, setCoverageOpacity] = useState(0.75);

  const bounds = useMemo(() => sceneBounds3D(project), [project]);
  const materialsById = useMemo(
    () => new Map(project.building.materials.map(material => [material.id, material])),
    [project.building.materials],
  );
  const devicesById = useMemo(
    () => new Map(project.devices.map(device => [device.id, device])),
    [project.devices],
  );
  const linkResultsById = useMemo(
    () => new Map((result?.links ?? []).map(link => [link.id, link])),
    [result],
  );

  const floorOutline = useMemo<[number, number, number][]>(() => {
    const w = project.building.width_m;
    const d = project.building.depth_m;
    return [
      [0, 0.005, 0],
      [w, 0.005, 0],
      [w, 0.005, d],
      [0, 0.005, d],
      [0, 0.005, 0],
    ];
  }, [project.building.width_m, project.building.depth_m]);

  const [cx, , cz] = bounds.center;
  const span = bounds.span;

  function triggerPreset(next: CameraPreset) {
    setCameraPreset(next);
    setPresetTrigger(count => count + 1);
  }

  return (
    <div className="scene3d-root">
      <div className="scene3d-hud" role="toolbar" aria-label="Controles de la vista 3D">
        <div className="scene3d-hud-group">
          <button
            type="button"
            className="scene3d-hud-btn"
            aria-pressed={cameraPreset === 'isometric'}
            onClick={() => triggerPreset('isometric')}
          >
            Vista isométrica
          </button>
          <button
            type="button"
            className="scene3d-hud-btn"
            aria-pressed={cameraPreset === 'top'}
            onClick={() => triggerPreset('top')}
          >
            Vista cenital
          </button>
        </div>

        <div className="scene3d-hud-group">
          <button
            type="button"
            className="scene3d-hud-btn"
            aria-pressed={showLabels}
            onClick={() => setShowLabels(prev => !prev)}
          >
            Etiquetas
          </button>
          <button
            type="button"
            className="scene3d-hud-btn"
            aria-pressed={showLinks}
            onClick={() => setShowLinks(prev => !prev)}
          >
            Enlaces
          </button>

          {coverageLayer && (
            <>
              <span className="scene3d-hud-divider" aria-hidden="true" />
              <button
                type="button"
                className="scene3d-hud-btn"
                aria-pressed={showCoverage}
                onClick={() => setShowCoverage(prev => !prev)}
              >
                Mapa 3D
              </button>
              {showCoverage && (
                <label className="scene3d-opacity-control">
                  <span className="sr-only">Opacidad del mapa 3D</span>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={Math.round(coverageOpacity * 100)}
                    onChange={event => setCoverageOpacity(Number(event.target.value) / 100)}
                  />
                  <span className="scene3d-opacity-value">{Math.round(coverageOpacity * 100)} %</span>
                  <span className="scene3d-height-pill">
                    z = {coverageLayer.result.parameters.grid.height_m} m
                  </span>
                </label>
              )}
            </>
          )}
        </div>
      </div>

      {showLinks && project.links.length > 0 && (
        <div className="scene3d-legend" aria-hidden="true">
          <span className="scene3d-legend-item">
            <span className="scene3d-legend-dot" style={{ backgroundColor: COVERAGE_COLORS_3D.favourable }} />
            Favorable
          </span>
          <span className="scene3d-legend-item">
            <span className="scene3d-legend-dot" style={{ backgroundColor: COVERAGE_COLORS_3D.marginal }} />
            Marginal
          </span>
          <span className="scene3d-legend-item">
            <span className="scene3d-legend-dot" style={{ backgroundColor: COVERAGE_COLORS_3D.insufficient }} />
            Insuficiente
          </span>
          <span className="scene3d-legend-item">
            <span className="scene3d-legend-dot" style={{ backgroundColor: '#fbbf24', boxShadow: '0 0 6px #fbbf24' }} />
            Cruce de pared
          </span>
        </div>
      )}

      <div className="scene3d-canvas-wrap">
        <Canvas
          camera={{ position: [cx + span * 0.86, Math.max(span * 0.74, bounds.maxZ + 10), cz + span * 0.92], fov: 42, near: 0.1, far: 1000 }}
          dpr={[1, 1.75]}
          gl={{ antialias: true, alpha: true }}
        >
          <ambientLight intensity={0.62} />
          <hemisphereLight args={['#d1fae5', '#132024', 0.85]} />
          <directionalLight
            position={[cx + span * 0.65, Math.max(span * 0.9, 18), cz + span * 0.45]}
            intensity={1.35}
            color="#fff8ed"
          />
          <directionalLight
            position={[cx - span * 0.7, Math.max(span * 0.5, 10), cz - span * 0.6]}
            intensity={0.45}
            color="#7dd3fc"
          />

          <CameraRig
            bounds={bounds}
            buildingKey={`${project.building.width_m}x${project.building.depth_m}`}
            preset={cameraPreset}
            presetTrigger={presetTrigger}
          />

          {/* Architectural base slab & metric grid */}
          <mesh
            rotation-x={-Math.PI / 2}
            position={[project.building.width_m / 2, -0.025, project.building.depth_m / 2]}
          >
            <planeGeometry args={[project.building.width_m, project.building.depth_m]} />
            <meshStandardMaterial color="#132326" roughness={0.92} metalness={0.08} />
          </mesh>
          <Line points={floorOutline} color="#2f5256" lineWidth={1.2} transparent opacity={0.75} />

          <Grid
            position={[cx, -0.01, cz]}
            args={[Math.max(span * 2, 40), Math.max(span * 2, 40)]}
            cellSize={1}
            cellThickness={0.55}
            cellColor="#213a3d"
            sectionSize={5}
            sectionThickness={1.05}
            sectionColor="#356062"
            fadeDistance={Math.max(span * 2.4, 70)}
            fadeStrength={1.35}
            infiniteGrid
          />

          {/* Floating 3D coverage slice at true elevation */}
          {coverageLayer && showCoverage && (
            <CoveragePlane3D layer={coverageLayer} opacity={coverageOpacity} />
          )}

          {/* Material-aware architectural walls */}
          {project.building.walls.map(wall => (
            <ArchitecturalWall
              key={wall.id}
              wall={wall}
              material={materialsById.get(wall.material_id)}
              selected={selectedWallId === wall.id}
              onSelectWall={onSelectWall}
            />
          ))}

          {/* 3D Link rays and wall crossing markers */}
          {showLinks &&
            project.links.map(link => {
              const source = devicesById.get(link.source_device_id);
              const target = devicesById.get(link.target_device_id);
              if (!source || !target) return null;
              const isHighlighted =
                highlightedLinkId === link.id ||
                selected === link.source_device_id ||
                selected === link.target_device_id;
              const isDimmed = Boolean(highlightedLinkId && highlightedLinkId !== link.id);
              return (
                <LinkRay3D
                  key={link.id}
                  source={source.position}
                  target={target.position}
                  walls={project.building.walls}
                  linkResult={linkResultsById.get(link.id)}
                  isHighlighted={isHighlighted}
                  isDimmed={isDimmed}
                />
              );
            })}

          {/* Differentiated devices & floating labels */}
          {project.devices.map(device => (
            <DeviceNode3D
              key={device.id}
              device={device}
              project={project}
              result={result}
              selected={selected === device.id}
              showLabel={showLabels}
              onSelect={onSelect}
            />
          ))}

          {/* 3D AP placement candidate pins */}
          {placementPins?.map(pin => (
            <PlacementPin3D
              key={pin.id}
              pin={pin}
              hovered={hoveredPinId === pin.id}
              onSelectPin={onSelectPin}
            />
          ))}
        </Canvas>
      </div>
    </div>
  );
}
