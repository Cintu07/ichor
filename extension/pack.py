# makes extension.zip, the file the website hands out. same bytes every time for the same source
import os, zipfile
here = os.path.dirname(os.path.abspath(__file__)); out = os.path.join(here, '..', 'extension.zip')
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED) as z:
    for f in sorted(os.listdir(here)):
        if f.endswith(('.json', '.js', '.html', '.png')): i = zipfile.ZipInfo('ichor extension/' + f, (2026, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED; z.writestr(i, open(os.path.join(here, f), 'rb').read())
