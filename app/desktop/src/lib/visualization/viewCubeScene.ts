import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  Color,
  CylinderGeometry,
  DirectionalLight,
  EdgesGeometry,
  FrontSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshLambertMaterial,
  NoToneMapping,
  OrthographicCamera,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  Scene,
  SphereGeometry,
  Sprite,
  SpriteMaterial,
  SRGBColorSpace,
  Vector2,
  Vector3,
  Vector4,
  type WebGLRenderer,
} from "three";
import {
  BOARD_AXES,
  TRIAD_ORIGIN,
  VIEW_CORNERS,
  VIEW_FACES,
  cameraBasis,
  type AxisCamera,
  type OrthoView,
  type ViewMode,
} from "./viewCube";

export type ViewCubeTheme = "dark" | "light";

export type ViewCubeHit =
  | { kind: "face"; id: OrthoView; label: string }
  | { kind: "corner"; id: string; label: string; direction: [number, number, number] };

export interface ViewCubeAppearance {
  theme: ViewCubeTheme;
  activeFace: OrthoView | null;
  hoveredFace: OrthoView | null;
  hoveredCorner: string | null;
  focusedFace: OrthoView | null;
}

export interface ViewCubeViewportRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ViewCubeFaceInspection {
  id: OrthoView;
  label: string;
  dot: number;
  visible: boolean;
  hasLabel: boolean;
  ndcCenter: [number, number, number];
}

export interface ViewCubeAxisInspection {
  name: "X" | "Y" | "Z";
  originWorld: [number, number, number];
  tipWorld: [number, number, number];
  labelWorld: [number, number, number];
  originNdc: [number, number, number];
  tipNdc: [number, number, number];
  labelNdc: [number, number, number];
  screenDir: [number, number, number];
  shaftVisible: boolean;
  labelVisible: boolean;
}

export interface ViewCubeInspectionState {
  cameraBackward: [number, number, number];
  triadCornerVertex: [number, number, number];
  triadOriginWorld: [number, number, number];
  triadOriginNdc: [number, number, number];
  faces: ViewCubeFaceInspection[];
  axes: ViewCubeAxisInspection[];
}

export const VIEW_CUBE_ORTHO_HALF = 2.52;
export const VIEW_CUBE_BLEED_PX = 7;

const CAMERA_DIST = 10;
const TRIAD_OFFSET = 0.035;
const AXIS_RADIUS = 0.044;
const AXIS_LENGTH = 2.32;
const AXIS_LABEL_DIST = 2.66;
const CORNER_PICK_RADIUS = 0.32;

const TRIAD_ORIGIN_VEC = new Vector3(
  TRIAD_ORIGIN[0] * (1 + TRIAD_OFFSET),
  TRIAD_ORIGIN[1] * (1 + TRIAD_OFFSET),
  TRIAD_ORIGIN[2] * (1 + TRIAD_OFFSET),
);

interface ThemePalette {
  faceBg: string;
  faceHoverBg: string;
  faceActiveBg: string;
  faceBorder: string;
  faceAccentBorder: string;
  faceText: string;
  faceActiveText: string;
  focusHalo: string;
  focusStroke: string;
  edgeColor: number;
  cornerColor: number;
  cornerHoverColor: number;
  originColor: number;
  axisHalo: string;
}

const PALETTES: Record<ViewCubeTheme, ThemePalette> = {
  dark: {
    faceBg: "#1e293b",
    faceHoverBg: "#334155",
    faceActiveBg: "#134e3f",
    faceBorder: "#475569",
    faceAccentBorder: "#34d399",
    faceText: "#e2e8f0",
    faceActiveText: "#6ee7b7",
    focusHalo: "#020617",
    focusStroke: "#34d399",
    edgeColor: 0x64748b,
    cornerColor: 0x64748b,
    cornerHoverColor: 0x34d399,
    originColor: 0x94a3b8,
    axisHalo: "#0f172a",
  },
  light: {
    faceBg: "#f8fafc",
    faceHoverBg: "#e2e8f0",
    faceActiveBg: "#d1fae5",
    faceBorder: "#94a3b8",
    faceAccentBorder: "#047857",
    faceText: "#0f172a",
    faceActiveText: "#047857",
    focusHalo: "#ffffff",
    focusStroke: "#059669",
    edgeColor: 0x94a3b8,
    cornerColor: 0x64748b,
    cornerHoverColor: 0x047857,
    originColor: 0x475569,
    axisHalo: "#f8fafc",
  },
};

function createCanvas2D(size: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  return { canvas, ctx };
}

function drawFaceCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  label: string,
  palette: ThemePalette,
  active: boolean,
  hovered: boolean,
  focused: boolean,
): void {
  const bg = active ? palette.faceActiveBg : hovered ? palette.faceHoverBg : palette.faceBg;
  const border = active || hovered ? palette.faceAccentBorder : palette.faceBorder;
  const text = active ? palette.faceActiveText : palette.faceText;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  const borderW = active || hovered ? 12 : 8;
  ctx.strokeStyle = border;
  ctx.lineWidth = borderW;
  ctx.strokeRect(borderW / 2, borderW / 2, size - borderW, size - borderW);

  if (focused) {
    const haloW = 22;
    ctx.strokeStyle = palette.focusHalo;
    ctx.lineWidth = haloW;
    ctx.strokeRect(haloW / 2, haloW / 2, size - haloW, size - haloW);

    const ringW = 12;
    ctx.strokeStyle = palette.focusStroke;
    ctx.lineWidth = ringW;
    ctx.strokeRect(haloW / 2, haloW / 2, size - haloW, size - haloW);
  }

  ctx.fillStyle = text;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let fontSize = 62;
  const fontFamily = '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
  ctx.font = `700 ${fontSize}px ${fontFamily}`;
  const measured = ctx.measureText(label).width;
  if (measured > size * 0.78) {
    fontSize = Math.floor(fontSize * ((size * 0.78) / measured));
    ctx.font = `700 ${fontSize}px ${fontFamily}`;
  }
  ctx.fillText(label, size / 2, size / 2 + 2);
}

function drawAxisLabelCanvas(
  ctx: CanvasRenderingContext2D,
  size: number,
  letter: string,
  color: string,
  halo: string,
): void {
  ctx.clearRect(0, 0, size, size);
  ctx.font = '800 84px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = 18;
  ctx.strokeStyle = halo;
  ctx.strokeText(letter, size / 2, size / 2 + 2);
  ctx.fillStyle = color;
  ctx.fillText(letter, size / 2, size / 2 + 2);
}

interface FaceEntry {
  id: OrthoView;
  label: string;
  shortLabel: string;
  normal: Vector3;
  mesh: Mesh<PlaneGeometry, MeshLambertMaterial>;
  canvas: HTMLCanvasElement | null;
  ctx: CanvasRenderingContext2D | null;
  texture: CanvasTexture | null;
  stateKey: string;
}

interface CornerEntry {
  id: string;
  label: string;
  vertex: Vector3;
  direction: [number, number, number];
  dotMesh: Mesh<BoxGeometry, MeshBasicMaterial>;
  pickMesh: Mesh<SphereGeometry, MeshBasicMaterial>;
}

interface AxisEntry {
  name: "X" | "Y" | "Z";
  direction: Vector3;
  darkColor: string;
  lightColor: string;
  shaftMesh: Mesh<CylinderGeometry, MeshBasicMaterial>;
  capMesh: Mesh<SphereGeometry, MeshBasicMaterial>;
  labelSprite: Sprite;
  labelCanvas: HTMLCanvasElement | null;
  labelCtx: CanvasRenderingContext2D | null;
  labelTexture: CanvasTexture | null;
  tipWorld: Vector3;
  labelWorld: Vector3;
}

/**
 * Pure Three.js 3D view cube rendered into the main viewport's existing
 * WebGLRenderer via a scissor/viewport pass. Uses orthographic projection
 * and real depth testing with zero angle thresholds.
 */
export class ViewCubeSceneController {
  readonly scene = new Scene();
  readonly camera = new OrthographicCamera(
    -VIEW_CUBE_ORTHO_HALF,
    VIEW_CUBE_ORTHO_HALF,
    VIEW_CUBE_ORTHO_HALF,
    -VIEW_CUBE_ORTHO_HALF,
    0.1,
    40,
  );

  private readonly dirLight: DirectionalLight;
  private readonly faces: FaceEntry[] = [];
  private readonly corners: CornerEntry[] = [];
  private readonly axes: AxisEntry[] = [];
  private readonly edgeLines: LineSegments<EdgesGeometry, LineBasicMaterial>;
  private readonly originDot: Mesh<SphereGeometry, MeshBasicMaterial>;
  private readonly pickGroup = new Group();
  private readonly raycaster = new Raycaster();
  private readonly savedViewport = new Vector4();
  private readonly savedScissor = new Vector4();
  private readonly savedClearColor = new Color();

  private readonly sharedFaceGeo = new PlaneGeometry(2, 2);
  private readonly sharedCornerDotGeo = new BoxGeometry(0.16, 0.16, 0.16);
  private readonly sharedCornerPickGeo = new SphereGeometry(CORNER_PICK_RADIUS, 10, 10);
  private readonly sharedAxisGeo = new CylinderGeometry(AXIS_RADIUS, AXIS_RADIUS, AXIS_LENGTH, 12);
  private readonly sharedCapGeo = new SphereGeometry(AXIS_RADIUS, 8, 8);
  private readonly sharedOriginGeo = new SphereGeometry(0.056, 10, 10);
  private readonly sharedPickMat = new MeshBasicMaterial({ color: 0xffffff });

  private currentTheme: ViewCubeTheme = "dark";
  private currentHoveredCorner: string | null = null;
  private readonly anisotropy: number;

  constructor(maxAnisotropy = 4) {
    this.anisotropy = Math.min(8, Math.max(1, maxAnisotropy));

    // Smooth continuous lighting (Three.js Lambert divides by pi):
    // Dead-on faces reach ~1.0 true theme color; angled faces shade smoothly from ~0.97 to ~0.82 sRGB.
    const ambient = new AmbientLight(0xffffff, 2.05);
    this.dirLight = new DirectionalLight(0xffffff, 1.35);
    this.dirLight.position.set(-3.5, 5.5, 10);
    this.scene.add(ambient, this.dirLight);

    // 1. Six opaque right-handed cube faces with baked labels.
    for (const spec of VIEW_FACES) {
      const normal = new Vector3().fromArray(spec.normal);
      const u = new Vector3().fromArray(spec.u3D);
      const textUp = new Vector3().fromArray(spec.v3D).negate();
      const basis = new Matrix4().makeBasis(u, textUp, normal);

      const surface = createCanvas2D(256);
      let texture: CanvasTexture | null = null;
      if (surface) {
        drawFaceCanvas(surface.ctx, 256, spec.shortLabel, PALETTES.dark, false, false, false);
        texture = new CanvasTexture(surface.canvas);
        texture.colorSpace = SRGBColorSpace;
        texture.minFilter = LinearMipmapLinearFilter;
        texture.magFilter = LinearFilter;
        texture.generateMipmaps = true;
        texture.anisotropy = this.anisotropy;
        texture.needsUpdate = true;
      }

      const material = new MeshLambertMaterial({
        color: 0xffffff,
        ...(texture ? { map: texture } : {}),
        side: FrontSide,
      });
      const mesh = new Mesh(this.sharedFaceGeo, material);
      mesh.position.copy(normal);
      mesh.quaternion.setFromRotationMatrix(basis);
      mesh.userData = { kind: "face", id: spec.id, label: spec.label };
      this.scene.add(mesh);

      this.faces.push({
        id: spec.id,
        label: spec.label,
        shortLabel: spec.shortLabel,
        normal,
        mesh,
        canvas: surface?.canvas ?? null,
        ctx: surface?.ctx ?? null,
        texture,
        stateKey: "dark:0:0:0",
      });
    }

    // 2. Crisp cube edges.
    const boxRef = new BoxGeometry(2, 2, 2);
    const edgeGeo = new EdgesGeometry(boxRef);
    boxRef.dispose();
    const edgeMat = new LineBasicMaterial({ color: PALETTES.dark.edgeColor });
    this.edgeLines = new LineSegments(edgeGeo, edgeMat);
    this.edgeLines.scale.setScalar(1.003);
    this.scene.add(this.edgeLines);

    // 3. Eight cube corners: small visual markers + invisible raycast pick spheres.
    for (const spec of VIEW_CORNERS) {
      const vertex = new Vector3().fromArray(spec.vertex);
      const dotMat = new MeshBasicMaterial({ color: PALETTES.dark.cornerColor });
      const dotMesh = new Mesh(this.sharedCornerDotGeo, dotMat);
      dotMesh.position.copy(vertex).multiplyScalar(0.95);
      this.scene.add(dotMesh);

      const pickMesh = new Mesh(this.sharedCornerPickGeo, this.sharedPickMat);
      pickMesh.position.copy(vertex);
      pickMesh.userData = { kind: "corner", id: spec.id, label: spec.label, direction: spec.direction };
      this.pickGroup.add(pickMesh);

      this.corners.push({
        id: spec.id,
        label: spec.label,
        vertex,
        direction: [...spec.direction],
        dotMesh,
        pickMesh,
      });
    }
    this.pickGroup.updateMatrixWorld(true);

    // 4. Fixed XYZ triad rooted at the board's (min X, min Y, min Z) cube corner (-1, -1, +1).
    const originMat = new MeshBasicMaterial({ color: PALETTES.dark.originColor });
    this.originDot = new Mesh(this.sharedOriginGeo, originMat);
    this.originDot.position.copy(TRIAD_ORIGIN_VEC);
    this.scene.add(this.originDot);

    const upUnit = new Vector3(0, 1, 0);
    for (const axisSpec of BOARD_AXES) {
      const dir = new Vector3().fromArray(axisSpec.direction).normalize();
      const mat = new MeshBasicMaterial({ color: axisSpec.darkColor });
      const shaftMesh = new Mesh(this.sharedAxisGeo, mat);
      shaftMesh.position.copy(TRIAD_ORIGIN_VEC).addScaledVector(dir, AXIS_LENGTH / 2);
      shaftMesh.quaternion.setFromUnitVectors(upUnit, dir);

      const tipWorld = TRIAD_ORIGIN_VEC.clone().addScaledVector(dir, AXIS_LENGTH);
      const capMesh = new Mesh(this.sharedCapGeo, mat);
      capMesh.position.copy(tipWorld);

      const labelWorld = TRIAD_ORIGIN_VEC.clone().addScaledVector(dir, AXIS_LABEL_DIST);
      const surface = createCanvas2D(128);
      let labelTexture: CanvasTexture | null = null;
      if (surface) {
        drawAxisLabelCanvas(surface.ctx, 128, axisSpec.name, axisSpec.darkColor, PALETTES.dark.axisHalo);
        labelTexture = new CanvasTexture(surface.canvas);
        labelTexture.colorSpace = SRGBColorSpace;
        labelTexture.minFilter = LinearFilter;
        labelTexture.magFilter = LinearFilter;
        labelTexture.needsUpdate = true;
      }

      const spriteMat = new SpriteMaterial({
        ...(labelTexture ? { map: labelTexture } : {}),
        transparent: true,
        alphaTest: 0.05,
        depthTest: true,
        depthWrite: false,
      });
      const labelSprite = new Sprite(spriteMat);
      labelSprite.position.copy(labelWorld);
      labelSprite.scale.set(0.64, 0.64, 1);

      this.scene.add(shaftMesh, capMesh, labelSprite);
      this.axes.push({
        name: axisSpec.name,
        direction: dir,
        darkColor: axisSpec.darkColor,
        lightColor: axisSpec.lightColor,
        shaftMesh,
        capMesh,
        labelSprite,
        labelCanvas: surface?.canvas ?? null,
        labelCtx: surface?.ctx ?? null,
        labelTexture,
        tipWorld,
        labelWorld,
      });
    }

    this.syncCamera("top", null);
  }

  /** Sync the view cube camera directly to the main viewport camera's orientation. */
  syncCameraFromQuaternion(quaternion: Quaternion): void {
    this.camera.quaternion.copy(quaternion);
    this.camera.position.set(0, 0, CAMERA_DIST).applyQuaternion(quaternion);
    this.camera.up.set(0, 1, 0).applyQuaternion(quaternion);
    this.camera.updateMatrixWorld(true);
    // Keep directional light gently offset in camera space so shading varies smoothly while orbiting.
    this.dirLight.position.set(-3.5, 5.5, 10).applyQuaternion(quaternion);
  }

  /** Sync the view cube camera from a ViewMode + AxisCamera snapshot (used for fallback & unit tests). */
  syncCamera(view: ViewMode, camera: AxisCamera | null): void {
    const { right, up, backward } = cameraBasis(view, camera);
    const rot = new Matrix4().makeBasis(right, up, backward);
    const q = new Quaternion().setFromRotationMatrix(rot);
    this.syncCameraFromQuaternion(q);
  }

  /** Update theme, hover, active, and keyboard focus styling. Returns true if anything changed. */
  updateAppearance(next: ViewCubeAppearance): boolean {
    let changed = false;
    const palette = PALETTES[next.theme];

    if (this.currentTheme !== next.theme) {
      this.currentTheme = next.theme;
      changed = true;
      this.edgeLines.material.color.setHex(palette.edgeColor);
      this.originDot.material.color.setHex(palette.originColor);

      for (const axis of this.axes) {
        const color = next.theme === "light" ? axis.lightColor : axis.darkColor;
        axis.shaftMesh.material.color.set(color);
        if (axis.labelCtx && axis.labelTexture) {
          drawAxisLabelCanvas(axis.labelCtx, 128, axis.name, color, palette.axisHalo);
          axis.labelTexture.needsUpdate = true;
        }
      }
      for (const corner of this.corners) {
        const hovered = corner.id === next.hoveredCorner;
        corner.dotMesh.material.color.setHex(hovered ? palette.cornerHoverColor : palette.cornerColor);
      }
    }

    if (this.currentHoveredCorner !== next.hoveredCorner) {
      this.currentHoveredCorner = next.hoveredCorner;
      changed = true;
      for (const corner of this.corners) {
        const hovered = corner.id === next.hoveredCorner;
        corner.dotMesh.material.color.setHex(hovered ? palette.cornerHoverColor : palette.cornerColor);
        corner.dotMesh.scale.setScalar(hovered ? 1.45 : 1);
      }
    }

    for (const face of this.faces) {
      const active = next.activeFace === face.id;
      const hovered = next.hoveredFace === face.id;
      const focused = next.focusedFace === face.id;
      const key = `${next.theme}:${active ? 1 : 0}:${hovered ? 1 : 0}:${focused ? 1 : 0}`;
      if (face.stateKey === key) continue;
      face.stateKey = key;
      changed = true;
      if (face.ctx && face.texture) {
        drawFaceCanvas(face.ctx, 256, face.shortLabel, palette, active, hovered, focused);
        face.texture.needsUpdate = true;
      }
    }

    return changed;
  }

  /** Raycast against the actual 3D cube faces and corner pick spheres. */
  pick(ndcX: number, ndcY: number): ViewCubeHit | null {
    if (ndcX < -1 || ndcX > 1 || ndcY < -1 || ndcY > 1) return null;
    this.scene.updateMatrixWorld(true);
    this.pickGroup.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    const backward = new Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion).normalize();
    this.raycaster.setFromCamera(new Vector2(ndcX, ndcY), this.camera);

    const targets = [
      ...this.faces.map((f) => f.mesh),
      ...this.corners.map((c) => c.pickMesh),
    ];
    const hits = this.raycaster.intersectObjects(targets, false);
    for (const hit of hits) {
      const data = hit.object.userData as { kind?: string; id?: string; label?: string; direction?: [number, number, number] };
      if (data.kind === "face" && data.id) {
        return { kind: "face", id: data.id as OrthoView, label: data.label ?? data.id };
      }
      if (data.kind === "corner" && data.id && data.direction) {
        const entry = this.corners.find((c) => c.id === data.id);
        if (!entry) continue;
        // A corner is visible on the solid cube iff at least one of its 3 adjacent faces faces the camera.
        const v = entry.vertex;
        const cornerVisible =
          v.x * backward.x > 0 ||
          v.y * backward.y > 0 ||
          v.z * backward.z > 0;
        if (!cornerVisible) continue;
        return { kind: "corner", id: entry.id, label: entry.label, direction: [...entry.direction] };
      }
    }
    return null;
  }

  /**
   * Render the 3D view cube into a scissor viewport on the shared WebGLRenderer.
   * When `clearTransparent` is true, the scissor box is cleared to transparent
   * alpha=0 before rendering so it can be blitted onto a z-20 overlay canvas
   * before `autoRenderTask` clears and draws the main coil scene.
   */
  render(renderer: WebGLRenderer, rect: ViewCubeViewportRect, clearTransparent = false): void {
    if (rect.width <= 0 || rect.height <= 0) return;

    renderer.getViewport(this.savedViewport);
    renderer.getScissor(this.savedScissor);
    const savedScissorTest = renderer.getScissorTest();
    const savedToneMapping = renderer.toneMapping;
    const savedAutoClear = renderer.autoClear;
    renderer.getClearColor(this.savedClearColor);
    const savedClearAlpha = renderer.getClearAlpha();

    renderer.autoClear = false;
    renderer.toneMapping = NoToneMapping;
    renderer.setScissorTest(true);
    renderer.setViewport(rect.x, rect.y, rect.width, rect.height);
    renderer.setScissor(rect.x, rect.y, rect.width, rect.height);
    if (clearTransparent) {
      renderer.setClearColor(0x000000, 0);
      renderer.clear(true, true, false);
    } else {
      renderer.clearDepth();
    }
    renderer.render(this.scene, this.camera);

    renderer.setClearColor(this.savedClearColor, savedClearAlpha);
    renderer.setScissorTest(savedScissorTest);
    renderer.setScissor(this.savedScissor);
    renderer.setViewport(this.savedViewport);
    renderer.toneMapping = savedToneMapping;
    renderer.autoClear = savedAutoClear;
  }

  /** Inspect actual 3D scene geometry, front-facing faces, and fixed triad corner for verification. */
  getInspectionState(): ViewCubeInspectionState {
    this.scene.updateMatrixWorld(true);
    this.camera.updateMatrixWorld(true);

    const right = new Vector3(1, 0, 0).applyQuaternion(this.camera.quaternion).normalize();
    const up = new Vector3(0, 1, 0).applyQuaternion(this.camera.quaternion).normalize();
    const backward = new Vector3(0, 0, 1).applyQuaternion(this.camera.quaternion).normalize();

    const toNdc = (p: Vector3): [number, number, number] => {
      const projected = p.clone().project(this.camera);
      return [projected.x, projected.y, projected.z];
    };

    const faces: ViewCubeFaceInspection[] = this.faces.map((face) => {
      const dot = face.normal.dot(backward);
      return {
        id: face.id,
        label: face.shortLabel,
        dot,
        visible: face.mesh.visible && dot > 0,
        hasLabel: face.mesh.visible && (face.texture !== null || face.canvas === null),
        ndcCenter: toNdc(face.normal),
      };
    });

    const axes: ViewCubeAxisInspection[] = this.axes.map((axis) => {
      const originWorld = this.originDot.position;
      return {
        name: axis.name,
        originWorld: [originWorld.x, originWorld.y, originWorld.z],
        tipWorld: [axis.tipWorld.x, axis.tipWorld.y, axis.tipWorld.z],
        labelWorld: [axis.labelWorld.x, axis.labelWorld.y, axis.labelWorld.z],
        originNdc: toNdc(originWorld),
        tipNdc: toNdc(axis.tipWorld),
        labelNdc: toNdc(axis.labelWorld),
        screenDir: [axis.direction.dot(right), -axis.direction.dot(up), axis.direction.dot(backward)],
        shaftVisible: axis.shaftMesh.visible,
        labelVisible: axis.labelSprite.visible,
      };
    });

    return {
      cameraBackward: [backward.x, backward.y, backward.z],
      triadCornerVertex: [TRIAD_ORIGIN[0], TRIAD_ORIGIN[1], TRIAD_ORIGIN[2]],
      triadOriginWorld: [this.originDot.position.x, this.originDot.position.y, this.originDot.position.z],
      triadOriginNdc: toNdc(this.originDot.position),
      faces,
      axes,
    };
  }

  dispose(): void {
    this.sharedFaceGeo.dispose();
    this.sharedCornerDotGeo.dispose();
    this.sharedCornerPickGeo.dispose();
    this.sharedAxisGeo.dispose();
    this.sharedCapGeo.dispose();
    this.sharedOriginGeo.dispose();
    this.sharedPickMat.dispose();
    this.edgeLines.geometry.dispose();
    this.edgeLines.material.dispose();
    this.originDot.material.dispose();

    for (const face of this.faces) {
      face.mesh.material.dispose();
      face.texture?.dispose();
    }
    for (const corner of this.corners) {
      corner.dotMesh.material.dispose();
    }
    for (const axis of this.axes) {
      axis.shaftMesh.material.dispose();
      axis.labelSprite.material.dispose();
      axis.labelTexture?.dispose();
    }
  }
}
