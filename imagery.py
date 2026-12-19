"""Shared cache for Himawari infrared tiles."""
import time,json,re
from datetime import datetime,timezone
from urllib.request import Request,urlopen
ROOT='https://www.jma.go.jp/bosai/himawari/data/satimg/'
clouds={}
def fetch(url):
    req=Request(url,headers={'User-Agent':'TaiwanPenghuBridge/2.8 (+https://taiwan-penghu-bridge.onrender.com/)'})
    with urlopen(req,timeout=9) as r:return r.read(6000000)

def update_clouds():
    global clouds
    rows=json.loads(fetch(ROOT+'targetTimes_fd.json'))
    frames={}
    for row in sorted(rows,key=lambda v:v['validtime'],reverse=True)[:8]:
        b,v=row['basetime'],row['validtime']
        if not all(re.fullmatch(r'\d{14}',q) for q in (b,v)):continue
        stamp=int(datetime.strptime(v,'%Y%m%d%H%M%S').replace(tzinfo=timezone.utc).timestamp())
        if not 0<=time.time()-stamp<10800:continue
        try:
            data=clouds.get(stamp) or fetch(f'{ROOT}{b}/fd/{v}/B13/TBB/5/26/13.jpg')
            if data.startswith(b'\xff\xd8'):frames[stamp]=data
        except Exception as e:print('Cloud tile',str(e)[:80],flush=True)
        if len(frames)==5:break
    if frames:clouds=frames
    print('Cloud frames',len(frames),flush=True)

def satellite():
    while True:
        try:update_clouds()
        except Exception as e:print('Satellite source',str(e)[:100],flush=True)
        time.sleep(300)

def manifest():
    now=int(time.time())
    return {'now':now,'clouds':sorted(t for t in clouds if now-t<10800)}
