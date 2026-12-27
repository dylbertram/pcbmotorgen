<script lang="ts">
  import { T, useThrelte } from "@threlte/core";
  import { OrbitControls } from "@threlte/extras";
  import { untrack, tick } from "svelte";
  import { Box3, Spherical, Vector3, MOUSE, TOUCH, type Group, type OrthographicCamera } from "three";
  import type { OrbitControls as OrbitController } from "three/examples/jsm/controls/OrbitControls.js";
  import { fitCoilCamera, fitCoilWindow, coilWindowFocus, stopCoilCameraMotion, alignTopCamera, type TopCameraTransform } from "../../visualization/fitCoilCamera";
  import { defaultCameraDirection, defaultCameraUp, type ViewMode } from "../../visualization/viewCube";
  import type { CoilScene, CopperPath } from "../../visualization/coilScene";
  import { PHASE_COLORS } from "../../preview/previewStyle";
  import CoilCopperBatch from "./CoilCopperBatch.svelte";
  import SimulationFieldGlyphs from "./SimulationFieldGlyphs.svelte";
  import SimulationMagnets from "./SimulationMagnets.svelte";
  import type { FieldPreview } from "../../types/simulationVisualization";
  import { HEAT_PALETTE, heatColor } from "../../visualization/visualizationGeometry";
  import type { FieldStyle } from "../../visualization/simulationFieldGeometry";
  import type { computePcbBody } from "../../pcb/pcbBody";
  import SpatialMeasureScene from "./SpatialMeasureScene.svelte";
  import type { SpatialMeasure } from "../../measure/spatialMeasure.svelte";
  import ViaPadsBatch from "./ViaPadsBatch.svelte";
  import CoilTerminalMarkers from "./CoilTerminalMarkers.svelte";
  import ViewCube3DPass from "./ViewCube3DPass.svelte";
  import type { CopperPad } from "../../visualization/viaCopperMesh";
  import type { ViewCubeBridge } from "../../visualization/viewCubeBridge.svelte";

  let { scene, paths, vias, pads = [], viaSize = {diameter:.04,drill:.02}, terminals, traceMode, reset, fit = 0, command, windowCommand = {id:0,a:[0,0],b:[1,1]}, orbitCommand = {id:0,dTheta:0,dPhi:0}, isoPreset = {id:0,direction:[12,10,14]}, orbitFromCurrent = false, onOrbitStarted, onCamera, viewMode = "iso", topCamera = null, board = null, showPcb = false, measure = null, field = null, fieldShiftM = 0, heat = null, opacity = .8, fieldStyle = "lines-slice", sliceFraction = .5, sectionView = false, magnets = [], viewCube = null, contextLost = false, contextRestoreCount = 0 }: {
    scene: CoilScene;
    paths: CopperPath[];
    vias: CoilScene["vias"];
    pads?:CopperPad[];
    viaSize?:{diameter:number;drill:number;plating?:number};
    terminals: CoilScene["terminals"];
    traceMode: "traces" | "centerlines";
    reset: number;
    fit?: number;
    command: { id: number; zoom: number };
    windowCommand?: { id: number; a: [number, number]; b: [number, number] };
    orbitCommand?: { id: number; dTheta: number; dPhi: number };
    isoPreset?: { id: number; direction: [number, number, number] };
    orbitFromCurrent?: boolean;
    onOrbitStarted?: () => void;
    onCamera?: (snapshot: { position: number[]; target: number[]; up: number[]; zoom: number; fitZoom: number }) => void;
    viewMode?: ViewMode;
    topCamera?: TopCameraTransform | null;
    board?: ReturnType<typeof computePcbBody> | null;
    showPcb?: boolean;
    measure?: SpatialMeasure | null;
    field?: FieldPreview | null;
    /** Distance the field has moved along X since it was sampled. */
    fieldShiftM?: number;
    heat?: Map<string, number> | null;
    opacity?: number;
    fieldStyle?: FieldStyle;
    sliceFraction?: number;
    sectionView?: boolean;
    magnets?: FieldPreview["magnets"];
    viewCube?: ViewCubeBridge | null;
    contextLost?: boolean;
    contextRestoreCount?: number;
  } = $props();
  const { size, invalidate, dom } = useThrelte();
  let camera = $state.raw<OrthographicCamera>();
  let zoom = $derived(Math.max(1, Math.min($size.width, $size.height) / 14));
  const maximumLoss = $derived(heat ? Math.max(0, ...heat.values()) : 0);
  let batches = $derived(scene.thicknessByLayer.flatMap((thickness, layer) => heat
    ? scene.nets.flatMap(net => [...HEAT_PALETTE, "#64748b"].map(color => ({ key: `${layer}:${net}:${color}`, net, thickness, color, pads:pads.filter(p=>p.layer===layer&&p.net===net), contextPaths: paths.filter(p => p.layer === layer && p.net === net),
      paths: paths.filter(p => p.layer === layer && p.net === net && (heat.has(p.key) ? heatColor(heat.get(p.key)!, maximumLoss) : "#64748b") === color) })))
    : scene.nets.map((net, idx) => ({ key: `${layer}:${net}`, net, thickness, color: PHASE_COLORS[idx % PHASE_COLORS.length], pads:pads.filter(p=>p.layer===layer&&p.net===net), contextPaths: paths.filter(p => p.layer === layer && p.net === net), paths: paths.filter(p => p.layer === layer && p.net === net) }))));
  const viaBatches = $derived(heat ? [...HEAT_PALETTE, "#64748b"].map(color => ({ color,
    paths: vias.filter(p => (heat.has(p.key) ? heatColor(heat.get(p.key)!, maximumLoss) : "#64748b") === color) }))
    : [{ color: "#fbbf24", paths: vias }]);
  let content = $state.raw<Group>();
  let controls = $state.raw<OrbitController>();
  let fittedView = "";
  let lastMode = "";
  let lastReset = 0;
  let lastFit = 0;
  let lastIsoPresetId = 0;
  let fitZoom = 1;
  let lastScene: CoilScene | null = null;
  /** Whether the current framing already includes a field. */
  let fieldFitted = false;
  let lastSectionView = false;
  // Camera snapshots are imperative navigation state, not reactive geometry.
  const cameras = new Map<string,{position:Vector3;up:Vector3;target:Vector3;zoom:number;fitZoom:number}>();

  function reportCamera() {
    if (camera && controls) onCamera?.({position:camera.position.toArray(),target:controls.target.toArray(),up:camera.up.toArray(),zoom:camera.zoom,fitZoom});
  }
  function rememberPrevious(mode:string) {
    if (camera && controls && lastMode && lastMode !== mode && lastMode !== "top")
      cameras.set(lastMode,{position:camera.position.clone(),up:camera.up.clone(),target:controls.target.clone(),zoom:camera.zoom,fitZoom});
  }

  $effect(() => {
    if (!controls || !camera) return;
    const current = controls, cam = camera;
    const report = () => onCamera?.({ position: cam.position.toArray(), target: current.target.toArray(), up: cam.up.toArray(), zoom: cam.zoom, fitZoom });
    current.addEventListener("change", report);
    return () => {
      current.removeEventListener("change", report);
    };
  });
  $effect(() => {
    if (viewMode === "top" || !controls || !camera) return;
    const current = controls, cam = camera;
    const panScroll = (event: WheelEvent) => {
      // Trackpad translation is a normal wheel event. Pinch is ctrl+wheel
      // and stays with OrbitControls' cursor-centered zoom handler.
      if (event.ctrlKey || !current.enabled) return;
      event.preventDefault(); event.stopImmediatePropagation();
      stopCoilCameraMotion(cam, current);
      const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? dom.clientHeight : 1;
      const damping = current.enableDamping;
      // The trackpad already supplies inertia; do not add orbit damping to it.
      current.enableDamping = false;
      current.pan(-event.deltaX * unit, -event.deltaY * unit);
      current.enableDamping = damping;
      reportCamera(); invalidate();
    };
    dom.addEventListener("wheel", panScroll, { capture: true, passive: false });
    return () => dom.removeEventListener("wheel", panScroll, true);
  });
  // One controller owns the camera. A separate Bounds controller retains old
  // angles and can silently restore isometric view after selecting XZ.
  $effect(() => {
    const physicalScene=scene, currentField=field, sectional=sectionView, currentReset=reset, currentFit=fit;
    const mode = viewMode;
    const preset = isoPreset;
    const keepOrbitStart = orbitFromCurrent;
    if (mode === "top" && topCamera) return;
    const viewKey = `${currentReset}:${mode}:${sectional}:${mode === "iso" ? preset.id : 0}`;
    // Track resize notifications, but measure after Svelte applies the view's
    // insets. ResizeObserver can still contain the previous view's dimensions.
    void $size.width; void $size.height;
    if (!camera || !controls || !content) return;
    let cancelled = false;
    void tick().then(() => {
      if (cancelled || !camera || !controls || !content) return;
      const width = dom.clientWidth, height = dom.clientHeight;
      stopCoilCameraMotion(camera, controls);
      const physicalChanged=lastScene!==physicalScene || lastReset!==currentReset;
      if (physicalChanged) cameras.clear(); else rememberPrevious(mode);
      const modeChanged=lastMode!==mode;
      const isoPresetChanged = mode === "iso" && preset.id !== lastIsoPresetId;
      const startFromCurrent = mode === "iso" && modeChanged && keepOrbitStart && !physicalChanged;
      const needsFit=!lastMode || physicalChanged || lastFit!==currentFit
        || lastSectionView!==sectional || isoPresetChanged || (!modeChanged && !!currentField && !fieldFitted);
      // A toolbar or dock resize changes the frustum, not the user's pan/zoom.
      // Threlte's automatic camera updates are off so nothing else overwrites it.
      const saved = startFromCurrent || needsFit ? undefined : modeChanged ? cameras.get(mode) : {
        position:camera.position.clone(),up:camera.up.clone(),target:controls.target.clone(),zoom:camera.zoom,fitZoom,
      };
      let direction: Vector3;
      if (startFromCurrent) {
        const curDir = camera.position.clone().sub(controls.target).normalize();
        // Nudge off the vertical pole so OrbitControls spherical angles stay well-conditioned.
        if (Math.abs(curDir.y) > 0.995) {
          direction = new Vector3(0, Math.sign(curDir.y || 1) * 0.995, 0.1).normalize();
        } else {
          direction = curDir;
        }
      } else if (fittedView === viewKey && !isoPresetChanged) {
        direction = camera.position.clone().sub(controls.target);
      } else if (mode === "iso" && sectional) {
        direction = new Vector3(0, 0, 1);
      } else if (mode === "iso") {
        direction = new Vector3().fromArray(preset.direction);
      } else {
        direction = new Vector3().fromArray(defaultCameraDirection(mode));
      }
      const targetUp = new Vector3().fromArray(defaultCameraUp(mode));
      camera.up.copy(targetUp);
      content.updateWorldMatrix(true, true);
      let center:Vector3 | null;
      if (saved) {
        camera.position.copy(saved.position);camera.up.copy(saved.up);camera.lookAt(saved.target);
        camera.left=-width/2;camera.right=width/2;camera.top=height/2;camera.bottom=-height/2;
        camera.zoom=saved.zoom;fitZoom=saved.fitZoom;camera.updateProjectionMatrix();camera.updateMatrixWorld(true);
        center=saved.target.clone();
      } else {
        // Invisible PCB/hidden solids must not expand the extents.
        const bounds = new Box3();
        content.traverseVisible(object => {
          if (object.type === "Mesh" || object.type === "LineSegments") bounds.union(new Box3().setFromObject(object, true));
        });
        center = fitCoilCamera(camera, bounds, width, height, direction);
        if (center) fitZoom=camera.zoom;
      }
      if (center) {
        controls.target.copy(center); controls.update(); fittedView = viewKey; invalidate();
        reportCamera();
      }
      if (startFromCurrent) onOrbitStarted?.();
      lastMode=mode;lastReset=currentReset;lastFit=currentFit;lastIsoPresetId=preset.id;lastScene=physicalScene;fieldFitted=!!currentField || (fieldFitted && !physicalChanged);lastSectionView=sectional;
    });
    return () => { cancelled = true; };
  });
  $effect(() => {
    const top=topCamera, physicalScene=scene, width=$size.width,height=$size.height, currentReset=reset;
    if (viewMode !== "top" || !top || !camera || !controls) return;
    let cancelled=false;
    // OrbitControls updates once when damping is disabled. Apply the exact
    // top projection after those prop updates, then leave its frame task off.
    void tick().then(()=>{
      if(cancelled||!camera||!controls)return;
      if (lastScene!==physicalScene || lastReset!==currentReset) cameras.clear();
      else rememberPrevious("top");
      const target=alignTopCamera(camera,physicalScene,top,width,height);
      if (!target) return;
      controls.target.copy(target);
      reportCamera();
      lastMode="top";lastReset=currentReset;lastScene=physicalScene;invalidate();
    });
    return()=>{cancelled=true;};
  });

  // Button zoom is relative to the current camera, including wheel/pinch changes.
  $effect(() => {
    const { id, zoom: factor } = command;
    // Camera replacement/reset and resizing must not replay the last command.
    untrack(() => {
      if (!id || !camera || viewMode === "top") return;
      if (controls) stopCoilCameraMotion(camera, controls);
      camera.zoom = Math.max(zoom / 20, camera.zoom * factor);
      camera.updateProjectionMatrix();
      reportCamera();
      invalidate();
    });
  });
  $effect(() => {
    const { id, a, b } = windowCommand;
    untrack(() => {
      if (!id || !camera || !controls || !content || viewMode === "top") return;
      stopCoilCameraMotion(camera, controls);
      const focus = coilWindowFocus(camera, content, a, b) ?? controls.target;
      const center = fitCoilWindow(camera, controls.target, a, b, focus);
      if (center) { controls.target.copy(center); controls.update(); reportCamera(); invalidate(); }
    });
  });
  $effect(() => {
    const { id, dTheta, dPhi } = orbitCommand;
    untrack(() => {
      if (!id || !camera || !controls || viewMode === "top") return;
      stopCoilCameraMotion(camera, controls);
      const offset = camera.position.clone().sub(controls.target);
      if (offset.lengthSq() < 1e-8) return;
      const spherical = new Spherical().setFromVector3(offset);
      spherical.theta -= dTheta;
      spherical.phi = Math.max(0.05, Math.min(Math.PI - 0.05, spherical.phi - dPhi));
      offset.setFromSpherical(spherical);
      camera.up.set(0, 1, 0);
      camera.position.copy(controls.target).add(offset);
      camera.lookAt(controls.target);
      controls.update();
      reportCamera();
      invalidate();
    });
  });
  $effect(() => {
    if (contextLost && camera && controls) {
      stopCoilCameraMotion(camera, controls);
    }
  });
  $effect(() => {
    const restores = contextRestoreCount;
    if (restores <= 0 || contextLost) return;
    let raf1: number | null = null;
    let raf2: number | null = null;
    let cancelled = false;
    const repaint = () => {
      if (cancelled) return;
      invalidate();
      if (typeof requestAnimationFrame !== "undefined") {
        if (raf1 !== null) cancelAnimationFrame(raf1);
        if (raf2 !== null) cancelAnimationFrame(raf2);
        raf1 = requestAnimationFrame(() => {
          raf1 = null;
          if (cancelled) return;
          invalidate();
          raf2 = requestAnimationFrame(() => {
            raf2 = null;
            if (!cancelled) invalidate();
          });
        });
      }
    };
    repaint();
    void tick().then(() => {
      if (!cancelled) invalidate();
    });
    let pendingVisibleRepaint = typeof document !== "undefined" && document.hidden;
    const onVisibilityChange = () => {
      if (pendingVisibleRepaint && !document.hidden) {
        pendingVisibleRepaint = false;
        repaint();
      }
    };
    if (pendingVisibleRepaint && typeof document !== "undefined") {
      document.addEventListener("visibilitychange", onVisibilityChange);
    }
    return () => {
      cancelled = true;
      if (raf1 !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(raf1);
      if (raf2 !== null && typeof cancelAnimationFrame !== "undefined") cancelAnimationFrame(raf2);
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", onVisibilityChange);
      }
    };
  });
</script>

  <T.OrthographicCamera bind:ref={camera} makeDefault manual position={[12, 10, 14]} zoom={1} near={0.01} far={1000}>
    <OrbitControls bind:ref={controls} enabled={viewMode !== "top"} enableRotate={viewMode === "iso"} enableDamping={viewMode === "iso"} zoomToCursor minZoom={zoom / 20} maxZoom={Infinity}
      mouseButtons={{LEFT:viewMode === "iso" ? MOUSE.ROTATE : MOUSE.PAN,MIDDLE:MOUSE.DOLLY,RIGHT:MOUSE.PAN}}
      touches={{ONE:viewMode === "iso" ? TOUCH.ROTATE : TOUCH.PAN,TWO:TOUCH.DOLLY_PAN}} />
  </T.OrthographicCamera>
<T.AmbientLight intensity={1.5} />
<T.DirectionalLight position={[5, 10, 8]} intensity={2} />

{#key scene}
<T.Group bind:ref={content}>
{#if board}
  <T.Mesh position={board.position} visible={showPcb} userData={{ previewBody: true, measureable: true }}>
    <T.BoxGeometry args={board.size} />
    <T.MeshStandardMaterial color="#166534" transparent opacity={0.35} depthWrite={false} />
  </T.Mesh>
{/if}
{#each batches as batch (batch.key)}
  {@const size = scene.netSizes.get(batch.net)}
  <CoilCopperBatch paths={batch.paths} contextPaths={batch.contextPaths} pads={batch.pads} padDiameter={size?.diameter ?? viaSize.diameter} width={size?.width ?? scene.width} thickness={batch.thickness} color={batch.color} centerlines={traceMode === "centerlines"} />
{/each}
{#each viaBatches as batch (batch.color)}
  <CoilCopperBatch paths={batch.paths} width={viaSize.drill} plating={viaSize.plating ?? .025*scene.scale} color={batch.color} barrels />
{/each}
<ViaPadsBatch pads={vias.length ? pads : []} diameter={viaSize.diameter} drill={viaSize.drill}/>
{#if field}<SimulationFieldGlyphs {field} shiftM={fieldShiftM} {scene} {opacity} style={fieldStyle} {sliceFraction} />{/if}
<SimulationMagnets {magnets} {scene} />
</T.Group>
{/key}
<!-- Annotation sizes never participate in the physical camera-fit bounds. -->
<CoilTerminalMarkers {terminals} {scene}/>
{#if measure}<SpatialMeasureScene {scene} {measure} />{/if}
{#if viewCube}<ViewCube3DPass bridge={viewCube} {viewMode} />{/if}
