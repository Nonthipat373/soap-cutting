// The soap's surface: colour, soft veins, the pressed-in name, and dark grooves.
import { CanvasTexture, Color, MeshPhysicalMaterial, SRGBColorSpace, Vector3 } from 'three';
import { K } from './soap.js';

const DOTS = 79; // stamp pixels per soap unit

export function soapLook() {
  const shared = {
    uBase: { value: new Color() },
    uVein: { value: new Color() },
    uSize: { value: new Vector3() }, // width, height, and how far forward the stamp starts
    uStamp: { value: null },
  };
  // Where the knife would go in: x, y, and 1 = downward, 2 = sideways, 0 = nowhere.
  const aim = { uAim: { value: new Vector3() } };

  const material = (standing) => {
    const m = new MeshPhysicalMaterial({ roughness: 0.42, clearcoat: 0.3, clearcoatRoughness: 0.42 });
    m.customProgramCacheKey = () => `soap${standing}`;
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, shared, standing ? aim : {});
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec3 home; attribute float cap; attribute float run;
          varying vec3 vHome; varying float vCap; varying float vRun;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vHome = home; vCap = cap; vRun = run;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform vec3 uBase, uVein, uSize; uniform sampler2D uStamp; uniform mat3 normalMatrix;
          ${standing ? 'uniform vec3 uAim;' : ''}
          varying vec3 vHome; varying float vCap; varying float vRun;
          float rough1(float x) {
            float i = floor(x), f = fract(x);
            return mix(fract(sin(i * 91.7) * 4375.5), fract(sin((i + 1.0) * 91.7) * 4375.5), f * f * (3.0 - 2.0 * f));
          }
          float stamp(vec2 p) { return texture2D(uStamp, vec2(p.x / uSize.x + 0.5, p.y / uSize.y)).r; }
          float line(float d, float px, float w) { return 1.0 - smoothstep(w, w + max(px * 1.3, 0.02), abs(d)); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 P = vHome;
          float px = length(fwidth(P.xy));
          float swirl = sin(P.x * 0.55 + P.y * 0.8 + P.z * 0.5 + 1.7 * sin(P.y * 0.5 - P.x * 0.27 + P.z * 0.35));
          swirl = 0.7 * swirl + 0.3 * sin(P.x * 1.4 - P.y * 1.1 + 2.0 * swirl);
          vec3 tone = mix(uBase, uVein, smoothstep(0.05, 0.95, swirl) * 0.6);
          bool face = vCap < 0.5 && P.z > uSize.z;
          float press = stamp(P.xy);
          if (face) tone *= 1.0 - 0.1 * press;
          if (vCap > 0.5) {
            // freshly cut: paler, with faint streaks left by the blade
            tone = tone * 0.93 + 0.07;
            tone *= 0.965 + 0.05 * rough1(vRun * 9.0) + 0.025 * rough1(vRun * 31.0);
          }
          if (vCap > 1.5) tone = uBase * 0.3;
          ${standing ? `if (uAim.z > 0.5 && vCap < 0.5) {
            vec2 off = P.xy - uAim.xy;
            float mark = uAim.z < 1.5 ? line(off.x, px, 0.012) : line(off.y, px, 0.012);
            tone *= 1.0 - 0.4 * mark * (1.0 - smoothstep(0.5, 1.7, length(off)));
          }` : ''}
          diffuseColor.rgb = tone;`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          vec2 e = vec2(0.045, 0.0);
          vec2 slope = vec2(stamp(P.xy + e.xy) - stamp(P.xy - e.xy), stamp(P.xy + e.yx) - stamp(P.xy - e.yx));
          if (face) normal = normalize(normal + normalMatrix * vec3(slope * 0.75, 0.0));`);
    };
    return m;
  };

  const canvas = document.createElement('canvas');
  const paint = canvas.getContext('2d');
  shared.uStamp.value = new CanvasTexture(canvas);
  shared.uStamp.value.anisotropy = 8;

  return {
    standing: material(true),
    loose: material(false),
    aim: aim.uAim.value,
    set({ name, base, vein }, form) {
      shared.uBase.value.set(base);
      shared.uVein.value.set(vein);
      shared.uSize.value.set(form.W, form.H, form.face);
      const [w, h] = [Math.round(form.W * DOTS), Math.round(form.H * DOTS)];
      if (canvas.width !== w || canvas.height !== h) {
        Object.assign(canvas, { width: w, height: h });
        shared.uStamp.value.dispose(); // its size on the graphics card is fixed
      }
      paint.fillStyle = '#000';
      paint.fillRect(0, 0, w, h);
      paint.strokeStyle = paint.fillStyle = '#fff';
      paint.lineWidth = 9;
      paint.lineJoin = 'round';
      paint.beginPath();
      for (const ring of form.frame) {
        ring.forEach((p, k) => paint[k ? 'lineTo' : 'moveTo']((p.X / K + form.W / 2) * DOTS, h - (p.Y / K) * DOTS));
        paint.closePath();
      }
      paint.stroke();
      paint.textAlign = 'center';
      paint.textBaseline = 'middle';
      const { label } = form;
      let size = label.h * DOTS;
      const font = () => (paint.font = `700 ${size}px "Sukhumvit Set", "Noto Sans Thai", "Leelawadee UI", Thonburi, sans-serif`);
      font();
      while (paint.measureText(name).width > label.w * DOTS) (size -= 4), font();
      paint.fillText(name, w / 2 + (label.x ?? 0) * DOTS, h - label.y * DOTS);
      shared.uStamp.value.needsUpdate = true;
    },
  };
}

export function woodTexture() {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d');
  g.fillStyle = '#c3925f';
  g.fillRect(0, 0, 1024, 512);
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 150; i++) {
    const y = r() * 512;
    g.strokeStyle = r() < 0.6 ? `rgba(110,66,30,${0.05 + r() * 0.12})` : `rgba(255,226,180,${0.05 + r() * 0.1})`;
    g.lineWidth = 1 + r() * 5;
    g.beginPath();
    g.moveTo(-10, y);
    g.bezierCurveTo(300, y + (r() - 0.5) * 26, 700, y + (r() - 0.5) * 26, 1034, y + (r() - 0.5) * 12);
    g.stroke();
  }
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}
