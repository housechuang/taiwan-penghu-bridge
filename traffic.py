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

def positions(rows,sea,now):
    for item in rows:
        try:
            r=item['AIS'] if sea else item
            stamp=r['TIMESTAMP' if sea else 'timestamp']
            if isinstance(stamp,str):
                dt=datetime.fromisoformat(stamp.replace(' UTC','+00:00').replace('Z','+00:00').replace(' ','T'))
                stamp=(dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)).timestamp()
            if not -5<=now-stamp<=(300 if sea else 60): continue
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

def render(kind,rows,now):
    sea=kind=='sea'
    h=435 if sea else 260
    img=Image.new('RGBA',(2400,h*6))
    pen=ImageDraw.Draw(img)
    counts=[]
    points=list(positions(rows,sea,now))
    shape=[(0,-8),(4,-2),(4,6),(-4,6),(-4,-2)] if sea else [(0,-10),(2,-3),(10,2),(10,4),(2,2),(1,6),(4,8),(4,9),(0,8),(-4,9),(-4,8),(-1,6),(-2,2),(-10,4),(-10,2),(-2,-3)]
    for i,view in enumerate(VIEWS):
        used=set()
        for x,y,angle in points:
            p=point(view,sea,x,y)
            if not p:continue
            a,b=p
            cell=int(a/19),int(b/18)
            if cell in used:continue
            used.add(cell)
            b+=i*h
            color='#85ffe3' if sea else '#ffdc75'
            if angle is None:
                pen.ellipse((2*a-8,2*b-8,2*a+8,2*b+8),fill=color,outline='#09253b',width=3)
            else:
                c,d=math.cos(angle),math.sin(angle)
                pen.polygon([(2*(a+u*c-v*d),2*(b+u*d+v*c)) for u,v in shape],fill=color,outline='#09253b',width=3)
        counts.append(len(used))
    if not any(counts):return {'state':'empty','at':now}
    stream=io.BytesIO()
    img.resize((1200,h*3),Image.Resampling.LANCZOS).save(stream,'PNG')
    return {'state':'ok','at':now,'counts':counts,'png':base64.b64encode(stream.getvalue()).decode()}

def worker(kind,key):
    while True:
        if time.monotonic()>active_until:
            time.sleep(.5)
            continue
        start=time.monotonic()
        try:
            rows=request_data(kind,key)
            latest[kind]=render(kind,rows,time.time())
            del rows
            interval=10
        except Exception:
            latest[kind]={'state':'offline'}
            interval=60
        time.sleep(max(0,start+interval-time.monotonic()))

def start():
    for kind,var in KEYS.items():
        key=os.getenv(var)
        latest[kind]={'state':'waiting' if key else 'disabled'}
        if key:threading.Thread(target=worker,args=(kind,key),daemon=True).start()

def snapshot():
    global active_until
    active_until=time.monotonic()+14
    return {k:v if time.time()-v.get('at',time.time())<22 else {'state':'waiting'} for k,v in latest.items()}
