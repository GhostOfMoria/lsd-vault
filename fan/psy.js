// The liquid light background (WebGL). Pulses gently while music plays.
// Never flashes: the pulse is one slow swell per second, and calm mode slows and softens everything.
const PALETTES = {
  Nebula: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 1], [0, 0.33, 0.67]],
  Acid: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 1, 0.5], [0.8, 0.9, 0.3]],
  Sunset: [[0.5, 0.5, 0.5], [0.5, 0.5, 0.5], [1, 0.7, 0.4], [0, 0.15, 0.2]]
};

const FS = [
  '#ifdef GL_FRAGMENT_PRECISION_HIGH', 'precision highp float;', '#else', 'precision mediump float;', '#endif',
  'uniform vec2 r;uniform float t;uniform float e;uniform float k;',
  'uniform vec3 pa;uniform vec3 pb;uniform vec3 pc;uniform vec3 pd;',
  'float hs(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}',
  'float ns(vec2 p){vec2 i=floor(p);vec2 f=fract(p);f=f*f*(3.-2.*f);',
  'return mix(mix(hs(i),hs(i+vec2(1.,0.)),f.x),mix(hs(i+vec2(0.,1.)),hs(i+vec2(1.,1.)),f.x),f.y);}',
  'float fb(vec2 p){float v=0.;float a=.5;for(int i=0;i<5;i++){v+=a*ns(p);p=p*2.03+vec2(1.7,9.2);a*=.5;}return v;}',
  'void main(){',
  ' vec2 uv=(gl_FragCoord.xy-.5*r)/min(r.x,r.y);',
  ' float T=t*.1;float rad=length(uv);',
  ' float c=cos(T*.7);float s=sin(T*.7);uv=mat2(c,-s,s,c)*uv;uv*=1.-.06*e;',
  ' vec2 q=vec2(fb(uv*1.5+T),fb(uv*1.5-T+5.2));',
  ' vec2 w=vec2(fb(uv*1.5+3.*q+vec2(1.7,9.2)+T*1.3),fb(uv*1.5+3.*q+vec2(8.3,2.8)-T));',
  ' float f=fb(uv*1.5+3.5*w);',
  ' float band=f*2.6+rad*.5-T*1.5+e*.2;',
  ' vec3 col=pa+pb*cos(6.28318*(pc*band+pd));',
  ' col*=.55+.6*f+.12*e;',
  ' float l=dot(col,vec3(.299,.587,.114));col=mix(vec3(l),col,1.1-.45*k);',
  ' col*=1.-.4*rad;col*=1.-.25*k;',
  ' gl_FragColor=vec4(clamp(col,0.,1.),1.);',
  '}'
].join('\n');

export function createPsy(canvas) {
  const opts = { palette: 'Nebula', speed: 1, calm: false, playing: false, effect: 'liquid' };
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const gl = canvas.getContext('webgl', { antialias: false, premultipliedAlpha: false });
  let raf = 0;
  if (!gl) return { set(o) { Object.assign(opts, o); }, ok: false };

  const mk = (type, src) => { const sh = gl.createShader(type); gl.shaderSource(sh, src); gl.compileShader(sh); return sh; };
  const pr = gl.createProgram();
  gl.attachShader(pr, mk(gl.VERTEX_SHADER, 'attribute vec2 p;void main(){gl_Position=vec4(p,0.,1.);}'));
  gl.attachShader(pr, mk(gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) return { set(o) { Object.assign(opts, o); }, ok: false };
  gl.useProgram(pr);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'p');
  gl.enableVertexAttribArray(loc);
  gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = Object.fromEntries(['r', 't', 'e', 'k', 'pa', 'pb', 'pc', 'pd'].map(n => [n, gl.getUniformLocation(pr, n)]));

  let clock = 3, last = performance.now(), k = 0, e = 0;
  function frame(now) {
    raf = 0;
    if (opts.effect !== 'liquid' || document.hidden) return;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const calm = opts.calm || !!reduce?.matches;
    k += ((calm ? 1 : 0) - k) * Math.min(1, dt * 3);
    clock += dt * opts.speed * (1 - 0.85 * k);
    const beat = opts.playing && !calm ? 0.5 + 0.5 * Math.sin(clock * Math.PI * 2) : 0;
    e += (beat - e) * Math.min(1, dt * 6);
    const w = Math.max(1, Math.round(canvas.clientWidth * 0.5)), h = Math.max(1, Math.round(canvas.clientHeight * 0.5));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    const p = PALETTES[opts.palette] || PALETTES.Nebula;
    gl.uniform2f(U.r, w, h);
    gl.uniform1f(U.t, clock);
    gl.uniform1f(U.e, e);
    gl.uniform1f(U.k, k);
    gl.uniform3fv(U.pa, p[0]); gl.uniform3fv(U.pb, p[1]); gl.uniform3fv(U.pc, p[2]); gl.uniform3fv(U.pd, p[3]);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    raf = requestAnimationFrame(frame);
  }
  const kick = () => { if (!raf && opts.effect === 'liquid') { last = performance.now(); raf = requestAnimationFrame(frame); } };
  document.addEventListener('visibilitychange', kick);
  kick();
  return { set(o) { Object.assign(opts, o); kick(); }, ok: true };
}

// A still, CSS-only version of each palette for the "Soft gradient" setting.
export const GRADIENTS = {
  Nebula: 'radial-gradient(circle at 20% 15%, #6a1f8f 0, transparent 55%), radial-gradient(circle at 85% 80%, #0f6a73 0, transparent 50%), radial-gradient(circle at 70% 25%, #8a2a5a 0, transparent 45%)',
  Acid: 'radial-gradient(circle at 25% 20%, #4f7a00 0, transparent 55%), radial-gradient(circle at 80% 75%, #007a63 0, transparent 50%), radial-gradient(circle at 60% 40%, #7a7a00 0, transparent 40%)',
  Sunset: 'radial-gradient(circle at 20% 20%, #8f2a1f 0, transparent 55%), radial-gradient(circle at 85% 80%, #8f5a00 0, transparent 50%), radial-gradient(circle at 60% 30%, #7a1f4a 0, transparent 45%)'
};
