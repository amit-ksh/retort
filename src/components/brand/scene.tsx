"use client";

import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { ART, toRgb } from "./palette";

// Draws a painting at true pixel size, moves it, and dithers it to the brand
// palette every frame. One canvas pixel is one art pixel, so even a full-screen
// scene shades only about 130,000 pixels, twelve times a second.

const BLOCK = 3; // CSS pixels per art pixel
const FPS = 12;

const VERTEX = `attribute vec2 p; void main(){ gl_Position = vec4(p, 0., 1.); }`;
const FRAGMENT = `
precision highp float;
uniform sampler2D art;
uniform vec2 size;
uniform vec2 focus;
uniform float aspect, time, horizon, level, drift, rain;
uniform vec3 rgb[14];
uniform vec3 lab[14];

float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y);
}
vec3 toLab(vec3 c){
  c = pow(max(c, 0.), vec3(2.2));
  vec3 m = vec3(dot(c, vec3(.4122, .5363, .0514)), dot(c, vec3(.2119, .6807, .1074)), dot(c, vec3(.0883, .2817, .63)));
  m = pow(m, vec3(1./3.));
  return vec3(dot(m, vec3(.2105, .7936, -.0041)), dot(m, vec3(1.978, -2.4286, .4506)) * 1.25, dot(m, vec3(.0259, .7828, -.8087)) * 1.25);
}
float bayer(vec2 g){
  vec2 a = mod(g, 2.), b = mod(floor(g / 2.), 2.);
  float lo = mod(2.*a.x + 3.*a.y - 4.*a.x*a.y + 4., 4.);
  float hi = mod(2.*b.x + 3.*b.y - 4.*b.x*b.y + 4., 4.);
  return (4.*lo + hi) / 16. + 1./32.;
}
vec2 cover(vec2 uv){
  float view = size.x / size.y;
  vec2 s = view > aspect ? vec2(1., aspect / view) : vec2(view / aspect, 1.);
  return uv * s + (1. - s) * focus;
}
vec3 clouds(vec2 q){
  vec2 w = vec2(noise(q*5. + time*.05), noise(q*5. + 9. - time*.04)) - .5;
  return texture2D(art, clamp(q + w*.014, .002, .998)).rgb;
}
void main(){
  vec2 g = floor(gl_FragCoord.xy);
  vec2 uv = vec2((g.x + .5) / size.x, 1. - (g.y + .5) / size.y);
  vec3 c;
  if (level >= 0.) {
    // Reservoir: the waterline sits at a value from the data.
    float top = 1. - level + .008 * sin(uv.x*9. + time*.9) + .005 * sin(uv.x*23. - time*1.3);
    float slide = .06 * sin(time * .03);
    if (uv.y < top) c = clouds(cover(uv) * vec2(.86, .8) + vec2(.07 + slide, .06));
    else {
      float d = uv.y - top;
      vec2 r = vec2(uv.x + sin(uv.y*90. + time*1.6) * (.004 + d*.03), max(top - d*1.3, 0.));
      vec3 m = clouds(cover(r) * vec2(.86, .8) + vec2(.07 + slide, .06));
      float lum = dot(m, vec3(.3, .5, .2));
      c = mix(vec3(.02, .2, .19), vec3(.08, .64, .5), lum * 1.1 - d*.5);
      c += .22 * smoothstep(.62, .9, noise(vec2(uv.x*14., uv.y*70. - time*.5)));
      if (d < 2.5 / size.y) c = vec3(.65, .94, .82);
    }
  } else {
    vec2 q = cover(uv);
    if (q.y > horizon) {
      float d = q.y - horizon;
      q.x += sin(q.y*150. + time*1.5) * (.0008 + d*.004) + (noise(vec2(q.x*8., q.y*60. - time*.6)) - .5) * d*.02;
      c = texture2D(art, clamp(q, .002, .998)).rgb;
    } else {
      c = texture2D(art, q).rgb;
      // Only warm pixels drift, so hills and trees hold still.
      if (drift > 0. && c.r > c.b + .18 && q.y < horizon - .13) c = clouds(q);
      if (rain > 0. && uv.y > .22) {
        float col = floor(g.x / 2.);
        float y = fract(uv.y * 1.4 - time * (.5 + hash(vec2(col, 3.)) * .5) + hash(vec2(col, 7.)) * 9.);
        if (hash(vec2(col, 1.)) > .7 && y > .93) c = mix(c, vec3(.65, .94, .82), .7);
      }
    }
    c = (c - .5) * 1.04 + .5;
  }
  vec3 v = toLab(c);
  float best = 9.; vec3 a = lab[0], ca = rgb[0];
  for (int i = 0; i < 14; i++) { vec3 e = v - lab[i]; float d = dot(e, e * vec3(1.4, 1., 1.)); if (d < best) { best = d; a = lab[i]; ca = rgb[i]; } }
  float pick = 9., mixAmount = 0.; vec3 cb = ca;
  for (int i = 0; i < 14; i++) {
    vec3 s = lab[i] - a; float n = dot(s, s);
    if (n < 1e-5) continue;
    float f = clamp(dot(v - a, s) / n, 0., .5);
    vec3 e = v - (a + f*s); float d = dot(e, e) + n*.02;
    if (d < pick) { pick = d; mixAmount = f; cb = rgb[i]; }
  }
  gl_FragColor = vec4(mixAmount > bayer(g) ? cb : ca, 1.);
}`;

function lab([r, g, b]: number[]) {
  const [x, y, z] = [r, g, b].map((n) => (n / 255) ** 2.2);
  const l = Math.cbrt(0.4122 * x + 0.5363 * y + 0.0514 * z);
  const m = Math.cbrt(0.2119 * x + 0.6807 * y + 0.1074 * z);
  const s = Math.cbrt(0.0883 * x + 0.2817 * y + 0.63 * z);
  return [
    0.2105 * l + 0.7936 * m - 0.0041 * s,
    (1.978 * l - 2.4286 * m + 0.4506 * s) * 1.25,
    (0.0259 * l + 0.7828 * m - 0.8087 * s) * 1.25,
  ];
}

// Where the water starts in each painting. Below it, pixels ripple.
const HORIZON = { hero: 0.735, rain: 0.615, lake: 0.615, clouds: 1 };

type Props = {
  name: keyof typeof HORIZON;
  /** 0 to 1. Fills the scene with water up to this height. */
  level?: number;
  focus?: [number, number];
  className?: string;
};

export function Scene({ name, level = -1, focus = [0.5, 0.5], className }: Props) {
  const ref = useRef<HTMLCanvasElement>(null);
  const target = useRef(level);
  const [near, setNear] = useState(false);
  const [fx, fy] = focus;
  useEffect(() => {
    target.current = level;
  }, [level]);

  // Compiling the shader holds up the page, so a scene waits until it is almost in view.
  useEffect(() => {
    const sight = new IntersectionObserver(([entry]) => entry.isIntersecting && setNear(true), { rootMargin: "400px" });
    sight.observe(ref.current!);
    return () => sight.disconnect();
  }, []);

  useEffect(() => {
    if (!near) return;
    const canvas = ref.current!;
    const gl = canvas.getContext("webgl", { antialias: false, powerPreference: "low-power" });
    if (!gl) return; // The still image underneath stays visible.
    const program = gl.createProgram()!;
    for (const [type, source] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const corner = gl.getAttribLocation(program, "p");
    gl.enableVertexAttribArray(corner);
    gl.vertexAttribPointer(corner, 2, gl.FLOAT, false, 0, 0);
    const at = (n: string) => gl.getUniformLocation(program, n);
    const colors = ART.map(toRgb);
    gl.uniform3fv(at("rgb"), colors.flatMap((c) => c.map((n) => n / 255)));
    gl.uniform3fv(at("lab"), colors.flatMap(lab));
    gl.uniform1f(at("horizon"), HORIZON[name]);
    gl.uniform1f(at("drift"), name === "lake" ? 0 : 1);
    gl.uniform1f(at("rain"), name === "rain" ? 1 : 0);
    gl.uniform2f(at("focus"), fx, fy);
    const uSize = at("size");
    const uTime = at("time");
    const uLevel = at("level");

    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    let ready = false;
    let visible = true;
    let frame = 0;
    let last = -Infinity;
    let shown = target.current < 0 ? -1 : still.matches ? target.current : 0;

    const draw = (ms: number) => {
      if (target.current >= 0) shown += (target.current - shown) * (still.matches ? 1 : 0.12);
      gl.uniform1f(uTime, ms / 1000);
      gl.uniform1f(uLevel, shown);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      canvas.style.opacity = "1";
    };
    const loop = (ms: number) => {
      frame = 0;
      if (!ready) return;
      if (ms - last >= 1000 / FPS) {
        last = ms;
        draw(ms);
      }
      if (visible && !still.matches) frame = requestAnimationFrame(loop);
    };
    const wake = () => {
      last = -Infinity;
      if (!frame) frame = requestAnimationFrame(loop);
    };

    const image = new Image();
    image.onload = () => {
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
      for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
      for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
      gl.uniform1f(at("aspect"), image.width / image.height);
      ready = true;
      wake();
    };
    image.src = `/art/${name}-live.webp`;

    const resize = new ResizeObserver(([entry]) => {
      const w = Math.ceil(entry.contentRect.width / BLOCK);
      const h = Math.ceil(entry.contentRect.height / BLOCK);
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${w * BLOCK}px`;
      canvas.style.height = `${h * BLOCK}px`;
      gl.viewport(0, 0, w, h);
      gl.uniform2f(uSize, w, h);
      wake();
    });
    resize.observe(canvas.parentElement!);
    const sight = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      if (visible) wake();
    });
    sight.observe(canvas);
    still.addEventListener("change", wake);
    return () => {
      cancelAnimationFrame(frame);
      image.onload = null;
      resize.disconnect();
      sight.disconnect();
      still.removeEventListener("change", wake);
    };
  }, [near, name, fx, fy]);

  return (
    <div className={cn("absolute inset-0 overflow-hidden bg-deep", className)} aria-hidden>
      <Art name={name} focus={focus} className="absolute inset-0 size-full" eager />
      <canvas ref={ref} className="pixels absolute top-0 left-0 max-w-none opacity-0 transition-opacity duration-500" />
    </div>
  );
}

const SIZES = { hero: [512, 288], lake: [512, 288], clouds: [420, 280], rain: [420, 280], still: [320, 400] } as const;

export function Art({
  name,
  focus = [0.5, 0.5],
  className,
  eager,
}: {
  name: keyof typeof SIZES;
  focus?: [number, number];
  className?: string;
  eager?: boolean;
}) {
  const [width, height] = SIZES[name];
  return (
    // A plain img: next/image would resample the pixels and blur the dither.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={`/art/${name}.png`}
      width={width}
      height={height}
      alt=""
      loading={eager ? "eager" : "lazy"}
      className={cn("pixels object-cover", className)}
      style={{ objectPosition: `${focus[0] * 100}% ${focus[1] * 100}%` }}
    />
  );
}
