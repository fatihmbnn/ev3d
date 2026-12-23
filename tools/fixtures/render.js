// Browser-side renderer for the synthetic floor plan fixtures (run by generate.mjs in Chromium).
// window.renderFixture(spec) → { dataUrl, width, height, pixelsPerMeter, origin } (origin = image
// pixel of plan (0, 0) before any photo/scan distortion).

(function () {
  function rng(seed) {
    let a = seed >>> 0;
    return function () {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  const STYLES = {
    clean: { bg: "#ffffff", wall: "#111111", text: "#222222", font: "Arial", ppm: 90 },
    listing: { bg: "#ffffff", wall: "#4a4a4a", text: "#333333", font: "Segoe UI", ppm: 80 },
    photo: { bg: "#fbfaf6", wall: "#1a1a1a", text: "#222222", font: "Arial", ppm: 80 },
    hand: { bg: "#fdfdf8", wall: "#1d2a6b", text: "#1d2a6b", font: "Segoe Print", ppm: 85 },
    scan: { bg: "#ffffff", wall: "#000000", text: "#000000", font: "Times New Roman", ppm: 75 },
    color: { bg: "#ffffff", wall: "#20315e", text: "#20315e", font: "Verdana", ppm: 80 },
    furnished: { bg: "#ffffff", wall: "#111111", text: "#222222", font: "Arial", ppm: 90 },
    // Sales brochure: grey walls with a dark outline, thin brown furniture, small labels.
    brochure: {
      bg: "#efedea",
      wall: "#8f8f8f",
      outline: "#1f1f1f",
      furniture: "#8b8075",
      text: "#6d645c",
      font: "Segoe UI",
      ppm: 90,
    },
  };

  const FLOOR_COLORS = {
    living: "#f3e3c3",
    bedroom: "#e6cfa6",
    kitchen: "#dfe6ea",
    bathroom: "#cfe3ee",
    wc: "#cfe3ee",
    hall: "#ece6dc",
    balcony: "#e2e2e2",
    storage: "#e8e8e8",
    other: "#eeeeee",
  };
  const ROOM_COLORS = {
    living: "#ffd9a8",
    bedroom: "#bfe3c0",
    kitchen: "#ffe9a0",
    bathroom: "#a9d6f5",
    wc: "#a9d6f5",
    hall: "#e3d0f2",
    balcony: "#d9d9d9",
    storage: "#d9d9d9",
    other: "#eeeeee",
  };

  const dist = (a, b) => Math.hypot(b.x - a.x, b.y - a.y);

  function fmtLen(m, style, r) {
    if (style === "listing") return (m * 100).toFixed(0);
    if (style === "scan") return m.toFixed(2);
    if (style === "hand") return `${m.toFixed(2).replace(".", ",")}`;
    return r() < 0.5 ? `${m.toFixed(2).replace(".", ",")}` : `${m.toFixed(2).replace(".", ",")} m`;
  }

  function wobblyLine(ctx, ax, ay, bx, by, r, amp) {
    const len = Math.hypot(bx - ax, by - ay);
    const n = Math.max(2, Math.round(len / 25));
    const nx = -(by - ay) / len;
    const ny = (bx - ax) / len;
    let off = 0;
    ctx.beginPath();
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      off = off * 0.6 + (r() - 0.5) * amp;
      const e = i === 0 || i === n ? 0 : off;
      const x = ax + (bx - ax) * t + nx * e;
      const y = ay + (by - ay) * t + ny * e;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }

  function drawPlan(spec) {
    const st = STYLES[spec.style];
    const r = rng(spec.seed || 7);
    const plan = spec.plan;
    const ppm = st.ppm;
    const brochure = spec.style === "brochure";
    const margin = spec.dims ? 2.0 : 1.0; // metres of margin
    const top = spec.style === "listing" ? 60 : brochure ? 190 : 0; // title block (px)
    let maxX = 0;
    let maxY = 0;
    for (const w of plan.walls) {
      maxX = Math.max(maxX, w.a.x, w.b.x);
      maxY = Math.max(maxY, w.a.y, w.b.y);
    }
    const width = Math.round((maxX + 2 * margin) * ppm);
    const height = Math.round((maxY + 2 * margin) * ppm + top);
    const c = document.createElement("canvas");
    c.width = width;
    c.height = height;
    const ctx = c.getContext("2d");
    ctx.fillStyle = st.bg;
    ctx.fillRect(0, 0, width, height);
    const ox = margin * ppm;
    const oy = margin * ppm + top;
    const P = (p) => ({ x: ox + p.x * ppm, y: oy + p.y * ppm });

    // Floor fills.
    if (spec.style === "listing" || spec.style === "color") {
      for (const room of plan.rooms) {
        ctx.beginPath();
        room.polygon.forEach((p, i) => {
          const q = P(p);
          if (i === 0) ctx.moveTo(q.x, q.y);
          else ctx.lineTo(q.x, q.y);
        });
        ctx.closePath();
        ctx.fillStyle =
          spec.style === "listing" ? FLOOR_COLORS[room.type] || "#eee" : ROOM_COLORS[room.type];
        ctx.fill();
        if (spec.style === "listing" && (room.type === "living" || room.type === "bedroom")) {
          // Parquet hint: thin plank lines.
          ctx.save();
          ctx.clip();
          ctx.strokeStyle = "rgba(150,110,60,0.25)";
          ctx.lineWidth = 1;
          for (let x = 0; x < width; x += 0.18 * ppm) {
            ctx.beginPath();
            ctx.moveTo(x, 0);
            ctx.lineTo(x, height);
            ctx.stroke();
          }
          ctx.restore();
        }
      }
    }

    // Furniture (thin lines, never walls).
    if (spec.style === "furnished") drawFurniture(ctx, plan, P, ppm);

    if (brochure) drawBrochureFurniture(ctx, plan, P, ppm, st);
    // Drawn with random numbers of its own, so the walls of a style look the same either way.
    if (spec.symbols) drawSymbols(ctx, plan, P, ppm, spec, rng((spec.seed || 7) + 100));

    // Walls.
    ctx.lineCap = "square";
    if (brochure) {
      // Dark outline around the union of the walls: every wall wider first, grey on top.
      for (const w of plan.walls) {
        const a = P(w.a);
        const b = P(w.b);
        ctx.strokeStyle = st.outline;
        ctx.lineWidth = w.thickness * ppm + 3;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = st.wall;
    for (const w of plan.walls) {
      const a = P(w.a);
      const b = P(w.b);
      const t = w.thickness * ppm;
      ctx.strokeStyle = w.kind === "railing" ? st.bg : st.wall;
      if (spec.style === "hand") {
        ctx.lineCap = "round";
        ctx.lineWidth = t * (0.75 + r() * 0.35);
        // Hand drawn: slight overshoot at the ends.
        const len = dist(a, b);
        const ux = (b.x - a.x) / len;
        const uy = (b.y - a.y) / len;
        const o1 = (r() - 0.3) * 0.12 * ppm;
        const o2 = (r() - 0.3) * 0.12 * ppm;
        wobblyLine(ctx, a.x - ux * o1, a.y - uy * o1, b.x + ux * o2, b.y + uy * o2, r, 4);
      } else {
        ctx.lineWidth = t;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }

    // Openings.
    const wallsById = new Map(plan.walls.map((w) => [w.id, w]));
    for (const o of plan.openings) {
      const w = wallsById.get(o.wallId);
      const a = P(w.a);
      const b = P(w.b);
      const len = dist(a, b);
      const ux = (b.x - a.x) / len;
      const uy = (b.y - a.y) / len;
      const nx = -uy;
      const ny = ux;
      const t = w.thickness * ppm;
      const s0 = (o.offset - o.width / 2) * ppm;
      const s1 = (o.offset + o.width / 2) * ppm;
      const p0 = { x: a.x + ux * s0, y: a.y + uy * s0 };
      const p1 = { x: a.x + ux * s1, y: a.y + uy * s1 };
      // Clear the gap.
      ctx.save();
      ctx.fillStyle = st.bg;
      ctx.beginPath();
      const h = t / 2 + (brochure ? 2.5 : 1.5);
      ctx.moveTo(p0.x + nx * h, p0.y + ny * h);
      ctx.lineTo(p1.x + nx * h, p1.y + ny * h);
      ctx.lineTo(p1.x - nx * h, p1.y - ny * h);
      ctx.lineTo(p0.x - nx * h, p0.y - ny * h);
      ctx.closePath();
      ctx.fill();
      ctx.restore();
      ctx.strokeStyle = st.outline || st.wall;
      ctx.lineCap = "butt";
      if (o.type === "sliding_door") {
        // Two overlapping glazed leaves inside the wall, jambs at both ends.
        ctx.lineWidth = 1.5;
        const at = (s, k) => ({
          x: a.x + ux * s + nx * t * k,
          y: a.y + uy * s + ny * t * k,
        });
        const mid = (s0 + s1) / 2;
        const lap = 0.08 * ppm;
        for (const [q0, q1, k0, k1] of [
          [s0, mid + lap, -0.18, 0],
          [mid - lap, s1, 0, 0.18],
          [s0, s0, -0.5, 0.5],
          [s1, s1, -0.5, 0.5],
        ]) {
          const c = [at(q0, k0), at(q1, k0), at(q1, k1), at(q0, k1)];
          ctx.beginPath();
          c.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          ctx.closePath();
          ctx.stroke();
        }
      } else if (o.type === "window") {
        ctx.lineWidth = Math.max(1, ppm * 0.015);
        for (const k of [-0.5, 0, 0.5]) {
          ctx.beginPath();
          ctx.moveTo(p0.x + nx * t * k, p0.y + ny * t * k);
          ctx.lineTo(p1.x + nx * t * k, p1.y + ny * t * k);
          ctx.stroke();
        }
        for (const p of [p0, p1]) {
          ctx.beginPath();
          ctx.moveTo(p.x + nx * h, p.y + ny * h);
          ctx.lineTo(p.x - nx * h, p.y - ny * h);
          ctx.stroke();
        }
      } else if (o.type === "door") {
        const hinge = o.swing === "right" ? p1 : p0;
        const free = o.swing === "right" ? p0 : p1;
        const side = 1;
        const wpx = o.width * ppm;
        const leaf = { x: hinge.x + nx * side * wpx, y: hinge.y + ny * side * wpx };
        ctx.lineWidth = Math.max(1, ppm * 0.02);
        ctx.beginPath();
        ctx.moveTo(hinge.x, hinge.y);
        ctx.lineTo(leaf.x, leaf.y);
        ctx.stroke();
        ctx.lineWidth = Math.max(1, ppm * 0.01);
        const a0 = Math.atan2(free.y - hinge.y, free.x - hinge.x);
        const a1 = Math.atan2(leaf.y - hinge.y, leaf.x - hinge.x);
        let d = a1 - a0;
        while (d > Math.PI) d -= 2 * Math.PI;
        while (d < -Math.PI) d += 2 * Math.PI;
        ctx.beginPath();
        ctx.arc(hinge.x, hinge.y, wpx, a0, a1, d < 0);
        ctx.stroke();
      }
    }

    // Room labels.
    if (spec.labels !== false) {
      ctx.fillStyle = st.text;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      for (const room of plan.rooms) {
        const spot = plan.labelSpots?.[room.name];
        const q = P(spot ? { x: spot[0], y: spot[1] } : labelPoint(room.polygon));
        const size = spot ? 0.7 : 1; // smaller among furniture
        // Architectural plans write the net floor area (inside the wall faces).
        const area = Math.abs(polyArea(netPolygon(room.polygon, plan.walls)));
        const name =
          spec.style === "scan" || spec.style === "hand"
            ? room.name.toLocaleUpperCase("tr-TR")
            : room.name;
        if (brochure) {
          drawBrochureLabel(ctx, room, name, area, P, ppm, st);
          continue;
        }
        ctx.font = `${spec.style === "hand" ? "" : "bold "}${Math.round(ppm * 0.26 * size)}px "${st.font}"`;
        ctx.fillText(name, q.x, q.y - ppm * 0.15 * size);
        if (spec.style !== "hand") {
          ctx.font = `${Math.round(ppm * 0.2 * size)}px "${st.font}"`;
          ctx.fillText(`${area.toFixed(1).replace(".", ",")} m²`, q.x, q.y + ppm * 0.2 * size);
        }
      }
    }

    // Dimension lines along the top and left of the outline.
    if (spec.dims) {
      ctx.strokeStyle = st.text;
      ctx.fillStyle = st.text;
      ctx.lineWidth = 1;
      ctx.font = `${Math.round(ppm * 0.22)}px "${st.font}"`;
      ctx.textAlign = "center";
      ctx.textBaseline = "bottom";
      const xs = new Set([0, maxX]);
      const ys = new Set([0, maxY]);
      for (const w of plan.walls) {
        if (w.kind !== "interior") continue;
        if (Math.abs(w.a.x - w.b.x) < 1e-6 && Math.min(w.a.y, w.b.y) < 1e-6) xs.add(w.a.x);
        if (Math.abs(w.a.y - w.b.y) < 1e-6 && Math.min(w.a.x, w.b.x) < 1e-6) ys.add(w.a.y);
      }
      const xl = [...xs].sort((p, q) => p - q);
      const yl = [...ys].sort((p, q) => p - q);
      const yTop = oy - 0.9 * ppm;
      ctx.beginPath();
      ctx.moveTo(ox, yTop);
      ctx.lineTo(ox + maxX * ppm, yTop);
      for (const x of xl) {
        ctx.moveTo(ox + x * ppm, yTop - 6);
        ctx.lineTo(ox + x * ppm, yTop + 6);
      }
      ctx.stroke();
      for (let i = 0; i + 1 < xl.length; i++) {
        const m = xl[i + 1] - xl[i];
        ctx.fillText(fmtLen(m, spec.style, r), ox + ((xl[i] + xl[i + 1]) / 2) * ppm, yTop - 4);
      }
      const xLeft = ox - 0.9 * ppm;
      ctx.beginPath();
      ctx.moveTo(xLeft, oy);
      ctx.lineTo(xLeft, oy + maxY * ppm);
      for (const y of yl) {
        ctx.moveTo(xLeft - 6, oy + y * ppm);
        ctx.lineTo(xLeft + 6, oy + y * ppm);
      }
      ctx.stroke();
      for (let i = 0; i + 1 < yl.length; i++) {
        const m = yl[i + 1] - yl[i];
        ctx.save();
        ctx.translate(xLeft - 4, oy + ((yl[i] + yl[i + 1]) / 2) * ppm);
        ctx.rotate(-Math.PI / 2);
        ctx.fillText(fmtLen(m, spec.style, r), 0, 0);
        ctx.restore();
      }
    }

    if (spec.style === "listing") {
      ctx.fillStyle = "#c0392b";
      ctx.font = `bold 28px "Segoe UI"`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillText("EMLAK OFİSİ  •  SATILIK 3+1", 16, 14);
      ctx.globalAlpha = 0.12;
      ctx.font = `bold ${Math.round(width / 10)}px "Segoe UI"`;
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = "#000";
      ctx.fillText("ÖRNEK EMLAK", width / 2, height / 2);
      ctx.globalAlpha = 1;
    }
    if (brochure) {
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.fillStyle = "#3b3632";
      ctx.font = `bold 34px "Segoe UI"`;
      ctx.fillText("3+1 DAİRE", 60, 36);
      ctx.font = `26px "Segoe UI"`;
      ctx.fillText("DAİRE NO. 12", 60, 78);
      ctx.font = `15px "Segoe UI"`;
      ctx.fillText("NET ALAN ------------------ 85,20 m²", 60, 122);
      ctx.fillText("BALKON -------------------- 7,20 m²", 60, 144);
    }
    return { canvas: c, ppm, origin: { x: ox, y: oy } };
  }

  /** Furniture symbols (rugs first, everything else on top) and the balcony deck planks. */
  function drawBrochureFurniture(ctx, plan, P, ppm, st) {
    ctx.lineJoin = "round";
    for (const room of plan.rooms) {
      if (room.type !== "balcony") continue;
      const xs = room.polygon.map((p) => p.x);
      const ys = room.polygon.map((p) => p.y);
      ctx.strokeStyle = "#cfc6bb";
      ctx.lineWidth = 1;
      for (let y = Math.min(...ys) + 0.14; y < Math.max(...ys); y += 0.14) {
        const a = P({ x: Math.min(...xs), y });
        const b = P({ x: Math.max(...xs), y });
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = st.furniture;
    ctx.fillStyle = st.bg;
    ctx.lineWidth = 1.4;
    for (const f of inOrder(plan.furniture)) window.drawSymbol(ctx, f, P, ppm);
  }

  /** Chairs are drawn before their table (tucked in), rugs before everything. */
  function inOrder(furniture) {
    const order = (f) => (f.kind === "rug" ? 0 : f.kind === "chair" ? 1 : 2);
    return [...(furniture ?? [])].sort((a, b) => order(a) - order(b));
  }

  /** Furnished variants of the other styles: tinted (listing), by hand, or a CAD library. */
  function drawSymbols(ctx, plan, P, ppm, spec, r) {
    const st = STYLES[spec.style];
    ctx.save();
    ctx.lineJoin = "round";
    ctx.lineCap = "round";
    ctx.fillStyle = st.bg;
    ctx.strokeStyle = { filled: "#7d7873", hand: st.wall, cad: "#222222" }[spec.symbols];
    ctx.lineWidth = { filled: 1.2, hand: 1.8, cad: 1.2 }[spec.symbols];
    for (const f of inOrder(plan.furniture))
      window.drawSymbol(ctx, f, P, ppm, { library: spec.symbols, random: r });
    ctx.restore();
  }

  /** Two small lines (name, area) at a free spot of the room, clear of the furniture. */
  function drawBrochureLabel(ctx, room, name, area, P, ppm, st) {
    const spots = {
      Salon: { x: 2.4, y: 3.85 },
      Banyo: { x: 5.95, y: 2.35 },
      Duş: { x: 8.2, y: 1.9 },
      "Çocuk Odası": { x: 10.4, y: 1.75 },
      Hol: { x: 8.7, y: 3.72 },
      "Ebeveyn Yatak Odası": { x: 7.55, y: 6.1 },
      "Yatak Odası": { x: 10.9, y: 4.85 },
      Balkon: { x: 3.0, y: 8.35 },
    };
    const q = P(spots[room.name]);
    const size = room.name === "Duş" || room.name === "Banyo" ? 0.15 : 0.17;
    if (room.name === "Balkon") {
      ctx.fillStyle = st.bg;
      ctx.fillRect(q.x - 0.5 * ppm, q.y - 0.24 * ppm, ppm, 0.48 * ppm);
    }
    ctx.fillStyle = st.text;
    ctx.font = `600 ${Math.round(ppm * size)}px "${st.font}"`;
    ctx.fillText(name.toLocaleUpperCase("tr-TR"), q.x, q.y - ppm * 0.1);
    ctx.font = `${Math.round(ppm * size)}px "${st.font}"`;
    ctx.fillText(`${area.toFixed(1).replace(".", ",")} m²`, q.x, q.y + ppm * 0.12);
  }

  function drawFurniture(ctx, plan, P, ppm) {
    ctx.strokeStyle = "#555";
    ctx.lineWidth = 1.2;
    for (const room of plan.rooms) {
      const xs = room.polygon.map((p) => p.x);
      const ys = room.polygon.map((p) => p.y);
      const x0 = Math.min(...xs) + 0.35;
      const y0 = Math.min(...ys) + 0.35;
      const x1 = Math.max(...xs) - 0.35;
      const y1 = Math.max(...ys) - 0.35;
      const rect = (x, y, w, h) => {
        const q = P({ x, y });
        ctx.strokeRect(q.x, q.y, w * ppm, h * ppm);
      };
      const circle = (x, y, rad) => {
        const q = P({ x, y });
        ctx.beginPath();
        ctx.arc(q.x, q.y, rad * ppm, 0, Math.PI * 2);
        ctx.stroke();
      };
      if (room.type === "bedroom") {
        rect(x0, y0, 1.6, 2.0);
        rect(x0 + 0.1, y0 + 0.1, 0.65, 0.4);
        rect(x0 + 0.85, y0 + 0.1, 0.65, 0.4);
        rect(x1 - 0.6, y0, 0.6, 1.8);
      } else if (room.type === "living") {
        rect(x0, y1 - 0.9, 2.2, 0.9);
        rect(x0 + 0.15, y1 - 0.75, 1.9, 0.6);
        circle(x0 + 1.1, y1 - 1.8, 0.45);
        rect(x1 - 1.4, y0, 1.4, 0.9);
        for (const dx of [0.2, 1.2]) circle(x1 - 1.4 + dx, y0 + 1.15, 0.2);
      } else if (room.type === "kitchen") {
        rect(x0 - 0.3, y0 - 0.3, x1 - x0 + 0.6, 0.6);
        rect(x0 - 0.3, y0 + 0.3, 0.6, Math.min(2, y1 - y0));
        circle(x0 + 1.2, y0 - 0.0, 0.18);
        circle(x0 + 1.6, y0 - 0.0, 0.18);
      } else if (room.type === "bathroom" || room.type === "wc") {
        rect(x0 - 0.2, y0 - 0.2, 0.75, 1.6);
        const q = P({ x: x1 - 0.2, y: y1 - 0.4 });
        ctx.beginPath();
        ctx.ellipse(q.x, q.y, 0.18 * ppm, 0.28 * ppm, 0, 0, Math.PI * 2);
        ctx.stroke();
        circle(x1 - 0.2, y0, 0.2);
      }
    }
  }

  // Room polygon (wall centre lines) shrunk by half the thickness of the wall under each edge.
  function netPolygon(poly, walls) {
    const n = poly.length;
    const sign = polyArea(poly) > 0 ? 1 : -1;
    const lines = [];
    for (let i = 0; i < n; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % n];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const w = walls.find((w) => {
        const dx = w.b.x - w.a.x,
          dy = w.b.y - w.a.y,
          L2 = dx * dx + dy * dy || 1;
        const t = ((m.x - w.a.x) * dx + (m.y - w.a.y) * dy) / L2;
        return t >= 0 && t <= 1 && Math.hypot(w.a.x + t * dx - m.x, w.a.y + t * dy - m.y) < 1e-3;
      });
      const h = w ? w.thickness / 2 : 0;
      const L = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      // Inward normal of a counter-clockwise (positive area) polygon in y-down coordinates.
      const nx = (-(b.y - a.y) / L) * sign;
      const ny = ((b.x - a.x) / L) * sign;
      lines.push({ a: { x: a.x + nx * h, y: a.y + ny * h }, d: { x: b.x - a.x, y: b.y - a.y } });
    }
    const out = [];
    for (let i = 0; i < n; i++) {
      const l0 = lines[(i + n - 1) % n];
      const l1 = lines[i];
      const den = l0.d.x * l1.d.y - l0.d.y * l1.d.x;
      if (Math.abs(den) < 1e-9) {
        out.push(l1.a);
        continue;
      }
      const t = ((l1.a.x - l0.a.x) * l1.d.y - (l1.a.y - l0.a.y) * l1.d.x) / den;
      out.push({ x: l0.a.x + l0.d.x * t, y: l0.a.y + l0.d.y * t });
    }
    return out;
  }

  function polyArea(poly) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i];
      const b = poly[(i + 1) % poly.length];
      s += a.x * b.y - b.x * a.y;
    }
    return s / 2;
  }

  // Label point: centre of the largest axis-aligned cell that is inside the polygon (good enough
  // for the rectilinear fixture rooms).
  function labelPoint(poly) {
    const xs = [...new Set(poly.map((p) => p.x))].sort((a, b) => a - b);
    const ys = [...new Set(poly.map((p) => p.y))].sort((a, b) => a - b);
    let best = null;
    for (let i = 0; i + 1 < xs.length; i++) {
      for (let j = 0; j + 1 < ys.length; j++) {
        const cx = (xs[i] + xs[i + 1]) / 2;
        const cy = (ys[j] + ys[j + 1]) / 2;
        if (!inside({ x: cx, y: cy }, poly)) continue;
        const a = (xs[i + 1] - xs[i]) * (ys[j + 1] - ys[j]);
        if (!best || a > best.a) best = { a, x: cx, y: cy };
      }
    }
    return best || poly[0];
  }

  function inside(p, poly) {
    let c = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i];
      const b = poly[j];
      if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }

  // ---- Post-processing ---------------------------------------------------------------------

  function homography(src, dst) {
    // Solves dst ~ H · src for 4 point pairs (8×8 linear system, Gaussian elimination).
    const A = [];
    const bv = [];
    for (let i = 0; i < 4; i++) {
      const { x, y } = src[i];
      const { x: u, y: v } = dst[i];
      A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
      bv.push(u);
      A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
      bv.push(v);
    }
    const n = 8;
    for (let i = 0; i < n; i++) {
      let p = i;
      for (let k = i + 1; k < n; k++) if (Math.abs(A[k][i]) > Math.abs(A[p][i])) p = k;
      [A[i], A[p]] = [A[p], A[i]];
      [bv[i], bv[p]] = [bv[p], bv[i]];
      for (let k = i + 1; k < n; k++) {
        const f = A[k][i] / A[i][i];
        for (let j = i; j < n; j++) A[k][j] -= f * A[i][j];
        bv[k] -= f * bv[i];
      }
    }
    const h = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      let s = bv[i];
      for (let j = i + 1; j < n; j++) s -= A[i][j] * h[j];
      h[i] = s / A[i][i];
    }
    return [...h, 1];
  }

  function photo(src, seed) {
    const r = rng(seed);
    const W = Math.round(src.width * 1.25);
    const H = Math.round(src.height * 1.25);
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const ctx = out.getContext("2d");
    // Wooden table background.
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, "#6b4a2f");
    g.addColorStop(1, "#4b3320");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    const quad = [
      { x: W * 0.1, y: H * 0.07 },
      { x: W * 0.9, y: H * 0.03 },
      { x: W * 0.95, y: H * 0.94 },
      { x: W * 0.05, y: H * 0.88 },
    ];
    const corners = [
      { x: 0, y: 0 },
      { x: src.width, y: 0 },
      { x: src.width, y: src.height },
      { x: 0, y: src.height },
    ];
    const Hm = homography(quad, corners); // output → source
    const sctx = src.getContext("2d");
    const sdata = sctx.getImageData(0, 0, src.width, src.height).data;
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const w = Hm[6] * x + Hm[7] * y + Hm[8];
        const sx = (Hm[0] * x + Hm[1] * y + Hm[2]) / w;
        const sy = (Hm[3] * x + Hm[4] * y + Hm[5]) / w;
        if (sx < 0 || sy < 0 || sx >= src.width - 1 || sy >= src.height - 1) continue;
        const x0 = Math.floor(sx);
        const y0 = Math.floor(sy);
        const fx = sx - x0;
        const fy = sy - y0;
        const o = (y * W + x) * 4;
        // Uneven lighting: brighter top-left, shadow bottom-right.
        const light = 0.98 - 0.22 * ((x / W) * 0.6 + (y / H) * 0.4);
        for (let ch = 0; ch < 3; ch++) {
          const i00 = sdata[(y0 * src.width + x0) * 4 + ch];
          const i10 = sdata[(y0 * src.width + x0 + 1) * 4 + ch];
          const i01 = sdata[((y0 + 1) * src.width + x0) * 4 + ch];
          const i11 = sdata[((y0 + 1) * src.width + x0 + 1) * 4 + ch];
          const v =
            i00 * (1 - fx) * (1 - fy) + i10 * fx * (1 - fy) + i01 * (1 - fx) * fy + i11 * fx * fy;
          const warm = ch === 0 ? 1.0 : ch === 1 ? 0.97 : 0.9;
          d[o + ch] = Math.min(255, v * light * warm + (r() - 0.5) * 10);
        }
        d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const blurred = document.createElement("canvas");
    blurred.width = W;
    blurred.height = H;
    const bctx = blurred.getContext("2d");
    bctx.filter = "blur(0.8px)";
    bctx.drawImage(out, 0, 0);
    return blurred;
  }

  function scan(src, seed) {
    const r = rng(seed);
    const W = src.width;
    const H = src.height;
    const out = document.createElement("canvas");
    out.width = W;
    out.height = H;
    const ctx = out.getContext("2d");
    ctx.fillStyle = "#f2f0ea";
    ctx.fillRect(0, 0, W, H);
    ctx.save();
    ctx.translate(W / 2, H / 2);
    ctx.rotate((1.3 * Math.PI) / 180);
    ctx.filter = "blur(0.7px) grayscale(1)";
    ctx.drawImage(src, -W / 2, -H / 2);
    ctx.restore();
    const img = ctx.getImageData(0, 0, W, H);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      let v = d[i] * 0.95 + (r() - 0.5) * 36;
      if (r() < 0.0015) v = 30; // dust
      v = Math.max(0, Math.min(255, v));
      d[i] = d[i + 1] = d[i + 2] = v;
    }
    ctx.putImageData(img, 0, 0);
    return out;
  }

  window.renderFixture = function (spec) {
    const { canvas, ppm, origin } = drawPlan(spec);
    let out = canvas;
    if (spec.style === "photo") out = photo(canvas, spec.seed || 3);
    if (spec.style === "scan") out = scan(canvas, spec.seed || 5);
    const jpeg = spec.style === "photo" || spec.style === "scan" || spec.style === "listing";
    return {
      dataUrl: out.toDataURL(jpeg ? "image/jpeg" : "image/png", 0.82),
      ext: jpeg ? "jpg" : "png",
      width: out.width,
      height: out.height,
      pixelsPerMeter: ppm,
      origin,
    };
  };
})();
