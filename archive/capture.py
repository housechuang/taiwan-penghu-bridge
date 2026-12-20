"""Record one deployed revision. No sign-in, audience data or remote camera captures."""
from datetime import datetime,timezone
from pathlib import Path
import sys,os,json,re,time
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parent
HOST='https://taiwan-penghu-bridge.onrender.com'
def record(sha,date,title,timeout='120'):
    assert re.fullmatch('[a-f0-9]{40}',sha)
    manifest=ROOT/'versions.json'
    rows=json.loads(manifest.read_text())
    if any(row['ref']==sha for row in rows):return
    n=rows[-1]['id']+1
    def intercept(route):
        u=urlsplit(route.request.url)
        if u.netloc!=urlsplit(HOST).netloc or route.request.method!='GET':return route.abort()
        if u.path=='/api/notes':return route.fulfill(json={'active':False,'total':0,'current':None,'now':time.time()})
        if u.path in ('/api/cameras','/api/roads'):return route.fulfill(json=[])
        if u.path in ('/api/cloud-status','/api/mapshots'):return route.fulfill(json={})
        if u.path.startswith(('/camera/','/road/','/mapshots/','/uploads/')):return route.abort()
        return route.continue_()
    with sync_playwright() as p:
        browser=p.chromium.launch(executable_path=os.getenv('CAPTURE_BROWSER') or None)
        page=browser.new_page(viewport={'width':1440,'height':990},locale='zh-TW',timezone_id='Asia/Taipei',service_workers='block')
        page.route('**/*',intercept)
        end=time.monotonic()+int(timeout)
        while time.monotonic()<end:
            try:
                page.goto(HOST+'/exhibit',wait_until='domcontentloaded',timeout=35000)
                if page.locator('meta[name="bridge-release"]').get_attribute('content',timeout=3000)==sha:break
            except Exception:pass
            time.sleep(12)
        else:raise RuntimeError('Release is not live. No screenshot was recorded.')
        page.wait_for_selector('.stage.layered svg',timeout=50000)
        page.wait_for_timeout(7200)
        assert not page.locator('#letterBox').is_visible()
        v=re.search(r'V[0-9]+(?:[.][0-9]+)+',page.title())
        shot=page.locator('.stage').screenshot(type='jpeg',quality=88,timeout=25000)
        if len(shot)<18000:raise RuntimeError('Incomplete screenshot')
        browser.close()
    title=re.sub(r'^V[0-9.]+\s*','',title)[:140]
    related=re.search(r'\[author:(\d+)\]',title)
    item=dict(id=n,version=v[0] if v else sha[:7],title=re.sub(r'\[author:\d+\]','',title).strip(),ref=sha,date=date,shot=datetime.now(timezone.utc).isoformat(timespec='seconds'),related=int(related[1]) if related else 0,kind='live')
    (ROOT/'shots').mkdir(exist_ok=True)
    (ROOT/'shots'/f'{n:02d}.jpg').write_bytes(shot)
    rows.append(item)
    manifest.write_text(json.dumps(rows,ensure_ascii=False,indent=1))
    print('Archived',n,sha)
if __name__=='__main__':record(*sys.argv[1:])
