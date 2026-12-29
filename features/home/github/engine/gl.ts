import type { Camera, Lens } from './camera';
import { type Building, type City, FLOOR_HEIGHT, risen } from './layout';
import { FRAGMENT, VERTEX } from './shaders';

const VERTEX_SHADER = 35633;
const FRAGMENT_SHADER = 35632;
const LINK_STATUS = 35714;
const TEXTURE_2D = 3553;
const UNSIGNED_BYTE = 5121;
const TEXTURE_MIN_FILTER = 10241;
const LINEAR_MIPMAP_LINEAR = 9987;
const LINEAR = 9729;
const NEAREST = 9728;
const RGBA = 6408;
const RGB = 6407;
const R8 = 33321;
const RED = 6403;
const FRAMEBUFFER = 36160;
const COLOR_ATTACHMENT0 = 36064;
const ARRAY_BUFFER = 34962;
const STATIC_DRAW = 35044;
const DEPTH_TEST = 2929;
const BLEND = 3042;
const ONE = 1;
const ONE_MINUS_SRC_ALPHA = 771;
const FLOAT = 5126;
const TRIANGLES = 4;
const DEPTH = 6145;
const COLOR_BUFFER_BIT = 16384;
const DEPTH_BUFFER_BIT = 256;
const KIND_BUILDING = 0;
const KIND_GLOW = 1;
const KIND_LINE = 2;
const KIND_CAR = 3;
const KIND_CRANE = 4;
const KIND_ANTENNA = 5;
const KIND_MARK = 6;
const FLOATS = 12;
const VEC4 = 4;
const BYTES = Float32Array.BYTES_PER_ELEMENT;
const ATTRIBUTES = 3;
const WINDOW_ROW = 1024;
const LIT = 255;
const QUAD_VERTICES = 6;
const BUILDING_VERTICES = 30;
const ANTENNA_VERTICES = 12;
const MARK_VERTICES = 30;
const CRANE_VERTICES = 6;
const CRANE_FIXED = 8;
const CRANE_PER_BAND = 4;
const CRANE_BANDS_PER_FLOOR = 0.31;
const HEADINGS = 8;
const HEADING_STEP = (Math.PI * 2) / HEADINGS;
const NEWEST = 6;
const ANTENNA_OVER_FLOORS = 39;
const OPEN_SHELL = 0.62;
const BEAM_REACH = 330;
const ROAD_ALPHA = 0.3;
const ROAD_PIECE = 120;
const MARK_COUNT = 1;
const GLOW_PASSES = 2;
const GLOW_GAIN = 0.45;
const GLOW_SCALE_BLUR = 4;
const GLOW_SCALE_ADD = 0.25;
const GLOW_SHIFT = 2;
const LEAST_RATIO = 0.5;
const UNIFORM_FLOATS = 92;
const AT_DISTANCE = 6;
const AT_PAN = 14;
const AT_LIGHT = 88;
const AT_DIMMED = 90;
const AT_UNSHADED = 91;
const AT_TIME = 11;
const AT_BEAM = 16;
const AT_BEAM_ON = 19;
const AT_MARK = 20;
const AT_MARK_HEIGHT = 23;
const AT_SHADE = 24;
const LOST_FOR_MS = 5000;

export type View = {
  width: number;
  height: number;
  ratio: number;
  narrow: boolean;
  lens: Lens;
  shade: readonly number[];
};

export type EngineSetup = {
  canvas: HTMLCanvasElement;
  city: City;
  view: View;
  pause: () => Promise<void>;
  redraw: () => void;
  away: (gone: boolean) => void;
  fail: () => void;
};

export type Engine = {
  live: () => boolean;
  coarsen: () => void;
  build: () => Promise<void>;
  draw: (shot: Shot) => void;
  stop: () => void;
};

type Push = (kind: number, values?: readonly number[]) => void;

export type Shot = {
  seconds: number;
  cam: Camera;
  hot: Building | null;
  lead: Building | null;
  lit: readonly [from: number, to: number];
  dimmed: number;
  unshaded: number;
  shade?: readonly number[] | undefined;
};

function house(push: Push, kind: number, building: Building, count: number): void {
  push(kind, [
    building.x,
    building.z,
    building.width / 2,
    building.floors,
    building.columns,
    building.seed,
    building.row,
    kind === KIND_CRANE ? building.order : building.wave,
    Number(building.order >= count - NEWEST),
    building.light,
    building.order * 2 + Number(building.pull.category === 'fix'),
  ]);
}

function pushBuildings(push: Push, city: City): void {
  const sorted = [...city.done];
  for (let heading = 0; heading < HEADINGS; heading++) {
    const x = Math.sin(heading * HEADING_STEP);
    const z = Math.cos(heading * HEADING_STEP);
    sorted.sort((a, b) => (a.x - b.x) * x + (a.z - b.z) * z);
    for (const building of sorted) house(push, KIND_BUILDING, building, city.done.length);
  }
}

function roadPieces([x, z, toX, toZ]: City['roads'][number]): number {
  return Math.max(1, Math.ceil(Math.hypot(toX - x, toZ - z) / ROAD_PIECE));
}

function road(push: Push, segment: City['roads'][number]): void {
  const [x, z, toX, toZ] = segment;
  const pieces = roadPieces(segment);
  const at = (piece: number): [number, number, number] => [
    x + ((toX - x) * piece) / pieces,
    0,
    z + ((toZ - z) * piece) / pieces,
  ];
  for (let piece = 0; piece < pieces; piece++) {
    push(KIND_LINE, [...at(piece), 0, ...at(piece + 1), 0, ROAD_ALPHA]);
  }
}

function pushGround(push: Push, city: City): void {
  for (const own of city.roads) road(push, own);
  for (const car of city.cars) push(KIND_CAR, car);
}

function sceneryCount(city: City): number {
  let count = city.done.length * HEADINGS + city.cars.length + city.wip.length;
  for (const segment of city.roads) count += roadPieces(segment);
  for (const building of city.done) {
    if (building.floors > ANTENNA_OVER_FLOORS) count++;
  }
  return count + MARK_COUNT + GLOW_PASSES;
}

function scenery(city: City, glow: number) {
  const items = new Float32Array(sceneryCount(city) * FLOATS);
  let count = 0;
  const push: Push = (kind, values) => {
    const base = count++ * FLOATS;
    if (values) items.set(values, base);
    items[base + FLOATS - 1] = kind;
  };
  pushBuildings(push, city);
  const ground = count;
  pushGround(push, city);
  const cranes = count;
  for (const building of city.wip) house(push, KIND_CRANE, building, city.done.length);
  const antennas = count;
  for (const building of city.done) {
    if (building.floors > ANTENNA_OVER_FLOORS) {
      house(push, KIND_ANTENNA, building, city.done.length);
    }
  }
  const mark = count;
  push(KIND_MARK);
  const quad = count;
  push(KIND_GLOW, [glow, GLOW_SCALE_BLUR]);
  push(KIND_GLOW, [0, GLOW_SCALE_ADD]);
  const tallestOpen = Math.max(0, ...city.wip.map((building) => building.floors));
  const bands = 1 + Math.floor(tallestOpen * CRANE_BANDS_PER_FLOOR);
  const craneVertices = CRANE_VERTICES * (CRANE_FIXED + CRANE_PER_BAND * bands);
  return { items, ground, cranes, antennas, mark, quad, craneVertices };
}

type Scenery = ReturnType<typeof scenery>;

function lamps(city: City): Uint8Array {
  const windows = new Uint8Array(WINDOW_ROW * city.done.length);
  for (const building of city.done) {
    for (const slot of building.lit) windows[building.row * WINDOW_ROW + slot] = LIT;
  }
  return windows;
}

async function compile(gl: WebGL2RenderingContext, pause: () => Promise<void>) {
  const program = gl.createProgram();
  for (const [stage, source] of [
    [VERTEX_SHADER, VERTEX],
    [FRAGMENT_SHADER, FRAGMENT],
  ] as const) {
    const shader = gl.createShader(stage);
    if (!shader) continue;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const parallel = gl.getExtension('KHR_parallel_shader_compile');
  const compiling = () =>
    parallel &&
    !gl.isContextLost() &&
    !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR);
  do await pause();
  while (compiling());
  if (gl.isContextLost()) return null;
  if (!gl.getProgramParameter(program, LINK_STATUS)) {
    throw new Error('city shaders did not link');
  }
  return program;
}

type Surface = { width: number; height: number };

type Textures = {
  windows: WebGLTexture;
  frame: WebGLTexture;
  small: WebGLTexture;
  target: WebGLFramebuffer;
};

function resize(gl: WebGL2RenderingContext, small: WebGLTexture, size: Surface): void {
  const width = size.width >> GLOW_SHIFT;
  const height = size.height >> GLOW_SHIFT;
  gl.viewport(0, 0, size.width, size.height);
  gl.bindTexture(TEXTURE_2D, small);
  gl.texImage2D(TEXTURE_2D, 0, RGBA, width, height, 0, RGBA, UNSIGNED_BYTE, null);
}

function makeTextures(gl: WebGL2RenderingContext, size: Surface): Textures {
  const made = {
    windows: gl.createTexture(),
    frame: gl.createTexture(),
    small: gl.createTexture(),
    target: gl.createFramebuffer(),
  };
  gl.bindTexture(TEXTURE_2D, made.frame);
  gl.texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR_MIPMAP_LINEAR);
  gl.bindTexture(TEXTURE_2D, made.small);
  gl.texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, LINEAR);
  resize(gl, made.small, size);
  gl.bindFramebuffer(FRAMEBUFFER, made.target);
  gl.framebufferTexture2D(FRAMEBUFFER, COLOR_ATTACHMENT0, TEXTURE_2D, made.small, 0);
  gl.bindFramebuffer(FRAMEBUFFER, null);
  return made;
}

function fill(gl: WebGL2RenderingContext, items: Float32Array<ArrayBuffer>): void {
  gl.bindBuffer(ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(ARRAY_BUFFER, items, STATIC_DRAW);
  for (let index = 0; index < ATTRIBUTES; index++) {
    gl.enableVertexAttribArray(index);
    gl.vertexAttribDivisor(index, 1);
  }
  gl.clearColor(0, 0, 0, 0);
  gl.enable(DEPTH_TEST);
  gl.enable(BLEND);
  gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA);
}

type Span = { first: number; length: number; vertices?: number; from?: number };

function strip(gl: WebGL2RenderingContext, texture: WebGLTexture, span: Span): void {
  gl.bindTexture(TEXTURE_2D, texture);
  for (let index = 0; index < ATTRIBUTES; index++) {
    const offset = (span.first * FLOATS + index * VEC4) * BYTES;
    gl.vertexAttribPointer(index, VEC4, FLOAT, false, FLOATS * BYTES, offset);
  }
  gl.drawArraysInstanced(TRIANGLES, span.from ?? 0, span.vertices ?? QUAD_VERTICES, span.length);
}

function painter(gl: WebGL2RenderingContext, scene: Scenery, made: Textures, count: number) {
  const nearest = { first: 0, length: count, vertices: BUILDING_VERTICES, from: 0 };
  const mirrored = { ...nearest, from: BUILDING_VERTICES };
  const rest: Span[] = [
    { first: scene.ground, length: scene.cranes - scene.ground },
    {
      first: scene.cranes,
      length: scene.antennas - scene.cranes,
      vertices: scene.craneVertices,
    },
    {
      first: scene.antennas,
      length: scene.mark - scene.antennas,
      vertices: ANTENNA_VERTICES,
    },
    { first: scene.mark, length: MARK_COUNT, vertices: MARK_VERTICES },
  ];
  const discard = [DEPTH];
  return (heading: number): void => {
    nearest.first = (Math.round(heading / HEADING_STEP) & (HEADINGS - 1)) * count;
    mirrored.first = nearest.first;
    gl.depthMask(true);
    gl.clear(COLOR_BUFFER_BIT | DEPTH_BUFFER_BIT);
    strip(gl, made.windows, nearest);
    strip(gl, made.windows, mirrored);
    gl.depthMask(false);
    for (const span of rest) strip(gl, made.windows, span);
    gl.invalidateFramebuffer(FRAMEBUFFER, discard);
  };
}

function glower(gl: WebGL2RenderingContext, quad: number, made: Textures, size: Surface) {
  const blur = { first: quad, length: 1 };
  const add = { first: quad + 1, length: 1 };
  return (): void => {
    gl.bindTexture(TEXTURE_2D, made.frame);
    gl.copyTexImage2D(TEXTURE_2D, 0, RGB, 0, 0, size.width, size.height, 0);
    gl.generateMipmap(TEXTURE_2D);
    gl.disable(DEPTH_TEST);
    gl.bindFramebuffer(FRAMEBUFFER, made.target);
    gl.viewport(0, 0, size.width >> GLOW_SHIFT, size.height >> GLOW_SHIFT);
    gl.clear(COLOR_BUFFER_BIT);
    strip(gl, made.frame, blur);
    gl.bindFramebuffer(FRAMEBUFFER, null);
    gl.viewport(0, 0, size.width, size.height);
    gl.blendFuncSeparate(ONE, ONE, ONE, ONE_MINUS_SRC_ALPHA);
    strip(gl, made.small, add);
    gl.blendFunc(ONE, ONE_MINUS_SRC_ALPHA);
    gl.enable(DEPTH_TEST);
  };
}

const shellOf = (building: Building) => (building.pull.open ? OPEN_SHELL : 1);

function placeBeam(uniforms: Float32Array, { seconds, lead }: Shot): void {
  uniforms[AT_BEAM_ON] = 0;
  if (!lead || risen(lead, seconds) <= 0) return;
  uniforms[AT_BEAM] = lead.x;
  uniforms[AT_BEAM + 1] = lead.floors * FLOOR_HEIGHT * shellOf(lead);
  uniforms[AT_BEAM + 2] = lead.z;
  uniforms[AT_BEAM_ON] = lead.floors * FLOOR_HEIGHT + BEAM_REACH;
}

function placeMark(uniforms: Float32Array, { seconds, hot, lead }: Shot): void {
  const marked = hot ?? lead;
  const tall = marked ? risen(marked, seconds) : 0;
  uniforms[AT_MARK + 2] = 0;
  if (!marked || tall <= 0) return;
  uniforms[AT_MARK] = marked.x;
  uniforms[AT_MARK + 1] = marked.z;
  uniforms[AT_MARK + 2] = (hot ? -marked.width : marked.width) / 2;
  uniforms[AT_MARK_HEIGHT] = marked.floors * FLOOR_HEIGHT * tall * shellOf(marked);
}

function uniformsOf(view: View): Float32Array {
  const { width, height, ratio, lens } = view;
  const uniforms = new Float32Array(UNIFORM_FLOATS);
  const fixed = [lens.centreX, lens.centreY, lens.distance, lens.targetY];
  uniforms.set([...fixed, width, height, lens.focal, 0, 0, ratio], VEC4);
  uniforms.set(view.shade, AT_SHADE);
  return uniforms;
}

type Painting = {
  where: WebGLUniformLocation | null;
  textures: Textures;
  paint: (heading: number) => void;
  glow: () => void;
};

type Plan = {
  scene: Scenery;
  size: Surface;
  windows: Uint8Array;
  count: number;
};

async function prepare(
  gl: WebGL2RenderingContext,
  pause: () => Promise<void>,
  { scene, size, windows, count }: Plan,
): Promise<Painting | null> {
  const program = await compile(gl, pause);
  if (!program) return null;
  // biome-ignore lint/correctness/useHookAtTopLevel: useProgram is a WebGL call, not a React hook
  gl.useProgram(program);
  const where = gl.getUniformLocation(program, 'U');
  fill(gl, scene.items);
  const textures = makeTextures(gl, size);
  gl.bindTexture(TEXTURE_2D, textures.windows);
  gl.texImage2D(TEXTURE_2D, 0, R8, WINDOW_ROW, count, 0, RED, UNSIGNED_BYTE, windows);
  gl.texParameteri(TEXTURE_2D, TEXTURE_MIN_FILTER, NEAREST);
  await pause();
  return {
    where,
    textures,
    paint: painter(gl, scene, textures, count),
    glow: glower(gl, scene.quad, textures, size),
  };
}

function stamp(uniforms: Float32Array, shot: Shot, far: number): void {
  uniforms[AT_DISTANCE] = far * shot.cam.zoom;
  uniforms[AT_PAN] = shot.cam.x;
  uniforms[AT_PAN + 1] = shot.cam.z;
  uniforms[AT_LIGHT] = shot.lit[0];
  uniforms[AT_LIGHT + 1] = shot.lit[1];
  uniforms[AT_DIMMED] = shot.dimmed;
  uniforms[AT_UNSHADED] = shot.unshaded;
  if (shot.shade) uniforms.set(shot.shade, AT_SHADE);
  uniforms[0] = shot.cam.cosHeading;
  uniforms[1] = shot.cam.sinHeading;
  uniforms[2] = shot.cam.cosPitch;
  uniforms[3] = shot.cam.sinPitch;
  uniforms[AT_TIME] = shot.seconds;
  placeBeam(uniforms, shot);
  placeMark(uniforms, shot);
}

function surfaceOf(canvas: HTMLCanvasElement, view: View): Surface {
  canvas.width = Math.round(view.width * view.ratio);
  canvas.height = Math.round(view.height * view.ratio);
  return { width: canvas.width, height: canvas.height };
}

export function engine(setup: EngineSetup): Engine | null {
  const { canvas, city, view, pause, redraw, away, fail } = setup;
  const size = surfaceOf(canvas, view);
  const gl = canvas.getContext('webgl2');
  if (!gl) return null;

  const glow = view.narrow ? 0 : GLOW_GAIN;
  const scene = scenery(city, glow);
  const plan = { scene, size, windows: lamps(city), count: city.done.length };
  const uniforms = uniformsOf(view);
  let painting: Painting | null = null;
  let giveUp = 0;
  const listen = new AbortController();

  const build = async () => {
    painting = await prepare(gl, pause, plan);
  };
  const lost = (event: Event) => {
    event.preventDefault();
    painting = null;
    redraw();
    giveUp = window.setTimeout(away, LOST_FOR_MS, true);
  };
  const restored = () => {
    window.clearTimeout(giveUp);
    away(false);
    build().then(redraw, fail);
  };
  canvas.addEventListener('webglcontextlost', lost, listen);
  canvas.addEventListener('webglcontextrestored', restored, listen);
  return {
    build,
    live: () => painting !== null && !gl.isContextLost(),
    coarsen: () => {
      if (!painting || view.ratio <= LEAST_RATIO) return;
      view.ratio /= 2;
      Object.assign(size, surfaceOf(canvas, view));
      uniforms.set(uniformsOf(view));
      resize(gl, painting.textures.small, size);
    },
    draw: (shot) => {
      if (!painting || gl.isContextLost()) return;
      stamp(uniforms, shot, view.lens.distance);
      gl.uniform4fv(painting.where, uniforms);
      painting.paint(shot.cam.heading);
      if (glow) painting.glow();
    },
    stop: () => {
      listen.abort();
      window.clearTimeout(giveUp);
      painting = null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
