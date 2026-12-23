// Furniture symbols as sales brochures and CAD libraries draw them (plan view, thin lines).
// Loaded before render.js in headless Chromium. window.drawSymbol(ctx, item, P, ppm): `item` is
// { kind, x, y, rotation, w, d }; the symbol is drawn in its own frame, x along the width and
// y from the back (−d/2, the wall side) to the front (+d/2).
(function () {
  const TAU = Math.PI * 2;

  window.drawSymbol = function (ctx, item, P, ppm) {
    const { kind, w, d } = item;
    const c = P({ x: item.x, y: item.y });
    const t = (item.rotation * Math.PI) / 180;
    ctx.save();
    ctx.transform(Math.cos(t), -Math.sin(t), Math.sin(t), Math.cos(t), c.x, c.y);
    const k = ppm;
    const rect = (x, y, rw, rh, r = 0) => {
      ctx.beginPath();
      ctx.roundRect(x * k, y * k, rw * k, rh * k, r * k);
      ctx.fill();
      ctx.stroke();
    };
    const line = (...pts) => {
      ctx.beginPath();
      pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * k, y * k) : ctx.moveTo(x * k, y * k)));
      ctx.stroke();
    };
    const oval = (x, y, rx, ry) => {
      ctx.beginPath();
      ctx.ellipse(x * k, y * k, rx * k, ry * k, 0, 0, TAU);
      ctx.fill();
      ctx.stroke();
    };
    const X = -w / 2;
    const Y = -d / 2;
    const draw = {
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
    }[kind];
    if (!draw) throw new Error(`Unknown symbol ${kind}`);
    draw();
    ctx.restore();
  };
})();
