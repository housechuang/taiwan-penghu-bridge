"""Regression for blank spans: only synthetic frames served on loopback."""
from playwright.sync_api import sync_playwright
import app,threading,io,time,os
from PIL import Image,ImageDraw
sn=app.snapshots
for i in range(14):
 im=Image.new('L',(480,360),60+11*i)
 d=ImageDraw.Draw(im)
 for x in range(16,480,36):d.rectangle((x,80,x+17,280),fill=245)
 buf=io.BytesIO()
 im.save(buf,'JPEG')
 sn.latest[i]=(int(time.time()*1000)-300000,buf.getvalue(),str(i),True,'preview')
s=app.ThreadingHTTPServer(('127.0.0.1',0),app.Handler)
threading.Thread(target=s.serve_forever,daemon=True).start()
base='http://127.0.0.1:%d'%s.server_port
with sync_playwright() as p:
 b=p.chromium.launch(executable_path=os.getenv('CAPTURE_BROWSER') or None)
 page=b.new_page(viewport={'width':1200,'height':675})
 errors=[]
 page.on('pageerror',lambda e: errors.append(e))
 page.route('**/*',lambda r:r.continue_() if r.request.url.startswith(base) and all(x not in r.request.url for x in ['/api/notes','/api/traffic','/api/imagery','/api/state']) else r.abort())
 page.add_init_script("""window.cnt=0;window.pics=new Set();const draw=CanvasRenderingContext2D.prototype.drawImage;CanvasRenderingContext2D.prototype.drawImage=function(img,...args){if(img.width===1280&&img.height===720&&args.length===8){window.cnt++;window.pics.add(img)}return draw.call(this,img,...args)}""")
 page.goto(base+'/exhibit',wait_until='domcontentloaded')
 page.wait_for_selector('.stage.layered svg',timeout=12000)
 page.wait_for_function('pics.size>=7',timeout=10000)
 assert '非即時' in page.locator('#deckNote').text_content()
 assert not errors,errors
 print('PASS aged gray textures rendered')
 b.close()
s.shutdown()
