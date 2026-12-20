import { useEffect, useRef, type MutableRefObject } from 'react';
import type { PaletteColors } from '../../types/music';
import { audioEngine } from '../../utils/audioEngine';
import { hexToRgb } from '../../utils/colorPalette';
import { getProxiedImageUrl } from '../../utils/mediaUrl';

export type BackgroundVisualMode = 'fluid' | 'apple-blur';

export interface CoverOrigin {
  x: number;
  y: number;
  radius: number;
}

interface FluidSoundCanvasProps {
  palette: PaletteColors;
  coverUrl?: string;
  bgMode?: BackgroundVisualMode;
  dim?: number; // 1.0 normal, ~0.48..0.78 for Finale dark gallery
  coverOrigin?: CoverOrigin;
  intensity?: number;
  interactive?: boolean;
  onFirstInteract?: () => void;
  snapModeRef?: MutableRefObject<((mode: BackgroundVisualMode) => void) | null>;
}

const VERT_SHADER = `
attribute vec2 a_position;
void main() {
  gl_Position = vec4(a_position, 0.0, 1.0);
}
`;

function buildFragmentShader(octaves: number): string {
  const lacunarity = octaves <= 3 ? '2.02' : '1.92';
  return `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
uniform vec2 u_resolution;
uniform float u_phase;
uniform float u_breath;
uniform float u_intensity;
uniform float u_modeMix;         // 0.0 = Silk Fluid, 1.0 = Apple Music 4-Lobe Blurred Cover Mesh
uniform float u_dim;             // 1.0 normal, darker in Finale gallery
uniform float u_hasTrail;        // 0.0 skips 8-node loop when idle
uniform vec4 u_trailBounds;      // (minX, minY, maxX, maxY) in p-space
uniform vec4 u_trailPos[8];      // (npX, npY, strength, invRad2)
uniform vec4 u_trailVel[8];      // (vx, vy, perpX * swirl, perpY * swirl)
uniform vec3 u_c0;
uniform vec3 u_c1;
uniform vec3 u_c2;
uniform vec3 u_c3;
uniform sampler2D u_texA;
uniform sampler2D u_texB;
uniform float u_texMix;

vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec2 mod289(vec2 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
vec3 permute(vec3 x) { return mod289(((x * 34.0) + 1.0) * x); }

float snoise(vec2 v) {
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i  = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0, x0), dot(x12.xy, x12.xy), dot(x12.zw, x12.zw)), 0.0);
  m = m * m;
  m = m * m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0 * a0 + h * h);
  vec3 g;
  g.x  = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float fbmWarp(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < 3; i++) {
    value += amp * snoise(p);
    p *= 2.02;
    amp *= 0.5;
  }
  return value;
}

float fbm(vec2 p) {
  float value = 0.0;
  float amp = 0.5;
  for (int i = 0; i < ${octaves}; i++) {
    value += amp * snoise(p);
    p *= ${lacunarity};
    amp *= 0.5;
  }
  return value;
}

vec3 sampleCover(vec2 uv) {
  vec2 clamped = clamp(uv, 0.03, 0.97);
  vec3 a = texture2D(u_texA, clamped).rgb;
  vec3 b = texture2D(u_texB, clamped).rgb;
  return mix(a, b, u_texMix);
}

vec2 rotUV(vec2 uv, vec2 center, float angle, float scale) {
  vec2 d = (uv - center) * scale;
  float c = cos(angle);
  float s = sin(angle);
  return vec2(d.x * c - d.y * s, d.x * s + d.y * c) + 0.5;
}

void main() {
  vec2 uv = gl_FragCoord.xy / u_resolution.xy;
  float aspect = u_resolution.x / max(u_resolution.y, 1.0);
  float minDim = max(min(u_resolution.x, u_resolution.y), 1.0);
  vec2 coordScale = (u_resolution / minDim) * 0.78;
  vec2 p = (uv - 0.5) * coordScale;

  // 8-node damped fluid ribbon trail with AABB culling, compacted active break & early exp() reject
  vec2 ribbonFlow = vec2(0.0);
  float ribbonEnergy = 0.0;
  if (
    u_hasTrail > 0.5 &&
    p.x > u_trailBounds.x && p.x < u_trailBounds.z &&
    p.y > u_trailBounds.y && p.y < u_trailBounds.w
  ) {
    for (int i = 0; i < 8; i++) {
      vec4 tp = u_trailPos[i];
      float str = tp.z;
      if (str <= 0.002) break;
      vec2 delta = p - tp.xy;
      float qDist = dot(delta, delta) * tp.w;
      if (qDist < 5.5) {
        float w = exp(-qDist) * str;
        vec4 tv = u_trailVel[i];
        float side = clamp(dot(delta, tv.zw) * 12.0, -1.0, 1.0);
        ribbonFlow += (tv.xy * 1.45 + tv.zw * (side * 0.16)) * w;
        ribbonEnergy += w;
      }
    }
  }
  float rfLen = length(ribbonFlow);
  if (rfLen > 0.0001) {
    ribbonFlow *= (1.0 / (1.0 + rfLen * 1.65));
  }
  float ribbonSheen = 1.0 - exp(-ribbonEnergy * 0.72);
  vec3 ribbonTint = mix(u_c2, u_c3, 0.68);
  vec2 silkP = p - ribbonFlow;

  // MODE 0: Pure Cartesian liquid silk with aspect-balanced folds on desktop & portrait mobile
  float t = u_phase;
  vec3 silkCol = vec3(0.0);
  float radial = length((uv - 0.5) * coordScale * vec2(0.85, 0.92));
  float vignette = smoothstep(1.36, 0.18, radial);

  if (u_modeMix < 0.998) {
    vec2 q = vec2(fbmWarp(silkP * 1.18 + vec2(t, -t * 0.6)), fbmWarp(silkP * 1.08 + vec2(4.2, -t * 0.5)));
    vec2 r = vec2(
      fbmWarp(silkP * 1.42 + 1.38 * q + vec2(1.7, 9.2) + t * 0.48),
      fbmWarp(silkP * 1.32 + 1.38 * q + vec2(8.3, 2.8) - t * 0.38)
    );
    float f = fbm(silkP * 1.18 + r * 1.15);
    float field = clamp(f * 0.55 + 0.5, 0.0, 1.0);

    float centerGlow = exp(-radial * radial * 1.65);
    silkCol = mix(u_c0, u_c1 * 0.90, smoothstep(0.18, 0.82, field));
    silkCol = mix(silkCol, u_c2 * 0.90, smoothstep(0.28, 0.90, q.x * 0.5 + 0.5) * 0.66);
    silkCol += u_c1 * centerGlow * (0.20 + u_breath * 0.07) * u_intensity;
    silkCol += u_c3 * pow(smoothstep(0.56, 1.0, field), 2.4) * (0.13 + u_breath * 0.05) * u_intensity;
    silkCol += ribbonTint * ribbonSheen * 0.22;
    silkCol = mix(u_c0 * 0.58, silkCol, 0.46 + vignette * 0.54);
    silkCol = silkCol / (1.0 + silkCol * 0.27);
  }

  // MODE 1: True Apple Music 4-lobe counter-rotating blurred cover cloud mesh
  vec3 appleCol = vec3(0.0);
  if (u_modeMix > 0.002) {
    vec2 ptrOffset = -ribbonFlow * 0.42;
    vec2 uv1 = rotUV(uv + ptrOffset, vec2(0.5, 0.5), t * 0.24, 0.74);

    vec2 c2Pos = vec2(0.34 + 0.12 * cos(t * 0.34), 0.62 + 0.10 * sin(t * 0.27));
    vec2 uv2 = rotUV(uv + ptrOffset, c2Pos, -t * 0.38, 0.62);
    float w2 = smoothstep(0.95, 0.12, length((uv - c2Pos) * vec2(aspect * 0.75, 1.0)));

    vec2 c3Pos = vec2(0.68 - 0.12 * sin(t * 0.30), 0.36 + 0.11 * cos(t * 0.25));
    vec2 uv3 = rotUV(uv + ptrOffset, c3Pos, t * 0.44, 0.64);
    float w3 = smoothstep(0.95, 0.12, length((uv - c3Pos) * vec2(aspect * 0.75, 1.0)));

    vec2 c4Pos = vec2(0.48 + 0.09 * sin(t * 0.42), 0.50 - 0.09 * cos(t * 0.36));
    vec2 uv4 = rotUV(uv + ptrOffset, c4Pos, -t * 0.31, 0.54);
    float w4 = smoothstep(0.85, 0.08, length((uv - c4Pos) * vec2(aspect * 0.72, 1.0))) * (0.68 + u_breath * 0.25);

    vec3 l1 = sampleCover(uv1);
    vec3 l2 = sampleCover(uv2);
    vec3 l3 = sampleCover(uv3);
    vec3 l4 = sampleCover(uv4);

    appleCol = l1;
    appleCol = mix(appleCol, l2, w2 * 0.56);
    appleCol = mix(appleCol, l3, w3 * 0.52);
    appleCol = mix(appleCol, l4, w4 * 0.42);

    appleCol = mix(appleCol, mix(u_c0, u_c1, 0.45), 0.15);
    appleCol = mix(u_c0 * 0.62, appleCol, 0.52 + vignette * 0.48);
    appleCol += ribbonTint * ribbonSheen * 0.16;
    appleCol = appleCol / (1.0 + appleCol * 0.28);
  }

  vec3 finalCol = mix(silkCol, appleCol, smoothstep(0.0, 1.0, u_modeMix));
  finalCol *= u_dim;
  // 3-instruction Interleaved Gradient Noise micro-dither replaces DOM film-grain overlay
  float ign = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
  finalCol += (ign - 0.5) * (3.5 / 255.0);

  gl_FragColor = vec4(finalCol, 1.0);
}
`;
}

function compileShader(gl: WebGLRenderingContext, type: number, source: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

function buildAppleBlurCanvas(
  img: HTMLImageElement | null,
  fallbackPalette: PaletteColors,
): HTMLCanvasElement {
  const size = 96;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return canvas;

  if (img) {
    ctx.save();
    try {
      ctx.filter = 'saturate(1.25) blur(11px)';
      ctx.drawImage(img, -16, -16, size + 32, size + 32);
      ctx.filter = 'saturate(1.18) blur(7px)';
      ctx.globalAlpha = 0.6;
      ctx.drawImage(img, -10, -10, size + 20, size + 20);
      ctx.filter = 'none';
    } catch {
      ctx.drawImage(img, 0, 0, size, size);
    }
    ctx.restore();
    // Subtle deep velvet veil so white foreground text & lyrics always pop cleanly
    ctx.fillStyle = 'rgba(8, 8, 12, 0.14)';
    ctx.fillRect(0, 0, size, size);
  } else {
    const grad = ctx.createRadialGradient(
      size * 0.42,
      size * 0.44,
      6,
      size * 0.5,
      size * 0.5,
      size * 0.85,
    );
    grad.addColorStop(0, fallbackPalette[1]);
    grad.addColorStop(0.52, fallbackPalette[2]);
    grad.addColorStop(1, fallbackPalette[0]);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
  }

  return canvas;
}

function createGlTexture(gl: WebGLRenderingContext, sourceCanvas: HTMLCanvasElement): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
  return tex;
}

function uploadCanvasToTexture(
  gl: WebGLRenderingContext,
  tex: WebGLTexture,
  sourceCanvas: HTMLCanvasElement,
) {
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sourceCanvas);
}

export function FluidSoundCanvas({
  palette,
  coverUrl,
  bgMode = 'fluid',
  dim = 1.0,
  intensity = 1.0,
  interactive = true,
  onFirstInteract,
  snapModeRef,
}: FluidSoundCanvasProps) {
  const glCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapModeRefHolder = useRef(snapModeRef);
  snapModeRefHolder.current = snapModeRef;
  const targetPaletteRef = useRef<[number, number, number][]>(palette.map(hexToRgb));
  const currentPaletteRef = useRef<[number, number, number][]>(palette.map(hexToRgb));
  const paletteRef = useRef<PaletteColors>(palette);
  const intensityRef = useRef(intensity);
  const targetModeMixRef = useRef(bgMode === 'apple-blur' ? 1 : 0);
  const targetDimRef = useRef(dim);
  const interactiveRef = useRef(interactive);
  const onFirstInteractRef = useRef(onFirstInteract);
  const interactedRef = useRef(false);

  const swapTextureRef = useRef<((canvas: HTMLCanvasElement) => void) | null>(null);
  const fallbackCoverRef = useRef<HTMLCanvasElement | null>(null);
  const coverUrlRef = useRef<string | undefined>(coverUrl);

  useEffect(() => {
    paletteRef.current = palette;
    targetPaletteRef.current = palette.map(hexToRgb);
    if (!coverUrlRef.current) {
      const gradCanvas = buildAppleBlurCanvas(null, palette);
      fallbackCoverRef.current = gradCanvas;
      swapTextureRef.current?.(gradCanvas);
    }
  }, [palette]);

  useEffect(() => {
    targetModeMixRef.current = bgMode === 'apple-blur' ? 1 : 0;
  }, [bgMode]);

  useEffect(() => {
    targetDimRef.current = dim;
  }, [dim]);

  useEffect(() => {
    intensityRef.current = intensity;
  }, [intensity]);

  useEffect(() => {
    interactiveRef.current = interactive;
  }, [interactive]);

  useEffect(() => {
    onFirstInteractRef.current = onFirstInteract;
  }, [onFirstInteract]);

  // Crossfade blurred cover texture without ever restarting WebGL
  useEffect(() => {
    coverUrlRef.current = coverUrl;
    let cancelled = false;
    const apply = (canvas: HTMLCanvasElement) => {
      if (cancelled) return;
      fallbackCoverRef.current = canvas;
      swapTextureRef.current?.(canvas);
    };

    if (!coverUrl) {
      apply(buildAppleBlurCanvas(null, paletteRef.current));
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => apply(buildAppleBlurCanvas(img, paletteRef.current));
    img.onerror = () => apply(buildAppleBlurCanvas(null, paletteRef.current));
    img.src = getProxiedImageUrl(coverUrl);

    return () => {
      cancelled = true;
    };
  }, [coverUrl]);

  useEffect(() => {
    const glCanvas = glCanvasRef.current;
    if (!glCanvas) return;

    const isCoarseInit = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    const isMobileInit = window.innerWidth < 768 || isCoarseInit;

    const prevInits = Number(glCanvas.dataset.glInits || '0');
    const initCount = prevInits + 1;
    glCanvas.dataset.glInits = String(initCount);
    glCanvas.dataset.glTrailActive = '0';
    const stats = {
      inits: initCount,
      frames: 0,
      phase: 0,
      pointerStrength: 0,
      trailEnergy: 0,
      modeMix: targetModeMixRef.current,
      canvasW: 0,
      canvasH: 0,
      isMobile: isMobileInit,
    };
    (window as unknown as { __FLUID_STATS__?: typeof stats }).__FLUID_STATS__ = stats;

    let gl: WebGLRenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let texA: WebGLTexture | null = null;
    let texB: WebGLTexture | null = null;
    let texMix = 1.0;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};

    const initialBlurCanvas =
      fallbackCoverRef.current || buildAppleBlurCanvas(null, paletteRef.current);
    fallbackCoverRef.current = initialBlurCanvas;

    try {
      gl = (glCanvas.getContext('webgl', {
        alpha: false,
        antialias: false,
        depth: false,
        stencil: false,
        preserveDrawingBuffer: false,
        powerPreference: 'high-performance',
      }) ||
        glCanvas.getContext('experimental-webgl', {
          alpha: false,
          antialias: false,
          depth: false,
          stencil: false,
          preserveDrawingBuffer: false,
          powerPreference: 'high-performance',
        })) as WebGLRenderingContext | null;
      if (gl) {
        const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);
        const fs = compileShader(gl, gl.FRAGMENT_SHADER, buildFragmentShader(isMobileInit ? 3 : 4));
        if (vs && fs) {
          program = gl.createProgram();
          if (program) {
            gl.attachShader(program, vs);
            gl.attachShader(program, fs);
            gl.linkProgram(program);
            if (gl.getProgramParameter(program, gl.LINK_STATUS)) {
              gl.useProgram(program);
              const buf = gl.createBuffer();
              gl.bindBuffer(gl.ARRAY_BUFFER, buf);
              gl.bufferData(
                gl.ARRAY_BUFFER,
                new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
                gl.STATIC_DRAW,
              );
              const loc = gl.getAttribLocation(program, 'a_position');
              gl.enableVertexAttribArray(loc);
              gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

              texA = createGlTexture(gl, initialBlurCanvas);
              texB = createGlTexture(gl, initialBlurCanvas);

              uniforms = {
                res: gl.getUniformLocation(program, 'u_resolution'),
                phase: gl.getUniformLocation(program, 'u_phase'),
                breath: gl.getUniformLocation(program, 'u_breath'),
                intensity: gl.getUniformLocation(program, 'u_intensity'),
                modeMix: gl.getUniformLocation(program, 'u_modeMix'),
                dim: gl.getUniformLocation(program, 'u_dim'),
                hasTrail: gl.getUniformLocation(program, 'u_hasTrail'),
                trailBounds: gl.getUniformLocation(program, 'u_trailBounds'),
                trailPos: gl.getUniformLocation(program, 'u_trailPos[0]') || gl.getUniformLocation(program, 'u_trailPos'),
                trailVel: gl.getUniformLocation(program, 'u_trailVel[0]') || gl.getUniformLocation(program, 'u_trailVel'),
                c0: gl.getUniformLocation(program, 'u_c0'),
                c1: gl.getUniformLocation(program, 'u_c1'),
                c2: gl.getUniformLocation(program, 'u_c2'),
                c3: gl.getUniformLocation(program, 'u_c3'),
                texA: gl.getUniformLocation(program, 'u_texA'),
                texB: gl.getUniformLocation(program, 'u_texB'),
                texMix: gl.getUniformLocation(program, 'u_texMix'),
              };

              if (uniforms.texA) gl.uniform1i(uniforms.texA, 0);
              if (uniforms.texB) gl.uniform1i(uniforms.texB, 1);

              let currentBCanvas: HTMLCanvasElement = initialBlurCanvas;
              swapTextureRef.current = (newCanvas: HTMLCanvasElement) => {
                if (!gl || !texA || !texB) return;
                uploadCanvasToTexture(gl, texA, currentBCanvas);
                uploadCanvasToTexture(gl, texB, newCanvas);
                currentBCanvas = newCanvas;
                texMix = 0.0;
              };
            } else {
              program = null;
            }
          }
        }
      }
    } catch {
      gl = null;
      program = null;
    }

    const fallbackCtx = !program ? glCanvas.getContext('2d') : null;

    let width = window.innerWidth;
    let height = window.innerHeight;

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      const isMobile = width < 768 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const maxPixels = program ? (isMobile ? 310_000 : 360_000) : 260_000;
      const desiredScale = program ? (isMobile ? Math.min(dpr * 0.62, 1.2) : 0.52) : 0.65;
      const areaScale = Math.sqrt(maxPixels / Math.max(1, width * height));
      const glScale = Math.min(desiredScale, areaScale);
      const nextW = Math.max(1, Math.floor(width * glScale));
      const nextH = Math.max(1, Math.floor(height * glScale));
      if (glCanvas.width !== nextW || glCanvas.height !== nextH) {
        glCanvas.width = nextW;
        glCanvas.height = nextH;
        if (gl && program) {
          gl.viewport(0, 0, nextW, nextH);
        }
      }
      stats.canvasW = glCanvas.width;
      stats.canvasH = glCanvas.height;
      stats.isMobile = isMobile;
    };
    resize();
    window.addEventListener('resize', resize);

    const TRAIL_COUNT = 8;
    const trailPosData = new Float32Array(TRAIL_COUNT * 4); // raw (nx, nyGL, str, rad)
    const trailVelData = new Float32Array(TRAIL_COUNT * 2); // raw (vx, vy)
    const trailPosGpuData = new Float32Array(TRAIL_COUNT * 4); // compacted (npX, npY, str, invRad2)
    const trailVelGpuData = new Float32Array(TRAIL_COUNT * 4); // compacted (vx, vy, perpX*swirl, perpY*swirl)
    let wakeHead = 1; // Slot 0 = continuous live cursor head; Slots 1..7 = interpolated wake nodes

    const rawPtr = {
      clientX: width * 0.5,
      clientY: height * 0.5,
      lastEventAt: 0,
      hasInput: false,
      outside: true,
    };

    const head = {
      initialized: false,
      x: 0.5,
      y: 0.5,
      vx: 0,
      vy: 0,
      str: 0,
      rad: 0.056,
      lastEmitX: 0.5,
      lastEmitY: 0.5,
      downSampleX: 0,
      downSampleY: 0,
    };

    const emitWakeNode = (nx: number, nyWebGL: number, vx: number, vy: number, str: number, rad: number) => {
      const idx = wakeHead;
      wakeHead = wakeHead >= TRAIL_COUNT - 1 ? 1 : wakeHead + 1;
      const pOff = idx * 4;
      const vOff = idx * 2;
      trailPosData[pOff] = nx;
      trailPosData[pOff + 1] = nyWebGL;
      trailPosData[pOff + 2] = str;
      trailPosData[pOff + 3] = rad;
      trailVelData[vOff] = vx;
      trailVelData[vOff + 1] = vy;
    };

    const handlePointerMove = (e: PointerEvent) => {
      if (!interactiveRef.current) return;
      rawPtr.clientX = e.clientX;
      rawPtr.clientY = e.clientY;
      rawPtr.lastEventAt = performance.now();
      rawPtr.hasInput = true;
      rawPtr.outside = false;

      if (!interactedRef.current) {
        if (head.downSampleX === 0 && head.downSampleY === 0) {
          head.downSampleX = e.clientX;
          head.downSampleY = e.clientY;
        } else if (Math.hypot(e.clientX - head.downSampleX, e.clientY - head.downSampleY) > 8) {
          interactedRef.current = true;
          onFirstInteractRef.current?.();
        }
      }
    };

    const clearPointer = () => {
      rawPtr.outside = true;
    };

    window.addEventListener('pointermove', handlePointerMove, { passive: true });
    document.documentElement.addEventListener('mouseleave', clearPointer);
    window.addEventListener('pointerleave', clearPointer);
    window.addEventListener('blur', clearPointer);

    let rafId = 0;
    const startTime = performance.now();
    let prevNow = startTime;
    let slowBreath = 0.18;
    let phase = 0;
    let modeMix = targetModeMixRef.current;
    let currentDim = targetDimRef.current;

    let maxTrailStr = 0;
    let sumTrailStr = 0;
    let activeTrailCount = 0;

    // 60-sample frame time telemetry ring buffer (flushed to dataset every 500ms)
    const FRAME_SAMPLES = 60;
    const frameTimes = new Float32Array(FRAME_SAMPLES);
    const frameSortBuf = new Float32Array(FRAME_SAMPLES);
    let frameSampleIdx = 0;
    let frameSampleCount = 0;
    let lastTelemetryAt = startTime;
    let lastRawFrameAt = startTime;

    const drawCurrentFrame = () => {
      const curPal = currentPaletteRef.current;
      if (gl && program && texA && texB) {
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, texA);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, texB);

        gl.uniform2f(uniforms.res, glCanvas.width, glCanvas.height);
        gl.uniform1f(uniforms.phase, phase);
        gl.uniform1f(uniforms.breath, slowBreath);
        gl.uniform1f(uniforms.intensity, intensityRef.current);
        gl.uniform1f(uniforms.modeMix, modeMix);
        gl.uniform1f(uniforms.dim, currentDim);

        let outIdx = 0;
        let minX = 1e9;
        let minY = 1e9;
        let maxX = -1e9;
        let maxY = -1e9;

        if (sumTrailStr > 0.001) {
          const cw = glCanvas.width;
          const ch = glCanvas.height;
          const minDim = Math.max(Math.min(cw, ch), 1);
          const cScaleX = (cw / minDim) * 0.78;
          const cScaleY = (ch / minDim) * 0.78;
          for (let i = 0; i < TRAIL_COUNT; i++) {
            const pOff = i * 4;
            const vOff = i * 2;
            const str = trailPosData[pOff + 2];
            if (str <= 0.0025) continue;

            const rad = Math.max(0.028, trailPosData[pOff + 3]);
            const npX = (trailPosData[pOff] - 0.5) * cScaleX;
            const npY = (trailPosData[pOff + 1] - 0.5) * cScaleY;
            const margin = rad * 2.36;
            if (npX - margin < minX) minX = npX - margin;
            if (npY - margin < minY) minY = npY - margin;
            if (npX + margin > maxX) maxX = npX + margin;
            if (npY + margin > maxY) maxY = npY + margin;

            const gOff = outIdx * 4;
            trailPosGpuData[gOff] = npX;
            trailPosGpuData[gOff + 1] = npY;
            trailPosGpuData[gOff + 2] = str;
            trailPosGpuData[gOff + 3] = 1.0 / (rad * rad);

            const vx = trailVelData[vOff];
            const vy = trailVelData[vOff + 1];
            const vLen = Math.hypot(vx, vy);
            const invLen = vLen > 0.0005 ? 1.0 / vLen : 0;
            const dirX = invLen > 0 ? vx * invLen : 1.0;
            const dirY = invLen > 0 ? vy * invLen : 0.0;
            const swirl = Math.min(0.95, vLen * 5.2 + 0.12);
            trailVelGpuData[gOff] = vx;
            trailVelGpuData[gOff + 1] = vy;
            trailVelGpuData[gOff + 2] = -dirY * swirl;
            trailVelGpuData[gOff + 3] = dirX * swirl;
            outIdx++;
          }
          if (outIdx < TRAIL_COUNT) {
            trailPosGpuData[outIdx * 4 + 2] = 0;
          }
        }

        activeTrailCount = outIdx;
        if (uniforms.hasTrail) gl.uniform1f(uniforms.hasTrail, outIdx > 0 ? 1.0 : 0.0);
        if (outIdx > 0) {
          if (uniforms.trailBounds) gl.uniform4f(uniforms.trailBounds, minX, minY, maxX, maxY);
          if (uniforms.trailPos) gl.uniform4fv(uniforms.trailPos, trailPosGpuData);
          if (uniforms.trailVel) gl.uniform4fv(uniforms.trailVel, trailVelGpuData);
        }

        gl.uniform3f(uniforms.c0, curPal[0][0] / 255, curPal[0][1] / 255, curPal[0][2] / 255);
        gl.uniform3f(uniforms.c1, curPal[1][0] / 255, curPal[1][1] / 255, curPal[1][2] / 255);
        gl.uniform3f(uniforms.c2, curPal[2][0] / 255, curPal[2][1] / 255, curPal[2][2] / 255);
        gl.uniform3f(uniforms.c3, curPal[3][0] / 255, curPal[3][1] / 255, curPal[3][2] / 255);
        gl.uniform1f(uniforms.texMix, texMix);
        gl.drawArrays(gl.TRIANGLES, 0, 6);
      } else if (fallbackCtx) {
        const w2 = glCanvas.width;
        const h2 = glCanvas.height;
        fallbackCtx.fillStyle = `rgb(${(curPal[0][0] * currentDim) | 0},${(curPal[0][1] * currentDim) | 0},${(curPal[0][2] * currentDim) | 0})`;
        fallbackCtx.fillRect(0, 0, w2, h2);

        if (modeMix > 0.02 && fallbackCoverRef.current) {
          fallbackCtx.save();
          fallbackCtx.globalAlpha = modeMix * 0.75 * currentDim;
          fallbackCtx.drawImage(fallbackCoverRef.current, -w2 * 0.1, -h2 * 0.1, w2 * 1.2, h2 * 1.2);
          fallbackCtx.restore();
        }
        if (modeMix < 0.98) {
          const cx = w2 * (0.45 + 0.14 * Math.sin(phase * 1.4));
          const cy = h2 * (0.46 + 0.12 * Math.cos(phase * 1.1));
          const g1 = fallbackCtx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(w2, h2) * 0.65);
          g1.addColorStop(
            0,
            `rgba(${curPal[1][0] | 0},${curPal[1][1] | 0},${curPal[1][2] | 0},${(0.45 + slowBreath * 0.12) * (1 - modeMix) * currentDim})`,
          );
          g1.addColorStop(1, 'rgba(0,0,0,0)');
          fallbackCtx.fillStyle = g1;
          fallbackCtx.fillRect(0, 0, w2, h2);
        }
      }
    };

    const frame = (now: number) => {
      const rawDtMs = Math.max(0.5, now - lastRawFrameAt);
      lastRawFrameAt = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - prevNow) * 0.001));
      prevNow = now;
      const t = (now - startTime) * 0.001;

      const metrics = audioEngine.getFrequencyMetrics(t);
      const targetEnergy = Math.min(1, metrics.energy * 0.85);
      slowBreath += (targetEnergy - slowBreath) * Math.min(1, dt * 0.55);
      phase += dt * (0.145 + slowBreath * 0.045);

      const cur = currentPaletteRef.current;
      const tgt = targetPaletteRef.current;
      const palLerp = Math.min(1, dt * 3.2);
      for (let i = 0; i < 4; i++) {
        cur[i][0] += (tgt[i][0] - cur[i][0]) * palLerp;
        cur[i][1] += (tgt[i][1] - cur[i][1]) * palLerp;
        cur[i][2] += (tgt[i][2] - cur[i][2]) * palLerp;
      }

      // Smoothly cross-dissolve between Silk Fluid (0) and Apple Music Blurred Mesh (1)
      modeMix += (targetModeMixRef.current - modeMix) * Math.min(1, dt * 4.5);
      if (Math.abs(targetModeMixRef.current - modeMix) < 0.001) {
        modeMix = targetModeMixRef.current;
      }

      currentDim += (targetDimRef.current - currentDim) * Math.min(1, dt * 4.5);

      if (texMix < 1.0) {
        texMix = Math.min(1.0, texMix + dt * 1.6);
      }

      // Vsync-locked continuous live cursor head (Slot 0) + interpolated wake (Slots 1..7)
      const pointerLive = rawPtr.hasInput && !rawPtr.outside && now - rawPtr.lastEventAt < 85;
      if (rawPtr.hasInput) {
        const targetX = rawPtr.clientX / Math.max(1, width);
        const targetY = 1 - rawPtr.clientY / Math.max(1, height);

        if (!head.initialized) {
          head.x = targetX;
          head.y = targetY;
          head.lastEmitX = targetX;
          head.lastEmitY = targetY;
          head.initialized = true;
        }

        const follow = 1 - Math.exp(-dt * 36);
        const nextX = head.x + (targetX - head.x) * follow;
        const nextY = head.y + (targetY - head.y) * follow;
        const invDt = 1 / Math.max(dt, 0.004);
        const instVx = (nextX - head.x) * invDt * 0.032;
        const instVy = (nextY - head.y) * invDt * 0.032;
        const velSmooth = Math.min(1, dt * 24);
        head.vx = Math.max(-0.22, Math.min(0.22, head.vx + (instVx - head.vx) * velSmooth));
        head.vy = Math.max(-0.22, Math.min(0.22, head.vy + (instVy - head.vy) * velSmooth));
        const speedPx =
          Math.hypot((nextX - head.x) * width, (nextY - head.y) * height) * (0.01667 * invDt);

        head.x = nextX;
        head.y = nextY;

        if (pointerLive && speedPx > 0.3) {
          const targetStr = Math.min(0.60, 0.16 + speedPx / 40);
          head.str += (targetStr - head.str) * Math.min(1, dt * 26);
          head.rad = 0.056 + Math.min(0.026, speedPx / 850);
          trailPosData[0] = head.x;
          trailPosData[1] = head.y;
          trailPosData[2] = head.str;
          trailPosData[3] = head.rad;
          trailVelData[0] = head.vx;
          trailVelData[1] = head.vy;

          const segDist = Math.hypot(head.x - head.lastEmitX, head.y - head.lastEmitY);
          if (segDist >= 0.011) {
            const steps = segDist > 0.028 ? 2 : 1;
            const nodeStr = Math.min(0.74, 0.30 + speedPx / 44);
            for (let s = 1; s <= steps; s++) {
              const frac = s / steps;
              emitWakeNode(
                head.lastEmitX + (head.x - head.lastEmitX) * frac,
                head.lastEmitY + (head.y - head.lastEmitY) * frac,
                head.vx,
                head.vy,
                nodeStr,
                head.rad,
              );
            }
            head.lastEmitX = head.x;
            head.lastEmitY = head.y;
          }
        } else {
          // Decay Slot 0 smoothly and advect as it melts so zero stationary dot ever lingers
          head.str *= Math.pow(0.06, dt);
          if (head.str < 0.0025) {
            head.str = 0;
            trailPosData[2] = 0;
          } else {
            trailPosData[0] += trailVelData[0] * dt * 0.38;
            trailPosData[1] += trailVelData[1] * dt * 0.38;
            trailVelData[0] *= Math.pow(0.18, dt);
            trailVelData[1] *= Math.pow(0.18, dt);
            trailPosData[2] = head.str;
            trailPosData[3] = Math.min(0.22, trailPosData[3] + dt * 0.045);
          }
          if (!pointerLive) {
            head.lastEmitX = head.x;
            head.lastEmitY = head.y;
          }
        }
      }

      // Advect, diffuse, and melt wake nodes (Slots 1..7)
      const velDecay = Math.pow(0.18, dt);
      const strDecay = Math.pow(0.12, dt);
      maxTrailStr = trailPosData[2];
      sumTrailStr = trailPosData[2];
      for (let i = 1; i < TRAIL_COUNT; i++) {
        const pOff = i * 4;
        const vOff = i * 2;
        const str = trailPosData[pOff + 2];
        if (str <= 0) continue;

        const vx = trailVelData[vOff];
        const vy = trailVelData[vOff + 1];
        trailPosData[pOff] += vx * dt * 0.38;
        trailPosData[pOff + 1] += vy * dt * 0.38;
        trailVelData[vOff] = vx * velDecay;
        trailVelData[vOff + 1] = vy * velDecay;
        trailPosData[pOff + 3] = Math.min(0.22, trailPosData[pOff + 3] + dt * 0.045);

        const nextStr = str * strDecay;
        if (nextStr < 0.0025) {
          trailPosData[pOff + 2] = 0;
        } else {
          trailPosData[pOff + 2] = nextStr;
          if (nextStr > maxTrailStr) maxTrailStr = nextStr;
          sumTrailStr += nextStr;
        }
      }

      drawCurrentFrame();

      stats.frames += 1;
      stats.phase = phase;
      stats.pointerStrength = maxTrailStr;
      stats.trailEnergy = sumTrailStr;
      stats.modeMix = modeMix;

      if (rawDtMs < 250) {
        frameTimes[frameSampleIdx] = rawDtMs;
        frameSampleIdx = (frameSampleIdx + 1) % FRAME_SAMPLES;
        if (frameSampleCount < FRAME_SAMPLES) frameSampleCount++;
      }
      if (now - lastTelemetryAt >= 500 && frameSampleCount > 0) {
        lastTelemetryAt = now;
        let sumMs = 0;
        for (let i = 0; i < frameSampleCount; i++) {
          const ft = frameTimes[i];
          frameSortBuf[i] = ft;
          sumMs += ft;
        }
        const slice = frameSortBuf.subarray(0, frameSampleCount);
        slice.sort();
        const avgMs = sumMs / frameSampleCount;
        const p95Idx = Math.min(frameSampleCount - 1, Math.floor(frameSampleCount * 0.95));
        glCanvas.dataset.glFps = (1000 / Math.max(1, avgMs)).toFixed(1);
        glCanvas.dataset.glP95Ms = slice[p95Idx].toFixed(1);
        glCanvas.dataset.glTrailActive = activeTrailCount > 0 ? '1' : '0';
      } else {
        const activeFlag = activeTrailCount > 0 ? '1' : '0';
        if (glCanvas.dataset.glTrailActive !== activeFlag) {
          glCanvas.dataset.glTrailActive = activeFlag;
        }
      }

      rafId = requestAnimationFrame(frame);
    };

    const syncCanvas = glCanvas as HTMLCanvasElement & { __renderSyncFrame?: () => void };
    syncCanvas.__renderSyncFrame = drawCurrentFrame;

    if (snapModeRefHolder.current) {
      snapModeRefHolder.current.current = (nextMode: BackgroundVisualMode) => {
        const nextMix = nextMode === 'apple-blur' ? 1 : 0;
        targetModeMixRef.current = nextMix;
        modeMix = nextMix;
        stats.modeMix = nextMix;
        drawCurrentFrame();
      };
    }

    let paused = document.hidden;
    const handleVisibilityChange = () => {
      if (document.hidden) {
        paused = true;
        cancelAnimationFrame(rafId);
        rafId = 0;
      } else if (paused) {
        paused = false;
        const resumeAt = performance.now();
        prevNow = resumeAt;
        lastRawFrameAt = resumeAt;
        rafId = requestAnimationFrame(frame);
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    if (!paused) {
      rafId = requestAnimationFrame(frame);
    }

    return () => {
      swapTextureRef.current = null;
      delete syncCanvas.__renderSyncFrame;
      if (snapModeRefHolder.current) {
        snapModeRefHolder.current.current = null;
      }
      cancelAnimationFrame(rafId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('resize', resize);
      window.removeEventListener('pointermove', handlePointerMove);
      document.documentElement.removeEventListener('mouseleave', clearPointer);
      window.removeEventListener('pointerleave', clearPointer);
      window.removeEventListener('blur', clearPointer);
    };
  }, []);

  return (
    <div className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#060609]">
      <canvas ref={glCanvasRef} className="block h-full w-full" />
    </div>
  );
}
