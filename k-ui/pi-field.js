/* k-ui - Scale-Invariant Orthogonal π Field Engine (vanilla build)
 * Source of truth: ~/Labs/KpihX-Labs/k-ui/pi/pi-field.ts
 * Fixed 13.5px π glyphs on a 15px orthogonal grid, 85% coverage,
 * true vector SVG shapes via Path2D, prefers-reduced-motion aware.
 *
 * Declarative bindings:
 *   <canvas class="k-pi-canvas" data-pi-default="text:techskills"
 *           data-pi-cycle="text:techskills,shape:bulb,shape:pi"></canvas>
 *   <section data-pi-section="shape:bulb">...</section>
 *   <a data-pi="auto">...</a>
 */
(function () {
  "use strict";

  var CELL_PX = 15;
  var FONT_PX = 13.5;
  var COVERAGE_W = 0.85;
  var COVERAGE_H = 0.76;
  var CYCLE_MS = 8000;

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

  function initPiField(options) {
    var canvas = options && options.canvas;
    if (!canvas || !canvas.getContext) return function () {};
    var ctx = canvas.getContext("2d");
    var off = document.createElement("canvas");
    var octx = off.getContext("2d", { willReadFrequently: true });
    if (!ctx || !octx) return function () {};

    var shapesBaseUrl = (options && options.shapesBaseUrl) || "assets/shapes";
    var html = document.documentElement;
    var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var svgCache = {};
    var pending = {};
    var W = 0, H = 0, COLS = 0, ROWS = 0;
    var targetField = new Float32Array(0);
    var curField = new Float32Array(0);
    var tileWeight = new Float32Array(0);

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
          var cached = { vbW: vb[2] || 100, vbH: vb[3] || 100, paths: paths };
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

      var effW = W < 680 ? Math.min(0.92, COVERAGE_W + 0.06) : COVERAGE_W;
      var effH = W < 680 ? Math.min(0.60, COVERAGE_H) : COVERAGE_H;
      var boxW = Math.max(12, Math.floor(COLS * effW));
      var boxH = Math.max(10, Math.floor(ROWS * effH));
      var bx = Math.floor((COLS - boxW) * 0.5);
      var by = Math.floor((ROWS - boxH) * 0.48);

      if (spec.type === "shape" && svgShape && svgShape.paths.length > 0) {
        var scale = Math.min(boxW / svgShape.vbW, boxH / svgShape.vbH);
        var drawW = svgShape.vbW * scale;
        var drawH = svgShape.vbH * scale;
        octx.save();
        octx.translate(bx + (boxW - drawW) / 2, by + (boxH - drawH) / 2);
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

    function rebuildField(snap) {
      if (COLS <= 0 || ROWS <= 0) return;
      var total = COLS * ROWS;
      if (targetField.length !== total) {
        targetField = new Float32Array(total);
        curField = new Float32Array(total);
        tileWeight = new Float32Array(total);
        for (var r = 0; r < ROWS; r++) {
          for (var c = 0; c < COLS; c++) {
            tileWeight[r * COLS + c] = 0.72 + hash2d(c, r) * 0.30;
          }
        }
      }
      var specSnapshot = currentSpec;
      var ready = specSnapshot.type === "shape" ? loadSvgShape(specSnapshot.value) : Promise.resolve(null);
      ready.then(function (svgShape) {
        if (specSnapshot !== currentSpec) return;
        var data = renderMask(specSnapshot, svgShape);
        for (var r = 0; r < ROWS; r++) {
          for (var c = 0; c < COLS; c++) {
            var idx = r * COLS + c;
            var hit = data[idx * 4 + 3] > 90 && hash2d(c + 13, r + 7) <= 0.93;
            targetField[idx] = hit ? 1 : 0;
            if (snap) curField[idx] = targetField[idx];
          }
        }
        if (reducedMotion) drawFrame();
      });
    }

    function setSpec(spec) {
      if (spec.type === currentSpec.type && spec.value === currentSpec.value) return;
      currentSpec = spec;
      rebuildField(false);
    }

    function drawFrame() {
      ctx.clearRect(0, 0, W, H);
      var style = getComputedStyle(html);
      var rgb = style.getPropertyValue("--k-pi-rgb").trim() || "224, 224, 228";
      var baseAlpha = parseFloat(style.getPropertyValue("--k-pi-alpha")) || 0.25;
      ctx.font = '500 ' + FONT_PX + 'px "JetBrains Mono", monospace';
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      var ox = CELL_PX * 0.5;
      var oy = CELL_PX * 0.5;
      for (var r = 0; r < ROWS; r++) {
        var y = r * CELL_PX + oy;
        for (var c = 0; c < COLS; c++) {
          var idx = r * COLS + c;
          if (!reducedMotion) {
            var t = targetField[idx];
            curField[idx] += (t - curField[idx]) * (t < curField[idx] ? 0.18 : 0.11);
          }
          var v = curField[idx];
          if (v > 0.02) {
            var alpha = Math.min(0.65, v * baseAlpha * tileWeight[idx]);
            ctx.fillStyle = "rgba(" + rgb + ", " + alpha.toFixed(3) + ")";
            ctx.fillText("π", Math.round(c * CELL_PX + ox), Math.round(y));
          }
        }
      }
    }

    function loop() {
      drawFrame();
      rafId = requestAnimationFrame(loop);
    }

    function resize() {
      var dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = window.innerWidth;
      H = window.innerHeight;
      canvas.width = W * dpr;
      canvas.height = H * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      COLS = Math.ceil(W / CELL_PX);
      ROWS = Math.ceil(H / CELL_PX);
      rebuildField(true);
    }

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
      }, CYCLE_MS);
    }

    window.addEventListener("resize", resize);
    resize();
    if (!reducedMotion) loop();

    return function destroy() {
      window.removeEventListener("resize", resize);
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
