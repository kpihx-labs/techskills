/* TechSkills Docsify shell - k-ui D1/L1 theme + arborescent sidebar + right TOC
   Mirrors scripts/app.js for the GitHub Pages (Docsify) surface. */
(function () {
  "use strict";

  var root = document.documentElement;
  var THEME_KEY = "pi-ui-theme";
  var NAV_STATE_KEY = "techskills-nav-state";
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

  /* Ensure k-ui stylesheet wins over Docsify's injected base theme */
  function promoteStylesheet() {
    var link = document.querySelector('link[href$="docsify.css"]');
    if (link && link.parentNode === document.head && document.head.lastElementChild !== link) {
      document.head.appendChild(link);
    }
  }
  promoteStylesheet();

  var menuToggle = document.getElementById("menu-toggle");
  var backdrop = document.getElementById("sidebar-backdrop");
  function setSidebar(open) {
    document.body.classList.toggle("sidebar-open", open);
    if (menuToggle) menuToggle.setAttribute("aria-expanded", open ? "true" : "false");
  }
  if (menuToggle) menuToggle.addEventListener("click", function () { setSidebar(!document.body.classList.contains("sidebar-open")); });
  if (backdrop) backdrop.addEventListener("click", function () { setSidebar(false); });
  document.addEventListener("keydown", function (e) {
    if (e.key === "Escape") setSidebar(false);
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
      var input = document.querySelector(".sidebar .search input");
      if (input) { e.preventDefault(); setSidebar(true); input.focus(); }
    }
  });
  document.addEventListener("click", function (e) {
    if (e.target.closest(".sidebar a") && window.innerWidth <= 900) setSidebar(false);
  });

  var sidebar = null;
  var navState = {};
  try { navState = JSON.parse(localStorage.getItem(NAV_STATE_KEY) || "{}"); } catch (e) { navState = {}; }

  function slug(text) {
    return text.toLowerCase().replace(/[^\w]+/g, "-").replace(/^-+|-+$/g, "");
  }
  function stripEmoji(text) {
    return text.replace(/^[\s\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]+/, "").trim();
  }
  /* Single adaptive 2-token logo from k-ui/logos/techskills.svg */
  var BRAND_SVG =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" fill="none">' +
    '<g stroke="var(--logo-ink, currentColor)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M23 47h18M25.5 52.5h13M28.5 57.5h7"/>' +
    '<path d="M32 7C20.4 7 12 15.6 12 26.5c0 7 3.8 11.4 7.5 15.6 1.5 1.7 2.5 3.1 2.8 4.9h19.4c.3-1.8 1.3-3.2 2.8-4.9C48.2 37.9 52 33.5 52 26.5 52 15.6 43.6 7 32 7Z"/>' +
    '</g><g stroke="var(--logo-accent, #d4a15e)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' +
    '<path d="M28 47V34l-5.5-5.5v-5"/><path d="M36 47V34l5.5-5.5v-5"/><path d="M32 14v5.5"/>' +
    '<polygon points="32,21.5 37.5,27 32,32.5 26.5,27"/></g>' +
    '<g fill="var(--logo-accent, #d4a15e)"><circle cx="22.5" cy="21.5" r="2"/>' +
    '<circle cx="41.5" cy="21.5" r="2"/><circle cx="32" cy="14" r="2"/></g></svg>';

  function icon(name) {
    var paths = {
      github: '<path d="M9 19c-4.5 1.4-4.5-2.4-6.3-3m12.6 6v-3.5a3 3 0 0 0-.9-2.3c3-.3 6.1-1.5 6.1-6.6a5.2 5.2 0 0 0-1.4-3.6 4.8 4.8 0 0 0-.1-3.5s-1.1-.4-3.7 1.4a12.8 12.8 0 0 0-6.8 0C5.9 2.1 4.8 2.5 4.8 2.5a4.8 4.8 0 0 0-.1 3.5A5.2 5.2 0 0 0 3.3 9.6c0 5.1 3.1 6.3 6.1 6.6a3 3 0 0 0-.9 2.3V22"/>',
      gitlab: '<path d="m22 13.3-2-6.2a.7.7 0 0 0-1.3 0l-2 6.2H7.3l-2-6.2a.7.7 0 0 0-1.3 0l-2 6.2a1.3 1.3 0 0 0 .5 1.5L12 21.5l9.5-6.7a1.3 1.3 0 0 0 .5-1.5Z"/>',
      globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
      arrow: '<path d="M7 17 17 7M9 7h8v8"/>'
    };
    return '<svg class="k-icon-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + paths[name] + '</svg>';
  }

  function buildSidebarChrome() {
    sidebar = document.querySelector(".sidebar");
    if (!sidebar || sidebar.dataset.tsChrome) return;
    sidebar.dataset.tsChrome = "true";
    var head = document.createElement("div");
    head.className = "sidebar-head";
    head.innerHTML =
      '<a class="sidebar-logo" href="#/" aria-label="TechSkills home">' + BRAND_SVG + '</a>' +
      '<a class="sidebar-brand" href="#/"><span>TechSkills</span></a>';
    sidebar.insertBefore(head, sidebar.firstChild);

    var search = sidebar.querySelector(".search");
    if (search) head.appendChild(search);

    var foot = document.createElement("div");
    foot.className = "sidebar-foot";
    foot.innerHTML =
      '<div class="sidebar-foot-links">' +
      '  <a href="#/" aria-label="Home" title="Home">' + icon("globe") + '</a>' +
      '  <a href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">' + icon("github") + '</a>' +
      '  <a href="https://gitlab.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitLab" title="GitLab">' + icon("gitlab") + '</a>' +
      '  <a href="https://kpihx-techskills.static.hf.space" target="_blank" rel="noopener noreferrer" aria-label="Hugging Face Space" title="Hugging Face Space">' + icon("arrow") + '</a>' +
      '</div>';
    sidebar.appendChild(foot);
  }

  function setGroupOpen(group, open) {
    group.dataset.restoring = "true";
    group.open = !!open;
    delete group.dataset.restoring;
  }

  function updateBreadcrumb(active, nav) {
    var crumb = document.getElementById("ts-breadcrumb");
    if (!crumb) return;
    var labels = [];
    var isHomeActive = active && /README(\.md|\.html)?$/.test(active.getAttribute("href") || "");
    if (active && !isHomeActive) {
      var parent = active.parentElement;
      while (parent && parent !== nav) {
        if (parent.tagName === "DETAILS") {
          var s = parent.querySelector(":scope > summary");
          if (s) labels.unshift(s.textContent.trim());
        }
        parent = parent.parentElement;
      }
      labels.push(stripEmoji(active.textContent.trim()));
    }
    if (!labels.length) {
      crumb.innerHTML = "";
      crumb.hidden = true;
      return;
    }
    crumb.hidden = false;
    crumb.innerHTML = labels.map(function (l) {
      return "<span>" + l.replace(/[<>&]/g, "") + "</span>";
    }).join('<span class="crumb-sep">/</span>');
  }

  function enhanceSidebarTree() {
    var nav = document.querySelector(".sidebar-nav");
    if (!nav || nav.dataset.tsEnhanced) return;
    nav.dataset.tsEnhanced = "true";

    /* Docsify renders groups as <li><strong>Title</strong><ul>...</ul></li> */
    Array.prototype.slice.call(nav.querySelectorAll("li")).forEach(function (li) {
      var sub = Array.prototype.slice.call(li.children).filter(function (c) { return c.tagName === "UL"; })[0];
      if (!sub) return;
      var title = "";
      Array.prototype.slice.call(li.childNodes).forEach(function (node) {
        if (node !== sub && node.nodeType === 1 && node.tagName !== "UL") title += node.textContent;
      });
      title = stripEmoji(title.trim());
      if (!title) return;
      var details = document.createElement("details");
      details.className = "nav-group";
      details.dataset.navId = slug(title);
      details.open = true;
      var summary = document.createElement("summary");
      summary.className = "nav-group-title";
      summary.textContent = title;
      var body = document.createElement("div");
      body.className = "nav-group-body";
      body.appendChild(sub);
      details.appendChild(summary);
      details.appendChild(body);
      li.textContent = "";
      li.appendChild(details);
    });

    /* Mark active link and reveal its ancestors */
    var active = nav.querySelector("li.active > a");
    updateBreadcrumb(active, nav);

    var groups = Array.prototype.slice.call(nav.querySelectorAll(".nav-group"));
    groups.forEach(function (g) {
      var key = g.dataset.navId;
      if (navState[key] === false) setGroupOpen(g, false);
      else if (navState[key] === true) setGroupOpen(g, true);
      g.addEventListener("toggle", function () {
        if (g.dataset.restoring) return;
        navState[key] = g.open;
        try { localStorage.setItem(NAV_STATE_KEY, JSON.stringify(navState)); } catch (e) {}
      });
    });
    if (active) {
      var ancestor = active.parentElement;
      while (ancestor && ancestor !== nav) {
        if (ancestor.tagName === "DETAILS" && navState[ancestor.dataset.navId] !== false) setGroupOpen(ancestor, true);
        ancestor = ancestor.parentElement;
      }
    }
  }

  var tocLinks = [];
  var headings = [];
  var linkById = {};

  function buildContentGrid() {
    var article = document.querySelector("article.markdown-section");
    var content = document.querySelector("section.content");
    if (!article || !content) return;
    if (!content.querySelector(".content-grid")) {
      article.classList.add("content", "prose");
      var grid = document.createElement("div");
      grid.className = "content-grid";
      var main = document.createElement("main");
      main.className = "main";
      var mobile = document.createElement("details");
      mobile.className = "toc-mobile";
      mobile.innerHTML = "<summary>On this page</summary><ul></ul>";
      main.appendChild(mobile);
      main.appendChild(article);
      var toc = document.createElement("nav");
      toc.className = "page-toc";
      toc.setAttribute("aria-label", "On this page");
      toc.innerHTML = '<div class="toc-title">On this page</div>' +
        '<div class="toc-progress" aria-hidden="true"><div class="toc-progress-bar" id="toc-progress-bar"></div></div><ul></ul>';
      grid.appendChild(main);
      grid.appendChild(toc);
      content.appendChild(grid);

      var footer = document.createElement("footer");
      footer.className = "k-footer";
      footer.innerHTML = "<span>TechSkills</span><div class=\"k-footer-links\">" +
        '<a href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">' + icon("github") + '</a>' +
        '<a href="https://gitlab.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitLab" title="GitLab">' + icon("gitlab") + '</a>' +
        '<a href="https://kpihx-techskills.static.hf.space" target="_blank" rel="noopener noreferrer" aria-label="Hugging Face Space" title="Hugging Face Space">' + icon("arrow") + '</a>' +
        "</div>";
      content.appendChild(footer);
    }
    buildToc();
  }

  function slugifyHeading(text) {
    return text.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^\w\s-]/g, "").trim().replace(/[-\s]+/g, "-") || "section";
  }

  var lastTocHtml = "";
  function buildToc() {
    var article = document.querySelector("article.markdown-section");
    var desktop = document.querySelector(".page-toc ul");
    var mobile = document.querySelector(".toc-mobile ul");
    if (!article || !desktop || !mobile) return;
    var items = Array.prototype.slice.call(article.querySelectorAll("h2, h3, h4"));
    var ids = {};
    var html = "";
    items.forEach(function (h) {
      if (!h.id) {
        var base = slugifyHeading(h.textContent);
        var n = 2;
        while (ids[base]) base = slugifyHeading(h.textContent) + "-" + n++;
        h.id = base;
        ids[base] = true;
      }
      var depth = Number(h.tagName[1]);
      var label = h.textContent.replace(/<[^>]+>/g, "").trim();
      html += '<li class="toc-depth-' + depth + '"><a href="#' + h.id + '">' + label.replace(/[<>&]/g, "") + "</a></li>";
    });
    if (html === lastTocHtml) return;
    lastTocHtml = html;
    desktop.innerHTML = html;
    mobile.innerHTML = html;
    tocLinks = Array.prototype.slice.call(document.querySelectorAll(".page-toc a[href^='#'], .toc-mobile a[href^='#']"));
    linkById = {};
    headings = [];
    tocLinks.forEach(function (a) {
      var id = a.getAttribute("href").slice(1);
      (linkById[id] || (linkById[id] = [])).push(a);
      var target = document.getElementById(id);
      if (target && !headings.some(function (h) { return h.id === id; })) headings.push(target);
    });
    updateScrollProgress();
  }

  var progressBar = document.getElementById("scroll-progress");
  var tocBar = document.getElementById("toc-progress-bar");
  function updateScrollProgress() {
    var doc = document.documentElement;
    var scrollable = doc.scrollHeight - window.innerHeight;
    if (progressBar) progressBar.style.width = (scrollable > 0 ? Math.min(100, Math.max(0, window.scrollY / scrollable * 100)) : 0) + "%";
    if (!headings.length) return;
    headings.sort(function (a, b) { return a.getBoundingClientRect().top - b.getBoundingClientRect().top; });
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
      var pct = Math.min(100, Math.max(0, (window.scrollY + offset - start) / Math.max(1, end - start) * 100));
      tocBar.style.width = (atBottom ? 100 : pct) + "%";
    }
  }
  window.addEventListener("scroll", updateScrollProgress, { passive: true });
  window.addEventListener("resize", updateScrollProgress);

  function sync() {
    promoteStylesheet();
    buildSidebarChrome();
    enhanceSidebarTree();
    buildContentGrid();
  }
  window.addEventListener("hashchange", function () {
    var nav = document.querySelector(".sidebar-nav");
    if (nav) updateBreadcrumb(nav.querySelector("li.active > a"), nav);
  });

  var app = document.getElementById("app");
  if (app) {
    var observer = new MutationObserver(function () { sync(); });
    observer.observe(app, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
  }
  sync();
})();
