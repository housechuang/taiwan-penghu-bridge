"""Shared caches for Himawari infrared tiles and public airport approach roads."""
import time,json,re,gzip,threading,io,math
from datetime import datetime,timezone
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree as ET
from PIL import Image
ROOT='https://www.jma.go.jp/bosai/himawari/data/satimg/'
ROAD='https://tisvcloud.freeway.gov.tw/history/motc20/CCTV.xml'
clouds={}
cams={}
targets=[('高雄小港機場周邊',22.578,120.35),('臺北松山機場周邊',25.07,121.55),('桃園機場周邊',25.07,121.23)]

def fetch(url,stream=False):
    req=Request(url,headers={'User-Agent':'TaiwanPenghuBridge/2.7 (+https://taiwan-penghu-bridge.onrender.com/)'})
    with urlopen(req,timeout=9) as r:
        if not stream:return r.read(6000000)
        buf=bytearray()
        until=time.monotonic()+10
        while len(buf)<2000000 and time.monotonic()<until:
            part=r.read1(16384)
            if not part:break
            buf.extend(part)
            start=buf.find(b'\xff\xd8')
            end=buf.find(b'\xff\xd9',max(0,start))
            if start>=0 and end>start:
                with Image.open(io.BytesIO(buf[start:end+2])) as im:
                    im.thumbnail((720,480));out=io.BytesIO();im.convert('RGB').save(out,'JPEG',quality=83)
                    return out.getvalue()
        raise ValueError('no JPEG')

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
        if len(frames)==6:break
    if frames:clouds=frames
    print('Cloud frames',len(frames),flush=True)

def catalog():
    data=fetch(ROAD)
    if data.startswith(b'\x1f\x8b'):data=gzip.decompress(data)
    root=ET.fromstring(data)
    entries=[]
    for node in root.iter():
        if node.tag.split('}')[-1]!='CCTV':continue
        d={x.tag.split('}')[-1]:(x.text or '').strip() for x in node}
        url=d.get('VideoStreamURL','').replace('http://','https://',1)
        if not re.fullmatch(r'cctv[a-z0-9]*\.freeway\.gov\.tw',urlsplit(url).hostname or '') or not url.startswith('https://'):continue
        try:entries.append((float(d['PositionLat']),float(d['PositionLon']),url,d.get('RoadName','')+' '+d.get('LocationMile','')))
        except (KeyError,ValueError):continue
    print('Road catalog',len(entries),[x.tag for x in list(root)[:7]],flush=True)
    if not entries:raise ValueError('empty catalog')
    return entries

def camera(i,entries):
    name,lat,lon=targets[i]
    near=sorted((math.hypot((y-lat)*111,(x-lon)*101),url,title) for y,x,url,title in entries)
    for km,url,title in near[:3]:
        if km>10:break
        try:
            data=fetch(url,True)
            cams[i]=(int(time.time()),name+' · '+title,data)
            print('Road frame',i,title,len(data),flush=True)
            return
        except Exception as e:print('Road frame failed',urlsplit(url).hostname,type(e).__name__,str(e)[:60],flush=True)

def airport(i):
    number,title=[('20100','國道2號 1K 大園交流道'),('20190','國道2號 1K+904'),('92010','國道2甲 1K+018')][i]
    try:
        data=fetch('https://cctvn.freeway.gov.tw/abs2mjpg/bmjpg?camera='+number,True)
        cams[i+3]=(int(time.time()),title,data)
        print('Road airport',title,len(data),flush=True)
    except Exception as e:print('Road airport failed',str(e)[:90],flush=True)

def run():
    entries=[];last=0;retry=0
    with ThreadPoolExecutor(max_workers=3) as pool:
        while True:
            try:
                list(pool.map(airport,range(3)))
                if time.time()-last>86400 and time.time()>retry:
                    retry=time.time()+1800
                    entries=catalog();last=time.time()
                if entries:list(pool.map(lambda i:camera(i,entries),range(2)))
            except Exception as e:print('Road source',str(e)[:90],flush=True)
            time.sleep(90)

def satellite():
    while True:
        try:update_clouds()
        except Exception as e:print('Satellite source',str(e)[:100],flush=True)
        time.sleep(300)

def manifest():
    now=int(time.time())
    return {'now':now,'clouds':sorted(t for t in clouds if now-t<10800),
            'cams':[{'id':i,'time':t,'name':n} for i,(t,n,_) in sorted(cams.copy().items()) if now-t<360]}
