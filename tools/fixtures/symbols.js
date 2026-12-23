// Furniture symbols as sales brochures and CAD libraries draw them (plan view, thin lines).
// Loaded before render.js in headless Chromium. window.drawSymbol(ctx, item, P, ppm): `item` is
// { kind, x, y, rotation, w, d }; the symbol is drawn in its own frame, x along the width and
// y from the back (−d/2, the wall side) to the front (+d/2). opts.library picks the drafter:
// undefined = brochure, "filled" = the same symbols tinted (listing images), "cad" = the plain
// symbols of a CAD library, "hand" = those drawn with an unsteady pen (opts.random).
(function () {
  const TAU = Math.PI * 2;

  const TINT = {
    wardrobe: "#d8b98d",
    nightstand: "#d8b98d",
    dining_table: "#cfa877",
    round_table: "#cfa877",
    coffee_table: "#cfa877",
    tv_unit: "#cfa877",
    desk: "#cfa877",
    chair: "#e7dccb",
    sofa: "#c3cfd8",
    armchair: "#c3cfd8",
    rug: "#e9dcd6",
    plant: "#a9c79a",
    counter: "#dcdcda",
  };

  window.drawSymbol = function (ctx, item, P, ppm, opts = {}) {
    const { kind, w, d } = item;
    const { library, random } = opts;
    const shaky = library === "hand";
    /** Pen path through points (px) that wanders a little when drawn by hand. */
    const trace = (pts, closed) => {
      ctx.beginPath();
      let off = 0;
      pts.forEach(([x, y], i) => {
        const [px, py] = pts[Math.max(0, i - 1)];
        const len = Math.hypot(x - px, y - py) || 1;
        const n = Math.max(1, Math.round(len / 14));
        for (let k = i ? 1 : 0; k <= (i ? n : 0); k++) {
          off = off * 0.6 + (random() - 0.5) * 1.6;
          const t = i ? k / n : 0;
          const qx = px + (x - px) * t + (-(y - py) / len) * off;
          const qy = py + (y - py) * t + ((x - px) / len) * off;
          if (i) ctx.lineTo(qx, qy);
          else ctx.moveTo(x, y);
        }
      });
      if (closed) ctx.fill();
      ctx.stroke();
    };
    const c = P({ x: item.x, y: item.y });
    const t = (item.rotation * Math.PI) / 180;
    ctx.save();
    if (library === "filled") ctx.fillStyle = TINT[kind] ?? "#fbfaf8";
    ctx.transform(Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t), c.x, c.y);
    const k = ppm;
    const rect = (x, y, rw, rh, r = 0) => {
      if (shaky) {
        const c = [
          [x, y],
          [x + rw, y],
          [x + rw, y + rh],
          [x, y + rh],
          [x, y],
        ];
        trace(
          c.map(([a, b]) => [a * k, b * k]),
          true,
        );
        return;
      }
      ctx.beginPath();
      ctx.roundRect(x * k, y * k, rw * k, rh * k, r * k);
      ctx.fill();
      ctx.stroke();
    };
    const line = (...pts) => {
      if (shaky) {
        trace(pts.map(([x, y]) => [x * k, y * k]));
        return;
      }
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      ctx.stroke();
    };
    const oval = (x, y, rx, ry) => {
      if (shaky) {
        const pts = [];
        for (let i = 0; i <= 24; i++) {
          const a = (i / 24) * TAU;
          const e = 1 + (random() - 0.5) * 0.03;
          pts.push([(x + rx * e * Math.cos(a)) * k, (y + ry * e * Math.sin(a)) * k]);
        }
        trace(pts, true);
        return;
      }
      ctx.beginPath();
      ctx.ellipse(x * k, y * k, rx * k, ry * k, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    };
    const X = -w / 2;
    const Y = -d / 2;
    /** Straight back, half an ellipse at the front. */
    const bowl = (x, y, bw, bh) => {
      const s = 0.4 * bh;
      ctx.beginPath();
      ctx.moveTo(x * k, y * k);
      ctx.lineTo((x + bw) * k, y * k);
      ctx.lineTo((x + bw) * k, (y + s) * k);
      ctx.ellipse((x + bw / 2) * k, (y + s) * k, (bw / 2) * k, (bh - s) * k, 0, 0, Math.PI);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    /** Seats divided by lines instead of cushions of their own. */
    const lined = (seats) => {
      rect(X, Y, w, d);
      line([X, Y + 0.2], [X + w, Y + 0.2]);
      line([X + 0.18, Y + 0.2], [X + 0.18, Y + d]);
      line([X + w - 0.18, Y + 0.2], [X + w - 0.18, Y + d]);
      for (let i = 1; i < seats; i++) {
        const x = X + 0.18 + ((w - 0.36) * i) / seats;
        line([x, Y + 0.2], [x, Y + d]);
      }
    };
    const bed = (pillows) => {
      rect(X, Y, w, d);
      const pw = (w - 0.1 * (pillows + 1)) / pillows;
      for (let i = 0; i < pillows; i++) rect(X + 0.1 + i * (pw + 0.1), Y + 0.08, pw, 0.36);
      line([X, Y + 0.62], [X + w, Y + 0.62]);
    };
    const plain = {
      bed_double: () => bed(2),
      bed_single: () => bed(1),
      nightstand() {
        rect(X, Y, w, d);
        oval(0, 0, 0.1, 0.1);
        line([-0.14, 0], [0.14, 0]);
        line([0, -0.14], [0, 0.14]);
      },
      wardrobe() {
        rect(X, Y, w, d);
        line([X, Y], [X + w, Y + d]);
      },
      sofa: () => lined(w > 2.1 ? 3 : 2),
      armchair: () => lined(1),
      coffee_table: () => oval(0, 0, w / 2, d / 2),
      chair() {
        rect(X, Y, w, d);
        line([X, Y + 0.07], [X + w, Y + 0.07]);
      },
      rug() {
        rect(X, Y, w, d);
        rect(X + 0.12, Y + 0.12, w - 0.24, d - 0.24);
      },
      hob() {
        rect(X, Y, w, d);
        for (const [x, y] of [
          [-0.14, -0.11],
          [0.14, -0.11],
          [-0.14, 0.12],
          [0.14, 0.12],
        ])
          oval(x, y, 0.09, 0.09);
      },
      sink() {
        rect(X, Y, w, d);
        rect(X + 0.04, Y + 0.08, w / 2 - 0.06, d - 0.12);
        rect(0.02, Y + 0.08, w / 2 - 0.06, d - 0.12);
      },
      fridge() {
        rect(X, Y, w, d);
        line([X, Y + d - 0.07], [X + w, Y + d - 0.07]);
      },
      plant() {
        oval(0, 0, w * 0.5, d * 0.5);
        for (let i = 0; i < 8; i++) {
          const a = (i / 8) * TAU;
          line([0, 0], [Math.cos(a) * w * 0.42, Math.sin(a) * d * 0.42]);
        }
      },
      ...(library === "cad" && {
        toilet() {
          rect(X - 0.02, Y, w + 0.04, 0.17);
          bowl(X, Y + 0.17, w, d - 0.17);
        },
        basin() {
          bowl(X, Y, w, d);
          rect(-0.02, -0.03, 0.04, 0.04);
        },
        shower() {
          rect(X, Y, w, d);
          rect(X + 0.05, Y + 0.05, w - 0.1, d - 0.1);
          oval(X + w - 0.2, Y + 0.2, 0.05, 0.05);
        },
      }),
    };
    const draw = {
      armchair() {
        rect(X, Y, w, d, 0.08);
        rect(X + 0.16, Y + 0.2, w - 0.32, d - 0.24, 0.05);
      },
      bed_double() {
        rect(X, Y, w, d, 0.04);
        line([X, Y + 0.07], [X + w, Y + 0.07]);
        const pw = w * 0.4;
        rect(X + w * 0.06, Y + 0.13, pw, 0.4, 0.08);
        rect(X + w * 0.54, Y + 0.13, pw, 0.4, 0.08);
        line([X, Y + 0.7], [X + w * 0.72, Y + 0.7], [X + w, Y + 1.05]);
        line([X + w * 0.72, Y + 0.7], [X + w * 0.8, Y + 1.0], [X + w, Y + 1.05]);
      },
      bed_single() {
        rect(X, Y, w, d, 0.04);
        line([X, Y + 0.07], [X + w, Y + 0.07]);
        rect(X + w * 0.15, Y + 0.13, w * 0.7, 0.4, 0.08);
        line([X, Y + 0.7], [X + w, Y + 0.7]);
      },
      nightstand() {
        rect(X, Y, w, d);
        oval(0, 0, 0.11, 0.11);
      },
      wardrobe() {
        rect(X, Y, w, d);
        line([X, 0], [X + w, 0]);
        for (let x = X + 0.12, i = 0; x < X + w - 0.08; x += 0.14, i++)
          line([x - 0.03, -d * 0.36], [x + (i % 3 ? 0.03 : 0.06), d * 0.36]);
      },
      sofa() {
        rect(X, Y, w, d, 0.08);
        rect(X + 0.16, Y + 0.22, (w - 0.32) / 2, d - 0.24, 0.05);
        rect(X + 0.16 + (w - 0.32) / 2, Y + 0.22, (w - 0.32) / 2, d - 0.24, 0.05);
      },
      coffee_table() {
        oval(0, 0, w / 2, d / 2);
        oval(0, 0, w / 2 - 0.05, d / 2 - 0.05);
      },
      round_table() {
        oval(0, 0, w / 2, d / 2);
      },
      dining_table() {
        rect(X, Y, w, d, 0.03);
      },
      chair() {
        rect(X, Y + 0.05, w, d - 0.05, 0.07);
        rect(X, Y, w, 0.08, 0.03);
      },
      rug() {
        rect(X, Y, w, d);
        rect(X + 0.08, Y + 0.08, w - 0.16, d - 0.16);
      },
      tv_unit() {
        rect(X, Y, w, d);
        rect(-0.6, Y + 0.12, 1.2, 0.07);
      },
      counter() {
        rect(X, Y, w, d);
      },
      sink() {
        rect(X, Y, w, d, 0.05);
        rect(X + 0.05, Y + 0.09, w * 0.42, d - 0.14, 0.05);
        for (let i = 0; i < 4; i++)
          line([X + w * 0.58 + i * 0.07, Y + 0.1], [X + w * 0.58 + i * 0.07, Y + d - 0.07]);
        oval(X + w * 0.27, Y + 0.05, 0.02, 0.02);
      },
      hob() {
        rect(X, Y, w, d, 0.02);
        for (const [x, y, r] of [
          [-0.14, -0.11, 0.09],
          [0.14, -0.11, 0.07],
          [-0.14, 0.12, 0.07],
          [0.14, 0.12, 0.09],
        ]) {
          oval(x, y, r, r);
          oval(x, y, r * 0.45, r * 0.45);
        }
      },
      fridge() {
        rect(X, Y, w, d);
        line([X, Y], [X + w, Y + d]);
        line([X + w, Y], [X, Y + d]);
      },
      toilet() {
        rect(X, Y, w, 0.18, 0.03);
        oval(0, Y + 0.18 + (d - 0.18) / 2, w * 0.47, (d - 0.18) / 2);
        oval(0, Y + 0.18 + (d - 0.18) / 2, w * 0.33, (d - 0.18) / 2 - 0.06);
      },
      basin() {
        rect(X, Y, w, d, 0.03);
        oval(0, 0.03, Math.min(w * 0.36, 0.24), d * 0.32);
        oval(0, Y + 0.05, 0.02, 0.02);
      },
      bathtub() {
        rect(X, Y, w, d);
        rect(X + 0.07, Y + 0.07, w - 0.14, d - 0.14, 0.22);
        oval(X + 0.25, 0, 0.03, 0.03);
      },
      shower() {
        rect(X, Y, w, d);
        line([X, Y], [X + w, Y + d]);
        line([X + w, Y], [X, Y + d]);
        oval(0, 0, 0.05, 0.05);
      },
      washer() {
        rect(X, Y, w, d);
        oval(0, 0.03, 0.2, 0.2);
        line([X, Y + 0.08], [X + w, Y + 0.08]);
      },
      desk() {
        rect(X, Y, w, d);
        rect(-0.2, Y + 0.12, 0.4, 0.05);
      },
      plant() {
        oval(0, 0, w * 0.22, d * 0.22);
        for (let i = 0; i < 9; i++) {
          const a = (i / 9) * TAU;
          const [cx, cy] = [Math.cos(a), Math.sin(a)];
          line(
            [cx * w * 0.08, cy * w * 0.08],
            [cx * w * 0.32 - cy * w * 0.08, cy * w * 0.32 + cx * w * 0.08],
            [cx * w * 0.5, cy * w * 0.5],
            [cx * w * 0.32 + cy * w * 0.08, cy * w * 0.32 - cx * w * 0.08],
            [cx * w * 0.08, cy * w * 0.08],
          );
        }
      },
    };
    const symbol = (library === "cad" || shaky ? plain[kind] : null) ?? draw[kind];
    if (!symbol) throw new Error(`Unknown symbol ${kind}`);
    symbol();
    ctx.restore();
  };
})();
