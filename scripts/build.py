#!/usr/bin/env python3
"""Compile the TechSkills Markdown knowledge base into a self-contained static site.

Usage:
    uv run --no-project --with markdown --with pygments python scripts/build.py

Inputs (repository root):
    _sidebar.md, README.md, tools.md, ai/, apps/, dev/, mcps/, net/,
    proxies/, sh/, system/, assets/, apps/assets/

Output:
    dist/  -- ready to serve from any static host (including a HF Static Space)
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
from pygments.util import ClassNotFound

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "dist"
TUTORIAL_DIRS = ("ai", "apps", "dev", "mcps", "net", "proxies", "sh", "system")
ROOT_PAGES = ("README.md", "tools.md", "TODO.md", "CHANGELOG.md")
ASSET_DIRS = ("assets", "apps/assets")
EXTRA_PAGES = ("apps/assets/templates/AGENTS.md",)
EXCLUDED = {"AGENTS.md", "CHANGELOG.md", "TODO.md", "_sidebar.md", "README.md"}

FENCE_RE = re.compile(r"^(`{3,}|~{3,})\s*([^\n]*)$")
HREF_RE = re.compile(r'(<a\b[^>]*\bhref=")([^"]*)(")', re.I)
SRC_RE = re.compile(r'(<(?:img|script|source|link)\b[^>]*\b(?:src|href)=")([^"]*)(")', re.I)
SIDEBAR_LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")

PLACEHOLDER_RE = re.compile(r"@@TS_BLOCK_(\d+)@@")
MULTILINE_TOML_RE = re.compile(r"\A---\s*\n(.*?)\n---\s*\n", re.S)


def slugify(text: str, separator: str = "-") -> str:
    text = re.sub(r"<[^>]+>", "", text).strip().lower()
    text = re.sub(r"[^\w\s-]", "", text, flags=re.UNICODE)
    return re.sub(r"[-\s]+", separator, text).strip(separator) or "section"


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
                    # Only AGENTS.md files inside tutorial folders are template indexes.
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
        'aria-label="Copy code">Copy</button></div>\n'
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
    """Extract fenced code/widget blocks and replace them with unique placeholders."""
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
    """Rewrite Markdown-relative links and asset URLs to HTML-relative URLs."""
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
            # Technical docs use repository-root-relative paths (Docsify convention).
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

    def sub_href(m: re.Match[str]) -> str:
        return m.group(1) + resolve_ref(m.group(2), False) + m.group(3)

    def sub_src(m: re.Match[str]) -> str:
        return m.group(1) + resolve_ref(m.group(2), True) + m.group(3)

    html_text = HREF_RE.sub(sub_href, html_text)
    return SRC_RE.sub(sub_src, html_text)


def parse_sidebar(known: set[Path]) -> list[dict]:
    """Turn _sidebar.md into ordered groups of sidebar entries."""
    sidebar_path = ROOT / "_sidebar.md"
    if not sidebar_path.is_file():
        return []
    groups: list[dict] = []
    current: dict | None = None
    for raw in sidebar_path.read_text(encoding="utf-8").splitlines():
        line = raw.strip()
        if not line or line.startswith("<!--"):
            continue
        heading = re.match(r"^[-*]\s+\*\*(.+?)\*\*\s*$", line)
        if heading:
            current = {"title": heading.group(1).strip(), "items": []}
            groups.append(current)
            continue
        item = re.match(r"^(\s*)[-*]\s+(.*)$", raw)
        if not item:
            continue
        indent = len(item.group(1))
        content = item.group(2).strip()
        link = SIDEBAR_LINK_RE.search(content)
        if not link:
            continue
        label, target = link.group(1).strip(), link.group(2).strip()
        if current is None:
            current = {"title": "", "items": []}
            groups.append(current)
        if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            href = target
            external = True
        else:
            path_part, _, anchor = target.partition("#")
            src = Path(path_part)
            out = out_path(src) if src.suffix.lower() == ".md" else src
            href = out.as_posix() + ("#" + anchor if anchor else "")
            external = False
        current["items"].append(
            {"label": label, "href": href, "external": external, "indent": indent}
        )
    return groups


def render_sidebar(groups: list[dict], page_out: Path, active: str, logo: str) -> str:
    parts = [
        '<aside class="sidebar" id="sidebar">',
        '  <div class="sidebar-brand">',
        f'    <a class="app-name-link" href="{rel_from(page_out, Path("index.html"))}">',
        f'      <img src="{rel_from(page_out, DIST / "assets/techskills-logo.png")}" alt="TechSkills">',
        "    </a>",
        "  </div>",
        '  <nav class="sidebar-nav" aria-label="Documentation">',
    ]
    for group in groups:
        if group["title"]:
            title = re.sub(r"\*\*", "", group["title"])
            parts.append(f'    <div class="nav-group">{html.escape(title)}</div>')
        parts.append('    <ul class="nav-list">')
        for item in group["items"]:
            if item["external"]:
                href = item["href"]
                attrs = ' target="_blank" rel="noopener noreferrer"'
            else:
                href = rel_from(page_out, DIST / item["href"])
                attrs = ' class="active"' if item["href"] == active else ""
            parts.append(
                f'      <li><a href="{html.escape(href)}"{attrs}>{html.escape(item["label"])}</a></li>'
            )
        parts.append("    </ul>")
    parts.extend(
        [
            "  </nav>",
            "</aside>",
        ]
    )
    return "\n".join(parts)


def extract_text(html_text: str) -> str:
    plain = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", html_text, flags=re.S | re.I)
    plain = re.sub(r"<[^>]+>", " ", plain)
    return re.sub(r"\s+", " ", html.unescape(plain)).strip()


def page_title(body_html: str, fallback: str) -> str:
    m = re.search(r"<h1[^>]*>(.*?)</h1>", body_html, re.S | re.I)
    if m:
        return html.unescape(re.sub(r"<[^>]+>", "", m.group(1))).strip()
    return fallback


def write_pygments_css() -> None:
    dark = HtmlFormatter(style="monokai").get_style_defs('[data-theme="dark"] .code-body')
    light = HtmlFormatter(style="default").get_style_defs('[data-theme="light"] .code-body')
    (DIST / "assets" / "pygments.css").write_text(
        "/* Syntax highlighting token colours for dark and light themes */\n"
        + dark
        + "\n\n"
        + light
        + "\n",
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
        "colorFrom: blue\n"
        "colorTo: indigo\n"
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
    groups = parse_sidebar(known)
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
        body = re.sub(
            r"<p>\s*@@TS_BLOCK_(\d+)@@\s*</p>",
            lambda m: blocks[int(m.group(1))],
            body,
        )
        body = PLACEHOLDER_RE.sub(lambda m: blocks[int(m.group(1))], body)
        body = rewrite_links(body, src, page_out, known)

        # Verify local asset references survive the copy step.
        for attr in SRC_RE.finditer(body):
            ref = attr.group(2)
            if not ref or re.match(r"^[a-z][a-z0-9+.-]*:", ref, re.I) or ref.startswith(("#", "//")):
                continue
            resolved = (target.parent / html.unescape(ref)).resolve()
            if not resolved.exists():
                broken_assets.append(f"{src}: {ref}")

        title = page_title(body, src.stem.replace("_", " ").title())
        depth = len(page_out.parent.parts)
        prefix = "../" * depth if depth else ""
        sidebar = render_sidebar(groups, page_out, page_out.as_posix(), "")
        source_url = "https://github.com/kpihx-labs/techskills/blob/main/" + src.as_posix()
        doc = f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{html.escape(title)} — TechSkills</title>
  <meta name="description" content="TechSkills — Ubuntu field notes and tutorials.">
  <link rel="icon" href="{prefix}assets/techskills-logo.png" type="image/png">
  <link rel="stylesheet" href="{prefix}assets/style.css">
  <link rel="stylesheet" href="{prefix}assets/pygments.css">
</head>
<body>
  <button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-label="Toggle navigation">☰</button>
  <div class="layout">
{sidebar}
    <main class="main">
      <header class="topbar">
        <div class="search-wrap">
          <input type="search" id="site-search" placeholder="🔍 Search guides..." autocomplete="off" aria-label="Search guides">
          <div class="search-results" id="search-results" hidden></div>
        </div>
        <div class="topbar-actions">
          <a class="topbar-link" href="https://github.com/kpihx-labs/techskills" target="_blank" rel="noopener noreferrer">GitHub</a>
          <button type="button" class="theme-toggle" id="theme-toggle" title="Toggle dark/light theme" aria-label="Toggle dark/light theme">☀️</button>
        </div>
      </header>
      <article class="content">
{body}
      </article>
      <footer class="footer">
        <span>🛠️ TechSkills — built from Markdown</span>
        <a href="{html.escape(source_url)}" target="_blank" rel="noopener noreferrer">Edit this page on GitHub</a>
      </footer>
    </main>
  </div>
  <script src="{prefix}assets/app.js" defer></script>
</body>
</html>
"""
        target.write_text(doc, encoding="utf-8")
        search_index.append(
            {
                "title": title,
                "url": page_out.as_posix(),
                "text": extract_text(body)[:1200],
            }
        )

    # Stub pages for planned tutorials referenced from the sidebar or README,
    # so no internal link on the static site ever 404s.
    label_by_href: dict[str, str] = {}
    for group in groups:
        for item in group["items"]:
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
        title = html.escape(label_by_href.get(href, Path(href).stem.replace("_", " ").title()))
        sidebar = render_sidebar(groups, stub, href, "")
        depth = len(stub.relative_to(DIST).parent.parts)
        prefix = "../" * depth if depth else ""
        stub.write_text(
            f"""<!DOCTYPE html>
<html lang="en" data-theme="dark">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>{title} — TechSkills</title>
  <link rel="icon" href="{prefix}assets/techskills-logo.png" type="image/png">
  <link rel="stylesheet" href="{prefix}assets/style.css">
  <link rel="stylesheet" href="{prefix}assets/pygments.css">
</head>
<body>
  <button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-label="Toggle navigation">☰</button>
  <div class="layout">
{sidebar}
    <main class="main">
      <header class="topbar">
        <div class="search-wrap"><input type="search" id="site-search" placeholder="🔍 Search guides..." autocomplete="off" aria-label="Search guides"><div class="search-results" id="search-results" hidden></div></div>
        <div class="topbar-actions"><button type="button" class="theme-toggle" id="theme-toggle" aria-label="Toggle dark/light theme">☀️</button></div>
      </header>
      <article class="content"><h1>{title}</h1><blockquote><strong>Planned tutorial.</strong> This page is linked from the navigation and will be written from real field notes.</blockquote></article>
    </main>
  </div>
  <script src="{prefix}assets/app.js" defer></script>
</body>
</html>
""",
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


if __name__ == "__main__":
    raise SystemExit(main())
