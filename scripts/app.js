/* TechSkills static site runtime: D1/L1 theme, arborescent nav, scrollspy TOC,
   Ctrl K search modal, copy buttons and interactive widgets. Zero dependencies. */
(function () {
  "use strict";

  var root = document.documentElement;
  var styleLink = document.querySelector('link[href$="assets/style.css"]');
  var prefix = styleLink ? styleLink.getAttribute("href").replace(/assets\/style\.css$/, "") : "";
  var THEME_KEY = "pi-ui-theme";
  var NAV_STATE_KEY = "techskills-nav-state";

  /* ------------------------------- theme -------------------------------- */
  var mq = window.matchMedia ? window.matchMedia("(prefers-color-scheme: dark)") : null;
  function readSavedTheme() {
    try {
      var s = localStorage.getItem(THEME_KEY);
      return s === "light" || s === "dark" ? s : null;
    } catch (e) { return null; }
  }
  function osTheme() { return mq && !mq.matches ? "light" : "dark"; }
  function setTheme(theme, persist) {
    root.setAttribute("data-theme", theme);
    if (persist) { try { localStorage.setItem(THEME_KEY, theme); } catch (e) {} }
  }
  setTheme(readSavedTheme() || osTheme(), false);
  if (mq) {
    var onOsChange = function () { if (!readSavedTheme()) setTheme(osTheme(), false); };
    if (mq.addEventListener) mq.addEventListener("change", onOsChange);
    else if (mq.addListener) mq.addListener(onOsChange);
  }

  var themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      setTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark", true);
    });
  }

  /* ------------------------- mobile sidebar drawer ---------------------- */
  var sidebar = document.getElementById("sidebar");
  var sidebarToggle = document.getElementById("menu-toggle");
  var backdrop = document.getElementById("sidebar-backdrop");

  function setSidebar(open) {
    document.body.classList.toggle("sidebar-open", open);
    if (sidebarToggle) sidebarToggle.setAttribute("aria-expanded", open ? "true" : "false");
  }
  if (sidebarToggle) {
    sidebarToggle.addEventListener("click", function () {
      setSidebar(!document.body.classList.contains("sidebar-open"));
    });
  }
  if (backdrop) backdrop.addEventListener("click", function () { setSidebar(false); });
  if (sidebar) {
    sidebar.addEventListener("click", function (event) {
      if (event.target.closest("a") && window.innerWidth <= 900) setSidebar(false);
    });
  }

  /* ----------- collapsible sidebar: user-owned persisted state ---------- */
  var navState = {};
  try { navState = JSON.parse(localStorage.getItem(NAV_STATE_KEY) || "{}"); } catch (e) { navState = {}; }
  var navGroups = Array.prototype.slice.call(document.querySelectorAll(".sidebar-nav .nav-group"));
  navGroups.forEach(function (g, i) {
    if (!g.getAttribute("data-nav-id")) {
      var title = g.querySelector(":scope > summary");
      g.setAttribute("data-nav-id", (title ? title.textContent.trim() : "group-" + i)
        .toLowerCase().replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "") || "group-" + i);
    }
  });
  function setGroupOpen(group, open) {
    group.setAttribute("data-restoring", "true");
    group.open = !!open;
    group.removeAttribute("data-restoring");
  }
  navGroups.forEach(function (g) {
    var key = g.getAttribute("data-nav-id");
    if (navState[key] === false) setGroupOpen(g, false);
    else if (navState[key] === true) setGroupOpen(g, true);
  });
  navGroups.forEach(function (g) {
    g.addEventListener("toggle", function () {
      if (g.hasAttribute("data-restoring")) return;
      navState[g.getAttribute("data-nav-id")] = g.open;
      try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(navState)); } catch (e) {}
    });
  });
  var activeLink = document.querySelector(".sidebar-nav .nav-link.active");
  if (activeLink && sidebar) {
    var ancestor = activeLink.parentElement;
    while (ancestor && ancestor !== sidebar) {
      if (ancestor.tagName === "DETAILS" && navState[ancestor.getAttribute("data-nav-id")] !== false) {
        setGroupOpen(ancestor, true);
      }
      ancestor = ancestor.parentElement;
    }
  }

  /* ------------------- scroll progress + TOC scrollspy ------------------- */
  var progressBar = document.getElementById("scroll-progress");
  var tocBar = document.getElementById("toc-progress-bar");
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".page-toc a[href^='#'], .toc-mobile a[href^='#']"));
  var linkById = {};
  var headings = [];
  tocLinks.forEach(function (a) {
    var id = a.getAttribute("href").slice(1);
    (linkById[id] || (linkById[id] = [])).push(a);
    if (headings.length === 0 || !document.getElementById(id) || !headings.some(function (h) { return h.id === id; })) {
      var target = document.getElementById(id);
      if (target) headings.push(target);
    }
  });
  headings.sort(function (a, b) { return a.getBoundingClientRect().top - b.getBoundingClientRect().top; });

  function updateScrollProgress() {
    var doc = document.documentElement;
    var scrollable = doc.scrollHeight - window.innerHeight;
    if (progressBar) {
      var pagePct = scrollable > 0 ? Math.min(100, Math.max(0, window.scrollY / scrollable * 100)) : 0;
      progressBar.style.width = pagePct + "%";
    }
    if (!headings.length) return;
    var offset = 120;
    var atBottom = scrollable > 0 && window.scrollY >= scrollable - 2;
    var current = 0;
    for (var i = 0; i < headings.length; i++) {
      if (headings[i].getBoundingClientRect().top <= offset) current = i;
      else break;
    }
    if (atBottom) current = headings.length - 1;
    var activeSet = linkById[headings[current].id] || [];
    tocLinks.forEach(function (a) {
      var isCurrent = activeSet.indexOf(a) !== -1;
      a.classList.toggle("active", isCurrent);
      if (isCurrent) a.setAttribute("aria-current", "location");
      else a.removeAttribute("aria-current");
    });
    if (tocBar) {
      var start = headings[current].getBoundingClientRect().top + window.scrollY;
      var next = headings[current + 1];
      var end = next ? next.getBoundingClientRect().top + window.scrollY : doc.scrollHeight;
      var span = Math.max(1, end - start);
      var pct = Math.min(100, Math.max(0, (window.scrollY + offset - start) / span * 100));
      if (atBottom) pct = 100;
      tocBar.style.width = pct + "%";
    }
  }
  window.addEventListener("scroll", updateScrollProgress, { passive: true });
  window.addEventListener("resize", updateScrollProgress);
  updateScrollProgress();

  /* --------------------------- copy code button ------------------------- */
  function copyText(text, button) {
    function done() {
      var label = button.querySelector("span");
      var old = label ? label.textContent : button.textContent;
      if (label) label.textContent = "Copied!";
      else button.textContent = "Copied!";
      button.classList.add("copied");
      setTimeout(function () {
        if (label) label.textContent = old;
        else button.textContent = old;
        button.classList.remove("copied");
      }, 1400);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done, fallback);
    } else {
      fallback();
    }
    function fallback() {
      var area = document.createElement("textarea");
      area.value = text;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.appendChild(area);
      area.select();
      try { document.execCommand("copy"); done(); } catch (e) {}
      document.body.removeChild(area);
    }
  }
  document.addEventListener("click", function (event) {
    var btn = event.target.closest(".copy-btn");
    if (btn) copyText(btn.getAttribute("data-copy") || "", btn);
  });

  /* ----------------------- Ctrl K search modal -------------------------- */
  var searchModal = document.getElementById("search-modal");
  var searchTrigger = document.getElementById("search-trigger");
  var searchInput = document.getElementById("search-input");
  var searchResults = document.getElementById("search-results");
  var searchClose = document.getElementById("search-close");
  var index = [];
  var selected = 0;
  var currentMatches = [];

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function renderResults(query) {
    if (!searchResults) return;
    var q = query.trim().toLowerCase();
    if (!q) {
      searchResults.innerHTML = '<div class="search-empty">Type to search tutorials, commands and tools...</div>';
      currentMatches = [];
      return;
    }
    var terms = q.split(/\s+/).filter(Boolean);
    var scored = [];
    index.forEach(function (item) {
      var title = (item.title || "").toLowerCase();
      var text = (item.text || "").toLowerCase();
      var url = (item.url || "").toLowerCase();
      var score = 0;
      terms.forEach(function (t) {
        if (title.indexOf(t) !== -1) score += 10;
        if (url.indexOf(t) !== -1) score += 3;
        if (text.indexOf(t) !== -1) score += 1;
      });
      if (score) scored.push({ item: item, score: score });
    });
    scored.sort(function (a, b) { return b.score - a.score; });
    currentMatches = scored.slice(0, 25).map(function (s) { return s.item; });
    selected = 0;
    searchResults.innerHTML = currentMatches.length
      ? currentMatches.map(function (m, i) {
          var at = (m.text || "").toLowerCase().indexOf(terms[0]);
          var snippet = at >= 0
            ? (at > 40 ? "..." : "") + m.text.slice(Math.max(0, at - 40), at + 140) +
              (at + 140 < m.text.length ? "..." : "")
            : (m.text || "").slice(0, 160);
          return '<a class="search-hit' + (i === 0 ? " selected" : "") + '" href="' +
            escapeHtml(prefix + m.url) + '"><div class="search-hit-title">' + escapeHtml(m.title) +
            '</div><div class="search-hit-snippet">' + escapeHtml(snippet) + "</div></a>";
        }).join("")
      : '<div class="search-empty">No results found.</div>';
  }

  function openSearch() {
    if (!searchModal) return;
    searchModal.hidden = false;
    setSidebar(false);
    if (!index.length) {
      fetch(prefix + "assets/search-index.json")
        .then(function (r) { return r.ok ? r.json() : []; })
        .then(function (data) { index = data || []; renderResults(searchInput ? searchInput.value : ""); })
        .catch(function () { index = []; });
    }
    if (searchInput) searchInput.focus();
  }
  function closeSearch() { if (searchModal) searchModal.hidden = true; }

  if (searchTrigger) searchTrigger.addEventListener("click", openSearch);
  if (searchClose) searchClose.addEventListener("click", closeSearch);
  if (searchModal) {
    searchModal.addEventListener("click", function (e) { if (e.target === searchModal) closeSearch(); });
    searchModal.addEventListener("keydown", function (e) {
      var hits = Array.prototype.slice.call(searchResults ? searchResults.querySelectorAll(".search-hit") : []);
      if (e.key === "ArrowDown" && hits.length) {
        e.preventDefault();
        selected = (selected + 1) % hits.length;
        hits.forEach(function (h, i) { h.classList.toggle("selected", i === selected); });
        hits[selected].scrollIntoView({ block: "nearest" });
      } else if (e.key === "ArrowUp" && hits.length) {
        e.preventDefault();
        selected = (selected - 1 + hits.length) % hits.length;
        hits.forEach(function (h, i) { h.classList.toggle("selected", i === selected); });
        hits[selected].scrollIntoView({ block: "nearest" });
      } else if (e.key === "Enter" && currentMatches[selected]) {
        location.href = prefix + currentMatches[selected].url;
      }
    });
  }
  if (searchInput) searchInput.addEventListener("input", function () { renderResults(searchInput.value); });

  document.addEventListener("keydown", function (e) {
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); openSearch(); }
    if (e.key === "Escape") { closeSearch(); setSidebar(false); }
  });

  /* ---------------------- interactive markdown widgets ------------------ */
  function el(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function widgetKey(host, suffix) {
    var all = document.querySelectorAll(".widget");
    return "techskills-widget-" + Array.prototype.indexOf.call(all, host) + "-" + suffix;
  }
  function renderTabs(host, cfg) {
    var tabs = Array.isArray(cfg.tabs) ? cfg.tabs : [];
    var bar = el("div", "widget-tabs");
    var panel = el("div", "widget-panel");
    function show(i) {
      panel.innerHTML = tabs[i] && tabs[i].content ? tabs[i].content : "";
      Array.prototype.forEach.call(bar.children, function (b, j) {
        b.setAttribute("aria-selected", j === i ? "true" : "false");
      });
    }
    tabs.forEach(function (tab, i) {
      var btn = el("button", "widget-tab", tab.title || ("Tab " + (i + 1)));
      btn.type = "button";
      btn.addEventListener("click", function () { show(i); });
      bar.appendChild(btn);
    });
    host.appendChild(bar);
    host.appendChild(panel);
    if (tabs.length) show(0);
  }
  function renderQuiz(host, cfg) {
    if (cfg.question) host.appendChild(el("div", "widget-title", cfg.question));
    var options = Array.isArray(cfg.options) ? cfg.options : [];
    var feedback = el("div", "widget-feedback");
    options.forEach(function (option, i) {
      var row = el("div", "widget-option");
      row.appendChild(el("span", "", option));
      row.addEventListener("click", function () {
        var ok = i === cfg.answer;
        feedback.className = "widget-feedback " + (ok ? "ok" : "ko");
        feedback.textContent = (ok ? "Correct." : "Not quite. ") + (cfg.explanation || "");
      });
      host.appendChild(row);
    });
    host.appendChild(feedback);
  }
  function renderTerminal(host, cfg) {
    var box = el("div", "widget-terminal");
    var output = el("div", "widget-terminal-output", cfg.welcome || "Type 'help' to list available commands.");
    var form = el("form", "widget-terminal-form");
    var label = el("span", "", cfg.prompt || "$");
    var input = document.createElement("input");
    input.type = "text";
    input.setAttribute("aria-label", "Terminal command");
    input.autocomplete = "off";
    var commands = cfg.commands || {};
    form.appendChild(label);
    form.appendChild(input);
    box.appendChild(output);
    box.appendChild(form);
    host.appendChild(box);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var cmd = input.value.trim();
      input.value = "";
      if (!cmd) return;
      if (cmd === "clear") { output.textContent = ""; return; }
      var result = cmd === "help" && !commands.help
        ? "Available commands: " + Object.keys(commands).concat(["clear"]).join(", ")
        : (Object.prototype.hasOwnProperty.call(commands, cmd) ? commands[cmd] : "command not found: " + cmd);
      output.textContent += label.textContent + " " + cmd + "\n" + result + "\n";
    });
  }
  function renderChecklist(host, cfg) {
    var items = Array.isArray(cfg.items) ? cfg.items : [];
    if (cfg.title) host.appendChild(el("div", "widget-title", cfg.title));
    var progress = el("div", "widget-progress");
    var key = widgetKey(host, "checklist");
    var state = {};
    try { state = JSON.parse(localStorage.getItem(key) || "{}"); } catch (e) { state = {}; }
    function update() {
      var done = items.filter(function (_, i) { return state[i]; }).length;
      progress.textContent = done + " / " + items.length + " completed";
      try { localStorage.setItem(key, JSON.stringify(state)); } catch (e) {}
    }
    items.forEach(function (item, i) {
      var row = el("label", "widget-option");
      var box = document.createElement("input");
      box.type = "checkbox";
      box.checked = !!state[i];
      box.addEventListener("change", function () { state[i] = box.checked; update(); });
      row.appendChild(box);
      row.appendChild(el("span", "", item));
      host.appendChild(row);
    });
    host.appendChild(progress);
    update();
  }
  document.querySelectorAll(".widget").forEach(function (host) {
    var cfg;
    try { cfg = JSON.parse(host.getAttribute("data-config") || "{}"); } catch (e) { cfg = {}; }
    var type = host.getAttribute("data-widget") || cfg.type;
    if (type === "tabs") renderTabs(host, cfg);
    else if (type === "quiz") renderQuiz(host, cfg);
    else if (type === "terminal") renderTerminal(host, cfg);
    else if (type === "checklist") renderChecklist(host, cfg);
    else host.appendChild(el("pre", "", JSON.stringify(cfg, null, 2)));
  });
})();
