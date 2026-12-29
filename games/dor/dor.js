(() => {
  const canvas = document.querySelector('.kite-canvas');
  const hero = canvas.parentElement;
  const ctx = canvas.getContext('2d');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const COLORS = { red: '#d93a2b', cream: '#f6e3b4', gold: '#f5b02e', ink: '#2b2150', tail: '#d8402b' };
  const WIDE_LAYOUT = 900;
  const TAIL_POINTS = 16;

  let width = 0;
  let height = 0;
  let kite = null;
  let pointer = null;
  let lastFrame = 0;
  let isVisible = true;
  let isRunning = false;

  const velocity = { x: 0, y: 0 };
  const tail = Array.from({ length: TAIL_POINTS }, () => ({ x: 0, y: 0 }));

  const clamp = (value, min, max) => Math.max(min, Math.min(max, value));
  const isWide = () => width > WIDE_LAYOUT;
  const kiteSize = () => clamp(width * 0.055, 40, 74);
  const restPosition = () =>
    isWide() ? { x: width * 0.56, y: height * 0.3 } : { x: width * 0.82, y: height * 0.135 };
  const kiteAngle = (time) => clamp(velocity.x * 0.0016, -0.7, 0.7) + Math.sin(time * 1.3) * 0.08 + 0.16;

  function resize() {
    const pixelRatio = Math.min(devicePixelRatio || 1, 2);
    width = hero.clientWidth;
    height = hero.clientHeight;
    canvas.width = width * pixelRatio;
    canvas.height = height * pixelRatio;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    kite ??= restPosition();
  }

  function update(dt, time) {
    const rest = restPosition();
    const target = {
      x: rest.x + Math.sin(time * 0.6) * width * 0.02,
      y: rest.y + Math.sin(time * 0.93) * height * 0.022,
    };
    if (pointer) {
      target.x += (pointer.x - target.x) * 0.35;
      target.y += (pointer.y - target.y) * 0.35;
    }

    for (const axis of ['x', 'y']) {
      velocity[axis] += ((target[axis] - kite[axis]) * 9 - velocity[axis] * 3.2) * dt;
      kite[axis] += velocity[axis] * dt;
    }

    updateTail(dt, time);
  }

  function updateTail(dt, time) {
    const size = kiteSize();
    const angle = kiteAngle(time);
    const segment = size * (isWide() ? 0.2 : 0.11);

    tail[0] = { x: kite.x - Math.sin(angle) * size, y: kite.y + Math.cos(angle) * size };
    for (let i = 1; i < tail.length; i++) {
      const point = tail[i];
      const previous = tail[i - 1];
      point.x += (Math.sin(time * 3 - i * 0.55) * 34 - 46) * dt;
      point.y += 95 * dt;

      const dx = point.x - previous.x;
      const dy = point.y - previous.y;
      const distance = Math.hypot(dx, dy) || 1;
      point.x = previous.x + (dx / distance) * segment;
      point.y = previous.y + (dy / distance) * segment;
    }
  }

  function tracePolygon(points) {
    ctx.beginPath();
    points.forEach(([x, y]) => ctx.lineTo(x, y));
    ctx.closePath();
  }

  const diamond = (size) => [
    [0, -size],
    [size, 0],
    [0, size],
    [-size, 0],
  ];

  function drawString() {
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.75)';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(kite.x, kite.y);
    ctx.quadraticCurveTo(kite.x * 0.55 + 10, height * 0.86, -10, height * 0.97);
    ctx.stroke();
  }

  function drawTail(size) {
    ctx.strokeStyle = COLORS.tail;
    ctx.lineWidth = size * 0.13;
    ctx.beginPath();
    tail.forEach(({ x, y }) => ctx.lineTo(x, y));
    ctx.stroke();
  }

  function drawKite(size, angle) {
    ctx.save();
    ctx.translate(kite.x, kite.y);
    ctx.rotate(angle);

    for (let quarter = 0; quarter < 4; quarter++) {
      ctx.fillStyle = quarter % 2 ? COLORS.cream : COLORS.red;
      tracePolygon([
        [0, 0],
        [size / 2, -size / 2],
        [0, -size],
        [-size / 2, -size / 2],
      ]);
      ctx.fill();
      ctx.rotate(Math.PI / 2);
    }

    ctx.strokeStyle = COLORS.gold;
    ctx.lineWidth = size * 0.12;
    tracePolygon(diamond(size));
    ctx.stroke();

    ctx.fillStyle = COLORS.ink;
    ctx.lineWidth = size * 0.09;
    tracePolygon(diamond(size * 0.17));
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }

  function render(time) {
    const size = kiteSize();
    ctx.clearRect(0, 0, width, height);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    drawString();
    drawTail(size);
    drawKite(size, kiteAngle(time));
  }

  function tick(now) {
    const dt = Math.min((now - lastFrame) / 1000, 0.03);
    lastFrame = now;
    update(dt, now / 1000);
    render(now / 1000);

    isRunning = isVisible && !document.hidden;
    if (isRunning) requestAnimationFrame(tick);
  }

  function start() {
    if (isRunning || reducedMotion) return;
    isRunning = true;
    lastFrame = performance.now();
    requestAnimationFrame(tick);
  }

  function renderStill() {
    for (let i = 0; i < 200; i++) update(0.016, 1);
    render(1);
  }

  hero.addEventListener('pointermove', (event) => {
    const rect = hero.getBoundingClientRect();
    pointer = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  });
  hero.addEventListener('pointerleave', () => {
    pointer = null;
  });
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) start();
  });

  new ResizeObserver(() => {
    resize();
    if (reducedMotion) renderStill();
  }).observe(hero);

  new IntersectionObserver(([entry]) => {
    isVisible = entry.isIntersecting;
    if (isVisible) start();
  }).observe(hero);

  resize();
  start();
})();
