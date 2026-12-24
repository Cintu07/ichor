# a page built the way picture story sites build them. start server.mjs first. an extra number limits the speed in kb per second.
import http.server,io,time,threading
from PIL import Image, ImageDraw
def pic(i,w=800,h=1600):
    im=Image.new('RGB',(w,h),((i*37)%200+30,(i*71)%200+30,(i*13)%200+30)); d=ImageDraw.Draw(im); d.text((40,40),f'panel {i}',fill='white',font_size=120); 
    for y in range(0,h,40): d.line((0,y,w,(y*3)%h),fill=((y*7)%255,(i*9)%255,120),width=9)
    b=io.BytesIO(); im.save(b,'JPEG',quality=88); return b.getvalue()
P={i:pic(i) for i in range(1,41)}; log=[]; N=[0]; fail=set()
def page(ch):
    img=''.join(f'<div class="page-break"><img src="data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw==" data-src=" \n\t http://127.0.0.1:4401/p{ch}/{i}.jpg" class="lazy" alt="x {i}"></div>' for i in range(1,41))
    return f'<html><head><title>Tower Tale Chapter {ch} - Site</title></head><body><nav><a href="/">home</a></nav><h1>Tower Tale Chapter {ch}</h1><div class="entry-content"><div class="reading-content">{img}</div></div><div class="nav-links"><a class="btn prev" href="/c/{ch-1}">Prev</a><a class="btn next" href="/c/{ch+1}">Next</a></div><div class="comments"><p>first!!! lol nice chapter</p><p>when is the next one coming out please</p></div></body></html>'
class H(http.server.BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def log_message(s,*a): pass
    def do_GET(s):
        if s.path=='/log': b=repr(log).encode(); log.clear(); t='text/plain'
        elif s.path.startswith('/c/'): b=page(int(s.path[3:])).encode(); t='text/html'; 
        elif s.path.startswith('/p'):
            i=int(s.path.split('/')[2].split('.')[0]); log.append((s.path,round(time.time()%1000,2))); time.sleep(.5)
            if i==7 and s.path not in fail: fail.add(s.path); s.send_response(503); s.send_header('content-length','0'); s.end_headers(); return
            b=P[i]; t='image/jpeg'
        else: b=b''; t='text/plain'
        s.send_response(200); s.send_header('content-type',t); s.send_header('cache-control','max-age=600'); s.send_header('content-length',str(len(b))); s.end_headers(); s.wfile.write(b)
threading.Thread(target=http.server.ThreadingHTTPServer(('127.0.0.1', 4401), H).serve_forever, daemon=True).start()

import os,sys,time,urllib.request,urllib.parse
from playwright.sync_api import sync_playwright
errs=[]
bad=[]
def yes(x,w): print(('  ok   ' if x else '  FAIL ')+w); x or bad.append(w)
with sync_playwright() as p:
    b=p.chromium.launch(executable_path=os.environ.get('CHROME') or None,args=['--no-sandbox']); c=b.new_context(viewport={'width':390,'height':844},device_scale_factor=2,service_workers='block'); g=c.new_page(); g.on('pageerror',lambda e:errs.append(str(e)))
    def fetch(r):
        u=urllib.parse.parse_qs(urllib.parse.urlparse(r.request.url).query)['url'][0]; r.fulfill(status=200,headers={'content-type':'text/html','x-ichor-url':u},body=urllib.request.urlopen(u).read())
    g.route('**/fetch?url=*',fetch); g.goto('http://localhost:4100/'); g.wait_for_timeout(900)
    yes(g.locator('.row').count()==0,'a new shelf is empty'); urllib.request.urlopen('http://127.0.0.1:4401/log').read()
    cd=c.new_cdp_session(g); cd.send('Network.enable'); 
    if len(sys.argv)>1: cd.send('Network.emulateNetworkConditions',{'offline':False,'latency':60,'downloadThroughput':int(sys.argv[1])*1000,'uploadThroughput':200000})
    g.click('#plus'); g.fill('#paste','http://127.0.0.1:4401/c/3'); t=time.time(); g.press('#paste','Enter'); g.wait_for_selector('#read:not([hidden])'); print('  opened after',round(time.time()-t,2),'s, app part',round(g.evaluate('ichor.ms()'),1),'ms')
    done="[...document.querySelectorAll('#art img.full')].filter(i=>i.complete&&i.naturalWidth).length"
    while g.evaluate(done)<1 and time.time()-t<60: g.wait_for_timeout(50)
    print('  first picture complete',round(time.time()-t,2),'s'); g.wait_for_timeout(300)
    s=g.evaluate("({k:ichor.state().doc.kind,n:ichor.state().doc.chunks.length,t:ichor.state().meta.title,next:ichor.state().doc.next,prev:ichor.state().doc.prev,h:document.documentElement.scrollHeight})"); yes(s['n']==40 and s['next'].endswith('/c/4') and s['prev'].endswith('/c/2') and s['t']=='Tower Tale Chapter 3',str(s))
    if len(sys.argv)>1: print('  bytes slow run ends'); b.close(); sys.exit()
    # read down steadily: count how often the picture in view is not there yet
    miss=0; g.mouse.move(195,400); n0=g.evaluate(done); hs=[]
    for i in range(40):
        g.mouse.wheel(0,700); g.wait_for_timeout(250); miss+=g.evaluate("(()=>{const i=document.elementFromPoint(195,400);return i?.tagName==='IMG'&&!(i.complete&&i.naturalWidth)?1:0})()"); hs.append(g.evaluate('document.documentElement.scrollHeight'))
    yes(miss<=2,f'steady reading: {miss} of 40 looks hit a picture that was not ready'); yes(max(hs)-min(hs)<60,f'the page does not jump, height moved {max(hs)-min(hs)} px')
    g.wait_for_timeout(7000); yes(g.evaluate(done)==40,f'all {g.evaluate(done)} of 40 loaded, the one that failed at first was retried')
    asked=urllib.request.urlopen('http://127.0.0.1:4401/log').read().decode(); order=[int(x.split('/')[2].split('.')[0]) for x in asked.split("'") if x.startswith('/p3')][:12]; print('  asked for in this order',order)
    g.evaluate("scrollTo(0,document.documentElement.scrollHeight)"); g.wait_for_timeout(2500); yes(g.locator('#turn button').count()==2,'next and previous chapter buttons'); t=time.time(); g.click('#turn .go')
    while 'Chapter 4' not in g.title() and time.time()-t<10: g.wait_for_timeout(20)
    print('  next chapter in',round((time.time()-t)*1000),'ms'); g.wait_for_timeout(1500); g.evaluate("location.hash=''"); g.wait_for_timeout(400); yes(g.locator('.row').count()+g.locator('#now:not([hidden])').count()==1,'the story keeps one place on the shelf'); 
    g.click('#plus'); g.fill('#paste','http://127.0.0.1:4401/c/4'); g.press('#paste','Enter'); g.wait_for_timeout(600); g.evaluate("location.hash=''"); g.wait_for_timeout(300); yes(g.locator('.row').count()+g.locator('#now:not([hidden])').count()==1,'the same link twice stays one item'); b.close()
print(len(bad), 'failed', errs); sys.exit(bool(bad or errs))
