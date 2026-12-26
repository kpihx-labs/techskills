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
    """Turn _sidebar.md into a nested tree of collapsible groups and links."""
    sidebar_path = ROOT / "_sidebar.md"
    if not sidebar_path.is_file():
        return []
    root: list[dict] = []
    stack: list[tuple[int, list[dict]]] = [(-1, root)]
    used_ids: set[str] = set()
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
        parent = stack[-1][1]
        group = re.fullmatch(r"\*\*(.+?)\*\*", content)
        link = SIDEBAR_LINK_RE.fullmatch(content)
        if group:
            title = group.group(1).strip()
            base = slugify(title) or "group"
            nav_id = base
            n = 2
            while nav_id in used_ids:
                nav_id = f"{base}-{n}"
                n += 1
            used_ids.add(nav_id)
            node = {"type": "group", "title": title, "nav_id": nav_id, "children": []}
            parent.append(node)
            stack.append((indent, node["children"]))
            continue
        if not link:
            continue
        label, target = link.group(1).strip(), link.group(2).strip()
        if re.match(r"^[a-z][a-z0-9+.-]*:", target, re.I):
            href = target
            external = True
        else:
            path_part, _, anchor = target.partition("#")
            src = Path(path_part)
            out = out_path(src) if src.suffix.lower() == ".md" else src
            href = out.as_posix() + ("#" + anchor if anchor else "")
            external = False
        parent.append({"type": "link", "label": label, "href": href, "external": external})
    return prune_empty_groups(root)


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


def render_sidebar(nodes: list[dict], page_out: Path, active: str, logo: str) -> str:
    active_targets = {active}
    if active == "index.html":
        active_targets.add("README.html")
    return "\n".join(
        [
            '<aside class="sidebar" id="sidebar" aria-label="Documentation">',
            '  <div class="sidebar-brand">',
            f'    <a class="app-name-link" href="{rel_from(page_out, Path("index.html"))}">',
            f'      <img src="{rel_from(page_out, DIST / "assets/techskills-logo.png")}" alt="TechSkills">',
            "    </a>",
            "  </div>",
            '  <nav class="sidebar-nav" aria-label="Documentation">',
            render_nav_nodes(nodes, page_out, active_targets),
            "  </nav>",
            "</aside>",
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


def render_toc(tokens: list[dict]) -> str:
    entries = flatten_toc(tokens)
    if not entries:
        return ""
    items = "\n".join(
        f'          <li class="toc-depth-{e["level"]}">'
        f'<a href="#{html.escape(e["id"], quote=True)}">{html.escape(e["label"])}</a></li>'
        for e in entries
    )
    return "\n".join(
        [
            '        <nav class="page-toc" aria-label="On this page">',
            '          <div class="toc-title">On this page</div>',
            '          <div class="toc-progress" aria-hidden="true"><div class="toc-progress-bar" id="toc-progress-bar"></div></div>',
            "          <ul>",
            items,
            "          </ul>",
            "        </nav>",
        ]
    )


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
        toc = render_toc(getattr(md, "toc_tokens", []))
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
  <script>try{{var t=localStorage.getItem('techskills-theme');if(t)document.documentElement.dataset.theme=t;}}catch(e){{}}</script>
</head>
<body>
  <a class="skip-link" href="#content">Skip to content</a>
  <div class="scroll-progress" id="scroll-progress"></div>
  <button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-label="Toggle navigation">☰</button>
  <div class="layout">
{sidebar}
    <div class="page-shell">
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
      <div class="content-grid">
        <main class="main" id="content">
          <article class="content">
{body}
          </article>
          <footer class="footer">
            <span>🛠️ TechSkills — built from Markdown</span>
            <a href="{html.escape(source_url)}" target="_blank" rel="noopener noreferrer">Edit this page on GitHub</a>
          </footer>
        </main>
{toc}
      </div>
    </div>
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
    for item in iter_sidebar_links(groups):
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
  <script>try{{var t=localStorage.getItem('techskills-theme');if(t)document.documentElement.dataset.theme=t;}}catch(e){{}}</script>
</head>
<body>
  <div class="scroll-progress" id="scroll-progress"></div>
  <button type="button" class="sidebar-toggle" id="sidebar-toggle" aria-label="Toggle navigation">☰</button>
  <div class="layout">
{sidebar}
    <div class="page-shell">
      <header class="topbar">
        <div class="search-wrap"><input type="search" id="site-search" placeholder="🔍 Search guides..." autocomplete="off" aria-label="Search guides"><div class="search-results" id="search-results" hidden></div></div>
        <div class="topbar-actions"><button type="button" class="theme-toggle" id="theme-toggle" aria-label="Toggle dark/light theme">☀️</button></div>
      </header>
      <div class="content-grid">
        <main class="main" id="content"><article class="content"><h1>{title}</h1><blockquote><strong>Planned tutorial.</strong> This page is linked from the navigation and will be written from real field notes.</blockquote></article></main>
      </div>
    </div>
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
