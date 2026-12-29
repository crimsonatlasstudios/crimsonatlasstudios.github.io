(() => {
  const container = document.querySelector('[data-globe]');
  if (!container) return;

  const canvas = container.querySelector('canvas');
  const gl = canvas.getContext('webgl', { alpha: true, antialias: true });
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const IMAGE_PATH = 'assets/img/globe/';
  const HOLD_SECONDS = 4.2;
  const FLIP_SECONDS = 2.6;
  const INTRO_SECONDS = 1.9;
  const SUBDIVISIONS = 7;
  const LOOSE_TILES = 46;
  const FLOATS_PER_VERTEX = 9; // position, tile centre, two random values, loose flag

  // Shows the static image instead of the canvas.
  const useFallback = () => {
    container.classList.remove('is-ready');
    container.classList.add('is-static');
  };

  if (!gl) return useFallback();

  /* Geometry */

  const normalize = (v) => {
    const length = Math.hypot(...v);
    return v.map((n) => n / length);
  };

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

  // Seeded, so the tiles look the same on every visit.
  const createRandom = (seed) => () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  function buildTiles() {
    const random = createRandom(7);
    const data = [];

    const addTile = (corners, loose) => {
      const centre = normalize(
        [0, 1, 2].map((axis) => corners[0][axis] + corners[1][axis] + corners[2][axis]),
      );
      const randoms = [random(), random()];
      corners.forEach((corner) => data.push(...corner, ...centre, ...randoms, loose));
    };

    const t = (1 + Math.sqrt(5)) / 2;
    const vertices = [
      [-1, t, 0],
      [1, t, 0],
      [-1, -t, 0],
      [1, -t, 0],
      [0, -1, t],
      [0, 1, t],
      [0, -1, -t],
      [0, 1, -t],
      [t, 0, -1],
      [t, 0, 1],
      [-t, 0, -1],
      [-t, 0, 1],
    ].map(normalize);
    const faces = [
      [0, 11, 5],
      [0, 5, 1],
      [0, 1, 7],
      [0, 7, 10],
      [0, 10, 11],
      [1, 5, 9],
      [5, 11, 4],
      [11, 10, 2],
      [10, 7, 6],
      [7, 1, 8],
      [3, 9, 4],
      [3, 4, 2],
      [3, 2, 6],
      [3, 6, 8],
      [3, 8, 9],
      [4, 9, 5],
      [2, 4, 11],
      [6, 2, 10],
      [8, 6, 7],
      [9, 8, 1],
    ];

    faces.forEach((face) => {
      const [a, b, c] = face.map((index) => vertices[index]);
      const point = (u, v) =>
        normalize([0, 1, 2].map((axis) => a[axis] * (SUBDIVISIONS - u - v) + b[axis] * u + c[axis] * v));

      for (let u = 0; u < SUBDIVISIONS; u++) {
        for (let v = 0; v < SUBDIVISIONS - u; v++) {
          addTile([point(u, v), point(u + 1, v), point(u, v + 1)], 0);
          if (u + v < SUBDIVISIONS - 1) {
            addTile([point(u + 1, v), point(u + 1, v + 1), point(u, v + 1)], 0);
          }
        }
      }
    });

    for (let i = 0; i < LOOSE_TILES; i++) {
      const centre = normalize([random() - 0.5, (random() - 0.5) * 0.7, random() - 0.5]);
      const size = 0.025 + random() * 0.055;
      const right = normalize([centre[2], 0, -centre[0]]);
      const up = cross(centre, right);
      const corner = (x, y) => centre.map((n, axis) => n + (right[axis] * x + up[axis] * y) * size);
      addTile([corner(0, 1), corner(-0.87, -0.5), corner(0.87, -0.5)], 1);
    }

    return new Float32Array(data);
  }

  /* Shaders */

  const vertexShader = `
    #define PI 3.14159265

    attribute vec3 aPosition;
    attribute vec3 aCentre;
    attribute vec3 aSeed; // x, y: random, z: 1.0 for loose tiles

    uniform mat3 uRotation;
    uniform float uTime;
    uniform float uIntro;
    uniform float uWave;
    uniform float uScroll;
    uniform float uDiameter;
    uniform vec3 uWaveOrigin;
    uniform vec3 uPointer;
    uniform float uPointerStrength;
    uniform vec2 uResolution;

    varying vec2 vUv;
    varying vec3 vLight;
    varying float vNextImage;
    varying float vSide; // 0.0 front, 0.5 inside of the globe, 1.0 loose tile
    varying float vTint;

    vec3 rotateAround(vec3 v, vec3 axis, float angle) {
      return v * cos(angle) + cross(axis, v) * sin(angle) + axis * dot(axis, v) * (1.0 - cos(angle));
    }

    mat3 rotationY(float angle) {
      float c = cos(angle);
      float s = sin(angle);
      return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c);
    }

    void main() {
      float loose = aSeed.z;
      mat3 rotation = loose > 0.5 ? rotationY(uTime * (0.12 + aSeed.x * 0.16)) : uRotation;
      vec3 normal = rotation * aCentre;
      vec3 position = rotation * aPosition;
      vec3 tangent = normalize(cross(normal, vec3(0.35, 1.0, 0.2)));

      vUv = position.xy * 0.47 + 0.5;

      // Flip to the next image when the wave arrives.
      float distanceToWave = acos(clamp(dot(normal, uWaveOrigin), -1.0, 1.0)) / PI;
      float flip = smoothstep(0.0, 1.0, (uWave * 1.5 - distanceToWave - aSeed.x * 0.1) / 0.34);
      vNextImage = step(0.5, flip);
      float flipAngle = (flip - vNextImage) * PI;
      float flipLift = sin(flip * PI);

      float hover = loose > 0.5 ? 0.0 : uPointerStrength * smoothstep(0.62, 0.0, distance(normal, uPointer));
      float hoverAngle = hover * 0.5 * sin(uTime * 2.0 + aSeed.x * 6.0);

      float assembled = 1.0 - pow(1.0 - clamp(uIntro * 1.7 - aSeed.y * 0.7, 0.0, 1.0), 3.0);
      float scattered = 1.0 - assembled;

      vec3 offset = (position - normal) * 0.955;
      offset = rotateAround(offset, tangent, flipAngle + hoverAngle);
      float tumble = scattered * 7.0 * (aSeed.x - 0.5)
        + uScroll * 4.0 * (aSeed.y - 0.5)
        + loose * uTime * (0.3 + aSeed.y);
      offset = rotateAround(offset, normalize(vec3(aSeed.y - 0.5, aSeed.x - 0.5, 0.4)), tumble);

      float lift = flipLift * (0.1 + aSeed.y * 0.1)
        + hover * (0.1 + aSeed.x * 0.1)
        + scattered * (1.2 + aSeed.x * 2.2)
        + uScroll * (0.1 + aSeed.x * 0.9)
        + loose * (0.16 + aSeed.x * 0.3 + 0.03 * sin(uTime + aSeed.y * 20.0));

      vec3 world = normal * (1.0 + lift) + offset * mix(0.2, 1.0, assembled);

      vec3 facing = rotateAround(normal, tangent, flipAngle + hoverAngle);
      float diffuse = max(dot(facing, normalize(vec3(-0.45, 0.75, 0.65))), 0.0);
      float rim = pow(1.0 - max(normal.z, 0.0), 3.0);
      vLight = vec3(0.56 + 0.5 * diffuse + flipLift * 0.16)
        + vec3(1.0, 0.55, 0.5) * rim * 0.3
        + vec3(1.0, 0.85, 0.6) * pow(diffuse, 18.0) * 0.2;

      vSide = loose > 0.5 ? 1.0 : 0.5 * step(normal.z + 0.02, 0.0);
      vTint = aSeed.y;

      float perspective = 1.0 / (1.0 - world.z * 0.16);
      gl_Position = vec4(world.xy * uDiameter * perspective / uResolution, -world.z * 0.2, 1.0);
    }
  `;

  const fragmentShader = `
    precision mediump float;

    const vec3 GOLD = vec3(1.0, 0.75, 0.29);
    const vec3 CRIMSON = vec3(0.86, 0.13, 0.24);
    const vec3 CORAL = vec3(0.93, 0.25, 0.33);
    const vec3 PINK = vec3(1.0, 0.83, 0.83);
    const vec3 INSIDE = vec3(0.38, 0.02, 0.11);

    uniform sampler2D uImage;
    uniform sampler2D uNextImage;

    varying vec2 vUv;
    varying vec3 vLight;
    varying float vNextImage;
    varying float vSide;
    varying float vTint;

    void main() {
      vec3 color = vNextImage > 0.5 ? texture2D(uNextImage, vUv).rgb : texture2D(uImage, vUv).rgb;

      if (vSide > 0.75) {
        color = vTint > 0.7 ? GOLD : vTint > 0.4 ? PINK : CORAL;
      } else if (vSide > 0.25) {
        gl_FragColor = vec4(INSIDE, 1.0);
        return;
      } else if (vTint > 0.985) {
        color = GOLD;
      } else if (vTint > 0.965) {
        color = CRIMSON;
      } else if (vTint > 0.95) {
        color = PINK;
      }

      gl_FragColor = vec4(min(color * vLight, 1.0), 1.0);
    }
  `;

  function compileShader(type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(shader));
    }
    return shader;
  }

  function createProgram() {
    const program = gl.createProgram();
    gl.attachShader(program, compileShader(gl.VERTEX_SHADER, vertexShader));
    gl.attachShader(program, compileShader(gl.FRAGMENT_SHADER, fragmentShader));
    gl.linkProgram(program);
    gl.useProgram(program);
    return program;
  }

  /* Setup */

  let program;
  try {
    program = createProgram();
  } catch (error) {
    console.error(error);
    return useFallback();
  }

  const tiles = buildTiles();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, tiles, gl.STATIC_DRAW);

  ['aPosition', 'aCentre', 'aSeed'].forEach((name, index) => {
    const location = gl.getAttribLocation(program, name);
    const { BYTES_PER_ELEMENT: bytes } = Float32Array;
    gl.enableVertexAttribArray(location);
    gl.vertexAttribPointer(location, 3, gl.FLOAT, false, FLOATS_PER_VERTEX * bytes, index * 3 * bytes);
  });

  const uniform = (name) => gl.getUniformLocation(program, name);
  const uniforms = {
    rotation: uniform('uRotation'),
    time: uniform('uTime'),
    intro: uniform('uIntro'),
    wave: uniform('uWave'),
    scroll: uniform('uScroll'),
    diameter: uniform('uDiameter'),
    waveOrigin: uniform('uWaveOrigin'),
    pointer: uniform('uPointer'),
    pointerStrength: uniform('uPointerStrength'),
    resolution: uniform('uResolution'),
  };

  gl.uniform1i(uniform('uImage'), 0);
  gl.uniform1i(uniform('uNextImage'), 1);
  gl.enable(gl.DEPTH_TEST);
  gl.clearColor(0, 0, 0, 0);

  const textures = [];

  async function loadTexture(name) {
    const image = new Image();
    image.src = IMAGE_PATH + name;
    await image.decode();

    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    textures.push(texture);
  }

  /* State */

  const REST_TILT = 0.25;

  const view = { width: 1, height: 1, radius: 1 };
  const rotation = { x: REST_TILT, y: 0 };
  const velocity = { x: 0, y: 0 };
  const pointer = { position: [0, 0, 1], strength: 0, target: 0 };

  let drag = null;
  let time = 0;
  let lastFrame = 0;
  let intro = reducedMotion ? 1 : 0;
  let scroll = 0;
  let imageIndex = 0;
  let imageTime = 0;
  let wave = 0;
  let waveOrigin = [-0.7, 0.5, 0.5];
  let isVisible = true;
  let isRunning = false;

  function resize() {
    const pixelRatio = Math.min(devicePixelRatio || 1, 2);
    view.width = canvas.clientWidth;
    view.height = canvas.clientHeight;
    view.radius = Math.min(view.width, view.height) * 0.335;
    canvas.width = view.width * pixelRatio;
    canvas.height = view.height * pixelRatio;
    gl.viewport(0, 0, canvas.width, canvas.height);
  }

  function rotationMatrix({ x, y }) {
    const [cx, sx, cy, sy] = [Math.cos(x), Math.sin(x), Math.cos(y), Math.sin(y)];
    return [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy];
  }

  function render() {
    gl.uniformMatrix3fv(uniforms.rotation, false, rotationMatrix(rotation));
    gl.uniform1f(uniforms.time, time);
    gl.uniform1f(uniforms.intro, intro);
    gl.uniform1f(uniforms.wave, wave);
    gl.uniform1f(uniforms.scroll, scroll);
    gl.uniform1f(uniforms.diameter, view.radius * 2);
    gl.uniform3fv(uniforms.waveOrigin, waveOrigin);
    gl.uniform3fv(uniforms.pointer, pointer.position);
    gl.uniform1f(uniforms.pointerStrength, pointer.strength);
    gl.uniform2f(uniforms.resolution, view.width, view.height);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, textures[imageIndex % textures.length]);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, textures[(imageIndex + 1) % textures.length]);

    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, tiles.length / FLOATS_PER_VERTEX);
  }

  const ease = (rate, dt) => 1 - Math.exp(-rate * dt);

  function updateRotation(dt) {
    if (drag) return;
    rotation.y += (0.16 + velocity.y) * dt;
    rotation.x += (velocity.x + (REST_TILT - rotation.x) * 0.5) * dt;
    velocity.x *= Math.exp(-2 * dt);
    velocity.y *= Math.exp(-1.6 * dt);
  }

  function updateImage(dt) {
    if (intro < 1 || textures.length < 2) return;
    imageTime += dt;
    wave = clamp((imageTime - HOLD_SECONDS) / FLIP_SECONDS, 0, 1);
    if (wave < 1) return;

    imageIndex++;
    imageTime = 0;
    wave = 0;
    const angle = imageIndex * 2.4;
    waveOrigin = normalize([Math.cos(angle), Math.sin(angle), 0.5]);
  }

  function update(dt) {
    time += dt;
    intro = Math.min(1, intro + dt / INTRO_SECONDS);
    pointer.strength += (pointer.target - pointer.strength) * ease(6, dt);

    const heroHeight = container.parentElement.offsetHeight || 1;
    const progress = clamp(scrollY / heroHeight, 0, 1);
    scroll += (progress ** 2 - scroll) * ease(8, dt);

    updateRotation(dt);
    updateImage(dt);
  }

  function tick(now) {
    const dt = Math.min((now - lastFrame) / 1000, 0.05);
    lastFrame = now;
    update(dt);
    render();

    isRunning = isVisible && !document.hidden;
    if (isRunning) requestAnimationFrame(tick);
  }

  function start() {
    if (isRunning || reducedMotion) return;
    isRunning = true;
    lastFrame = performance.now();
    requestAnimationFrame(tick);
  }

  /* Interaction */

  function movePointer(event) {
    const rect = canvas.getBoundingClientRect();
    let x = (event.clientX - rect.left - view.width / 2) / view.radius;
    let y = (view.height / 2 - event.clientY + rect.top) / view.radius;
    const distance = Math.hypot(x, y);

    pointer.target = distance < 1.15 ? 1 : 0;
    if (!pointer.target) return;

    const scale = distance > 0.98 ? 0.98 / distance : 1;
    x *= scale;
    y *= scale;
    pointer.position = [x, y, Math.sqrt(1 - x * x - y * y)];
  }

  function endDrag(event) {
    drag = null;
    if (event.pointerType !== 'mouse') pointer.target = 0;
  }

  canvas.addEventListener('pointerdown', (event) => {
    drag = { x: event.clientX, y: event.clientY, time: event.timeStamp };
    velocity.x = 0;
    velocity.y = 0;
    movePointer(event);
    canvas.setPointerCapture(event.pointerId);
  });

  canvas.addEventListener('pointermove', (event) => {
    movePointer(event);
    if (!drag) return;

    const dt = Math.max(0.008, (event.timeStamp - drag.time) / 1000);
    const dx = (event.clientX - drag.x) / view.radius;
    const dy = (event.clientY - drag.y) / view.radius;
    rotation.y += dx;
    rotation.x = clamp(rotation.x + dy, -1.2, 1.2);
    velocity.y = clamp(dx / dt, -5, 5);
    velocity.x = clamp(dy / dt, -3, 3);
    drag = { x: event.clientX, y: event.clientY, time: event.timeStamp };

    if (reducedMotion) render();
  });

  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener('pointerleave', () => {
    pointer.target = 0;
  });
  canvas.addEventListener('webglcontextlost', useFallback);
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  /* Start */

  async function init() {
    const [firstImage, ...otherImages] = container.dataset.images.split(' ');

    resize();
    await loadTexture(firstImage);
    container.classList.add('is-ready');
    render();
    start();

    new ResizeObserver(() => {
      resize();
      render();
    }).observe(canvas);

    new IntersectionObserver(([entry]) => {
      isVisible = entry.isIntersecting;
      if (isVisible) start();
    }).observe(canvas);

    if (reducedMotion) return;
    if (document.readyState !== 'complete') {
      await new Promise((resolve) => addEventListener('load', resolve, { once: true }));
    }
    for (const name of otherImages) await loadTexture(name);
  }

  init().catch((error) => {
    console.error(error);
    if (!textures.length) useFallback();
  });
})();
