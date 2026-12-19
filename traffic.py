"""Transient traffic artwork. Never send raw provider records to the browser."""
import base64, io, json, math, os, threading, time
from datetime import datetime, timezone
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from PIL import Image, ImageDraw
from marine import SECTIONS

# Same order, bounds and perspective as sky.js.
VIEWS = [('taipei',117.1,26.35,123.64,22.60),
         ('kaohsiung',118.24,24.56,121.80,21.97),
         ('tainan',118.50,24.24,121.22,22.43)]
KEYS = {'air':'FR24_API_TOKEN','sea':'VESSELFINDER_API_KEY'}
latest = {}
active_until = 0

def request_data(kind,key):
    if kind=='air':
        url='https://fr24api.flightradar24.com/api/live/flight-positions/light?bounds=26.35,21.97,117.1,123.64'
        headers={'Accept-Version':'v1','Authorization':'Bearer '+key}
    else:
        url='https://api.vesselfinder.com/livedata?'+urlencode({'userkey':key,'format':'json'})
        headers={}
    with urlopen(Request(url,headers={**headers,'Accept':'application/json'}),timeout=6) as res:
        obj=json.loads(res.read(8000000))
    rows=obj['data'] if kind=='air' else obj
    if not isinstance(rows,list) or (rows and ('AIS' if kind=='sea' else 'lat') not in rows[0]):
        raise ValueError('Unexpected provider response')
    return rows

def positions(rows,sea,now,auto=False):
    for item in rows:
        try:
            r=item['AIS'] if sea else item
            stamp=r['TIMESTAMP' if sea else 'timestamp']
            if isinstance(stamp,str):
                dt=datetime.fromisoformat(stamp.replace(' UTC','+00:00').replace('Z','+00:00').replace(' ','T'))
                stamp=(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()
            if not -5<=now-stamp<=(480 if sea and auto else 300 if sea else 240 if auto else 60): continue
            x=float(r['LONGITUDE' if sea else 'lon'])
            y=float(r['LATITUDE' if sea else 'lat'])
            if not (117.1<=x<=123.64 and 21.97<=y<=26.35): continue
            if not sea and (r.get('on_ground') or r.get('alt')==0): continue
            deg=r.get('COURSE' if sea else 'track')
            yield x,y,math.radians(deg) if isinstance(deg,(int,float)) and 0<=deg<360 else None
        except (ValueError,TypeError,KeyError,OverflowError): continue

def point(view,sea,x,y):
    name,w,n,e,s=view
    if sea:
        for (a,l,r),(b,ll,rr) in zip(SECTIONS[name],SECTIONS[name][1:]):
            if b<=y<=a:
                f=(a-y)/(a-b)
                left=l+(ll-l)*f
                u=(x-left)/(r+(rr-r)*f-left)
                v=(SECTIONS[name].index((a,l,r))+f)/3
                break
        else: return
        top,bottom,h=1204,1940,435
    else:
        m=lambda lat: math.asinh(math.tan(math.radians(lat)))
        u,v=(x-w)/(e-w),(m(n)-m(y))/(m(n)-m(s))
        top,bottom,h=2030,1204,260
    if not (0<=u<=1 and 0<=v<=1): return
    t=v*top/(bottom*(1-v)+v*top)
    px=600+(185*t if sea else -100*(1-t))+(u-.5)*(top+(bottom-top)*t)
    if 9<px<1191 and 10<t*h<h-10:return px,t*h

def strait(x,y):
    # Project a continuous strait view into the unobstructed water beside the deck.
    u,v=(x-118.3)/3.05,(25.4-y)/3.4
    if 0<=u<=1 and 0<=v<=1:
        return 950-80*v+(u-.5)*(390+175*v),120+260*v

def render(kind,rows,now,auto=False):
    sea=kind=='sea'
    h=435 if sea else 260
    img=Image.new('RGBA',(2400,h*6))
    pen=ImageDraw.Draw(img)
    counts=[]
    points=list(positions(rows,sea,now,auto))
    shape=[(0,-10),(6,-2),(5,7),(-5,7),(-6,-2)] if sea else [(0,-10),(2,-3),(10,2),(10,4),(2,2),(1,6),(4,8),(4,9),(0,8),(-4,9),(-4,8),(-1,6),(-2,2),(-10,4),(-10,2),(-2,-3)]
    regional=sea and auto
    for i,view in enumerate(VIEWS[:1] if regional else VIEWS):
        used=set()
        for x,y,angle in points:
            p=strait(x,y) if regional else point(view,sea,x,y)
            if not p:continue
            a,b=p
            cell=(int(a/25),int(b/24)) if regional else (int(a/19),int(b/18))
            if cell in used:continue
            used.add(cell)
            b+=i*h
            color='#85ffe3' if sea else '#ffdc75'
            if regional:
                pen.ellipse((2*a-21,2*b-21,2*a+21,2*b+21),fill='#04374dc0')
            if sea and angle is None:angle=0
            if angle is None:
                pen.ellipse((2*a-8,2*b-8,2*a+8,2*b+8),fill=color,outline='#09253b',width=3)
            else:
                c,d=math.cos(angle),math.sin(angle)
                pen.polygon([(2*(a+u*c-v*d),2*(b+u*d+v*c)) for u,v in shape],fill=color,outline='#09253b',width=3)
                if sea:pen.ellipse((2*a-4,2*b-4,2*a+4,2*b+4),fill="#09253b")
        counts.append(len(used))
    if not any(counts):return {'state':'empty','at':now}
    if regional:
        counts*=3
        img=img.crop((0,0,2400,h*2))
    stream=io.BytesIO()
    img.resize((1200,h if regional else h*3),Image.Resampling.LANCZOS).save(stream,'PNG')
    return {'state':'ok','at':now,'counts':counts,'png':base64.b64encode(stream.getvalue()).decode()}

# Share calls across exhibition clients and the independent map.
third='OpenSky' if os.getenv('OPENSKY_LICENSED')=='1' else 'AvioADSB'
providers={
    'adsb.fi':('https://opendata.adsb.fi/api/v3/lat/23.9/lon/120/dist/250',60),
    'ADSB.lol':('https://api.adsb.lol/v2/point/23.9/120/250',210),
    third:(('https://opensky-network.org/api/states/all?lamin=21.97&lamax=26.35&lomin=117.1&lomax=123.64',225)
           if third=='OpenSky' else ('https://avioadsb.org/v1/point/23.65/119.95/100',920))
}
locks={k:threading.Lock() for k in providers}
due=dict.fromkeys(providers,0)
samples={}
layers={k:{'source':k,'state':'waiting'} for k in providers}

def read_json(url):
    req=Request(url,headers={'Accept':'application/json, application/geo+json','User-Agent':'TaiwanPenghuAirSea/2.28'})
    with urlopen(req,timeout=8) as reply:
        return json.loads(reply.read(8000000))

def unpack(name,data):
    at=float(data.get('time' if name=='OpenSky' else 'now') or time.time())
    if at>1e11:at/=1000
    if not math.isfinite(at) or at>time.time()+60:raise ValueError('timestamp')
    at=min(time.time(),at)
    items=data.get('ac')
    if name=='OpenSky':
        items=[]
        for s in data['states'] or []:
            if isinstance(s,list) and len(s)>10 and not s[8] and isinstance(s[3],(int,float)):
                items.append(dict(hex=s[0],lon=s[5],lat=s[6],track=s[10],seen_pos=at-s[3]))
    if not isinstance(items,list):raise ValueError('format')
    rows=[]
    for a in items:
        if not isinstance(a,dict):continue
        try:
            age=float(a.get('seen_pos',a.get('seen')))
            if a.get('alt_baro')!='ground' and 0<=age<=45:
                rows.append(dict(a,timestamp=at-age))
        except (TypeError,ValueError):continue
    return at,rows

def poll(name):
    url,period=providers[name]
    with locks[name]:
        if time.monotonic()<due[name]:return
        due[name]=time.monotonic()+period
        try:
            at,rows=unpack(name,read_json(url))
            now=time.time()
            if now-at>=240:raise ValueError('expired')
            result=render('air',rows,now,True)
            result.update(at=at,ttl=240,source=name)
            samples[name]=(at,rows)
        except Exception as exc:
            code=getattr(exc,'code',None)
            retry=getattr(exc,'headers',{}).get('Retry-After','')
            if retry.isdigit():due[name]=max(due[name],time.monotonic()+int(retry))
            elif code==429:due[name]=max(due[name],time.monotonic()+900)
            elif code in (401,403,404):due[name]=max(due[name],time.monotonic()+1800)
            result={'source':name,'state':'limited' if code==429 else 'offline',
                    'error':str(code or type(exc).__name__)}
            samples.pop(name,None)
        result['next']=time.time()+max(0,due[name]-time.monotonic())
        layers[name]=result
        print('traffic air',name,result['state'],result.get('counts',result.get('error','')),flush=True)

def open_air(name='ADSB.lol'):
    poll(name)
    entry=samples.get(name)
    if not entry or time.time()-entry[0]>=240:raise ValueError('air unavailable')
    return entry

def air_worker(name):
    while True:
        if time.monotonic()<active_until:poll(name)
        time.sleep(min(5,max(.5,due[name]-time.monotonic())) if time.monotonic()<active_until else .5)

def open_rows(kind):
    obj=read_json('https://ais.openwaters.io/v1/vessels?bbox=22,118.3,25.4,121.35&kind=vessel&max_age=8m&max_age_moving=8m')
    rows=[]
    for feature in obj['features']:
        try:
            p=feature['properties']
            src=p.get('source') or ''
            if src!='aishub' and not src.startswith(('station:','udp:','mmsi:','peer:')):continue
            lon,lat=feature['geometry']['coordinates'][:2]
            rows.append({'AIS':{'TIMESTAMP':p['seen'],'LONGITUDE':lon,'LATITUDE':lat,
                               'COURSE':p.get('cog',p.get('heading')),'source':src}})
        except (TypeError,KeyError,ValueError):continue
    return rows,time.time()

def worker(kind,key):
    while True:
        if time.monotonic()>active_until:
            time.sleep(.5)
            continue
        start=time.monotonic()
        interval=10
        try:
            if key:
                result=render(kind,request_data(kind,key),time.time())
            else:
                rows,at=open_rows(kind)
                result=render(kind,rows,time.time(),True)
                result.update(at=at,auto=True,ttl=35)
                if kind=='sea' and result['state']=='ok':
                    result['regional']=True
                    times=[datetime.fromisoformat(r['AIS']['TIMESTAMP'].replace('Z','+00:00')).timestamp()
                           for r in rows if isinstance(r['AIS']['TIMESTAMP'],str)]
                    result['reported']=max((t for t in times if at-480<=t<=at+5),default=None)
            if latest[kind].get('state')!=result['state']:
                print('traffic',kind,result['state'],result.get('counts'),flush=True)
            latest[kind]=result
        except Exception as exc:
            interval=60 if key else 20
            print('traffic',kind,type(exc).__name__,getattr(exc,'code',''),flush=True)
            old=latest[kind]
            if time.time()-old.get('at',0)>=old.get('ttl',22):
                latest[kind]={'state':'offline','auto':not key}
        time.sleep(max(0,start+interval-time.monotonic()))

def start():
    for kind,var in KEYS.items():
        key=os.getenv(var)
        if kind=='air' and not key:
            for name in providers:
                threading.Thread(target=air_worker,args=(name,),daemon=True).start()
            continue
        latest[kind]={'state':'waiting','auto':not key}
        threading.Thread(target=worker,args=(kind,key),daemon=True).start()

def snapshot():
    global active_until
    active_until=time.monotonic()+30
    out={k:v if time.time()-v.get('at',time.time())<v.get('ttl',22)
            else {'state':'waiting','auto':v.get('auto')} for k,v in latest.items()}

    if 'air' not in out:
        options=[]
        for name in providers:
            item=layers[name]
            if item['state']=='ok' and time.time()-item['at']>=item['ttl']:
                item={'source':name,'state':'expired','next':item['next']}
            options.append(item)
        out['air']={'auto':True,'sources':options}
    return out
