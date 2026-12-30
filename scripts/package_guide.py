"""Build the Korean offline guide and include the tested XPI in the release ZIP."""

import json
import re
from pathlib import Path
from urllib.parse import unquote
from zipfile import ZIP_DEFLATED, ZipFile

from markdown_it import MarkdownIt

ROOT = Path(__file__).resolve().parents[1]
DOCS = ROOT / "docs"
DIST = ROOT / "dist"


def render_guide(source):
    md = MarkdownIt("commonmark", {"html": False}).enable("table")
    tokens = md.parse(source)
    anchors, links, images = set(), set(), set()
    for i, token in enumerate(tokens):
        if token.type == "heading_open":
            # Keep the Korean table of contents usable in an offline browser.
            slug = re.sub(r"[^\w -]", "", tokens[i + 1].content.lower()).replace(" ", "-")
            token.attrSet("id", slug)
            anchors.add(slug)
        for child in token.children or []:
            if child.type not in {"image", "link_open"}:
                continue
            path = unquote(child.attrGet("src") or child.attrGet("href"))
            if path.startswith("#"):
                links.add(path[1:])
            elif re.fullmatch(r"(?:guide/)?[\w-]+\.png", path):
                images.add(path)
            elif not path.startswith("https://"):
                raise ValueError(f"Unsupported guide link: {path}")
    if links - anchors:
        raise ValueError(f"Missing guide headings: {links - anchors}")
    body = md.renderer.render(tokens, md.options, {})
    css = Path(__file__).with_name("guide.css").read_text(encoding="utf-8")
    html = f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Weekly Papers 사용 설명서</title>
<style>{css}</style></head><body><main>{body}</main></body></html>
"""
    return html, images


def main():
    version = json.loads((ROOT / "plugin/manifest.json").read_text(encoding="utf-8"))["version"]
    xpi = DIST / f"weekly-papers-{version}.xpi"
    target = DIST / f"weekly-papers-{version}-ko.zip"
    prefix = f"Weekly-Papers-{version}/"
    source = (DOCS / "USER_GUIDE.md").read_text(encoding="utf-8")
    # Only check the installation instructions. The appendix can mention a future build.
    intro = source.partition("## 2단계")[0]
    if xpi.name not in intro or target.name not in intro:
        raise ValueError(f"Update the installation instructions in docs/USER_GUIDE.md for {xpi.name}")
    html, images = render_guide(source)
    temp = target.with_suffix(".zip.tmp")
    with ZipFile(temp, "w", compression=ZIP_DEFLATED) as bundle:
        bundle.write(xpi, prefix + xpi.name)
        bundle.writestr(prefix + "사용설명서.md", source)
        bundle.writestr(prefix + "사용설명서.html", html)
        for image in sorted(images):
            bundle.write(DOCS / image, prefix + image)
    with ZipFile(temp) as bundle:
        if bundle.testzip() is not None:
            raise ValueError("Invalid release ZIP")
    temp.replace(target)
    print(target.relative_to(ROOT))


if __name__ == "__main__":
    main()
