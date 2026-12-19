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

# Keep only the latest changed frame per public freeway camera.
from concurrent.futures import ThreadPoolExecutor
from xml.etree import ElementTree as ET
from urllib.parse import urlsplit
import gzip,io
from PIL import Image
CATALOG='https://tisvcloud.freeway.gov.tw/history/motc20/CCTV.xml'
targets=[('高雄小港機場周邊',22.578,120.35),('臺北松山機場周邊',25.07,121.55),('臺中機場周邊',24.265,120.62),('嘉義布袋港周邊',23.377,120.15),('桃園機場周邊',25.07,121.23)]
shots={}
def road_catalog():
    b=fetch(CATALOG)
    if b.startswith(b'\x1f\x8b'):b=gzip.decompress(b)
    cams=[]
    for row in ET.fromstring(b).iter():
        if row.tag.split('}')[-1]!='CCTV':continue
        d={n.tag.split('}')[-1]:n.text for n in row.iter()}
        url=d.get('VideoStreamURL') or ''
        u=urlsplit(url)
        if not re.fullmatch(r'cctv[a-z0-9]*\.freeway\.gov\.tw',u.hostname or ''):continue
        try:lat,lon=float(d['PositionLat']),float(d['PositionLon'])
        except (ValueError,KeyError,TypeError):continue
        cams.append((lat,lon,d.get('LocationDescription') or ' '.join(filter(None,[d.get('RoadName'),d.get('LocationMile')])) or d.get('CCTVID'),url))
    if not cams:raise ValueError('no cameras')
    return [sorted((dist,str(n),url) for y,x,n,url in cams
        if (dist:=((lat-y)**2+(.91*(lon-x))**2)**.5*111)<9)[:4] for _,lat,lon in targets[:5]]

def read_frame(url):
    req=Request(url,headers={'User-Agent':'TaiwanPenghuBridge/2.10','Cache-Control':'no-cache'})
    with urlopen(req,timeout=6) as r:
        if int(r.headers.get('Age','0'))>30:raise ValueError('stale')
        buf=bytearray();deadline=time.monotonic()+7
        while len(buf)<2000000 and time.monotonic()<deadline:
            chunk=r.read1(16384)
            if not chunk:break
            buf.extend(chunk)
            start=buf.find(b'\xff\xd8')
            end=buf.find(b'\xff\xd9',max(0,start))
            if start>=0 and end>start:
                with Image.open(io.BytesIO(buf[start:end+2])) as im:
                    im.thumbnail((960,540))
                    out=io.BytesIO();im.convert('RGB').save(out,'JPEG',quality=85)
                    return out.getvalue()
    raise ValueError('no frame')

def collect_road(item):
    i,options=item
    for dist,name,url in options[:2]:
        try:
            frame=read_frame(url)
            old=shots.get(i)
            if not old or old[2]!=frame:
                shots[i]=(int(time.time()),name,frame)
            return
        except Exception as e:print('Road',i,type(e).__name__,str(e)[:60],flush=True)
def roads():
    options=[[],[],[],[],[],[],[]];refresh=0
    for i,(num,title) in enumerate([('20100','國道二號大園交流道'),('20190','國道二號 1K+904'),('92010','國道二甲 1K+018')]):
        options[4+i]=[(0,title,'https://cctvn.freeway.gov.tw/abs2mjpg/bmjpg?camera='+num)]
    targets.extend([('國道二號 1K+904',0,0),('國道二甲 1K+018',0,0)])
    with ThreadPoolExecutor(max_workers=5) as pool:
        while True:
            try:
                if time.time()>refresh:
                    try:
                        found=road_catalog()
                        options[:5]=[a or b for a,b in zip(found,options)]
                        refresh=time.time()+86400
                    except Exception as e:
                        print('Road catalog unavailable',type(e).__name__,flush=True)
                        refresh=time.time()+1800
                    print('Road candidates',[len(x) for x in options],flush=True)
                list(pool.map(collect_road,enumerate(options)))
                print('Fresh roads',[i for i,v in shots.copy().items() if time.time()-v[0]<60],flush=True)
            except Exception as e:
                print('Road sources',type(e).__name__,str(e)[:80],flush=True)
                time.sleep(90)
            time.sleep(20)
def current_roads():
    return [{'i':i,'place':city_names[i] if i>=10 else targets[i][0],'time':stamp,'name':name} for i,(stamp,name,_) in shots.copy().items() if time.time()-stamp<60]

# City feeds use the public Tainan traffic dataset. Require a changed frame
# before exposing a feed, to avoid replaying a still from an inactive camera.
city_names={}
def city_list():
    raw=fetch('https://trafficopendata.tainan.gov.tw/opendata/json/cctv/latest')
    if raw[:2]==b'\x1f\x8b':raw=gzip.decompress(raw)
    data=json.loads(raw.decode('utf-8-sig'))
    if isinstance(data,dict):data=next((v for v in data.values() if isinstance(v,list)),[])
    if not data:raise ValueError('no city data')
    print('City fields',list(data[0])[:16],flush=True)
    options=[]
    for row in data:
        if not isinstance(row,dict):continue
        d={k.lower():str(v).strip() for k,v in row.items()}
        url=next((v for v in d.values() if v.startswith(('https://','http://'))),'')
        host=urlsplit(url).hostname or ''
        if not host.endswith(('.tainan.gov.tw','.tn.edu.tw')):continue
        name=next((v for k,v in d.items() if k in ['name','location','locationdescription','cctvname','description','位置名稱','路口名稱','地點','位置'] and v),None)
        if not name:name=next((v for v in d.values() if re.search('[路橋港街]',v) and len(v)<55),None)
        if name and url not in [o[1] for o in options]:options.append((name,url))
    print('City sources',len(options),[urlsplit(x[1]).hostname for x in options[:1]],flush=True)
    return sorted(options,key=lambda x:not any(k in x[0] for k in ('機場','安平','漁港','濱海','四草','觀海','港口','黃金海岸','台17')))
def city_loop():
    known={};cams=[];refresh=0
    with ThreadPoolExecutor(max_workers=5) as pool:
        while True:
            try:
                if time.time()>refresh:
                    cams=city_list()[:5];refresh=time.time()+(43200 if cams else 1200)
                futures=[pool.submit(read_frame,u) for n,u in cams]
                for i,((name,url),future) in enumerate(zip(cams,futures),10):
                    try:
                        frame=future.result()
                        if url in known and known[url]!=frame:
                            city_names[i]='臺南 · '+name
                            shots[i]=(int(time.time()),name,frame)
                        known[url]=frame
                    except Exception as exc:
                        if i==10:print('City camera',type(exc).__name__,str(exc)[:80],flush=True)
                if cams:print('City samples',len(known),flush=True)
            except Exception as exc:
                print('City list',type(exc).__name__,str(exc)[:90],flush=True)
                refresh=time.time()+900
            time.sleep(20 if cams else 300)
