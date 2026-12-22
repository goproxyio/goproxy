// Orthographic projection. Only the small lights move, so the globe is drawn once per theme.
(() => {
  const canvas = document.querySelector('.art canvas');
  const ctx = canvas.getContext('2d');
  const map = new Image();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const rad = Math.PI / 180;
  const radius = 259;
  const tilt = 25 * rad;
  const hubs = [
    [8, 50], [55, 25], [104, 1], [139, 36], [116, 40], [78, 18],
    [18, -34], [36, -1], [121, 15], [114, 22], [37, 56], [115, -32],
  ];
  const routes = [
    [0, 4, 115], [0, 1, 44], [0, 7, 64], [1, 5, 40], [1, 9, 116],
    [3, 4, 46], [3, 2, 90], [5, 2, 45], [2, 11, 68], [7, 2, 90],
    [6, 7, 50], [4, 9, 32], [10, 3, 132], [8, 11, 43], [0, 10, 36],
  ];

  function project(lon, lat) {
    const a = (lon - 68) * rad;
    const b = lat * rad;
    const z = Math.cos(b) * Math.cos(a);
    return [
      radius * Math.cos(b) * Math.sin(a),
      radius * (z * Math.sin(tilt) - Math.sin(b) * Math.cos(tilt)),
      z * Math.cos(tilt) + Math.sin(b) * Math.sin(tilt),
    ];
  }

  function render(mask) {
    const dark = document.documentElement.dataset.theme === 'dark';
    ctx.setTransform(2, 0, 0, 2, 700, 650);
    ctx.clearRect(-350, -325, 700, 650);
    const circle = (x, y, r, color, stroke = false) => {
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      if (stroke) {
        ctx.strokeStyle = color;
        ctx.stroke();
      } else {
        ctx.fillStyle = color;
        ctx.fill();
      }
    };
    const grid = dark ? '#278ee642' : '#1c83d42e';
    ctx.lineWidth = 0.8;
    ctx.setLineDash([2, 6]);
    circle(0, 0, 305, grid, true);
    ctx.setLineDash([]);
    circle(0, 0, 284, grid, true);
    for (let i = 0; i < 360; i += 5) {
      const angle = rad * i;
      const r = i % 45 ? 292 : 298;
      ctx.beginPath();
      ctx.moveTo(288 * Math.cos(angle), 288 * Math.sin(angle));
      ctx.lineTo(r * Math.cos(angle), r * Math.sin(angle));
      ctx.stroke();
    }
    const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 307);
    const colors = dark
      ? ['#071c37', '#082953', '#09478a', '#1474c98a', '#138bff00']
      : ['#f7fcff', '#ecf8ff', '#c4e5ff', '#72c6ff4a', '#56bfff00'];
    [0, 0.67, 0.835, 0.847, 1].forEach((at, i) => gradient.addColorStop(at, colors[i]));
    circle(0, 0, 307, gradient);
    circle(0, 0, radius, dark ? '#52c7ff' : '#62baff', true);
    // Sample the land mask at approximately equal distances on the sphere.
    for (let lat = -85; lat < 86; lat += 1.12) {
      const step = 1.12 / Math.cos(lat * rad);
      for (let lon = -180; lon < 180; lon += step) {
        const [x, y, depth] = project(lon, lat);
        if (depth < 0.025) continue;
        const row = Math.floor((90 - lat) * 256 / 180);
        const col = Math.floor((lon + 180) * 512 / 360);
        const land = mask[4 * (row * 512 + col)];
        const shade = (Math.sin(lon * 27 + lat * 56) + 1) * 0.11;
        const color = y + x * 0.45 < -25 ? (dark ? '#45dfff' : '#009de0') : (dark ? '#378bff' : '#2476ef');
        ctx.globalAlpha = (land ? 0.7 + shade : 0.15) * Math.min(1, depth * 3);
        circle(x, y, land ? 1.78 : 0.88, color);
      }
    }
    ctx.globalAlpha = 1;
    const points = hubs.map(([lon, lat]) => project(lon, lat));
    const paths = routes.map(([from, to, height]) => {
      const [x, y] = points[from];
      const [u, v] = points[to];
      const midX = (x + u) / 2 + (x + u) * 0.12;
      const midY = (y + v) / 2 - height;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.quadraticCurveTo(midX, midY, u, v);
      ctx.strokeStyle = dark ? '#69deffb0' : '#147ce3ad';
      ctx.lineWidth = 1.45;
      ctx.stroke();
      return t => [
        x * (1 - t) ** 2 + 2 * midX * t * (1 - t) + u * t * t,
        y * (1 - t) ** 2 + 2 * midY * t * (1 - t) + v * t * t,
      ];
    });
    for (const [x, y] of points) {
      circle(x, y, 13, '#0abbff45');
      circle(x, y, 7, dark ? '#02bfff' : '#fff');
      circle(x, y, 4.5, dark ? '#fff' : '#087cf0');
    }
    return paths;
  }

  map.onload = () => {
    const scratch = document.createElement('canvas');
    scratch.width = map.width;
    scratch.height = map.height;
    const buffer = scratch.getContext('2d');
    buffer.drawImage(map, 0, 0);
    const mask = buffer.getImageData(0, 0, map.width, map.height).data;
    scratch.width = canvas.width;
    scratch.height = canvas.height;
    let paths, frame, visible = false, last = 0;
    function animate(time) {
      frame = requestAnimationFrame(animate);
      if (time - last < 40) return;
      last = time;
      ctx.clearRect(-350, -325, 700, 650);
      ctx.drawImage(scratch, -350, -325, 700, 650);
      ctx.fillStyle = document.documentElement.dataset.theme === 'dark' ? '#fff' : '#0068cc';
      paths.forEach((path, i) => {
        const [x, y] = path((time / (3100 + 270 * (i % 5)) + i * 0.37) % 1);
        ctx.beginPath();
        ctx.arc(x, y, 2.4, 0, 2 * Math.PI);
        ctx.fill();
      });
    }
    function update() {
      cancelAnimationFrame(frame);
      paths = render(mask);
      buffer.clearRect(0, 0, scratch.width, scratch.height);
      buffer.drawImage(canvas, 0, 0);
      if (visible && !motion.matches) frame = requestAnimationFrame(animate);
    }
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      update();
    }).observe(canvas);
    new MutationObserver(update).observe(document.documentElement, { attributeFilter: ['data-theme'] });
    motion.addEventListener('change', update);
    update();
  };
  map.src = '/assets/land.png';
})();
