#!/usr/bin/env python3
"""Compile the TechSkills Markdown knowledge base into a self-contained static site.

Visual foundation: k-ui (~/Labs/KpihX-Labs/k-ui/) - D1 Obsidienne default,
L1 Brume toggle, atmospheric gradient + orthogonal π engine, 4px/8px geometry.
Navigation: arborescent left sidebar + right page TOC + breadcrumb + pager + Ctrl K search.

Usage:
    uv run --no-project --with markdown --with pygments python scripts/build.py
"""

from __future__ import annotations

import html
import json
import os
import re
import shutil
import sys
from pathlib import Path

import markdown
from pygments import highlight
from pygments.formatters import HtmlFormatter
from pygments.lexers import TextLexer, get_lexer_by_name
from pygments.style import Style
from pygments.token import (
    Comment, Error, Generic, Keyword, Name, Number, Operator, Punctuation, String, Text, Whitespace,
)
from pygments.util import ClassNotFound

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
TUTORIAL_DIRS = ("ai", "apps", "dev", "mcps", "net", "proxies", "sh", "system")
ROOT_PAGES = ("README.md", "tools.md", "TODO.md", "CHANGELOG.md")
ASSET_DIRS = ("assets", "apps/assets", "k-ui")
EXTRA_PAGES = ("apps/assets/templates/AGENTS.md",)
EXCLUDED = {"AGENTS.md", "CHANGELOG.md", "TODO.md", "_sidebar.md", "README.md"}

FENCE_RE = re.compile(r"^(`{3,}|~{3,})\s*([^\n]*)$")
HREF_RE = re.compile(r'(<a\b[^>]*\bhref=")([^"]*)(")', re.I)
SRC_RE = re.compile(r'(<(?:img|script|source|link)\b[^>]*\b(?:src|href)=")([^"]*)(")', re.I)
SIDEBAR_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
PLACEHOLDER_RE = re.compile(r"@@TS_BLOCK_(\d+)@@")
MULTILINE_TOML_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.S)
EMOJI_LEAD_RE = re.compile(r"^\s*[\U0001F300-\U0001FAFF\u2600-\u27BF\uFE0F]+\s*")

# Curated k-ui icons (1.5px stroke, 24x24 viewBox) - source: k-ui/icons/icons.json
ICON_PATHS = {
    "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/>',
    "moon": '<path d="M20.5 14.2A8.5 8.5 0 1 1 9.8 3.5a6.6 6.6 0 0 0 10.7 10.7Z"/>',
    "menu": '<path d="M4 7h16M4 12h16M4 17h16"/>',
    "close": '<path d="M6 6l12 12M18 6 6 18"/>',
    "github": '<path d="M9 19c-4.5 1.4-4.5-2.4-6.3-3m12.6 6v-3.5a3 3 0 0 0-.9-2.3c3-.3 6.1-1.5 6.1-6.6a5.2 5.2 0 0 0-1.4-3.6 4.8 4.8 0 0 0-.1-3.5s-1.1-.4-3.7 1.4a12.8 12.8 0 0 0-6.8 0C5.9 2.1 4.8 2.5 4.8 2.5a4.8 4.8 0 0 0-.1 3.5A5.2 5.2 0 0 0 3.3 9.6c0 5.1 3.1 6.3 6.1 6.6a3 3 0 0 0-.9 2.3V22"/>',
    "gitlab": '<path d="m22 13.3-2-6.2a.7.7 0 0 0-1.3 0l-2 6.2H7.3l-2-6.2a.7.7 0 0 0-1.3 0l-2 6.2a1.3 1.3 0 0 0 .5 1.5L12 21.5l9.5-6.7a1.3 1.3 0 0 0 .5-1.5Z"/>',
    "globe": '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    "layers": '<path d="m12 3 9 4.5-9 4.5-9-4.5L12 3Zm-9 9 9 4.5 9-4.5m-18 4.5L12 21l9-4.5"/>',
    "arrow-up-right": '<path d="M7 17 17 7M9 7h8v8"/>',
    "arrow-left": '<path d="M19 12H5m6 6-6-6 6-6"/>',
    "arrow-right": '<path d="M5 12h14m-6-6 6 6-6 6"/>',
    "copy": '<rect x="9" y="9" width="11" height="11" rx="1.5"/><path d="M5 15H4a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1"/>',
}


def icon(name: str, cls: str = "k-icon-svg") -> str:
    return (
        f'<svg class="{cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" '
        f'stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'
        f'{ICON_PATHS[name]}</svg>'
    )


def brand_svg() -> str:
    """Single adaptive 2-token vector logo from k-ui/logos/techskills.svg."""
    raw = (ROOT / "assets" / "techskills.svg").read_text(encoding="utf-8")
    return re.sub(r"<!--.*?-->", "", raw, flags=re.S).strip()


class KuiDarkStyle(Style):
    background_color = "#0a0a0c"
    default_style = ""
    styles = {
        Text: "#dcdce4", Whitespace: "", Comment: "#a6a6b0", Comment.Preproc: "#d4a15e",
        Keyword: "#d4a15e", Keyword.Constant: "#ffffff", Name: "#dcdce4",
        Name.Function: "#ffffff", Name.Class: "#ffffff", Name.Builtin: "#d4a15e",
        String: "#e6c391", Number: "#d4a15e", Operator: "#dcdce4",
        Punctuation: "#a6a6b0", Generic.Deleted: "#d4a15e", Generic.Inserted: "#dcdce4",
        Error: "#ffffff",
    }


class KuiLightStyle(Style):
    background_color = "#f8fcff"
    default_style = ""
    styles = {
        Text: "#050c12", Whitespace: "", Comment: "#355064", Comment.Preproc: "#1d6f96",
        Keyword: "#1d6f96", Keyword.Constant: "#050c12", Name: "#152a3a",
        Name.Function: "#050c12", Name.Class: "#050c12", Name.Builtin: "#1d6f96",
        String: "#1d6f96", Number: "#1d6f96", Operator: "#152a3a",
        Punctuation: "#355064", Generic.Deleted: "#1d6f96", Generic.Inserted: "#050c12",
        Error: "#050c12",
    }


def slugify(text: str, separator: str = "-") -> str:
    text = re.sub(r"<[^>]+>", "", text).strip().lower()
    text = re.sub(r"[^\w\s-]", "", text, flags=re.UNICODE)
    return re.sub(r"[-\s]+", separator, text).strip(separator) or "section"


def strip_emoji(text: str) -> str:
    return EMOJI_LEAD_RE.sub("", text).strip()


def discover_pages() -> list[Path]:
    pages: set[Path] = set()
    for rel in ROOT_PAGES:
        if (ROOT / rel).is_file():
            pages.add(Path(rel))
    for directory in TUTORIAL_DIRS:
        base = ROOT / directory
        if base.is_dir():
            for path in base.rglob("*.md"):
                if path.name not in EXCLUDED or path.name == "AGENTS.md":
                    if path.name == "AGENTS.md" and path.parent.name != "templates":
                        continue
                    pages.add(path.relative_to(ROOT))
    for rel in EXTRA_PAGES:
        if (ROOT / rel).is_file():
            pages.add(Path(rel))
    return sorted(pages, key=lambda p: str(p).lower())


def out_path(src: Path) -> Path:
    return src.with_suffix(".html")


def rel_from(page_out: Path, target_out: Path) -> str:
    src = (DIST / page_out) if not page_out.is_absolute() else page_out
    dst = (DIST / target_out) if not target_out.is_absolute() else target_out
    return Path(os.path.relpath(dst, src.parent)).as_posix()


def render_code(code: str, lang: str) -> str:
    try:
        lexer = get_lexer_by_name(lang, stripall=True)
    except ClassNotFound:
        lexer = TextLexer(stripall=True)
    body = highlight(code, lexer, HtmlFormatter(nowrap=True))
    label = html.escape(lang or "text")
    encoded = html.escape(code, quote=True)
    return (
        '<div class="code-block">\n'
        f'  <div class="code-head"><span class="code-lang">{label}</span>'
        f'  <button type="button" class="copy-btn" data-copy="{encoded}" '
        f'aria-label="Copy code">{icon("copy")}<span>Copy</span></button></div>\n'
        f'  <pre class="code-body"><code class="language-{label}">{body}</code></pre>\n'
        "</div>"
    )


def render_widget(block: str) -> str | None:
    try:
        cfg = json.loads(block)
    except json.JSONDecodeError:
        return None
    if not isinstance(cfg, dict):
        return None
    kind = str(cfg.get("type", "")).strip()
    if not kind:
        return None
    payload = html.escape(json.dumps(cfg, ensure_ascii=False), quote=True)
    return f'<div class="widget" data-widget="{html.escape(kind, quote=True)}" data-config="{payload}"></div>'


def preprocess_fences(text: str) -> tuple[str, list[str]]:
    lines = text.splitlines()
    out: list[str] = []
    blocks: list[str] = []
    i = 0
    while i < len(lines):
        match = FENCE_RE.match(lines[i])
        if not match:
            out.append(lines[i])
            i += 1
            continue
        marker, info = match.group(1), match.group(2).strip()
        lang = info.split()[0].lower() if info.split() else ""
        body: list[str] = []
        i += 1
        while i < len(lines):
            close = lines[i].strip()
            if len(close) >= len(marker) and set(close) == {marker[0]}:
                i += 1
                break
            body.append(lines[i])
            i += 1
        content = "\n".join(body)
        if lang == "widget":
            rendered = render_widget(content) or render_code(content, "json")
        else:
            rendered = render_code(content, lang)
        out.append("")
        out.append(f"@@TS_BLOCK_{len(blocks)}@@")
        out.append("")
        blocks.append(rendered)
    return "\n".join(out), blocks


def rewrite_links(html_text: str, src: Path, page_out: Path, known: set[Path]) -> str:
    src_dir = src.parent

    def resolve_ref(ref: str, is_asset: bool) -> str:
        if not ref or re.match(r"^[a-z][a-z0-9+.-]*:", ref, re.I) or ref.startswith(("#", "//")):
            return ref
        path_part, sep, anchor = ref.partition("#")
        if not path_part:
            return ref
        path_part = html.unescape(path_part)
        if path_part.startswith("/"):
            candidate = ROOT / path_part.lstrip("/")
        else:
            base_candidate = ROOT / path_part
            if base_candidate.exists() or base_candidate.suffix.lower() == ".md":
                candidate = base_candidate
            else:
                candidate = src_dir / path_part
        candidate = Path(os.path.normpath(candidate))
        if candidate.suffix.lower() == ".md":
            rel_src = candidate.relative_to(ROOT) if candidate.is_relative_to(ROOT) else candidate
            target = out_path(rel_src)
            return rel_from(page_out, target) + sep + anchor
        rel_asset = candidate.relative_to(ROOT) if candidate.is_relative_to(ROOT) else candidate
        return rel_from(page_out, DIST / rel_asset) + sep + anchor

    html_text = HREF_RE.sub(lambda m: m.group(1) + resolve_ref(m.group(2), False) + m.group(3), html_text)
    return SRC_RE.sub(lambda m: m.group(1) + resolve_ref(m.group(2), True) + m.group(3), html_text)


def parse_sidebar() -> tuple[list[dict], dict[str, list[str]]]:
    """Turn _sidebar.md into a nested tree + breadcrumb trails keyed by output href."""
    sidebar_path = ROOT / "_sidebar.md"
    if not sidebar_path.is_file():
        return [], {}
    root: list[dict] = []
    stack: list[tuple[int, list[dict], list[str]]] = [(-1, root, [])]
    used_ids: set[str] = set()
    trails: dict[str, list[str]] = {}

    for raw in sidebar_path.read_text(encoding="utf-8").splitlines():
        if not raw.strip() or raw.lstrip().startswith("<!--"):
            continue
        item = re.match(r"^(\s*)[-*]\s+(.+)$", raw)
        if not item:
            continue
        indent = len(item.group(1))
        content = item.group(2).strip()
        while len(stack) > 1 and stack[-1][0] >= indent:
            stack.pop()
        parent, trail = stack[-1][1], stack[-1][2]
        group = re.fullmatch(r"\*\*(.+?)\*\*", content)
        link = SIDEBAR_LINK_RE.fullmatch(content)
        if group:
            title = strip_emoji(group.group(1).strip())
            base = slugify(title) or "group"
            nav_id = base
            n = 2
            while nav_id in used_ids:
                nav_id = f"{base}-{n}"
                n += 1
            used_ids.add(nav_id)
            node = {"type": "group", "title": title, "nav_id": nav_id, "children": []}
            parent.append(node)
            stack.append((indent, node["children"], trail + [title]))
            continue
        if not link:
            continue
        label, target = link.group(1).strip(), link.group(2).strip()
        if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            href, external = target, True
        else:
            path_part, _, anchor = target.partition("#")
            src = Path(path_part)
            out = out_path(src) if src.suffix.lower() == ".md" else src
            href = out.as_posix() + ("#" + anchor if anchor else "")
            external = False
            trails[href] = trail + [strip_emoji(label)]
        parent.append({"type": "link", "label": label, "href": href, "external": external})
    return prune_empty_groups(root), trails


def prune_empty_groups(nodes: list[dict]) -> list[dict]:
    result: list[dict] = []
    for node in nodes:
        if node["type"] == "group":
            node["children"] = prune_empty_groups(node["children"])
            if not node["children"]:
                continue
        result.append(node)
    return result


def iter_sidebar_links(nodes: list[dict]):
    for node in nodes:
        if node["type"] == "link":
            yield node
        else:
            yield from iter_sidebar_links(node["children"])


def render_nav_nodes(nodes: list[dict], page_out: Path, active_targets: set[str]) -> str:
    parts: list[str] = []
    for node in nodes:
        if node["type"] == "link":
            if node["external"]:
                href = node["href"]
                attrs = ' target="_blank" rel="noopener noreferrer"'
            else:
                href = rel_from(page_out, DIST / node["href"])
                attrs = ""
            is_active = not node["external"] and node["href"] in active_targets
            link_class = "nav-link active" if is_active else "nav-link"
            current = ' aria-current="page"' if is_active else ""
            parts.append(
                f'        <a class="{link_class}" href="{html.escape(href)}"{current}{attrs}>'
                f'{html.escape(node["label"])}</a>'
            )
        else:
            body = render_nav_nodes(node["children"], page_out, active_targets)
            parts.append(
                f'        <details class="nav-group" open data-nav-id="{html.escape(node["nav_id"], quote=True)}">\n'
                f'          <summary class="nav-group-title">{html.escape(node["title"])}</summary>\n'
                f'          <div class="nav-group-body">\n{body}\n          </div>\n'
                "        </details>"
            )
    return "\n".join(parts)


def render_sidebar(nodes: list[dict], page_out: Path, active: str) -> str:
    active_targets = {active}
    if active == "index.html":
        active_targets.add("README.html")
    p = lambda asset: rel_from(page_out, DIST / asset)
    return "\n".join(
        [
            '<aside class="sidebar" id="sidebar" aria-label="TechSkills navigation">',
            '  <div class="sidebar-head">',
            f'    <a class="sidebar-logo" href="{p("index.html")}" aria-label="TechSkills home">{brand_svg()}</a>',
            f'    <a class="sidebar-brand" href="{p("index.html")}">',
            "      <span>TechSkills</span>",
            "    </a>",
            '    <button type="button" class="search-trigger" id="search-trigger" aria-label="Search guides">',
            '      <span>Search guides...</span><kbd>Ctrl K</kbd>',
            "    </button>",
            "  </div>",
            '  <nav class="sidebar-nav" aria-label="Documentation">',
            render_nav_nodes(nodes, page_out, active_targets),
            "  </nav>",
            '  <div class="sidebar-foot">',
            '    <div class="sidebar-foot-links">',
            '      <a href="https://tech.kpihx-labs.com" target="_blank" rel="noopener noreferrer" aria-label="TechSkills" title="TechSkills">' + icon("globe") + '</a>',
            '      <a href="https://kpihx-labs.github.io/techskills/" target="_blank" rel="noopener noreferrer" aria-label="GitHub Pages" title="GitHub Pages">' + icon("arrow-up-right") + '</a>',
            '      <a href="https://kpihx-techskills.static.hf.space" target="_blank" rel="noopener noreferrer" aria-label="Hugging Face Space" title="Hugging Face Space">' + icon("layers") + '</a>',
            '      <a href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">' + icon("github") + '</a>',
            '      <a href="https://gitlab.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitLab" title="GitLab">' + icon("gitlab") + '</a>',
            "    </div>",
            "  </div>",
            "</aside>",
            '  <div class="sidebar-backdrop" id="sidebar-backdrop"></div>',
        ]
    )


def render_header(page_out: Path) -> str:
    p = lambda asset: rel_from(page_out, DIST / asset)
    header_mark = brand_svg()
    return "\n".join(
        [
            '<header class="k-header ts-header">',
            '  <div class="k-header-inner">',
            '    <button type="button" class="k-icon-btn menu-btn" id="menu-toggle" aria-label="Open navigation" aria-expanded="false">',
            f'      {icon("menu")}',
            "    </button>",
            f'    <a class="k-brand" href="{p("index.html")}" data-pi="auto">',
            f'      <span class="k-brand-icon">{header_mark}</span>',
            "      <span>TechSkills</span>",
            "    </a>",
            '    <div class="k-header-right">',
            '      <div class="topbar-actions">',
            '        <a class="k-icon-btn" href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">' + icon("github") + '</a>',
            '        <button type="button" class="k-icon-btn" id="theme-toggle" aria-label="Toggle theme" title="Toggle theme">',
            f'          <span class="k-icon-sun">{icon("sun", "k-icon-svg")}</span>',
            f'          <span class="k-icon-moon">{icon("moon", "k-icon-svg")}</span>',
            "        </button>",
            "      </div>",
            "    </div>",
            "  </div>",
            "</header>",
        ]
    )


def flatten_toc(tokens: list[dict], out: list[dict] | None = None) -> list[dict]:
    out = [] if out is None else out
    for token in tokens:
        level = int(token.get("level", 0))
        label = html.unescape(re.sub(r"<[^>]+>", "", token.get("name", ""))).strip()
        if 1 <= level <= 4 and token.get("id") and label:
            out.append({"level": level, "id": token["id"], "label": label})
        flatten_toc(token.get("children", []), out)
    return out


def render_toc(tokens: list[dict]) -> tuple[str, str]:
    entries = flatten_toc(tokens)
    if not entries:
        return "", ""
    items = "\n".join(
        f'          <li class="toc-depth-{e["level"]}">'
        f'<a href="#{html.escape(e["id"], quote=True)}">{html.escape(e["label"])}</a></li>'
        for e in entries
    )
    desktop = "\n".join(
        [
            '    <nav class="page-toc" aria-label="On this page">',
            '      <div class="toc-title">On this page</div>',
            '      <div class="toc-progress" aria-hidden="true"><div class="toc-progress-bar" id="toc-progress-bar"></div></div>',
            "      <ul>",
            items,
            "      </ul>",
            "    </nav>",
        ]
    )
    mobile = "\n".join(
        [
            '        <details class="toc-mobile">',
            '          <summary>On this page</summary>',
            "          <ul>",
            items,
            "          </ul>",
            "        </details>",
        ]
    )
    return desktop, mobile


def render_pager(active: str, flat: list[dict], page_out: Path) -> str:
    internal = [item for item in flat if not item["external"]]
    hrefs = [item["href"] for item in internal]
    try:
        idx = hrefs.index(active)
    except ValueError:
        return ""
    cards: list[str] = []
    if idx > 0:
        prev = internal[idx - 1]
        cards.append(
            f'  <a class="pager-card prev" href="{html.escape(rel_from(page_out, DIST / prev["href"]))}">'
            f'<span class="pager-label">{icon("arrow-left")} Previous</span>'
            f'<span class="pager-title">{html.escape(strip_emoji(prev["label"]))}</span></a>'
        )
    if idx + 1 < len(internal):
        nxt = internal[idx + 1]
        cards.append(
            f'  <a class="pager-card next" href="{html.escape(rel_from(page_out, DIST / nxt["href"]))}" data-pi="auto">'
            f'<span class="pager-label">Next {icon("arrow-right")}</span>'
            f'<span class="pager-title">{html.escape(strip_emoji(nxt["label"]))}</span></a>'
        )
    return '<nav class="pager" aria-label="Page navigation">\n' + "\n".join(cards) + "\n</nav>" if cards else ""


def render_search_modal() -> str:
    return "\n".join(
        [
            '<div class="search-modal" id="search-modal" hidden role="dialog" aria-modal="true" aria-label="Search guides">',
            '  <div class="search-dialog">',
            '    <div class="search-box">',
            '      <input id="search-input" type="search" placeholder="Search tutorials, commands, tools..." autocomplete="off" spellcheck="false" aria-label="Search guides">',
            '      <kbd>Esc</kbd>',
            '      <button type="button" class="k-icon-btn" id="search-close" aria-label="Close search">' + icon("close") + '</button>',
            "    </div>",
            '    <div class="search-results" id="search-results"></div>',
            "  </div>",
            "</div>",
        ]
    )


def render_footer(page_out: Path) -> str:
    p = lambda asset: rel_from(page_out, DIST / asset)
    return "\n".join(
        [
            '<footer class="k-footer">',
            '  <span>TechSkills</span>',
            '  <div class="k-footer-links">',
            f'    <a href="https://tech.kpihx-labs.com" target="_blank" rel="noopener noreferrer" aria-label="TechSkills" title="TechSkills">{icon("globe")}</a>',
            f'    <a href="https://kpihx-labs.github.io/techskills/" target="_blank" rel="noopener noreferrer" aria-label="GitHub Pages" title="GitHub Pages">{icon("arrow-up-right")}</a>',
            f'    <a href="https://kpihx-techskills.static.hf.space" target="_blank" rel="noopener noreferrer" aria-label="Hugging Face Space" title="Hugging Face Space">{icon("layers")}</a>',
            f'    <a href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitHub" title="GitHub">{icon("github")}</a>',
            f'    <a href="https://gitlab.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer" aria-label="GitLab" title="GitLab">{icon("gitlab")}</a>',
            "  </div>",
            "</footer>",
        ]
    )


def render_page(
    *,
    title: str,
    description: str,
    body: str,
    toc_desktop: str,
    toc_mobile: str,
    pager: str,
    sidebar: str,
    header: str,
    page_out: Path,
    is_stub: bool = False,
) -> str:
    depth = len(page_out.parent.parts)
    prefix = "../" * depth if depth else ""
    banner = prefix + "assets/banner-techskills.png"
    full_title = title if title == "TechSkills" else f"{title} - TechSkills"
    pi_canvas = (
        '<canvas id="pi-canvas" class="k-pi-canvas" aria-hidden="true" '
        'data-pi-shapes="' + html.escape(prefix + "k-ui/shapes", quote=True) + '" '
        'data-pi-logos="' + html.escape(prefix + "assets", quote=True) + '" '
        'data-pi-default="logo:techskills" '
        'data-pi-cycle="logo:techskills,shape:bulb,shape:pi"></canvas>'
    )
    article = (
        f'<article class="content prose">\n{body}\n        </article>'
        if not is_stub
        else f'<article class="content prose">\n  <h1>{html.escape(title)}</h1>\n'
        "  <blockquote><strong>Planned tutorial.</strong> This page is linked from the navigation "
        "and will be written from real field notes.</blockquote>\n        </article>"
    )
    return f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(full_title)}</title>
  <meta name="description" content="{html.escape(description)}">
  <meta property="og:title" content="{html.escape(full_title)}">
  <meta property="og:image" content="{html.escape(banner)}">
  <link rel="icon" type="image/svg+xml" href="{prefix}assets/techskills.svg">
  <link rel="stylesheet" href="{prefix}k-ui/tokens.css">
  <link rel="stylesheet" href="{prefix}k-ui/primitives.css">
  <link rel="stylesheet" href="{prefix}assets/style.css">
  <link rel="stylesheet" href="{prefix}assets/pygments.css">
  <script>(function(){{var r=document.documentElement,k='pi-ui-theme',m=window.matchMedia?window.matchMedia('(prefers-color-scheme: dark)'):null;function saved(){{try{{var s=localStorage.getItem(k);return s==='dark'||s==='light'?s:null;}}catch(e){{return null;}}}}function os(){{return m&&!m.matches?'light':'dark';}}r.setAttribute('data-theme',saved()||os());if(m){{var on=function(){{if(!saved())r.setAttribute('data-theme',os());}};if(m.addEventListener)m.addEventListener('change',on);else if(m.addListener)m.addListener(on);}}}})();</script>
</head>
<body>
  {pi_canvas}
  <a class="skip-link" href="#content">Skip to content</a>
  <div class="scroll-progress" id="scroll-progress"></div>
{header}
  <div class="layout">
{sidebar}
    <div class="page-shell">
      <div class="content-grid">
        <main class="main" id="content">
{toc_mobile}
{article}
{pager}
        </main>
{toc_desktop}
      </div>
{render_footer(page_out)}
    </div>
  </div>
{render_search_modal()}
  <script type="module">
    import {{ initPiField }} from "./{prefix}k-ui/pi-field.js";
    const piCanvas = document.getElementById("pi-canvas");
    if (piCanvas) initPiField({{
      canvas: piCanvas,
      shapesBaseUrl: piCanvas.dataset.piShapes,
      logosBaseUrl: piCanvas.dataset.piLogos,
    }});
  </script>
  <script src="{prefix}assets/app.js" defer></script>
</body>
</html>
"""


def write_pygments_css() -> None:
    dark = HtmlFormatter(style=KuiDarkStyle).get_style_defs('[data-theme="dark"] .code-body')
    light = HtmlFormatter(style=KuiLightStyle).get_style_defs('[data-theme="light"] .code-body')
    (DIST / "assets" / "pygments.css").write_text(
        "/* k-ui aligned syntax highlighting tokens */\n" + dark + "\n\n" + light + "\n",
        encoding="utf-8",
    )


def copy_assets() -> list[Path]:
    copied: list[Path] = []
    for rel in ASSET_DIRS:
        src = ROOT / rel
        if not src.is_dir():
            continue
        dst = DIST / rel
        if dst.exists():
            shutil.rmtree(dst)
        shutil.copytree(src, dst)
        copied.extend(p.relative_to(DIST) for p in dst.rglob("*") if p.is_file())
    nojekyll = ROOT / ".nojekyll"
    if nojekyll.is_file():
        shutil.copy2(nojekyll, DIST / ".nojekyll")
    return copied


def write_space_readme() -> None:
    frontmatter = (
        "---\n"
        "title: TechSkills\n"
        "emoji: \U0001f6e0\ufe0f\n"
        "colorFrom: gray\n"
        "colorTo: gray\n"
        "sdk: static\n"
        "pinned: false\n"
        "license: mit\n"
        "---\n\n"
    )
    source = (ROOT / "README.md").read_text(encoding="utf-8")
    source = MULTILINE_TOML_RE.sub("", source, count=1)
    (DIST / "README.md").write_text(frontmatter + source, encoding="utf-8")


def main() -> int:
    if DIST.exists():
        shutil.rmtree(DIST)
    DIST.mkdir(parents=True)
    (DIST / "assets").mkdir(exist_ok=True)
    for directory in ASSET_DIRS:
        (DIST / directory).mkdir(parents=True, exist_ok=True)

    assets = copy_assets()
    write_pygments_css()
    write_space_readme()
    shutil.copy2(ROOT / "scripts" / "style.css", DIST / "assets" / "style.css")
    shutil.copy2(ROOT / "scripts" / "app.js", DIST / "assets" / "app.js")

    known = discover_pages()
    groups, trails = parse_sidebar()
    flat_links = list(iter_sidebar_links(groups))
    md = markdown.Markdown(
        extensions=["extra", "toc", "sane_lists"],
        extension_configs={"toc": {"permalink": False, "slugify": slugify}},
    )

    search_index: list[dict] = []
    code_count = 0
    widget_count = 0
    broken_assets: list[str] = []

    for src in known:
        page_out = out_path(src)
        target = DIST / page_out
        target.parent.mkdir(parents=True, exist_ok=True)
        text = (ROOT / src).read_text(encoding="utf-8")
        prepared, blocks = preprocess_fences(text)
        code_count += len(blocks)
        widget_count += sum('class="widget"' in b for b in blocks)
        md.reset()
        body = md.convert(prepared)
        body = re.sub(r"<p>\s*@@TS_BLOCK_(\d+)@@\s*</p>", lambda m: blocks[int(m.group(1))], body)
        body = PLACEHOLDER_RE.sub(lambda m: blocks[int(m.group(1))], body)
        body = rewrite_links(body, src, page_out, known)

        for attr in SRC_RE.finditer(body):
            ref = attr.group(2)
            if not ref or re.match(r"^[a-z][a-z0-9+.-]*:", ref, re.I) or ref.startswith(("#", "//")):
                continue
            resolved = (target.parent / html.unescape(ref)).resolve()
            if not resolved.exists():
                broken_assets.append(f"{src}: {ref}")

        title = page_title(body, src.stem.replace("_", " ").title())
        trail = [] if page_out.as_posix() in ("README.html", "index.html") else trails.get(page_out.as_posix(), [])
        toc_desktop, toc_mobile = render_toc(getattr(md, "toc_tokens", []))
        doc = render_page(
            title=title,
            description="TechSkills - Ubuntu field notes and tutorials.",
            body=body,
            toc_desktop=toc_desktop,
            toc_mobile=toc_mobile,
            pager=render_pager(page_out.as_posix(), flat_links, page_out),
            sidebar=render_sidebar(groups, page_out, page_out.as_posix()),
            header=render_header(page_out),
            page_out=page_out,
        )
        target.write_text(doc, encoding="utf-8")
        search_index.append(
            {"title": title, "url": page_out.as_posix(), "text": extract_text(body)[:1200]}
        )

    # Stub pages for planned tutorials referenced from the sidebar or README.
    label_by_href: dict[str, str] = {}
    for item in flat_links:
        label_by_href[item["href"].split("#", 1)[0]] = item["label"]
    referenced: set[str] = set()
    for page in DIST.rglob("*.html"):
        for match in re.finditer(r'href="([^"]+\.html)(?:#[^"]*)?"', page.read_text(encoding="utf-8")):
            href = match.group(1)
            if "://" not in href and not href.startswith("/"):
                referenced.add(os.path.normpath((page.parent / href).relative_to(DIST)).replace(os.sep, "/"))
    for href in sorted(referenced):
        if href == "index.html" or (DIST / href).exists():
            continue
        stub = DIST / href
        stub.parent.mkdir(parents=True, exist_ok=True)
        title = html.escape(strip_emoji(label_by_href.get(href, Path(href).stem.replace("_", " ").title())))
        trail = trails.get(href, [title])
        stub.write_text(
            render_page(
                title=html.unescape(title),
                description="TechSkills - Ubuntu field notes and tutorials.",
                body="",
                toc_desktop="",
                toc_mobile="",
                pager=render_pager(href, flat_links, stub.relative_to(DIST)),
                sidebar=render_sidebar(groups, stub.relative_to(DIST), href),
                header=render_header(stub.relative_to(DIST)),
                page_out=stub.relative_to(DIST),
                is_stub=True,
            ),
            encoding="utf-8",
        )
        search_index.append({"title": html.unescape(title), "url": href, "text": "Planned tutorial"})

    readme_html = DIST / "README.html"
    if readme_html.is_file():
        shutil.copy2(readme_html, DIST / "index.html")
        for entry in search_index:
            if entry["url"] == "README.html":
                entry["url"] = "index.html"

    (DIST / "assets" / "search-index.json").write_text(
        json.dumps(search_index, ensure_ascii=False, indent=None), encoding="utf-8"
    )

    print(
        f"Built {len(search_index)} HTML pages, {code_count} code blocks, "
        f"{widget_count} fenced widgets, {len(assets) + 5} generated/asset files -> {DIST}"
    )
    if broken_assets:
        print("WARNING: missing asset references:", file=sys.stderr)
        for item in broken_assets:
            print("  - " + item, file=sys.stderr)
        return 1
    return 0


def page_title(body_html: str, fallback: str) -> str:
    m = re.search(r"<h1[^>]*>(.*?)</h1>", body_html, re.S | re.I)
    if m:
        return html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
    return fallback


def extract_text(html_text: str) -> str:
    plain = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html_text, flags=re.S | re.I)
    plain = re.sub(r"<[^>]+>", " ", plain)
    return re.sub(r"\s+", " ", html.unescape(plain)).strip()


if __name__ == "__main__":
    raise SystemExit(main())
