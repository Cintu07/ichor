# set CHROME to your chrome path if playwright has none of its own.
# first-screen time in real chrome: tap or drop to laid-out text. fresh browser profile per run, so run 1 is a true first open.
import statistics as st, sys, os
from playwright.sync_api import sync_playwright
url = sys.argv[1] if len(sys.argv) > 1 else 'http://localhost:4100/'
P = ('The slow river carried its red light under every bridge while people read by open windows. ' * 6).strip()
big = '# Big book\n\n' + ''.join(f'## Part {i}\n\n{P} **bold** and `code`.\n\n- a\n- b\n\n{P}\n\n' for i in range(4600))
files = {'note.md 3 kb': ('note.md', big[:3000]), 'readme.md 40 kb': ('readme.md', big[:40000]), 'book.md %.1f mb' % (len(big) / 1e6): ('book.md', big), 'book.txt 5 mb': ('book.txt', (P + '\n\n') * (5_000_000 // len(P)))}
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME') or None, args=['--no-sandbox'])
    first, again, tap = {}, {}, []
    for r in range(7):
        for k, (n, s) in files.items():
            c = b.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, service_workers='block'); g = c.new_page(); g.goto(url); g.wait_for_selector('#plus'); g.wait_for_timeout(900)
            for i in range(4):
                g.set_input_files('#file', {'name': n, 'mimeType': 'text/plain', 'buffer': s.encode()}); g.wait_for_selector('#read:not([hidden])'); g.wait_for_timeout(250)
                (again if i else first).setdefault(k, []).append(g.evaluate('ichor.ms()')); g.evaluate("location.hash=''"); g.wait_for_selector('#home:not([hidden])'); g.wait_for_timeout(120)
            g.click('#now:not([hidden]), .row .open >> nth=0'); g.wait_for_selector('#read:not([hidden])'); g.wait_for_timeout(80); tap.append(g.evaluate('ichor.ms()')); c.close()
    print(f'{"":20}{"first open":>12}{"worst":>8}{"after that":>12}{"worst":>8}   ms')
    for k in files: print(f'{k:20}{st.median(first[k]):12.1f}{max(first[k]):8.1f}{st.median(again[k]):12.1f}{max(again[k]):8.1f}')
    print(f'{"tap on the shelf":20}{"":12}{"":8}{st.median(tap):12.1f}{max(tap):8.1f}'); b.close()
