import argparse, asyncio, base64, getpass, html, io, json, os, time, urllib.request
from pathlib import Path
from PIL import Image, ImageOps
from playwright.async_api import async_playwright
ROOT=Path(__file__).resolve().parent
BASE='https://taiwan-penghu-bridge.onrender.com'
STATUS=ROOT/'status.html'

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*a,**kw):return None

def upload(i, stamp, data, token):
    req=urllib.request.Request(f'{BASE}/api/mac-camera/{i}/{stamp}',data=data,headers={'Authorization':'Bearer '+token,'Content-Type':'image/jpeg'},method='POST')
    with urllib.request.build_opener(NoRedirect).open(req,timeout=8) as r:
        if not json.load(r).get('ok'): raise RuntimeError('上傳未確認')

def jpeg(raw):
    with Image.open(io.BytesIO(raw)) as im:
        out=io.BytesIO(); ImageOps.fit(im.convert('RGB'),(1280,720)).save(out,'JPEG',quality=82); return out.getvalue()

def dashboard(rows):
    parts=['<!doctype html><meta charset=utf-8><meta http-equiv=refresh content=5><title>臺澎橋 Mac 擷取</title><style>body{font:16px system-ui;margin:24px;background:#fafafa}main{display:grid;grid-template-columns:repeat(auto-fit,minmax(250px,1fr));gap:16px}article{background:white;padding:12px;border:1px solid #ddd}img{width:100%}</style><h1>Mac 擷取狀態</h1><main>']
    for name,state,at,data,stale in rows.values():
        parts.append('<article><b>'+html.escape(name)+'</b><p>'+html.escape(state)+' · '+html.escape(at)+'</p>')
        if data: parts.append('<img style="filter:grayscale('+('1' if stale else '0')+')" src="data:image/jpeg;base64,'+base64.b64encode(data).decode()+'">')
        parts.append('</article>')
    tmp=STATUS.with_suffix('.tmp'); tmp.write_text(''.join(parts)+'</main>',encoding='utf8'); os.chmod(tmp,0o600); tmp.replace(STATUS)

async def video_frame(page):
    for frame in [page.main_frame]:
        for v in await frame.locator('video').all():
            if not await v.is_visible(): continue
            a=await v.evaluate('(v)=>({t:v.currentTime,ok:!v.paused&&!v.ended&&v.readyState>=2&&v.videoWidth>0})')
            if not a['ok']: continue
            await asyncio.sleep(0.7)
            b=await v.evaluate('(v)=>({t:v.currentTime,ok:!v.paused&&!v.ended&&v.readyState>=2})')
            if not b['ok'] or b['t']<=a['t']: continue
            check="""v=>{const p=v.closest('#movie_player');
            return !!p && !p.matches('.ad-showing,.ad-interrupting') && !!p.querySelector('.ytp-live-badge') &&
            p.classList.contains('ytp-live') && !v.paused && !v.ended && v.readyState>=2 &&
            v.seekable.length>0 && v.seekable.end(v.seekable.length-1)-v.currentTime<30}"""
            if not await v.evaluate(check):continue
            raw=await v.screenshot(type='jpeg',quality=85,timeout=4000)
            if await v.evaluate(check):return jpeg(raw)
    raise RuntimeError('沒有正常播放的影片；請在瀏覽器確認直播')

async def main(args):
    global STATUS
    config=json.loads((ROOT/'sources.json').read_text())
    for item in config:print(item['id'],item['name'])
    i=args.slot if args.slot is not None else int(input('景點編號：'))
    if not 0<=i<len(config):raise SystemExit(f'編號應為 0 到 {len(config)-1}')
    selected=[config[i]]
    if input(config[i]['name']+' 已取得自動擷取和展演授權？輸入 YES：')!='YES':raise SystemExit('未啟用')
    STATUS=ROOT/f'status-{i}.html'
    token=getpass.getpass('本景點測試碼（勿輸入管理金鑰）：') if args.upload else ''
    if args.upload and not token: raise SystemExit('缺少金鑰')
    rows={s['id']:(s['name'],'等待播放','—',None,True) for s in selected}; dashboard(rows)
    async with async_playwright() as p:
        browser=await p.chromium.launch(channel='chrome',headless=False,args=["--autoplay-policy=no-user-gesture-required"])
        context=await browser.new_context(viewport={'width':1280,'height':800})
        async def worker(s):
            i=s['id']; page=await context.new_page(); last=None; at='—'; failures=0
            while True:
                start=time.monotonic()
                try:
                    if failures==0 and last is None or failures and failures%3==0: await page.goto(s['url'],wait_until='domcontentloaded',timeout=20000)
                    if page.url.split('&')[0]!=s['url']:raise RuntimeError('請確認直播網址')
                    await page.wait_for_selector('video',timeout=3500)
                    stamp=int(time.time()*1000)
                    data=await video_frame(page)
                    if page.url.split('&')[0]!=s['url']:raise RuntimeError('網址已變更')
                    last=data; at=time.strftime('%Y-%m-%d %H:%M:%S'); failures=0
                    if args.upload: await asyncio.to_thread(upload,i,stamp,data,token)
                    rows[i]=(s['name'],'上傳成功' if args.upload else '本機擷取成功（未上傳）',at,last,False)
                except Exception as e:
                    if isinstance(e,urllib.error.HTTPError) and e.code==401:raise SystemExit('測試碼失效或景點不符，請重新核發')
                    failures+=1; rows[i]=(s['name'],'失敗：'+type(e).__name__+str(getattr(e,'code','')),at,last,True)
                dashboard(rows); print(s['name'],rows[i][1],at,flush=True)
                await asyncio.sleep(max(0,10-(time.monotonic()-start)))
        try: await asyncio.gather(*(worker(s) for s in selected))
        finally: await browser.close()

if __name__=='__main__':
    parser=argparse.ArgumentParser(); parser.add_argument('--slot',type=int); parser.add_argument('--upload',action='store_true'); args=parser.parse_args()
    try: asyncio.run(main(args))
    except KeyboardInterrupt: pass
    finally:
        if STATUS.name.startswith('status-'):STATUS.unlink(missing_ok=True)
