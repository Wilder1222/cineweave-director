"""Render repository vector design boards offline. Requires Python Playwright and Chrome."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]
SAMPLE = ROOT / "tests/evaluations/2026-10-16/artifacts"


def measure(page, font):
    if font:
        page.locator("text").evaluate_all(
            "(nodes,font)=>nodes.forEach(n=>n.style.setProperty('font-family',font,'important'))",font)
    return page.evaluate("""async () => {
      await document.fonts.ready;
      const root = document.querySelector('svg');
      if (!root || document.querySelector('parsererror')) throw Error('Invalid SVG');
      const bounds = root.getBoundingClientRect();
      const items = Array.from(root.querySelectorAll('text'));
      const overflow = [];
      for (const el of items) {
        const r=el.getBoundingClientRect();
        const amount=Math.max(bounds.left-r.left, r.right-bounds.right,
                              bounds.top-r.top, r.bottom-bounds.bottom);
        if(amount>1) overflow.push({text:el.textContent.slice(0,48),pixels:Math.ceil(amount)});
      }
      return {labels:items.length,overflow};
    }""")


def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("directory", nargs="?", type=Path, default=SAMPLE)
    parser.add_argument("--channel", default="chrome")
    args=parser.parse_args()
    paths=sorted(args.directory.rglob("*.svg"))
    if not paths:
        parser.error("No SVGs")
    rows=[]
    with sync_playwright() as p:
        browser=p.chromium.launch(channel=args.channel,headless=True)
        page=browser.new_page(offline=True,viewport={"width":1440,"height":1100})
        page.set_content('<svg width="120" height="60"><text x="8" y="30" font-size="16">超长时间码 12:34:56:22 声音桥超长文本测试</text></svg>')
        if not measure(page,None)["overflow"]:
            raise RuntimeError("Overflow control missed")
        for path in paths:
            page.goto(path.resolve().as_uri())
            for font in [None, "sans-serif"]:
                rows.append({"file":path.relative_to(args.directory).as_posix(),
                             "font":font or "authored", **measure(page,font)})
        browser.close()
    failures=[row for row in rows if row["overflow"] or not row["labels"]]
    print(json.dumps({"files":len(paths),"layouts":len(rows),"labels":sum(r["labels"] for r in rows),
                      "failures":failures,"mediaVerified":False},ensure_ascii=False,indent=2))
    return int(bool(failures))


if __name__ == "__main__":
    raise SystemExit(main())
