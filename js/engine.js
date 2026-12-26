// Interactive WebGL 117-Language Typographic Portrait Engine
// Renders ~4,500-6,000 shuffled "I love you" phrases across 117 languages into a high-res mipmapped atlas,
// shades them with sculpted portrait luminance + subtle 3D depth parallax, and paints a liquid color reveal trail.
(function () {
  const VERT_FULL = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = vec2(aPos.x * 0.5 + 0.5, 0.5 - aPos.y * 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  // Trail ping-pong FBO vertex shader (top-origin vUv matching canvas & portrait coords)
  const VERT_TRAIL = `
    attribute vec2 aPos;
    varying vec2 vUv;
    void main() {
      vUv = vec2(aPos.x * 0.5 + 0.5, aPos.y * 0.5 + 0.5);
      gl_Position = vec4(aPos, 0.0, 1.0);
    }
  `;

  const FRAG_TRAIL = `
    precision highp float;
    varying vec2 vUv;
    uniform sampler2D uPrevTrail;
    uniform float uDecay;
    uniform float uAspect;
    uniform float uBrushActive;
    uniform float uBrushStrength;
    uniform float uBrushRadius;
    uniform vec2 uBrushA;
    uniform vec2 uBrushB;
    uniform float uClear;
    uniform float uTime;

    float segmentDist(vec2 p, vec2 a, vec2 b, float aspect) {
      vec2 pa = vec2((p.x - a.x) * aspect, p.y - a.y);
      vec2 ba = vec2((b.x - a.x) * aspect, b.y - a.y);
      float denom = dot(ba, ba);
      float h = denom > 0.000001 ? clamp(dot(pa, ba) / denom, 0.0, 1.0) : 0.0;
      return length(pa - ba * h);
    }

    void main() {
      if (uClear > 0.5) {
        gl_FragColor = vec4(0.0);
        return;
      }
      float prev = texture2D(uPrevTrail, vUv).r * uDecay;
      // Gentle feather floor so trail fades cleanly to exact 0
      if (prev < 0.004) prev = 0.0;

      float addVal = 0.0;
      if (uBrushActive > 0.5) {
        float d = segmentDist(vUv, uBrushA, uBrushB, uAspect);
        // Subtle organic wobble so the color reveal feels like warm light / watercolor
        float wobble = 1.0 + 0.06 * sin(vUv.x * 29.0 + uTime * 2.1) * cos(vUv.y * 23.0 - uTime * 1.6);
        float r = uBrushRadius * wobble;
        float core = 1.0 - smoothstep(r * 0.14, r, d);
        float soft = pow(max(0.0, 1.0 - d / (r * 1.38)), 2.2);
        addVal = max(core * 0.96, soft * 0.62) * uBrushStrength;
      }
      float outV = clamp(max(prev, addVal), 0.0, 1.0);
      gl_FragColor = vec4(outV, outV, outV, 1.0);
    }
  `;

  const FRAG_MAIN = `
    precision highp float;
    varying vec2 vUv;

    uniform sampler2D uTextMask;
    uniform sampler2D uColorMap;
    uniform sampler2D uControlMap; // R = sculpted luma, G = matte, B = depth
    uniform sampler2D uTrailMap;

    uniform vec2 uViewport;
    uniform float uImgAspect;
    uniform vec4 uRect;       // x, y, w, h in normalized viewport coords (0..1, top-origin)
    uniform vec2 uPan;        // portrait UV center offset relative to 0.5
    uniform float uZoom;
    uniform vec2 uTilt;       // -1..1 pointer tilt for subtle 3D parallax
    uniform float uTiltAmt;

    uniform vec2 uCursorUv;   // portrait UV of cursor
    uniform float uCursorActive;
    uniform float uCursorRadius;
    uniform float uColorMode; // 0 = hover trail, 1 = paint persist, 2 = full color, 3 = mono
    uniform float uSweep;     // -0.4..1.4 diagonal shimmer wave
    uniform float uIntro;     // 0..1 entrance reveal
    uniform float uIntroGlow; // 0..1 radial color bloom expanding from center "I Love You" during intro zoom-out
    uniform float uIntroRadius;
    uniform vec2 uHeroCenter; // exact UV of central "I Love You"
    uniform float uTime;

    uniform vec4 uHoverBox;   // u0, v0, u1, v1 in portrait UV
    uniform float uHoverActive;
    uniform vec3 uHoverAccent;

    // Subtle film grain hash
    float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
    }

    vec3 adjustSaturation(vec3 c, float sat) {
      float lum = dot(c, vec3(0.2126, 0.7152, 0.0722));
      return max(mix(vec3(lum), c, sat), vec3(0.0));
    }

    void main() {
      // Soft radial gallery backdrop gradient
      vec2 sc = (vUv - vec2(0.5, 0.45)) * vec2(uViewport.x / max(uViewport.y, 1.0), 1.0);
      vec3 backdrop = mix(vec3(0.036, 0.035, 0.044), vec3(0.012, 0.012, 0.017), smoothstep(0.0, 0.95, length(sc)));

      // Map screen vUv -> portrait UV using zoom & pan centered on uRect
      vec2 local = (vUv - uRect.xy) / uRect.zw; // 0..1 across unzoomed fitted portrait
      vec2 pUvBase = (local - 0.5) / uZoom + 0.5 + uPan;

      if (pUvBase.x < -0.02 || pUvBase.x > 1.02 || pUvBase.y < -0.02 || pUvBase.y > 1.02) {
        float g = (hash12(gl_FragCoord.xy + fract(uTime) * 67.0) - 0.5) * 0.009;
        gl_FragColor = vec4(max(backdrop + g, vec3(0.0)), 1.0);
        return;
      }

      // 2-step subtle 2.5D sculptural depth parallax
      float d0 = texture2D(uControlMap, clamp(pUvBase, 0.0, 1.0)).b;
      vec2 pOffset = (d0 - 0.36) * uTilt * uTiltAmt;
      vec2 pUv = pUvBase - pOffset;
      float d1 = texture2D(uControlMap, clamp(pUv, 0.0, 1.0)).b;
      pUv = pUvBase - (d1 - 0.36) * uTilt * uTiltAmt;

      // Soft canvas bounds mask (fades shoulders gracefully into obsidian!)
      float bx = smoothstep(0.0, 0.08, pUv.x) * smoothstep(0.0, 0.08, 1.0 - pUv.x);
      float byTop = smoothstep(0.0, 0.03, pUv.y);
      float byBot = smoothstep(0.0, 0.095, 1.0 - pUv.y);
      float boundFade = bx * byTop * byBot;

      vec2 sUv = clamp(pUv, 0.0, 1.0);
      vec3 ctrl = texture2D(uControlMap, sUv).rgb;
      float luma = ctrl.r;
      float matte = smoothstep(0.06, 0.92, ctrl.g) * boundFade;
      float depth = ctrl.b;

      // Sample crisp portrait color
      vec3 photoRaw = texture2D(uColorMap, sUv).rgb;
      // Suppress any tiny residual cream wall specks right at ultra-thin hair fringe
      float rawLum = dot(photoRaw, vec3(0.299, 0.587, 0.114));
      float satRaw = length(photoRaw - vec3(rawLum));
      float fringeSuppress = 1.0 - smoothstep(0.68, 0.90, rawLum) * (1.0 - smoothstep(0.08, 0.22, satRaw)) * (1.0 - smoothstep(0.55, 0.88, matte));
      matte *= fringeSuppress;

      // Sample high-resolution 117-language typography mask with zoom-aware mipmap compensation
      // Keeps dark line gaps crisp so individual letters stay readable even across brightest cheeks & hand!
      float zoomT = smoothstep(1.0, 2.8, uZoom);
      float textRaw = texture2D(uTextMask, sUv).r;
      float textPow = pow(clamp(textRaw, 0.0, 1.0), mix(0.66, 0.90, zoomT));
      float textWide = clamp(textPow * 1.36, 0.0, 1.06);
      float textMacro = smoothstep(0.14, 0.72, textRaw);
      float textMask = mix(textWide, textMacro, zoomT * 0.80);

      // Base monochrome photographic typography: luminous cheeks/forehead/hand, piercing dark eyes/pupils, silky hair
      float monoCurve = pow(max(luma, 0.0), mix(0.95, 0.84, zoomT));
      float monoUnder = pow(max(luma, 0.0), 1.25) * matte * mix(0.10, 0.04, zoomT);
      float monoGlyph = textMask * monoCurve * matte * mix(0.96, 1.12, zoomT);
      vec3 monoCol = vec3(0.97, 0.96, 0.94) * (monoUnder + monoGlyph);

      // Compute liquid hover/trail color reveal amount
      float trailVal = texture2D(uTrailMap, sUv).r;
      float cursorSpot = 0.0;
      if (uCursorActive > 0.5 && (uColorMode < 1.5)) {
        vec2 dp = vec2((sUv.x - uCursorUv.x) * uImgAspect, sUv.y - uCursorUv.y);
        float dist = length(dp);
        float r = uCursorRadius;
        cursorSpot = pow(max(0.0, 1.0 - dist / (r * 1.25)), 1.65);
      }

      // Optional gentle diagonal shimmer wave (Spacebar sweep)
      float sweepBand = 0.0;
      if (uSweep > -0.35 && uSweep < 1.35) {
        float diag = sUv.x * 0.68 + sUv.y * 0.42;
        float sd = abs(diag - uSweep);
        sweepBand = exp(-sd * sd * 34.0) * 0.95;
      }

      // Dramatic radial color bloom radiating outward from the center "I Love You" during intro pull-back
      float introBloom = 0.0;
      if (uIntroGlow > 0.005) {
        vec2 dh = vec2((sUv.x - uHeroCenter.x) * uImgAspect, sUv.y - uHeroCenter.y);
        float distH = length(dh);
        introBloom = (1.0 - smoothstep(uIntroRadius * 0.25, uIntroRadius, distH)) * uIntroGlow;
      }

      float reveal = 0.0;
      if (uColorMode < 0.5) {
        reveal = clamp(max(max(max(trailVal, cursorSpot * 0.96), sweepBand), introBloom), 0.0, 1.0);
      } else if (uColorMode < 1.5) {
        reveal = clamp(max(max(trailVal, max(cursorSpot * 0.55, sweepBand * 0.6)), introBloom), 0.0, 1.0);
      } else if (uColorMode < 2.5) {
        reveal = 1.0;
      } else {
        reveal = 0.0;
      }

      // Radiant stained-glass photo color reveal locked cleanly to the luminous typography!
      vec3 vivid = adjustSaturation(photoRaw, 1.24);
      vec3 warmPhoto = pow(max(vivid, vec3(0.001)), vec3(0.78));
      float colorCurve = pow(max(luma, 0.0), 0.78);
      vec3 colorUnder = warmPhoto * matte * mix(0.22, 0.14, zoomT) * (0.24 + 0.76 * luma);
      vec3 colorGlyph = warmPhoto * textMask * matte * (0.28 + 0.86 * colorCurve) * 1.02;
      vec3 colorOut = colorUnder + colorGlyph;

      vec3 finalCol = mix(monoCol, colorOut, smoothstep(0.02, 0.96, reveal));

      // Exact single-word hover highlight locked to the floating language tooltip!
      if (uHoverActive > 0.5) {
        vec2 minB = uHoverBox.xy;
        vec2 maxB = uHoverBox.zw;
        float padX = 0.0022;
        float padY = 0.0010;
        float inX = smoothstep(minB.x - padX, minB.x, sUv.x) * smoothstep(maxB.x + padX, maxB.x, sUv.x);
        float inY = smoothstep(minB.y - padY, minB.y, sUv.y) * smoothstep(maxB.y + padY, maxB.y, sUv.y);
        float boxMask = inX * inY;
        if (boxMask > 0.001) {
          vec3 hiTextCol = mix(uHoverAccent, vec3(1.0), 0.48);
          float wordBoost = boxMask * uHoverActive;
          finalCol = mix(finalCol, finalCol * 0.42 + warmPhoto * 0.18, wordBoost * 0.55);
          finalCol += textMacro * hiTextCol * wordBoost * 0.98;
          float lineY = maxB.y + 0.0005;
          float onLine = smoothstep(0.0015, 0.0002, abs(sUv.y - lineY)) * inX;
          finalCol += mix(uHoverAccent, vec3(1.0), 0.25) * onLine * wordBoost * 0.90;
        }
      }

      // Very subtle tone roll-off so highlights gleam softly without harsh clipping
      float introEase = smoothstep(0.0, 1.0, uIntro);
      finalCol *= introEase;
      finalCol = mix(backdrop, finalCol, smoothstep(0.0, 0.06, matte * (0.2 + 0.8 * introEase) + reveal * 0.04 * matte));

      finalCol = finalCol / (vec3(1.0) + finalCol * 0.24);
      float grain = (hash12(gl_FragCoord.xy + fract(uTime) * 113.0) - 0.5) * 0.009;
      finalCol = max(finalCol + grain, vec3(0.0));

      gl_FragColor = vec4(finalCol, 1.0);
    }
  `;

  // Balanced seeded PRNG (Mulberry32) so portrait layout is gorgeous and reproducible
  function createRng(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function shuffleArray(arr, rng) {
    const out = arr.slice();
    for (let i = out.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = out[i];
      out[i] = out[j];
      out[j] = tmp;
    }
    return out;
  }

  // Script-aware font size multiplier for balanced visual density across 117 languages
  function scriptSizeFactor(lang) {
    const id = lang.id;
    // Indic complex abugidas (tall matras & dense strokes)
    if ([2, 3, 34, 35, 36, 37, 38, 39, 40, 41, 42, 73, 74, 75].includes(id)) return 0.88;
    // SE Asian stacked scripts
    if ([46, 61, 62, 63].includes(id)) return 0.90;
    // Arabic / Hebrew / Ethiopic
    if ([13, 14, 15, 16, 45, 76, 77, 78, 79, 81, 109].includes(id)) return 0.96;
    // CJK ideographs & Hangul
    if ([4, 5, 6, 71, 72].includes(id)) return 0.92;
    return 1.0;
  }

  function compileShader(gl, type, src) {
    const sh = gl.createShader(type);
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const info = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error('Shader compile error: ' + info);
    }
    return sh;
  }

  function createProgram(gl, vsSrc, fsSrc) {
    const prog = gl.createProgram();
    const vs = compileShader(gl, gl.VERTEX_SHADER, vsSrc);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, fsSrc);
    gl.attachShader(prog, vs);
    gl.attachShader(prog, fs);
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      const info = gl.getProgramInfoLog(prog);
      throw new Error('Program link error: ' + info);
    }
    return prog;
  }

  function PortraitEngine(canvas, languages, callbacks) {
    this.canvas = canvas;
    this.languages = languages;
    this.cb = callbacks || {};
    this.langById = new Map(languages.map((l) => [l.id, l]));

    const gl = canvas.getContext('webgl2', { antialias: true, preserveDrawingBuffer: true, alpha: false }) ||
               canvas.getContext('webgl', { antialias: true, preserveDrawingBuffer: true, alpha: false });
    if (!gl) throw new Error('WebGL is not supported in this browser.');
    this.gl = gl;
    this.isWebGL2 = typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext;
    this.maxTexSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) || 2048;
    this.anisoExt = gl.getExtension('EXT_texture_filter_anisotropic') ||
                    gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic') ||
                    gl.getExtension('MOZ_EXT_texture_filter_anisotropic');

    this.prefersReduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    // Rendering state
    this.aspect = 1.254;
    this.landmarks = null;
    this.rect = [0, 0, 1, 1];
    this.viewport = [1280, 720];

    // Smooth camera state
    this.cam = { zoom: 1.0, panX: 0, panY: 0 };
    this.target = { zoom: 1.0, panX: 0, panY: 0 };
    this.minZoom = 1.0;
    this.maxZoom = 7.5;

    // Subtle 3D parallax state
    this.tiltEnabled = true;
    this.tilt = { x: 0, y: 0 };
    this.tiltTarget = { x: 0, y: 0 };

    // Interaction & reveal state
    this.colorMode = 0; // 0 hover, 1 paint, 2 full, 3 mono
    this.cursorActive = false;
    this.cursorUv = { x: 0.5, y: 0.5 };
    this.prevBrushUv = null;
    this.brushPending = false;
    this.clearTrailOnce = false;
    this.isPainting = false;
    this.needsClear = true;

    // Hover phrase tracking
    this.hoverItem = null;
    this.hoverAlpha = 0;
    this.hoverAccent = [0.92, 0.56, 0.62];
    this.seenLangs = new Set();
    this.lastRegion = 'default';
    this.regionCooldown = 0;

    // Intro & shimmer sweep (big central "I Love You" macro zoom-out reveal!)
    this.intro = 1.0;
    this.introActive = !this.prefersReduced;
    this.introTime = 0;
    this.introHoldDur = 1.2;
    this.introZoomDur = 3.25;
    this.introStartZoom = 18.0;
    this.introGlow = 0.0;
    this.introRadius = 0.2;
    this.heroWord = { u0: 0.47, u1: 0.52, v0: 0.415, v1: 0.423, u: 0.495, v: 0.419, w: 0.05, h: 0.008, langId: 1 };
    this.sweep = 2.0;
    this.elapsed = 0;
    this.lastTime = 0;
    this.rafId = null;

    // Spatial phrase index
    this.rowCount = 146;
    this.rows = [];
    this.langOccurrences = new Map();
    this.totalPhrases = 0;
    this.samplerCtx = null;
    this.samplerW = 270;
    this.samplerH = 215;
    this.controlPixels = null;

    this._initGL();
    this.resize();
  }

  PortraitEngine.prototype._initGL = function () {
    const gl = this.gl;
    this.progMain = createProgram(gl, VERT_FULL, FRAG_MAIN);
    this.progTrail = createProgram(gl, VERT_TRAIL, FRAG_TRAIL);

    // Full-screen quad buffer
    this.quadBuf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);

    // Uniform locations
    const pm = this.progMain;
    this.uMain = {
      textMask: gl.getUniformLocation(pm, 'uTextMask'),
      colorMap: gl.getUniformLocation(pm, 'uColorMap'),
      controlMap: gl.getUniformLocation(pm, 'uControlMap'),
      trailMap: gl.getUniformLocation(pm, 'uTrailMap'),
      viewport: gl.getUniformLocation(pm, 'uViewport'),
      imgAspect: gl.getUniformLocation(pm, 'uImgAspect'),
      rect: gl.getUniformLocation(pm, 'uRect'),
      pan: gl.getUniformLocation(pm, 'uPan'),
      zoom: gl.getUniformLocation(pm, 'uZoom'),
      tilt: gl.getUniformLocation(pm, 'uTilt'),
      tiltAmt: gl.getUniformLocation(pm, 'uTiltAmt'),
      cursorUv: gl.getUniformLocation(pm, 'uCursorUv'),
      cursorActive: gl.getUniformLocation(pm, 'uCursorActive'),
      cursorRadius: gl.getUniformLocation(pm, 'uCursorRadius'),
      colorMode: gl.getUniformLocation(pm, 'uColorMode'),
      sweep: gl.getUniformLocation(pm, 'uSweep'),
      intro: gl.getUniformLocation(pm, 'uIntro'),
      introGlow: gl.getUniformLocation(pm, 'uIntroGlow'),
      introRadius: gl.getUniformLocation(pm, 'uIntroRadius'),
      heroCenter: gl.getUniformLocation(pm, 'uHeroCenter'),
      time: gl.getUniformLocation(pm, 'uTime'),
      hoverBox: gl.getUniformLocation(pm, 'uHoverBox'),
      hoverActive: gl.getUniformLocation(pm, 'uHoverActive'),
      hoverAccent: gl.getUniformLocation(pm, 'uHoverAccent'),
    };
    this.aPosMain = gl.getAttribLocation(pm, 'aPos');

    const pt = this.progTrail;
    this.uTrail = {
      prevTrail: gl.getUniformLocation(pt, 'uPrevTrail'),
      decay: gl.getUniformLocation(pt, 'uDecay'),
      aspect: gl.getUniformLocation(pt, 'uAspect'),
      brushActive: gl.getUniformLocation(pt, 'uBrushActive'),
      brushStrength: gl.getUniformLocation(pt, 'uBrushStrength'),
      brushRadius: gl.getUniformLocation(pt, 'uBrushRadius'),
      brushA: gl.getUniformLocation(pt, 'uBrushA'),
      brushB: gl.getUniformLocation(pt, 'uBrushB'),
      clear: gl.getUniformLocation(pt, 'uClear'),
      time: gl.getUniformLocation(pt, 'uTime'),
    };
    this.aPosTrail = gl.getAttribLocation(pt, 'aPos');

    // Placeholder textures
    this.texColor = this._createTex(gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.texControl = this._createTex(gl.LINEAR, gl.CLAMP_TO_EDGE);
    this.texText = this._createTex(gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);

    // Ping-pong trail framebuffers (512 x 408)
    this.trailW = 512;
    this.trailH = 408;
    this.trailIdx = 0;
    this.trailTargets = [this._createFBO(this.trailW, this.trailH), this._createFBO(this.trailW, this.trailH)];
  };

  PortraitEngine.prototype._createTex = function (minFilter, wrap) {
    const gl = this.gl;
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    // 1x1 black seed
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([0, 0, 0, 255]));
    return t;
  };

  PortraitEngine.prototype._createFBO = function (w, h) {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex: tex, fbo: fbo };
  };

  PortraitEngine.prototype._loadImage = function (src) {
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => resolve(img);
      img.onerror = (e) => reject(e);
      img.src = src;
    });
  };

  PortraitEngine.prototype._uploadImageTex = function (tex, source, mipmap) {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    if (mipmap) {
      // WebGL1 needs power-of-two for mipmaps; WebGL2 supports NPOT mipmaps natively!
      const isPOT = (source.width & (source.width - 1)) === 0 && (source.height & (source.height - 1)) === 0;
      if (this.isWebGL2 || isPOT) {
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      if (this.anisoExt) {
        const maxA = Math.min(8, gl.getParameter(this.anisoExt.MAX_TEXTURE_MAX_ANISOTROPY_EXT));
        gl.texParameterf(gl.TEXTURE_2D, this.anisoExt.TEXTURE_MAX_ANISOTROPY_EXT, maxA);
      }
    }
  };

  PortraitEngine.prototype.loadPortrait = async function (colorSrc, controlSrc, meta) {
    const [colorImg, controlImg] = await Promise.all([
      this._loadImage(colorSrc),
      this._loadImage(controlSrc),
    ]);

    this.aspect = meta && meta.aspect ? meta.aspect : (colorImg.width / colorImg.height);
    this.landmarks = meta || {
      faceCenter: [0.5, 0.44],
      eyesMid: [0.5, 0.36],
      lips: [0.5, 0.60],
      hand: [0.5, 0.78],
    };

    // Build small offscreen samplers for instant color tooltip tinting & bright language lookup
    const sw = 270;
    const sh = Math.max(120, Math.round(sw / this.aspect));
    this.samplerW = sw;
    this.samplerH = sh;

    const cCan = document.createElement('canvas');
    cCan.width = sw;
    cCan.height = sh;
    const cCtx = cCan.getContext('2d', { willReadFrequently: true });
    cCtx.drawImage(colorImg, 0, 0, sw, sh);
    this.colorPixels = cCtx.getImageData(0, 0, sw, sh).data;

    const mCan = document.createElement('canvas');
    mCan.width = sw;
    mCan.height = sh;
    const mCtx = mCan.getContext('2d', { willReadFrequently: true });
    mCtx.drawImage(controlImg, 0, 0, sw, sh);
    this.controlPixels = mCtx.getImageData(0, 0, sw, sh).data;

    this._uploadImageTex(this.texColor, colorImg, false);
    this._uploadImageTex(this.texControl, controlImg, false);

    // Resize layout rect for new aspect ratio
    this.resize();
    // Bake typography atlas immediately with available fonts
    this.bakeTypographyAtlas();
    this.needsClear = true;

    if (!this.prefersReduced && !meta?.custom) {
      this._prepareIntroPose();
    } else {
      this.introActive = false;
      this.target = { zoom: 1.0, panX: 0, panY: 0 };
      this.cam = { zoom: 1.0, panX: 0, panY: 0 };
      if (this.cb.onIntroFrame) this.cb.onIntroFrame({ active: false, done: true });
    }

    if (this.cb.onReady) {
      this.cb.onReady({ totalPhrases: this.totalPhrases, landmarks: this.landmarks, heroWord: this.heroWord });
    }
  };

  // Client-side custom photo loader (turns any uploaded photo into a 117-language portrait privately in browser!)
  PortraitEngine.prototype.loadUserPhoto = function (file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onerror = reject;
      reader.onload = () => {
        const img = new Image();
        img.onerror = reject;
        img.onload = async () => {
          try {
            const maxDim = 1080;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
            const w = Math.max(240, Math.round(img.width * scale));
            const h = Math.max(240, Math.round(img.height * scale));

            const colCan = document.createElement('canvas');
            colCan.width = w;
            colCan.height = h;
            const colCtx = colCan.getContext('2d', { willReadFrequently: true });
            colCtx.drawImage(img, 0, 0, w, h);
            const colData = colCtx.getImageData(0, 0, w, h);

            // Detect whether photo has a bright uniform wall background to fade smoothly
            const d = colData.data;
            let cornerSum = 0, cornerCnt = 0;
            const sampleBox = (sx, sy) => {
              for (let y = sy; y < Math.min(h, sy + 20); y += 2) {
                for (let x = sx; x < Math.min(w, sx + 20); x += 2) {
                  const i = (y * w + x) * 4;
                  cornerSum += 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
                  cornerCnt++;
                }
              }
            };
            sampleBox(0, 0);
            sampleBox(w - 20, 0);
            const bgBright = cornerSum / Math.max(1, cornerCnt);
            const brightBg = bgBright > 195;

            const ctrlCan = document.createElement('canvas');
            ctrlCan.width = w;
            ctrlCan.height = h;
            const ctrlCtx = ctrlCan.getContext('2d');
            const ctrlData = ctrlCtx.createImageData(w, h);
            const cd = ctrlData.data;

            for (let y = 0; y < h; y++) {
              const yn = (y / h - 0.48) / 0.52;
              for (let x = 0; x < w; x++) {
                const xn = (x / w - 0.5) / 0.48;
                const i = (y * w + x) * 4;
                const lum = (0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255;
                // Gentle radial portrait vignette
                const rad = Math.sqrt(xn * xn * 0.92 + yn * yn * 0.85);
                let matte = Math.max(0, Math.min(1, 1.32 - rad * 0.62));
                matte = matte * matte * (3 - 2 * matte);
                // If photo has very bright uniform corners, soften extremely bright outer areas smoothly
                if (brightBg && rad > 0.58 && lum > 0.84) {
                  const bgFade = Math.max(0, Math.min(1, (0.94 - lum) / 0.12));
                  matte *= 0.15 + 0.85 * bgFade;
                }
                const lumaLift = Math.min(1, Math.pow(Math.max(lum, 0.001), 0.82) * 0.96 + 0.04) * matte;
                const depth = Math.max(0, Math.min(1, (1.0 - Math.min(1, rad)) * 0.72 + lum * 0.28)) * matte;
                cd[i] = Math.round(lumaLift * 255);
                cd[i + 1] = Math.round(matte * 255);
                cd[i + 2] = Math.round(depth * 255);
                cd[i + 3] = 255;
              }
            }
            ctrlCtx.putImageData(ctrlData, 0, 0);

            await this.loadPortrait(colCan.toDataURL('image/jpeg', 0.9), ctrlCan.toDataURL('image/png'), {
              width: w,
              height: h,
              aspect: w / h,
              custom: true,
              faceCenter: [0.5, 0.44],
              eyesMid: [0.5, 0.36],
              lips: [0.5, 0.60],
              hand: [0.5, 0.78],
            });
            this.triggerSweep();
            resolve();
          } catch (err) {
            reject(err);
          }
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    });
  };

  // Sample luminance*matte from control pixels at normalized (u, v)
  PortraitEngine.prototype._sampleBright = function (u, v) {
    if (!this.controlPixels) return 0.5;
    const x = Math.max(0, Math.min(this.samplerW - 1, Math.round(u * (this.samplerW - 1))));
    const y = Math.max(0, Math.min(this.samplerH - 1, Math.round(v * (this.samplerH - 1))));
    const i = (y * this.samplerW + x) * 4;
    const lum = this.controlPixels[i] / 255;
    const mat = this.controlPixels[i + 1] / 255;
    return lum * mat;
  };

  // Sample RGB color for floating tooltip accent dot/border
  PortraitEngine.prototype.sampleColor = function (u, v) {
    if (!this.colorPixels) return [235, 142, 159];
    const x = Math.max(0, Math.min(this.samplerW - 1, Math.round(u * (this.samplerW - 1))));
    const y = Math.max(0, Math.min(this.samplerH - 1, Math.round(v * (this.samplerH - 1))));
    const i = (y * this.samplerW + x) * 4;
    // Slight warmth floor so dark hair/eye accents stay visible in the tooltip dot
    let r = this.colorPixels[i];
    let g = this.colorPixels[i + 1];
    let b = this.colorPixels[i + 2];
    const maxC = Math.max(r, g, b);
    if (maxC < 120) {
      const boost = 140 / Math.max(32, maxC);
      r = Math.min(255, Math.round(r * boost));
      g = Math.min(255, Math.round(g * boost));
      b = Math.min(255, Math.round(b * boost));
    }
    return [r, g, b];
  };

  // Render crisp high-resolution 117-language typographic atlas + record exact per-phrase hit boxes
  PortraitEngine.prototype.bakeTypographyAtlas = function () {
    const texW = this.maxTexSize >= 4096 ? 4096 : 2048;
    const texH = Math.min(this.maxTexSize, Math.round(texW / this.aspect));
    const scale = texW / 4096;

    const canvas = document.createElement('canvas');
    canvas.width = texW;
    canvas.height = texH;
    const ctx = canvas.getContext('2d', { alpha: false });

    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, texW, texH);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'left';

    const ROWS = Math.max(104, Math.min(144, Math.round(132 * (texH / 3266))));
    this.rowCount = ROWS;
    const rowH = texH / ROWS;
    const baseFontPx = rowH * 0.84;

    const rng = createRng(1172026);
    let bag = [];
    const nextLang = (prevId) => {
      if (bag.length === 0) bag = shuffleArray(this.languages, rng);
      if (bag.length > 1 && bag[bag.length - 1].id === prevId) {
        const swap = Math.floor(rng() * (bag.length - 1));
        const tmp = bag[swap];
        bag[swap] = bag[bag.length - 1];
        bag[bag.length - 1] = tmp;
      }
      return bag.pop();
    };

    this.rows = new Array(ROWS);
    this.langOccurrences = new Map();
    for (const l of this.languages) this.langOccurrences.set(l.id, []);

    let total = 0;
    const gap = Math.max(5, Math.round(9 * scale));
    const dotChar = '·';

    const englishLang = this.langById.get(1) || this.languages[0];
    const heroTargetU = this.landmarks && this.landmarks.faceCenter ? this.landmarks.faceCenter[0] : 0.492;
    const heroTargetV = this.landmarks && this.landmarks.faceCenter ? this.landmarks.faceCenter[1] : 0.42;
    const heroRow = Math.max(4, Math.min(ROWS - 5, Math.round(ROWS * heroTargetV)));
    let heroPlaced = false;
    this.heroWordRecorded = false;
    this._lastHeroRow = -1;

    for (let r = 0; r < ROWS; r++) {
      const cy = (r + 0.5) * rowH;
      const v0 = r / ROWS;
      const v1 = (r + 1) / ROWS;
      const vMid = (v0 + v1) * 0.5;
      const rowItems = [];

      // Organic staggered starting offset so phrases weave like fine cloth
      let x = -Math.round(rng() * 110 * scale);
      let prevId = -1;

      while (x < texW + 20) {
        let lang = nextLang(prevId);
        // Guarantee a real crisp English "I Love You" sits dead-center on her face for the zoom-out intro!
        if (r === heroRow && !heroPlaced) {
          const nextU = x / texW;
          if (nextU >= heroTargetU - 0.045) {
            lang = englishLang;
            heroPlaced = true;
          }
        }
        const isHeroWord = heroPlaced && r === heroRow && lang === englishLang && x / texW >= heroTargetU - 0.048 && (!this.heroWordRecorded || this._lastHeroRow !== r);
        prevId = lang.id;

        const fs = Math.max(8, baseFontPx * scriptSizeFactor(lang));
        ctx.font = `700 ${fs.toFixed(1)}px ${lang.fontFamily}`;
        ctx.direction = lang.rtl ? 'rtl' : 'ltr';

        const metrics = ctx.measureText(lang.phrase);
        const pw = Math.max(12, Math.ceil(metrics.width));

        // Chunky crisp white glyphs with delicate stroke reinforcement so full-view portrait gleams brightly
        ctx.fillStyle = '#ffffff';
        ctx.strokeStyle = 'rgba(255,255,255,0.72)';
        ctx.lineWidth = Math.max(0.35, 0.72 * scale);
        ctx.lineJoin = 'round';
        if (lang.rtl) {
          ctx.textAlign = 'right';
          ctx.strokeText(lang.phrase, x + pw, cy);
          ctx.fillText(lang.phrase, x + pw, cy);
          ctx.textAlign = 'left';
        } else {
          ctx.strokeText(lang.phrase, x, cy);
          ctx.fillText(lang.phrase, x, cy);
        }

        // Subtle separator dot between phrases (breaks up lines cleanly without black gaps)
        const dotX = x + pw + gap * 0.5;
        if (dotX > 0 && dotX < texW) {
          ctx.direction = 'ltr';
          ctx.font = `600 ${(baseFontPx * 0.68).toFixed(1)}px sans-serif`;
          ctx.fillStyle = 'rgba(255,255,255,0.45)';
          ctx.textAlign = 'center';
          ctx.fillText(dotChar, dotX, cy);
          ctx.textAlign = 'left';
        }

        const clampedX0 = Math.max(0, x);
        const clampedX1 = Math.min(texW, x + pw);
        if (clampedX1 - clampedX0 > 6) {
          const u0 = clampedX0 / texW;
          const u1 = clampedX1 / texW;
          const rec = {
            u0: u0,
            u1: u1,
            v0: v0,
            v1: v1,
            langId: lang.id,
          };
          rowItems.push(rec);
          total++;

          if (isHeroWord) {
            this.heroWord = {
              u0: u0, u1: u1, v0: v0, v1: v1,
              u: (u0 + u1) * 0.5,
              v: vMid,
              w: u1 - u0,
              h: v1 - v0,
              langId: lang.id,
            };
            this.heroWordRecorded = true;
            this._lastHeroRow = r;
          }

          // Record occurrences with portrait brightness for smart "Find Language" flights
          const uMid = (u0 + u1) * 0.5;
          if (uMid > 0.14 && uMid < 0.86 && vMid > 0.08 && vMid < 0.92) {
            const bright = this._sampleBright(uMid, vMid);
            this.langOccurrences.get(lang.id).push({
              u0: u0, u1: u1, v0: v0, v1: v1, u: uMid, v: vMid, bright: bright, langId: lang.id,
            });
          }
        }

        x += pw + gap;
      }

      this.rows[r] = rowItems;
    }
    this.heroWordRecorded = false;

    // Sort occurrences by brightness so jumping to any language lands on an illuminated facial spot!
    for (const [id, list] of this.langOccurrences.entries()) {
      list.sort((a, b) => b.bright - a.bright);
    }

    this.totalPhrases = total;
    this._uploadImageTex(this.texText, canvas, true);

    if (this.cb.onCount) this.cb.onCount(total);
  };

  PortraitEngine.prototype.resize = function () {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const h = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (this.canvas.width !== pw || this.canvas.height !== ph) {
      this.canvas.width = pw;
      this.canvas.height = ph;
    }
    this.viewport = [pw, ph];

    // Fit portrait cleanly inside viewport with generous gallery framing
    const vpAspect = w / h;
    let rw, rh;
    if (vpAspect > this.aspect) {
      // Desktop landscape: generous full-height gallery portrait framing
      rh = 0.96;
      rw = (rh * this.aspect) / vpAspect;
    } else {
      // Portrait / mobile: dramatic edge-to-edge portrait scale
      rw = 1.06;
      rh = (rw * vpAspect) / this.aspect;
    }
    const rx = (1 - rw) * 0.5;
    const ry = vpAspect > this.aspect ? (1 - rh) * 0.36 : (1 - rh) * 0.44;
    this.rect = [rx, ry, rw, rh];
  };

  // Clamp pan so portrait never drifts offscreen excessively
  PortraitEngine.prototype._clampPan = function (zoom, panX, panY) {
    const maxOffset = Math.max(0, 0.5 - 0.5 / zoom);
    const allow = maxOffset + (zoom > 1.05 ? 0.08 : 0.0);
    return [
      Math.max(-allow, Math.min(allow, panX)),
      Math.max(-allow, Math.min(allow, panY)),
    ];
  };

  PortraitEngine.prototype.screenToPortraitUv = function (clientX, clientY, useCurrentTilt) {
    const b = this.canvas.getBoundingClientRect();
    const sx = (clientX - b.left) / Math.max(1, b.width);
    const sy = (clientY - b.top) / Math.max(1, b.height);
    const localX = (sx - this.rect[0]) / this.rect[2];
    const localY = (sy - this.rect[1]) / this.rect[3];
    let pu = (localX - 0.5) / this.cam.zoom + 0.5 + this.cam.panX;
    let pv = (localY - 0.5) / this.cam.zoom + 0.5 + this.cam.panY;

    if (useCurrentTilt && this.tiltEnabled && this.controlPixels) {
      const tiltAmt = 0.018 / Math.max(1, Math.pow(this.cam.zoom, 0.65));
      const x = Math.max(0, Math.min(this.samplerW - 1, Math.round(Math.max(0, Math.min(1, pu)) * (this.samplerW - 1))));
      const y = Math.max(0, Math.min(this.samplerH - 1, Math.round(Math.max(0, Math.min(1, pv)) * (this.samplerH - 1))));
      const depth = this.controlPixels[(y * this.samplerW + x) * 4 + 2] / 255;
      pu -= (depth - 0.36) * this.tilt.x * tiltAmt;
      pv -= (depth - 0.36) * this.tilt.y * tiltAmt;
    }

    return { u: pu, v: pv, inBounds: pu >= 0 && pu <= 1 && pv >= 0 && pv <= 1 };
  };

  // O(log N) exact phrase hit-testing matching rendered pixels
  PortraitEngine.prototype.hitTestPhrase = function (u, v) {
    if (u < 0 || u > 1 || v < 0 || v > 1 || this.rows.length === 0) return null;
    const r = Math.min(this.rows.length - 1, Math.max(0, Math.floor(v * this.rowCount)));
    const row = this.rows[r];
    if (!row || row.length === 0) return null;

    let lo = 0, hi = row.length - 1;
    let best = null;
    let bestDist = 0.0045; // seamless bridge over tiny separator dots so tooltips never flicker off
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const item = row[mid];
      if (u < item.u0) {
        const d = item.u0 - u;
        if (d < bestDist) { bestDist = d; best = item; }
        hi = mid - 1;
      } else if (u > item.u1) {
        const d = u - item.u1;
        if (d < bestDist) { bestDist = d; best = item; }
        lo = mid + 1;
      } else {
        best = item;
        break;
      }
    }
    if (!best) return null;
    const lang = this.langById.get(best.langId);
    return lang ? { item: best, lang: lang } : null;
  };

  PortraitEngine.prototype._detectRegion = function (u, v) {
    const lm = this.landmarks;
    if (!lm) return 'default';
    const dEye = Math.hypot((u - lm.eyesMid[0]) * 1.15, (v - lm.eyesMid[1]) * 1.9);
    if (dEye < 0.21) return 'eyes';
    const dLip = Math.hypot((u - lm.lips[0]) * 1.45, (v - lm.lips[1]) * 2.1);
    if (dLip < 0.16) return 'lips';
    const dHand = Math.hypot((u - lm.hand[0]) * 1.25, (v - lm.hand[1]) * 1.7);
    if (dHand < 0.20) return 'hand';
    return 'default';
  };

  PortraitEngine.prototype.handlePointerMove = function (clientX, clientY) {
    const pt = this.screenToPortraitUv(clientX, clientY, true);
    const b = this.canvas.getBoundingClientRect();
    const nx = ((clientX - b.left) / Math.max(1, b.width) - 0.5) * 2;
    const ny = ((clientY - b.top) / Math.max(1, b.height) - 0.5) * 2;
    this.tiltTarget.x = Math.max(-1, Math.min(1, nx));
    this.tiltTarget.y = Math.max(-1, Math.min(1, ny));

    if (!pt.inBounds) {
      this.cursorActive = false;
      this.prevBrushUv = null;
      this.hoverItem = null;
      if (this.cb.onHover) this.cb.onHover(null);
      return;
    }

    this.cursorActive = true;
    if (!this.prevBrushUv) this.prevBrushUv = { x: pt.u, y: pt.v };
    this.cursorUv.x = pt.u;
    this.cursorUv.y = pt.v;
    this.brushPending = true;

    const hit = this.hitTestPhrase(pt.u, pt.v);
    const matte = this.controlPixels
      ? this.controlPixels[(Math.min(this.samplerH - 1, Math.max(0, Math.round(pt.v * (this.samplerH - 1)))) * this.samplerW +
          Math.min(this.samplerW - 1, Math.max(0, Math.round(pt.u * (this.samplerW - 1))))) * 4 + 1] / 255
      : 1;

    if (hit && matte > 0.14) {
      this.hoverItem = hit.item;
      const rgb = this.sampleColor(pt.u, pt.v);
      this.hoverAccent = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];

      if (!this.seenLangs.has(hit.lang.id)) {
        this.seenLangs.add(hit.lang.id);
        if (this.cb.onSeen) this.cb.onSeen(this.seenLangs.size, hit.lang.id);
      }

      if (this.cb.onHover) {
        this.cb.onHover({
          lang: hit.lang,
          rgb: rgb,
          clientX: clientX,
          clientY: clientY,
        });
      }

      const reg = this._detectRegion(pt.u, pt.v);
      if (reg !== this.lastRegion && this.regionCooldown <= 0) {
        this.lastRegion = reg;
        this.regionCooldown = 0.28;
        if (this.cb.onRegion) this.cb.onRegion(reg);
      }
    } else {
      this.hoverItem = null;
      if (this.cb.onHover) this.cb.onHover(null);
      if (matte < 0.08 && this.lastRegion !== 'default' && this.regionCooldown <= 0) {
        this.lastRegion = 'default';
        this.regionCooldown = 0.28;
        if (this.cb.onRegion) this.cb.onRegion('default');
      }
    }
  };

  PortraitEngine.prototype.handlePointerLeave = function () {
    this.cursorActive = false;
    this.prevBrushUv = null;
    this.hoverItem = null;
    this.tiltTarget.x = 0;
    this.tiltTarget.y = 0;
    if (this.cb.onHover) this.cb.onHover(null);
    if (this.lastRegion !== 'default') {
      this.lastRegion = 'default';
      if (this.cb.onRegion) this.cb.onRegion('default');
    }
  };

  // Smooth zoom centered around an arbitrary screen point
  PortraitEngine.prototype.zoomAt = function (factor, clientX, clientY) {
    const prevZ = this.target.zoom;
    const nextZ = Math.max(this.minZoom, Math.min(this.maxZoom, prevZ * factor));
    if (Math.abs(nextZ - prevZ) < 0.0001) return;

    if (clientX !== undefined && clientY !== undefined) {
      const b = this.canvas.getBoundingClientRect();
      const sx = (clientX - b.left) / Math.max(1, b.width);
      const sy = (clientY - b.top) / Math.max(1, b.height);
      const lx = (sx - this.rect[0]) / this.rect[2] - 0.5;
      const ly = (sy - this.rect[1]) / this.rect[3] - 0.5;
      const anchorU = lx / prevZ + 0.5 + this.target.panX;
      const anchorV = ly / prevZ + 0.5 + this.target.panY;
      this.target.panX = anchorU - 0.5 - lx / nextZ;
      this.target.panY = anchorV - 0.5 - ly / nextZ;
    }

    const clamped = this._clampPan(nextZ, this.target.panX, this.target.panY);
    this.target.zoom = nextZ;
    this.target.panX = clamped[0];
    this.target.panY = clamped[1];
    if (this.cb.onZoom) this.cb.onZoom(nextZ);
  };

  PortraitEngine.prototype.panByPixels = function (dx, dy) {
    const b = this.canvas.getBoundingClientRect();
    const du = (-dx / Math.max(1, b.width * this.rect[2])) / this.target.zoom;
    const dv = (-dy / Math.max(1, b.height * this.rect[3])) / this.target.zoom;
    const clamped = this._clampPan(this.target.zoom, this.target.panX + du, this.target.panY + dv);
    this.target.panX = clamped[0];
    this.target.panY = clamped[1];
  };

  PortraitEngine.prototype.setView = function (preset) {
    const lm = this.landmarks || { faceCenter: [0.5, 0.44], eyesMid: [0.5, 0.36], lips: [0.5, 0.60] };
    if (preset === 'full') {
      this.target.zoom = 1.0;
      this.target.panX = 0;
      this.target.panY = 0;
      if (this.cb.onRegion) this.cb.onRegion('default');
    } else if (preset === 'eyes') {
      this.target.zoom = 3.2;
      const clamped = this._clampPan(3.2, lm.eyesMid[0] - 0.5, lm.eyesMid[1] - 0.5);
      this.target.panX = clamped[0];
      this.target.panY = clamped[1];
      this.stampSpot(lm.eyesMid[0], lm.eyesMid[1]);
      if (this.cb.onRegion) this.cb.onRegion('eyes');
    } else if (preset === 'smile') {
      this.target.zoom = 3.4;
      const clamped = this._clampPan(3.4, lm.lips[0] - 0.5, lm.lips[1] - 0.5);
      this.target.panX = clamped[0];
      this.target.panY = clamped[1];
      this.stampSpot(lm.lips[0], lm.lips[1]);
      if (this.cb.onRegion) this.cb.onRegion('lips');
    }
    if (this.cb.onZoom) this.cb.onZoom(this.target.zoom);
  };

  PortraitEngine.prototype.focusLanguage = function (langId) {
    const list = this.langOccurrences.get(langId);
    const lang = this.langById.get(langId);
    if (!list || list.length === 0 || !lang) return false;

    // Pick among the top 6 brightest occurrences right on her illuminated face!
    const pick = list[Math.floor(Math.random() * Math.min(6, list.length))];
    const targetZ = 4.6;
    const clamped = this._clampPan(targetZ, pick.u - 0.5, pick.v - 0.5);
    this.target.zoom = targetZ;
    this.target.panX = clamped[0];
    this.target.panY = clamped[1];

    // Illuminate that spot with color and lock the phrase highlight!
    this.stampSpot(pick.u, pick.v);
    this.hoverItem = { u0: pick.u0, u1: pick.u1, v0: pick.v0, v1: pick.v1, langId: langId };
    const rgb = this.sampleColor(pick.u, pick.v);
    this.hoverAccent = [rgb[0] / 255, rgb[1] / 255, rgb[2] / 255];
    this.cursorActive = false;

    if (!this.seenLangs.has(langId)) {
      this.seenLangs.add(langId);
      if (this.cb.onSeen) this.cb.onSeen(this.seenLangs.size, langId);
    }
    if (this.cb.onZoom) this.cb.onZoom(targetZ);
    if (this.cb.onHover) {
      // Position tooltip gracefully near the center-top of the zoomed phrase
      this.cb.onHover({
        lang: lang,
        rgb: rgb,
        clientX: window.innerWidth * 0.5,
        clientY: window.innerHeight * 0.38,
        pinned: true,
      });
    }
    return true;
  };

  PortraitEngine.prototype.stampSpot = function (u, v) {
    this.cursorUv.x = u;
    this.cursorUv.y = v;
    this.prevBrushUv = { x: u, y: v };
    this.brushPending = true;
  };

  PortraitEngine.prototype.setColorMode = function (modeIndex) {
    this.colorMode = modeIndex;
    if (modeIndex === 1) {
      // Entering Paint mode starts fresh unless user already brushed
      this.needsClear = false;
    }
  };

  PortraitEngine.prototype.clearPaint = function () {
    this.needsClear = true;
  };

  PortraitEngine.prototype.setTiltEnabled = function (enabled) {
    this.tiltEnabled = enabled;
    if (!enabled) {
      this.tiltTarget.x = 0;
      this.tiltTarget.y = 0;
    }
  };

  PortraitEngine.prototype._prepareIntroPose = function () {
    const cssW = Math.max(1, this.canvas.clientWidth || window.innerWidth);
    const cssH = Math.max(1, this.canvas.clientHeight || window.innerHeight);
    const hw = this.heroWord;
    // Choose start zoom so the center "I Love You" spans a dramatic ~64vw (desktop) / ~80vw (mobile)
    const desiredFrac = cssW < 720 ? 0.80 : 0.62;
    const baseWordPx = Math.max(12, hw.w * this.rect[2] * cssW);
    this.introStartZoom = Math.max(14, Math.min(30, (cssW * desiredFrac) / baseWordPx));
    this.introActive = true;
    this.introTime = 0;
    this.introGlow = 0.0;
    this.introRadius = 0.14;
    this.sweep = 2.0;
    this.cursorActive = false;
    this.hoverItem = null;
    this.hoverAlpha = 0;
    this.needsClear = true;

    this.cam.zoom = this.introStartZoom;
    this.cam.panX = hw.u - 0.5;
    this.cam.panY = hw.v - 0.5;
    this.target.zoom = 1.0;
    this.target.panX = 0;
    this.target.panY = 0;
    this.tilt.x = 0;
    this.tilt.y = 0;
    this.tiltTarget.x = 0;
    this.tiltTarget.y = 0;

    if (this.cb.onIntroFrame) {
      this.cb.onIntroFrame({
        active: true,
        phase: 'hold',
        t: 0,
        zoom: this.cam.zoom,
        wordX: cssW * 0.5,
        wordY: cssH * 0.5,
        wordW: hw.w * this.rect[2] * this.cam.zoom * cssW,
        wordH: hw.h * this.rect[3] * this.cam.zoom * cssH,
        wordAlpha: 1.0,
        backdropAlpha: 1.0,
        done: false,
      });
    }
  };

  PortraitEngine.prototype.replayIntro = function () {
    if (this.prefersReduced) {
      this.triggerSweep();
      return;
    }
    this._prepareIntroPose();
    if (this.cb.onZoom) this.cb.onZoom(1.0);
  };

  PortraitEngine.prototype.skipIntro = function () {
    if (!this.introActive) return;
    this.introActive = false;
    this.introGlow = 0.0;
    this.target.zoom = 1.0;
    this.target.panX = 0;
    this.target.panY = 0;
    this.cam.zoom = 1.0;
    this.cam.panX = 0;
    this.cam.panY = 0;
    if (this.cb.onZoom) this.cb.onZoom(1.0);
    if (this.cb.onIntroFrame) this.cb.onIntroFrame({ active: false, done: true });
  };

  PortraitEngine.prototype.triggerSweep = function () {
    this.sweep = -0.32;
  };

  PortraitEngine.prototype.start = function () {
    this.lastTime = performance.now();
    const tick = (now) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastTime) / 1000));
      this.lastTime = now;
      this._update(dt);
      this._render(dt);
      this.rafId = requestAnimationFrame(tick);
    };
    this.rafId = requestAnimationFrame(tick);
  };

  PortraitEngine.prototype.stop = function () {
    if (this.rafId) cancelAnimationFrame(this.rafId);
  };

  PortraitEngine.prototype._update = function (dt) {
    this.elapsed += dt;
    if (this.regionCooldown > 0) this.regionCooldown -= dt;

    // Optional Spacebar diagonal shimmer wave
    if (this.sweep < 1.5) {
      this.sweep += dt * 0.92;
    }

    if (this.introActive) {
      this.introTime += dt;
      const cssW = Math.max(1, this.canvas.clientWidth || window.innerWidth);
      const cssH = Math.max(1, this.canvas.clientHeight || window.innerHeight);
      const hw = this.heroWord;

      if (this.introTime < this.introHoldDur) {
        // Hold crisp giant "I Love You" centered on pitch-black obsidian while it writes itself in
        this.cam.zoom = this.introStartZoom;
        this.cam.panX = hw.u - 0.5;
        this.cam.panY = hw.v - 0.5;
        this.introGlow = 0.92;
        this.introRadius = 0.14;
        if (this.cb.onIntroFrame) {
          this.cb.onIntroFrame({
            active: true,
            phase: 'hold',
            t: 0,
            zoom: this.cam.zoom,
            wordX: cssW * 0.5,
            wordY: cssH * 0.5,
            wordW: hw.w * this.rect[2] * this.cam.zoom * cssW,
            wordH: hw.h * this.rect[3] * this.cam.zoom * cssH,
            wordAlpha: 1.0,
            backdropAlpha: 1.0,
            done: false,
          });
        }
      } else {
        const rawT = Math.min(1, (this.introTime - this.introHoldDur) / this.introZoomDur);
        // Smooth exponential zoom-out (logarithmic scale interpolation feels like a silky IMAX drone pull-back!)
        const ease = rawT < 0.5
          ? 4 * rawT * rawT * rawT
          : 1 - Math.pow(-2 * rawT + 2, 3) / 2;
        const z = Math.exp(Math.log(this.introStartZoom) * (1 - ease));
        this.cam.zoom = z;

        // Keep center "I Love You" anchored tightly at first, then smoothly settle onto portrait center (0, 0)
        const panEase = Math.pow(rawT, 0.72);
        const startPanX = hw.u - 0.5;
        const startPanY = hw.v - 0.5;
        // As zoom drops toward 1, pull pan proportionally to inverse zoom so portrait never shows edge gap
        const invLock = Math.max(0, Math.min(1, (z - 1.0) / Math.max(0.01, this.introStartZoom - 1.0)));
        const panWeight = Math.min(1, invLock * (1.0 - Math.pow(rawT, 2.6)));
        this.cam.panX = startPanX * Math.max(panWeight, 1 - panEase * 1.15 > 0 ? 1 - panEase * 1.15 : 0);
        this.cam.panY = startPanY * Math.max(panWeight, 1 - panEase * 1.15 > 0 ? 1 - panEase * 1.15 : 0);
        const clamped = this._clampPan(z, this.cam.panX, this.cam.panY);
        this.cam.panX = clamped[0];
        this.cam.panY = clamped[1];

        // Compute exact screen-space coords of the real WebGL "I Love You" beneath the HTML overlay
        const wordX = (this.rect[0] + (0.5 + (hw.u - 0.5 - this.cam.panX) * z) * this.rect[2]) * cssW;
        const wordY = (this.rect[1] + (0.5 + (hw.v - 0.5 - this.cam.panY) * z) * this.rect[3]) * cssH;
        const wordW = hw.w * this.rect[2] * z * cssW;
        const wordH = hw.h * this.rect[3] * z * cssH;

        // Backdrop fades smoothly so the 117 languages rush out around "I Love You"
        const backdropAlpha = Math.max(0, 1 - Math.min(1, rawT / 0.22));
        // Vector "I Love You" hands off swiftly & seamlessly to the real glowing WebGL "I Love You" word (zero double-vision ghosting!)
        const wordAlpha = rawT < 0.04 ? 1.0 : Math.max(0, 1 - (rawT - 0.04) / 0.18);

        // Briefly spotlight the exact WebGL center "I Love You" during handoff so both feel like one object
        if (rawT < 0.42) {
          this.hoverItem = { u0: hw.u0, u1: hw.u1, v0: hw.v0, v1: hw.v1, langId: 1 };
          this.hoverAccent = [0.92, 0.56, 0.62];
          this.hoverAlpha = rawT < 0.12 ? 0.85 : Math.max(0, 0.85 * (1 - (rawT - 0.12) / 0.30));
        } else {
          this.hoverItem = null;
          this.hoverAlpha = 0;
        }

        // Warm radial color bloom expands across her eyes/face during pull-back, then settles softly into monochrome!
        this.introRadius = 0.12 + ease * 0.88;
        if (rawT < 0.65) {
          this.introGlow = 0.95;
        } else {
          this.introGlow = Math.max(0, 0.95 * (1 - (rawT - 0.65) / 0.35));
        }

        if (this.cb.onIntroFrame) {
          this.cb.onIntroFrame({
            active: true,
            phase: 'zoomout',
            t: rawT,
            zoom: z,
            wordX: wordX,
            wordY: wordY,
            wordW: wordW,
            wordH: wordH,
            wordAlpha: wordAlpha,
            backdropAlpha: backdropAlpha,
            done: rawT >= 1,
          });
        }

        if (rawT >= 1) {
          this.introActive = false;
          this.introGlow = 0.0;
          this.target.zoom = 1.0;
          this.target.panX = 0;
          this.target.panY = 0;
          this.cam.zoom = 1.0;
          this.cam.panX = 0;
          this.cam.panY = 0;
          if (this.cb.onZoom) this.cb.onZoom(1.0);
          if (this.cb.onIntroFrame) this.cb.onIntroFrame({ active: false, done: true });
        }
      }
      this.tilt.x = 0;
      this.tilt.y = 0;
      return;
    }

    // Spring-damped camera smoothing (post-intro interactive controls)
    const lerp = this.prefersReduced ? 1.0 : 1 - Math.exp(-9.5 * dt);
    this.cam.zoom += (this.target.zoom - this.cam.zoom) * lerp;
    this.cam.panX += (this.target.panX - this.cam.panX) * lerp;
    this.cam.panY += (this.target.panY - this.cam.panY) * lerp;

    // Smooth 3D depth parallax tilt
    const tLerp = this.prefersReduced ? 1.0 : 1 - Math.exp(-6.5 * dt);
    this.tilt.x += (this.tiltTarget.x - this.tilt.x) * tLerp;
    this.tilt.y += (this.tiltTarget.y - this.tilt.y) * tLerp;

    // Hover phrase highlight alpha
    const hTarget = this.hoverItem ? 1.0 : 0.0;
    this.hoverAlpha += (hTarget - this.hoverAlpha) * (1 - Math.exp(-16 * dt));
  };

  PortraitEngine.prototype._render = function (dt) {
    const gl = this.gl;
    const isPersist = this.colorMode === 1;
    const baseRadius = 0.165 / Math.pow(Math.max(1, this.cam.zoom), 0.56);

    // 1. Update ping-pong color reveal trail FBO
    const src = this.trailTargets[this.trailIdx];
    const dst = this.trailTargets[1 - this.trailIdx];

    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, this.trailW, this.trailH);
    gl.useProgram(this.progTrail);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(this.aPosTrail);
    gl.vertexAttribPointer(this.aPosTrail, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, src.tex);
    gl.uniform1i(this.uTrail.prevTrail, 0);

    const decay = this.needsClear ? 0.0 : (isPersist ? 1.0 : Math.pow(0.952, dt * 60));
    gl.uniform1f(this.uTrail.decay, decay);
    gl.uniform1f(this.uTrail.aspect, this.aspect);
    gl.uniform1f(this.uTrail.clear, this.needsClear ? 1.0 : 0.0);

    const paintActive = this.brushPending && (this.colorMode === 0 || (this.colorMode === 1 && this.isPainting));
    gl.uniform1f(this.uTrail.brushActive, paintActive ? 1.0 : 0.0);
    gl.uniform1f(this.uTrail.brushStrength, isPersist ? 1.0 : 0.95);
    gl.uniform1f(this.uTrail.brushRadius, isPersist ? baseRadius * 0.62 : baseRadius);
    const a = this.prevBrushUv || this.cursorUv;
    gl.uniform2f(this.uTrail.brushA, a.x, a.y);
    gl.uniform2f(this.uTrail.brushB, this.cursorUv.x, this.cursorUv.y);
    gl.uniform1f(this.uTrail.time, this.elapsed);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);

    if (this.needsClear) this.needsClear = false;
    if (this.brushPending) {
      this.prevBrushUv = { x: this.cursorUv.x, y: this.cursorUv.y };
      this.brushPending = false;
    }
    this.trailIdx = 1 - this.trailIdx;

    // 2. Main typographic portrait composite pass
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.viewport[0], this.viewport[1]);
    gl.useProgram(this.progMain);

    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadBuf);
    gl.enableVertexAttribArray(this.aPosMain);
    gl.vertexAttribPointer(this.aPosMain, 2, gl.FLOAT, false, 0, 0);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texText);
    gl.uniform1i(this.uMain.textMask, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.texColor);
    gl.uniform1i(this.uMain.colorMap, 1);

    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, this.texControl);
    gl.uniform1i(this.uMain.controlMap, 2);

    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, dst.tex);
    gl.uniform1i(this.uMain.trailMap, 3);

    gl.uniform2f(this.uMain.viewport, this.viewport[0], this.viewport[1]);
    gl.uniform1f(this.uMain.imgAspect, this.aspect);
    gl.uniform4f(this.uMain.rect, this.rect[0], this.rect[1], this.rect[2], this.rect[3]);
    gl.uniform2f(this.uMain.pan, this.cam.panX, this.cam.panY);
    gl.uniform1f(this.uMain.zoom, this.cam.zoom);
    gl.uniform2f(this.uMain.tilt, this.tilt.x, this.tilt.y);
    gl.uniform1f(this.uMain.tiltAmt, this.tiltEnabled ? (0.018 / Math.max(1, Math.pow(this.cam.zoom, 0.65))) : 0.0);

    gl.uniform2f(this.uMain.cursorUv, this.cursorUv.x, this.cursorUv.y);
    gl.uniform1f(this.uMain.cursorActive, this.cursorActive ? 1.0 : 0.0);
    gl.uniform1f(this.uMain.cursorRadius, baseRadius * 0.92);
    gl.uniform1f(this.uMain.colorMode, this.colorMode);
    gl.uniform1f(this.uMain.sweep, this.sweep);
    gl.uniform1f(this.uMain.intro, this.intro);
    gl.uniform1f(this.uMain.introGlow, this.introGlow);
    gl.uniform1f(this.uMain.introRadius, this.introRadius);
    gl.uniform2f(this.uMain.heroCenter, this.heroWord.u, this.heroWord.v);
    gl.uniform1f(this.uMain.time, this.elapsed);

    if (this.hoverItem && this.hoverAlpha > 0.01) {
      gl.uniform4f(this.uMain.hoverBox, this.hoverItem.u0, this.hoverItem.v0, this.hoverItem.u1, this.hoverItem.v1);
      gl.uniform1f(this.uMain.hoverActive, this.hoverAlpha);
      gl.uniform3f(this.uMain.hoverAccent, this.hoverAccent[0], this.hoverAccent[1], this.hoverAccent[2]);
    } else {
      gl.uniform1f(this.uMain.hoverActive, 0.0);
    }

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  };

  PortraitEngine.prototype.captureSnapshot = function () {
    return this.canvas.toDataURL('image/png');
  };

  window.PortraitEngine = PortraitEngine;
})();
