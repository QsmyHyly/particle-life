#!/usr/bin/env python3
"""把 web/index.html 连同本地 CSS/JS（含 base64 wasm）内联成一个单文件 HTML。"""
import re, sys, pathlib

src = pathlib.Path(sys.argv[1]).resolve()
out = pathlib.Path(sys.argv[2]).resolve()
html = src.read_text(encoding='utf-8')

def inline_css(m):
    p = (src.parent / m.group(1)).resolve()
    return '<style>\n' + p.read_text(encoding='utf-8') + '\n</style>'

html = re.sub(
    r'<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>',
    inline_css, html)

def inline_js(m):
    p = (src.parent / m.group(1)).resolve()
    return '<script>\n' + p.read_text(encoding='utf-8') + '\n</script>'

html = re.sub(r'<script[^>]*\bsrc="([^"]+)"[^>]*></script>', inline_js, html)

assert '<link' not in html, '还有外部 link 未内联'
assert not re.search(r'<script[^>]*\bsrc=', html), '还有外部 script 未内联'
assert 'WASM_B64' in html, 'wasm.js 没有内联进来'

out.parent.mkdir(parents=True, exist_ok=True)
out.write_text(html, encoding='utf-8')
print(f'singlefile: {out} ({len(html.encode("utf-8"))} bytes)')
