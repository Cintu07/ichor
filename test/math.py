# math in web pages, notes and titles, in a real browser. start server.mjs first.
import os, sys
from playwright.sync_api import sync_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4100/'; SHOTS = os.environ.get('SHOTS'); bad = []
def yes(x, w): print(('  ok   ' if x else '  FAIL ') + w); x or bad.append(w)
T = r'The order of the top Hodge class on $\mathscr A_g$ and $\mathscr M_g$'
arxiv = f'<html><head><meta name="citation_title" content="{T}"><title>[2412.1] {T}</title></head><body><main><h1 class="title">{T}</h1><blockquote>We show that $\\lambda_g$ is torsion of order $\\frac{{(2g)!}}{{2^g}}$ in $\\mathrm{{CH}}^*(\\mathscr A_g)$. It costs $5 and $10 to print.</blockquote><p>\\[ \\sum_{{i=1}}^{{n}} x_i^2 = \\int_0^\\infty e^{{-t}}\\,dt \\]</p><pre>echo $HOME $x_1$</pre></main></body></html>'
katex = '<article><h1>Katex</h1><p>so <span class="katex"><span class="katex-mathml"><math><semantics><mrow><mi>E</mi></mrow><annotation encoding="application/x-tex">E = mc^2</annotation></semantics></math></span><span class="katex-html" aria-hidden="true">E=mc2</span></span> holds.</p><p>old <span class="MathJax_Preview">junk</span><span class="MathJax">junk</span><script type="math/tex">a^2+b^2</script> way.</p></article>'
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox']); g = b.new_page(viewport={'width': 390, 'height': 844}, device_scale_factor=2); errs = []; g.on('pageerror', lambda e: errs.append(str(e))); g.goto(URL); g.wait_for_selector('.row'); g.wait_for_timeout(400)
    asked = []; g.on('request', lambda r: 'math' in r.url and asked.append(r.url))
    def put(n, t, m='text/html'): g.set_input_files('#file', {'name': n, 'mimeType': m, 'buffer': t.encode()}); g.wait_for_selector('#read:not([hidden])'); g.wait_for_timeout(700)
    def home(): g.evaluate("location.hash=''"); g.wait_for_selector('#home:not([hidden])'); g.wait_for_timeout(200)
    put('money.md', 'it costs $5 and $10, or $HOME.', 'text/plain'); yes(not asked, 'no math, no math library'); home()
    put('arxiv.html', arxiv); t = g.inner_text('#art'); yes(g.locator('#art math').count() == 6 and '$\\' not in t and '\\frac' not in t, f"formulas are drawn, {g.locator('#art math').count()} of 6"); yes('$5 and $10' in t and '$x_1$' in t, 'prices and code are left alone'); yes(g.locator('.card h1 sub').count() == 2 and '$' not in g.inner_text('.card h1') and '$' not in g.title(), 'the title reads right'); SHOTS and g.screenshot(path=SHOTS + '/math1.png')
    h = g.evaluate("[...document.querySelectorAll('#art math')].map(m => Math.round(m.getBoundingClientRect().height))"); yes(all(x > 8 for x in h), f'they have a real size {h}')
    home(); yes('$' not in g.inner_text('#hero') + g.inner_text('#shelf').replace('money', ''), 'so does the shelf'); SHOTS and g.screenshot(path=SHOTS + '/math2.png')
    put('k.html', katex); t = g.inner_text('#art'); yes(g.locator('#art math').count() == 2 and 'junk' not in t and 'E=mc2' not in t.replace('\n', ''), 'katex and mathjax pages give each formula once'); home()
    put('notes.md', '# Notes\n\ninline $x_i * y_i$ and $\\alpha$.\n\n$$\n\\begin{aligned} a &= b \\\\ c &= \\sqrt{d} \\end{aligned}\n$$\n\nbroken $\\frac{a$ and $\\notreal{x}$ stay as text.\n\n' + 'more text here. ' * 200, 'text/plain'); t = g.inner_text('#art'); yes(g.locator('#art math').count() == 3 and '\\notreal' in t, 'notes work, and a bad formula stays readable'); SHOTS and g.screenshot(path=SHOTS + '/math3.png'); home()
    g.click('#h-safe'); g.wait_for_timeout(200)
    with g.expect_download() as d: g.click('#safe .big >> nth=0')
    import zipfile; z = zipfile.ZipFile(d.value.path()); n = [x for x in z.namelist() if 'Hodge' in x]; yes(n and '<math' in z.read(n[0]).decode() and '\\' not in n[0], 'the backup has the drawn math too'); print('      ', n)
    b.close()
print(len(bad), 'failed', errs); sys.exit(bool(bad or errs))
