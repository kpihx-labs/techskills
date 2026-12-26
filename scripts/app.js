/* TechSkills static site runtime: theme, sidebar, copy buttons, search, interactive widgets */
(function () {
  "use strict";

  var root = document.documentElement;
  var styleLink = document.querySelector('link[href$="assets/style.css"]');
  var prefix = styleLink ? styleLink.getAttribute("href").replace(/assets\/style\.css$/, "") : "";

  function setTheme(theme) {
    root.setAttribute("data-theme", theme);
    var toggle = document.getElementById("theme-toggle");
    if (toggle) toggle.textContent = theme === "dark" ? "☀️" : "🌙";
    try { localStorage.setItem("techskills-theme", theme); } catch (e) {}
  }

  var saved = null;
  try { saved = localStorage.getItem("techskills-theme"); } catch (e) {}
  setTheme(saved === "light" || saved === "dark" ? saved : "dark");

  var themeToggle = document.getElementById("theme-toggle");
  if (themeToggle) {
    themeToggle.addEventListener("click", function () {
      setTheme(root.getAttribute("data-theme") === "dark" ? "light" : "dark");
    });
  }

  var sidebarToggle = document.getElementById("sidebar-toggle");
  var sidebar = document.getElementById("sidebar");
  if (sidebarToggle && sidebar) {
    sidebarToggle.addEventListener("click", function () {
      sidebar.classList.toggle("open");
    });
    document.addEventListener("click", function (event) {
      if (sidebar.classList.contains("open") && !sidebar.contains(event.target) && !sidebarToggle.contains(event.target)) {
        sidebar.classList.remove("open");
      }
    });
  }

  /* Collapsible sidebar: collapse state is owned by the user and persisted.
     Navigating to a page reveals an active item's ancestors only when the user
     has not explicitly collapsed them; unrelated sections never change. */
  var NAV_STATE_KEY = "techskills-nav-state";
  var navState = {};
  try { navState = JSON.parse(localStorage.getItem(NAV_STATE_KEY) || "{}"); } catch (e) { navState = {}; }
  var navGroups = Array.prototype.slice.call(document.querySelectorAll(".sidebar-nav .nav-group"));
  navGroups.forEach(function (g, i) {
    if (!g.getAttribute("data-nav-id")) {
      var title = g.querySelector(".nav-group-title");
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

  /* Scroll progress bar + active TOC heading / current section progress */
  var progressBar = document.getElementById("scroll-progress");
  var tocBar = document.getElementById("toc-progress-bar");
  var tocLinks = Array.prototype.slice.call(document.querySelectorAll(".page-toc a[href^='#']"));
  var linkById = {};
  var headings = [];
  tocLinks.forEach(function (a) {
    var id = a.getAttribute("href").slice(1);
    linkById[id] = a;
    var target = document.getElementById(id);
    if (target) headings.push(target);
  });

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
    var active = linkById[headings[current].id];
    tocLinks.forEach(function (a) {
      var isCurrent = a === active;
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

  function copyText(text, button) {
    function done() {
      var old = button.textContent;
      button.textContent = "Copied!";
      button.classList.add("copied");
      setTimeout(function () {
        button.textContent = old;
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

  /* Search over the generated index */
  var searchInput = document.getElementById("site-search");
  var searchResults = document.getElementById("search-results");
  var index = [];

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  if (searchInput && searchResults) {
    fetch(prefix + "assets/search-index.json")
      .then(function (r) { return r.ok ? r.json() : []; })
      .then(function (data) { index = data || []; })
      .catch(function () { index = []; });

    searchInput.addEventListener("input", function () {
      var q = searchInput.value.trim().toLowerCase();
      if (!q) { searchResults.hidden = true; searchResults.innerHTML = ""; return; }
      var terms = q.split(/\s+/);
      var hits = index.filter(function (item) {
        var hay = (item.title + " " + item.url + " " + item.text).toLowerCase();
        return terms.every(function (t) { return hay.indexOf(t) !== -1; });
      }).slice(0, 12);
      searchResults.innerHTML = hits.length
        ? hits.map(function (hit) {
            var url = prefix + hit.url;
            var snippet = hit.text.length > 150 ? hit.text.slice(0, 150) + "…" : hit.text;
            return '<a href="' + escapeHtml(url) + '"><strong>' + escapeHtml(hit.title) +
                   '</strong><span>' + escapeHtml(snippet) + "</span></a>";
          }).join("")
        : '<a href="#"><strong>No results found.</strong></a>';
      searchResults.hidden = false;
    });

    document.addEventListener("click", function (event) {
      if (!searchResults.contains(event.target) && event.target !== searchInput) {
        searchResults.hidden = true;
      }
    });
  }

  /* Interactive widgets: tabs, quiz, terminal, checklist */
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
        feedback.textContent = (ok ? "✓ Correct." : "✗ Not quite. ") + (cfg.explanation || "");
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
