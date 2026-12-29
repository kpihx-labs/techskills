/* k-ui - M1 Flux Fluide: persistent π particle field engine (vanilla build)
 * Source of truth: ~/Labs/KpihX-Labs/k-ui/pi/pi-field.ts
 * Fixed 13.5px π glyphs on a 15px grid, SVG/text masks via Path2D,
 * Bézier-arc morphing with soft mitosis / fusion, prefers-reduced-motion aware.
 *
 * Declarative bindings:
 *   <canvas class="k-pi-canvas" data-pi-default="text:techskills"
 *           data-pi-cycle="text:techskills,shape:bulb,shape:pi"></canvas>
 *   <section data-pi-section="shape:bulb">...</section>
 *   <a data-pi="auto">...</a>
 *   .k-card, .card, .k-btn, .btn-primary, .btn-ghost, [data-pi-frame]
 */
(function () {
  "use strict";

  var CELL_PX = 15;
  var FONT_PX = 13.5;
  var COVERAGE_W = 0.85;
  var COVERAGE_H = 0.76;
  var CYCLE_MS = 8000;
  var FRAME_SELECTOR = ".k-card, .card, .k-btn, .btn-primary, .btn-ghost, [data-pi-frame]";
  var MOUSE_RADIUS = 120;
  var MOUSE_PULL = 7.5;
  var FRAME_PAD = 9;
  var FRAME_MAX = 24;

  function parseSpec(raw) {
    var t = String(raw || "").trim();
    if (t.indexOf("shape:") === 0) return { type: "shape", value: t.slice(6).trim().toLowerCase() };
    if (t.indexOf("text:") === 0) return { type: "text", value: t.slice(5).trim() };
    return { type: "text", value: t };
  }

  function hash2d(x, y) {
    var n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  }

  function easeInOutCubic(t) {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  function spatialSort(pts, cellPx) {
    var bandH = cellPx * 3;
    return pts.slice().sort(function (a, b) {
      var ba = Math.floor(a.y / bandH);
      var bb = Math.floor(b.y / bandH);
      return ba !== bb ? ba - bb : a.x - b.x;
    });
  }

  function perimeterPoints(rect, count, pad) {
    var p = pad == null ? FRAME_PAD : pad;
    var x0 = rect.left - p;
    var y0 = rect.top - p;
    var w = rect.width + p * 2;
    var h = rect.height + p * 2;
    var perim = 2 * (w + h);
    var pts = [];
    for (var i = 0; i < count; i++) {
      var d = (i / count) * perim;
      if (d < w) pts.push({ x: x0 + d, y: y0 });
      else if (d < w + h) pts.push({ x: x0 + w, y: y0 + (d - w) });
      else if (d < 2 * w + h) pts.push({ x: x0 + w - (d - w - h), y: y0 + h });
      else pts.push({ x: x0, y: y0 + h - (d - 2 * w - h) });
    }
    return pts;
  }

  function makeParticle(sx, sy, tx, ty, sa, ta, curl, delay, phase, weight, role) {
    return {
      sx: sx, sy: sy, tx: tx, ty: ty,
      x: sx, y: sy,
      sa: sa, ta: ta, alpha: sa,
      curl: curl, delay: delay, phase: phase, weight: weight, role: role,
      detached: false, returning: false,
      fx: tx, fy: ty,
      fsx: sx, fsy: sy,
      ft: 0
    };
  }

  function initPiField(options) {
    var canvas = options && options.canvas;
    if (!canvas || !canvas.getContext) return function () {};
    var ctx = canvas.getContext("2d");
    var off = document.createElement("canvas");
    var octx = off.getContext("2d", { willReadFrequently: true });
    if (!ctx || !octx) return function () {};

    var shapesBaseUrl = (options && options.shapesBaseUrl) || "assets/shapes";
    var cellPx = (options && options.cellPx) || CELL_PX;
    var fontPx = (options && options.fontPx) || FONT_PX;
    var coverageW = options && options.coverageW != null ? options.coverageW : COVERAGE_W;
    var coverageH = options && options.coverageH != null ? options.coverageH : COVERAGE_H;
    var cycleMs = (options && options.cycleMs) || CYCLE_MS;

    var html = document.documentElement;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var svgCache = {};
    var pending = {};

    var W = 0, H = 0, COLS = 0, ROWS = 0;
    var particles = [];
    var morphStart = 0;
    var morphDur = 1350;
    var mouseX = -9999, mouseY = -9999;
    var activeFrame = null;
    var destroyed = false;

    var defaultAttr = canvas.getAttribute("data-pi-default") || "text:KπX-Labs";
    var cycleAttr = canvas.getAttribute("data-pi-cycle") || "";
    var cycleList = cycleAttr ? cycleAttr.split(",").map(parseSpec).filter(function (s) { return s.value; }) : [];
    var currentSpec = parseSpec(defaultAttr);
    var hoverLocked = false;
    var seqIdx = 0;
    var rafId = 0;
    var timerId = 0;

    function loadSvgShape(name) {
      if (svgCache[name]) return Promise.resolve(svgCache[name]);
      if (pending[name]) return pending[name];
      pending[name] = fetch(shapesBaseUrl + "/" + name + ".svg")
        .then(function (r) { return r.ok ? r.text() : null; })
        .then(function (xml) {
          if (!xml) return null;
          var doc = new DOMParser().parseFromString(xml, "image/svg+xml");
          var svg = doc.querySelector("svg");
          if (!svg) return null;
          var vb = (svg.getAttribute("viewBox") || "0 0 100 100").trim().split(/[\s,]+/).map(Number);
          var paths = [];
          svg.querySelectorAll("path").forEach(function (el) {
            var d = el.getAttribute("d");
            if (d && typeof Path2D !== "undefined") paths.push(new Path2D(d));
          });
          var cached = { vbX: vb[0] || 0, vbY: vb[1] || 0, vbW: vb[2] || 100, vbH: vb[3] || 100, paths: paths };
          svgCache[name] = cached;
          return cached;
        })
        .catch(function () { return null; });
      return pending[name];
    }

    function renderMask(spec, svgShape) {
      off.width = COLS;
      off.height = ROWS;
      octx.clearRect(0, 0, COLS, ROWS);
      octx.fillStyle = "#fff";

      var effW = W < 680 ? Math.min(0.92, coverageW + 0.06) : coverageW;
      var effH = W < 680 ? Math.min(0.60, coverageH) : coverageH;
      var boxW = Math.max(12, Math.floor(COLS * effW));
      var boxH = Math.max(10, Math.floor(ROWS * effH));
      var bx = Math.floor((COLS - boxW) * 0.5);
      var by = Math.floor((ROWS - boxH) * 0.48);

      if (spec.type === "shape" && svgShape && svgShape.paths.length > 0) {
        var scale = Math.min(boxW / svgShape.vbW, boxH / svgShape.vbH);
        var drawW = svgShape.vbW * scale;
        var drawH = svgShape.vbH * scale;
        octx.save();
        octx.translate(bx + (boxW - drawW) / 2 - svgShape.vbX * scale, by + (boxH - drawH) / 2 - svgShape.vbY * scale);
        octx.scale(scale, scale);
        svgShape.paths.forEach(function (p) { octx.fill(p, "evenodd"); });
        octx.restore();
      } else if (spec.type === "shape" && spec.value === "pi") {
        var fs = Math.floor(Math.min(boxW, boxH) * 1.02);
        octx.font = '600 ' + fs + 'px "Georgia", "Times New Roman", serif';
        octx.textAlign = "center";
        octx.textBaseline = "middle";
        octx.fillText("π", bx + boxW / 2, by + boxH / 2 + fs * 0.04);
      } else {
        var label = spec.value;
        var fsz = Math.max(7, Math.floor(boxH * 0.84));
        octx.font = '700 ' + fsz + 'px "Inter", "JetBrains Mono", sans-serif';
        var measured = octx.measureText(label).width || 1;
        if (measured > boxW * 0.94) {
          fsz = Math.max(6, Math.floor(fsz * ((boxW * 0.94) / measured)));
          octx.font = '700 ' + fsz + 'px "Inter", "JetBrains Mono", sans-serif';
        }
        octx.textAlign = "center";
        octx.textBaseline = "middle";
        octx.fillText(label, bx + boxW / 2, by + boxH / 2 + 0.5);
      }
      return octx.getImageData(0, 0, COLS, ROWS).data;
    }

    function samplePoints(spec, svgShape) {
      var data = renderMask(spec, svgShape);
      var ox = cellPx * 0.5;
      var oy = cellPx * 0.5;
      var pts = [];
      for (var r = 0; r < ROWS; r++) {
        for (var c = 0; c < COLS; c++) {
          var idx = r * COLS + c;
          if (data[idx * 4 + 3] > 90 && hash2d(c + 13, r + 7) <= 0.93) {
            pts.push({ x: c * cellPx + ox, y: r * cellPx + oy, w: 0.72 + hash2d(c, r) * 0.30 });
          }
        }
      }
      return pts;
    }

    function morphTo(spec) {
      if (COLS <= 0 || ROWS <= 0) return Promise.resolve();
      var specSnapshot = spec;
      var ready = specSnapshot.type === "shape" ? loadSvgShape(specSnapshot.value) : Promise.resolve(null);
      return ready.then(function (svgShape) {
        if (destroyed || specSnapshot !== currentSpec) return;
        var targets = spatialSort(samplePoints(specSnapshot, svgShape), cellPx);
        var now = performance.now();
        var alive = particles.filter(function (p) { return p.role !== "retire"; });

        if (alive.length === 0 || reducedMotion) {
          particles = targets.map(function (t, i) {
            return makeParticle(
              t.x, t.y, t.x, t.y,
              reducedMotion ? t.w : 0,
              t.w,
              0,
              reducedMotion ? 0 : (i / Math.max(1, targets.length)) * 220,
              (i * 0.37) % (Math.PI * 2),
              t.w,
              "keep"
            );
          });
          morphStart = now;
          morphDur = 900;
          if (reducedMotion) drawFrame(0);
          return;
        }

        var sources = spatialSort(alive.map(function (p) {
          return { x: p.x, y: p.y, alpha: p.alpha, weight: p.weight };
        }), cellPx);
        var N = sources.length;
        var M = targets.length;
        if (M === 0) return;

        var next = [];
        for (var i = 0; i < M; i++) {
          var t = targets[i];
          var sIdx = Math.min(N - 1, Math.floor((i * N) / M));
          var s = sources[sIdx];
          var dist = Math.hypot(t.x - s.x, t.y - s.y);
          var curl = (i % 2 === 0 ? 1 : -1) * Math.min(72, dist * 0.22);
          var delay = Math.min(260, (dist / Math.max(W, 1)) * 240 + (i % 7) * 14);
          next.push(makeParticle(
            s.x, s.y, t.x, t.y,
            s.alpha, t.w,
            curl, delay,
            (i * 0.41) % (Math.PI * 2),
            t.w,
            "keep"
          ));
        }

        if (N > M) {
          var step = N / (N - M);
          for (var k = 0; k < N - M; k++) {
            var sIdx2 = Math.min(N - 1, Math.floor(k * step));
            var s2 = sources[sIdx2];
            var t2 = targets[Math.min(M - 1, Math.floor((sIdx2 * M) / N))];
            next.push(makeParticle(
              s2.x, s2.y, t2.x, t2.y,
              s2.alpha, 0,
              (k % 2 === 0 ? 1 : -1) * 32,
              (k % 9) * 18,
              k * 0.5,
              s2.weight,
              "retire"
            ));
          }
        }

        particles = next;
        morphStart = now;
        morphDur = 1350;
        if (activeFrame) attachFrame(activeFrame);
      });
    }

    function setSpec(spec) {
      if (spec.type === currentSpec.type && spec.value === currentSpec.value) return;
      currentSpec = spec;
      void morphTo(spec);
    }

    function attachFrame(el) {
      if (reducedMotion || !el.isConnected) return;
      var rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return;
      activeFrame = el;

      var keep = particles.filter(function (p) { return p.role !== "retire"; });
      if (keep.length === 0) return;
      var rcx = rect.left + rect.width / 2;
      var rcy = rect.top + rect.height / 2;
      var count = Math.min(
        FRAME_MAX,
        Math.max(22, Math.floor((rect.width + rect.height) / 18)),
        Math.floor(keep.length * 0.28)
      );
      if (count < 1) return;

      var angleOf = function (x, y) { return Math.atan2(y - rcy, x - rcx); };
      var chosen = keep.slice()
        .sort(function (a, b) {
          return Math.hypot(a.tx - rcx, a.ty - rcy) - Math.hypot(b.tx - rcx, b.ty - rcy);
        })
        .slice(0, count)
        .sort(function (a, b) { return angleOf(a.x, a.y) - angleOf(b.x, b.y); });
      var slots = perimeterPoints(rect, chosen.length)
        .sort(function (a, b) { return angleOf(a.y, a.x) - angleOf(b.y, b.x); });

      chosen.forEach(function (p, idx) {
        p.detached = true;
        p.returning = false;
        p.fsx = p.x;
        p.fsy = p.y;
        p.fx = slots[idx].x;
        p.fy = slots[idx].y;
        p.ft = 0;
      });
    }

    function releaseFrame() {
      activeFrame = null;
      particles.forEach(function (p) {
        if (p.detached) {
          p.detached = false;
          p.returning = true;
          p.fsx = p.x;
          p.fsy = p.y;
          p.ft = 0;
        }
      });
    }

    function drawFrame(now) {
      ctx.clearRect(0, 0, W, H);
      var style = getComputedStyle(html);
      var rgb = style.getPropertyValue("--k-pi-rgb").trim() || "224, 224, 228";
      var baseAlpha = parseFloat(style.getPropertyValue("--k-pi-alpha")) || 0.25;

      ctx.font = '500 ' + fontPx + 'px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";

      for (var i = 0; i < particles.length; i++) {
        var p = particles[i];
        var bx, by, rawT = 1;
        if (reducedMotion) {
          bx = p.tx;
          by = p.ty;
          p.alpha = p.ta;
        } else {
          rawT = Math.max(0, Math.min(1, (now - morphStart - p.delay) / morphDur));
          var t = easeInOutCubic(rawT);
          if (rawT < 1) {
            var mx = (p.sx + p.tx) / 2;
            var my = (p.sy + p.ty) / 2;
            var dx = p.tx - p.sx;
            var dy = p.ty - p.sy;
            var len = Math.hypot(dx, dy) || 1;
            var cpx = mx + (-dy / len) * p.curl;
            var cpy = my + (dx / len) * p.curl;
            var inv = 1 - t;
            bx = inv * inv * p.sx + 2 * inv * t * cpx + t * t * p.tx;
            by = inv * inv * p.sy + 2 * inv * t * cpy + t * t * p.ty;
            p.alpha = p.sa + (p.ta - p.sa) * t;
          } else {
            bx = p.tx;
            by = p.ty;
            p.alpha = p.ta;
          }
        }

        if (p.detached && activeFrame) {
          p.ft = Math.min(1, (p.ft || 0) + 0.055);
          var et = easeInOutCubic(p.ft);
          p.x = p.fsx + (p.fx - p.fsx) * et;
          p.y = p.fsy + (p.fy - p.fsy) * et;
          var fa = Math.min(0.65, baseAlpha * p.weight * (0.88 + 0.12 * et));
          ctx.fillStyle = "rgba(" + rgb + ", " + fa.toFixed(3) + ")";
          ctx.fillText("π", p.x, p.y);
          continue;
        } else if (p.returning) {
          p.ft = Math.min(1, (p.ft || 0) + 0.05);
          var ret = easeInOutCubic(p.ft);
          p.x = p.fsx + (bx - p.fsx) * ret;
          p.y = p.fsy + (by - p.fsy) * ret;
          if (p.ft >= 1) p.returning = false;
        } else {
          p.x = bx;
          p.y = by;
        }

        if (p.alpha <= 0.01) continue;
        var drawX = p.x, drawY = p.y;
        if (!p.detached && !p.returning && rawT >= 1 && mouseX > -1000) {
          var mdx = mouseX - p.x;
          var mdy = mouseY - p.y;
          var md = Math.hypot(mdx, mdy);
          if (md > 1 && md < MOUSE_RADIUS) {
            var pull = (1 - md / MOUSE_RADIUS) * MOUSE_PULL;
            drawX += (mdx / md) * pull;
            drawY += (mdy / md) * pull;
          }
        }
        var breath = reducedMotion || rawT < 1 ? 1 : 0.86 + 0.14 * Math.sin(now * 0.0016 + p.phase);
        var a = Math.min(0.65, p.alpha * baseAlpha * p.weight * breath);
        ctx.fillStyle = "rgba(" + rgb + ", " + a.toFixed(3) + ")";
        ctx.fillText("π", drawX, drawY);
      }
    }

    function loop(now) {
      if (destroyed) return;
      drawFrame(now);
      rafId = requestAnimationFrame(loop);
    }

    function frameTarget(node) {
      return node && node.closest && typeof Element !== "undefined" && node instanceof Element
        ? node.closest(FRAME_SELECTOR)
        : null;
    }

    var onPointerOver = function (e) {
      if (reducedMotion) return;
      var el = frameTarget(e.target);
      if (el) {
        if (el !== activeFrame) attachFrame(el);
      } else if (activeFrame) {
        releaseFrame();
      }
    };
    var onPointerOut = function (e) {
      if (reducedMotion || !activeFrame) return;
      var next = e.relatedTarget;
      if (next && activeFrame.contains(next)) return;
      releaseFrame();
    };
    var onFocusIn = function (e) {
      if (reducedMotion) return;
      var el = frameTarget(e.target);
      if (el) attachFrame(el);
    };
    var onFocusOut = function (e) {
      if (reducedMotion || !activeFrame) return;
      var next = e.relatedTarget;
      if (next && activeFrame.contains(next)) return;
      releaseFrame();
    };
    var onMouseMove = function (e) {
      mouseX = e.clientX;
      mouseY = e.clientY;
    };
    var onWindowLeave = function () {
      mouseX = -9999;
      mouseY = -9999;
      releaseFrame();
    };

    document.addEventListener("mouseover", onPointerOver, { passive: true });
    document.addEventListener("mouseout", onPointerOut, { passive: true });
    document.addEventListener("focusin", onFocusIn, { passive: true });
    document.addEventListener("focusout", onFocusOut, { passive: true });
    window.addEventListener("mousemove", onMouseMove, { passive: true });
    window.addEventListener("mouseleave", onWindowLeave);

    var listeners = [];
    Array.prototype.forEach.call(document.querySelectorAll("[data-pi]"), function (el) {
      var attr = el.getAttribute("data-pi") || "auto";
      function resolve() {
        if (attr === "auto") {
          var heading = el.querySelector("h1,h2,h3,h4");
          var word = ((heading ? heading.textContent : el.textContent) || "").trim().split(/\s+/)[0] || "π";
          return { type: "text", value: word };
        }
        return parseSpec(attr);
      }
      function onEnter() { hoverLocked = true; setSpec(resolve()); }
      function onLeave() { hoverLocked = false; }
      el.addEventListener("mouseenter", onEnter);
      el.addEventListener("focusin", onEnter);
      el.addEventListener("mouseleave", onLeave);
      el.addEventListener("focusout", onLeave);
      listeners.push(function () {
        el.removeEventListener("mouseenter", onEnter);
        el.removeEventListener("focusin", onEnter);
        el.removeEventListener("mouseleave", onLeave);
        el.removeEventListener("focusout", onLeave);
      });
    });

    var io = null;
    var sections = Array.prototype.slice.call(document.querySelectorAll("[data-pi-section]"));
    if (sections.length && "IntersectionObserver" in window) {
      io = new IntersectionObserver(function (entries) {
        if (hoverLocked) return;
        entries.forEach(function (entry) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.45) {
            var raw = entry.target.getAttribute("data-pi-section");
            if (raw) setSpec(parseSpec(raw));
          }
        });
      }, { threshold: [0.45] });
      sections.forEach(function (s) { io.observe(s); });
    }

    if (!reducedMotion && cycleList.length > 1) {
      timerId = window.setInterval(function () {
        if (hoverLocked) return;
        seqIdx = (seqIdx + 1) % cycleList.length;
        setSpec(cycleList[seqIdx]);
      }, cycleMs);
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      COLS = Math.ceil(W / cellPx);
      ROWS = Math.ceil(H / cellPx);
      void morphTo(currentSpec);
    }

    window.addEventListener("resize", resize);
    resize();
    if (!reducedMotion) rafId = requestAnimationFrame(loop);

    return function destroy() {
      destroyed = true;
      window.removeEventListener("resize", resize);
      window.removeEventListener("mousemove", onMouseMove);
      window.removeEventListener("mouseleave", onWindowLeave);
      document.removeEventListener("mouseover", onPointerOver);
      document.removeEventListener("mouseout", onPointerOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      if (rafId) cancelAnimationFrame(rafId);
      if (timerId) clearInterval(timerId);
      if (io) io.disconnect();
      listeners.forEach(function (fn) { fn(); });
    };
  }

  window.initTechSkillsPiField = initPiField;

  function autoInit() {
    var canvas = document.querySelector("canvas.k-pi-canvas");
    if (!canvas || canvas.dataset.piBound) return;
    canvas.dataset.piBound = "true";
    var base = canvas.getAttribute("data-pi-shapes");
    if (!base) {
      var script = document.querySelector('script[src$="pi-field.js"]');
      base = script ? (script.getAttribute("src") || "").replace(/[^/]*$/, "") + "shapes" : "k-ui/shapes";
    }
    initPiField({ canvas: canvas, shapesBaseUrl: base });
  }

  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", autoInit);
  else autoInit();
})();
