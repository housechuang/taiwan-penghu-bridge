"""Taiwan–Penghu Connectivity Index / V2. Python 3.10+, standard library only."""
from http.server import ThreadingHTTPServer, BaseHTTPRequestHandler
from pathlib import Path
from datetime import datetime
from urllib.parse import urlsplit
from collections import deque
import os,json,threading,time,hmac,math,re,base64,urllib.request,urllib.error
import zlib,zipfile
import traffic,marine,wind,imagery,io,snapshots
from PIL import Image
from sources import build_live,TZ
ROOT=Path(__file__).resolve().parent
DATA=Path(os.getenv('DATA_DIR',str(ROOT/'data'))); DATA.mkdir(parents=True,exist_ok=True)
DEFAULT={'weights':{'cancel':20,'delay':15,'wind':8,'gust':7,'rain':3,'strait':7,'wave':15,'short':5,'visibility':10,'ferry':10},'limits':{'wind':18,'gust':28,'rain':80,'strait':20,'wave':5,'short':8,'visibility':5000},'interval':300,'typhoon':False,'mode':'live','exhibit_control':{'mode':'follow','level':10,'interval':6},'simulation':{'cancel':0,'delay':0,'wind':2,'gust':4,'rain':0,'strait':4,'wave':1,'short':6,'visibility':10000,'ferry':0,'typhoon':False}}
KEYS=list(DEFAULT['weights']); LOCK=threading.RLock(); WAKE=threading.Event(); HISTORY=deque(maxlen=288); SNAP=None; LAST=None; UPDATING=False
ADMIN=os.getenv('ADMIN_TOKEN','')
import secrets,muse
mac_keys={}
mac_pending={}
mac_active=set()

def read_json(p,default):
    try:return json.loads(p.read_text(encoding='utf-8'))
    except (OSError,ValueError):return default

def write_json(p,obj):
    tmp=p.with_suffix('.tmp');tmp.write_text(json.dumps(obj,ensure_ascii=False),encoding='utf-8');tmp.replace(p)

def number(x,lo,hi):
    if isinstance(x,bool) or not isinstance(x,(int,float)) or not math.isfinite(x) or not lo<=x<=hi:raise ValueError('數值超出範圍')
    return x

def config_check(c):
    if 'strait' not in c['weights'] and 'visibility' in c['weights']:
        c={**c,'weights':{**dict.fromkeys(KEYS,0),**c['weights']},
           'limits':{**DEFAULT['limits'],**c['limits']},'simulation':{**DEFAULT['simulation'],**c['simulation']}}
    if 'visibility' not in c['weights'] or 'ferry' not in c['weights']:
        c={**c,'weights':DEFAULT['weights'].copy(),'limits':{**DEFAULT['limits'],**c['limits']},'simulation':{**DEFAULT['simulation'],**c['simulation']}}
    w={k:number(c['weights'][k],0,100) for k in KEYS}
    if abs(sum(w.values())-100)>1e-6:raise ValueError('權重總和必須為 100')
    lim={k:number(c['limits'][k],551 if k=='visibility' else 1,10000 if k=='visibility' else 500) for k in DEFAULT['limits']}
    iv=number(c['interval'],300,1800)
    if iv!=int(iv):raise ValueError('更新秒數須為整數')
    mode=c['mode'];
    if mode not in ('live','sim'):raise ValueError('模式錯誤')
    sim={k:number(c['simulation'][k],0,100 if k in ('cancel','delay','ferry') else 10000 if k=='visibility' else 1000) for k in KEYS}
    if type(c['typhoon']) is not bool or type(c['simulation']['typhoon']) is not bool:raise ValueError('颱風欄位錯誤')
    sim['typhoon']=c['simulation']['typhoon']
    ec=c.get('exhibit_control',{'mode':'follow','level':10,'interval':6})
    if not isinstance(ec,dict) or ec.get('mode') not in ('follow','manual','cycle'):raise ValueError('展演控制模式錯誤')
    exhibit={'mode':ec['mode'],'level':int(number(ec.get('level',10),1,10)),'interval':int(number(ec.get('interval',6),3,60))}
    return {'exhibit_control':exhibit,'saturation':number(c.get('saturation',65),0,100),'cloud':number(c.get('cloud',66),0,100),'roads':number(c.get('roads',1),0,1),'deck':number(c.get('deck',72),0,100),'sky':number(c.get('sky',65),0,100),'sea':number(c.get('sea',55),0,100),'weights':w,'limits':lim,'interval':int(iv),'mode':mode,'typhoon':c['typhoon'],'simulation':sim}
try:CONFIG=config_check(read_json(DATA/'config.json',DEFAULT))
except (ValueError,TypeError,KeyError):CONFIG=config_check(DEFAULT)

def forecasts():
    fields={}
    grid=wind.snapshot()['grid']
    if grid:fields['strait']=round(sum(math.hypot(*p) for p in grid)/len(grid),2)
    sea=marine.latest
    if sea and 0<=time.time()-sea['hour']<21600:
        cells=[x for x in sea['cells'] if x]
        if cells:
            fields.update(wave=round(sum(x[0] for x in cells)/len(cells),2),
                          short=round(sum(x[2] for x in cells)/len(cells),2))
    return fields

def compute(v,c):
    weights=c['weights']
    active=[k for k in KEYS if v.get(k) is not None]
    total=sum(weights[k] for k in active)
    if not total:return None
    losses={}
    for k in active:
        limit=c['limits'].get(k,100)
        ratio=min(1,max(0,v[k]/limit))
        if k=='visibility':ratio=1-min(1,max(0,(v[k]-550)/(limit-550)))
        if k=='short':
            ratio=(1-ratio)*min(1,v.get('wave',0)/2)
        losses[k]=round(weights[k]*ratio*100/total,3)
    raw=max(0,100-sum(losses.values()))
    score=min(9,math.floor(raw+.5)) if v.get('typhoon') else max(10,math.floor(raw+.5))
    return {'score':score,'level':min(10,score//10+1),'losses':losses,'raw':round(raw,2),
            'cap_applied':score!=math.floor(raw+.5),'active_weight':total}

def nowstr():return datetime.now(TZ).isoformat(timespec='seconds')

def state():
    with LOCK:
        c=json.loads(json.dumps(CONFIG)); snap=SNAP; last=LAST; history=list(HISTORY); updating=UPDATING
        images={str(i):f'/art/{i}?v={int(p.stat().st_mtime_ns)}' for i in range(1,11) if (p:=DATA/f'bridge-{i}.img').exists()}
    current=None; last_info=None
    if snap:
        values={k:v for k,v in snap['values'].items() if k not in ('strait','wave','short')}
        snap={**snap,'values':{**values,**forecasts()}}
    if snap and snap.get('ok'):
        try:
            age=(datetime.now(TZ)-datetime.fromisoformat(snap['fetched_at'])).total_seconds()
            if 0<=age<=max(900,2*c['interval']) and snap['fetched_at'][:10]==nowstr()[:10]:
                current=compute({**snap['values'],'typhoon':c['typhoon']},c)
        except (KeyError,ValueError,TypeError):pass
    if last:
        last_info={'fetched_at':last['fetched_at'],'result':compute({**last['values'],'typhoon':c['typhoon']},c)}
    if c['mode']=='sim':result=compute(c['simulation'],c);status='sim';values=c['simulation']
    else:result=current;status='live' if current is not None else 'unavailable';values={**(snap or {}).get('values',{}),'typhoon':c['typhoon']}
    return {'marine':marine.latest,'server_time':nowstr(),'config':c,'exhibit_control':c['exhibit_control'],'snapshot':snap,'last_valid':last_info,'result':result,'status':status,'values':values,'images':images,'history':history,'updating':updating,'admin_enabled':bool(ADMIN),'storage_note':'檔案儲存於伺服器 DATA_DIR；免費暫存主機重啟可能清除設定。'}

def collector():
    global SNAP,LAST,UPDATING
    while True:
        with LOCK:UPDATING=True
        try: result=build_live()
        except Exception as e:result={'ok':False,'values':{},'errors':['資料擷取例外：'+type(e).__name__]}
        result['values'].update(forecasts())
        result['fetched_at']=nowstr()
        with LOCK:
            SNAP=result
            if result.get('ok'):LAST=result
            r=compute({**result.get('values',{}),'typhoon':CONFIG['typhoon']},CONFIG) if result.get('ok') else None
            HISTORY.append({'time':result['fetched_at'],'ok':bool(r),'score':r['score'] if r else None,'errors':result.get('errors',[])})
            UPDATING=False; interval=CONFIG['interval']
        WAKE.wait(interval);WAKE.clear()

def image_type(b):
    if b.startswith((b'GIF87a',b'GIF89a')):return 'image/gif'
    if b.startswith(b'\x89PNG\r\n\x1a\n'):return 'image/png'
    if b.startswith(b'\xff\xd8\xff'):return 'image/jpeg'
    if b[:4]==b'RIFF' and b[8:12]==b'WEBP':return 'image/webp'
    return None

# One ephemeral, authenticated snapshot per preset. Never persist camera images.
cameras={}
mac_cameras={}
mapshots={}
AIR_LOCK=threading.Lock(); AIR_CACHE={'at':0,'payload':None}
def map_list():
    now=time.time_ns()//1000000
    with LOCK:
        for key,(stamp,_) in list(mapshots.items()):
            if now-stamp>=22000:del mapshots[key]
        return {k:v[0] for k,v in mapshots.items()}

def camera_list():
    now=time.time_ns()//1000000
    with LOCK:
        for key,(_,_,stamp,_) in list(cameras.items()):
            if now-stamp>=60000:del cameras[key]
        for i,v in list(mac_cameras.items()):
            if now-v[0]>=30000 and not v[3]:
                with Image.open(io.BytesIO(v[1])) as im:
                    buf=io.BytesIO(); im.convert('L').save(buf,'JPEG',quality=85)
                mac_cameras[i]=(v[0],buf.getvalue(),v[2],True)
        batch=muse.current()
        combined={**mac_cameras,**batch}
        rows=[{'i':key,'at':value[0],'stale':value[3]} for key,value in cameras.items() if key not in combined]
        rows += [{'i':i,'at':v[0],'revision':str(v[0])+('-gray' if v[3] else ''),'stale':v[3],'source':'live','credit':'Muse · 接收' if i in batch else 'Mac 本機 · 直播單幀','ttl':muse.STALE if i in batch else 60000} for i,v in combined.items()]
        return rows+[{'i':i,'at':v[0],'revision':v[2]+('-gray' if v[3] else ''),'stale':v[3],'source':v[4],'credit':snapshots.labels[i]+(' · 直播單幀' if v[4]=='live' else ' · 預覽圖')} for i,v in snapshots.current().items() if i not in cameras and i not in combined]

def prune_cameras():
    while True:
        time.sleep(2)
        camera_list()
        map_list()

# Short-lived, shared playback. Only the current note leaves the server.
NOTES=deque()
MAIL_OPEN=True
NEXT_SIDE='left'
SENDERS={}
def notes_status(now):
    while NOTES and NOTES[0]['end']<=now: NOTES.popleft()
    current=NOTES[0] if NOTES and NOTES[0]['start']<=now<NOTES[0]['start']+18 else None
    return {'active':MAIL_OPEN,'now':now,'total':len(NOTES),'current':current}

def accept_note(data,sender):
    global NEXT_SIDE
    if not isinstance(data,dict):raise ValueError
    paper=data.get('paper','sun')
    if paper not in ('sun','sea','dusk'):raise ValueError
    note={'paper':paper}
    for k,limit in (('from',12),('to',12),('message',64)):
        v=data.get(k)
        if not isinstance(v,str):raise ValueError
        v=' '.join(v.split())
        if not v or len(v)>limit or re.search(r'[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069\ud800-\udfff]',v):raise ValueError
        note[k]=v
    with LOCK:
        now=time.time()
        notes_status(now)
        if not MAIL_OPEN:return 403,{'error':'目前未開放留言。'}
        for k in list(SENDERS):
            if SENDERS[k]<=now:del SENDERS[k]
        if sender in SENDERS:return 429,{'error':'請稍候再寄出下一封留言。'}
        if len(NOTES)>=24:return 429,{'error':'目前排隊人數較多，請稍後再試。'}
        if any(all(n[k]==v for k,v in note.items()) for n in NOTES):
            return 409,{'error':'這封留言已經在佇列中。'}
        start=max(now+.5,NOTES[-1]['end'] if NOTES else 0)
        SENDERS[sender]=now+8
        NOTES.append(dict(note,start=start,end=start+24,side=NEXT_SIDE))
        NEXT_SIDE='right' if NEXT_SIDE=='left' else 'left'
        return 201,{'wait':math.ceil(start-now)}

class Handler(BaseHTTPRequestHandler):
    def send(self,code,body,typ='application/json; charset=utf-8',cache='no-store'):
        self.send_response(code);self.send_header('Content-Type',typ);self.send_header('Content-Length',str(len(body)));self.send_header('Cache-Control',cache);self.send_header('X-Content-Type-Options','nosniff');self.send_header('Referrer-Policy','strict-origin-when-cross-origin');self.send_header('X-Frame-Options','SAMEORIGIN');
        origin=self.headers.get('Origin','')
        if origin in ('https://taiwan-penghu-air-sea.onrender.com','http://localhost:3000','http://127.0.0.1:3000'):
            self.send_header('Access-Control-Allow-Origin',origin);self.send_header('Vary','Origin');self.send_header('Access-Control-Allow-Methods','GET, POST, OPTIONS');self.send_header('Access-Control-Allow-Headers','Authorization, Content-Type')
        self.end_headers()
        try:self.wfile.write(body)
        except (BrokenPipeError,ConnectionResetError):pass
    def js(self,code,obj):self.send(code,json.dumps(obj,ensure_ascii=False).encode())
    def do_OPTIONS(self):
        self.send(204,b'','text/plain; charset=utf-8')
    def do_GET(self):
        path=urlsplit(self.path).path
        if path in ('/archive','/archive/'):
            return self.send(200,(ROOT/'archive/index.html').read_bytes(),'text/html; charset=utf-8')
        if path=='/archive/versions.json' or re.fullmatch(r'/archive/shots/[0-9]{2,5}\.jpg',path):
            f=ROOT/path[1:]
            if not f.is_file():return self.js(404,{'error':'找不到紀錄'})
            return self.send(200,f.read_bytes(),'image/jpeg' if path.endswith('.jpg') else 'application/json','public, max-age=3600' if path.endswith('.jpg') else 'no-cache')
        if path=='/message':return self.send(200,(ROOT/'message.html').read_bytes(),'text/html; charset=utf-8')
        if path=='/message-qr.svg':return self.send(200,(ROOT/'message-qr.svg').read_bytes(),'image/svg+xml')
        if path=='/api/notes':
            with LOCK:status=notes_status(time.time())
            return self.js(200,status)
        if path=='/api/aircraft':
            # Server-side proxy: upstream ADS-B feeds do not provide browser CORS headers.
            with AIR_LOCK:
                if AIR_CACHE['payload'] is not None and time.time()-AIR_CACHE['at']<45:
                    return self.js(200,AIR_CACHE['payload'])
                aircraft={}; sources={'adsb.fi':0,'ADSB.lol':0}; errors=[]
                for source in sources:
                    try:
                        observed,rows=traffic.open_air(source)
                        sources[source]=len(rows)
                    except ValueError:
                        errors.append(source+' '+traffic.layers[source]['state'])
                        continue
                    for a in rows:
                        try:
                            hx=a['hex'];la=float(a['lat']);lo=float(a['lon']);ts=a['timestamp']
                            if not hx or not 21.5<=la<=26 or not 117.4<=lo<=122.5 or time.time()-ts>=240:continue
                            aircraft[hx]={'hex':hx,'flight':(a.get('flight') or hx).strip(),'lat':la,'lon':lo,'track':a.get('track'),'ts':ts,'alt_baro':a.get('alt_baro'),'gs':a.get('gs')}
                        except (TypeError,ValueError,KeyError):continue
                    if aircraft:break
                payload={'ok':bool(aircraft),'aircraft':list(aircraft.values()),'count':len(aircraft),'sources':sources,'errors':errors,'updated_at':nowstr(),'cached_seconds':45}
                AIR_CACHE.update(at=time.time(),payload=payload)
                return self.js(200,payload)
        source=re.fullmatch(r'/live/([0-9]|1[0-5])',path)
        if source:
            self.send_response(302)
            self.send_header('Location','https://www.youtube.com/watch?v='+snapshots.feeds[int(source[1])])
            self.send_header('Cache-Control','no-store')
            self.send_header('Referrer-Policy','no-referrer')
            self.send_header('Content-Length','0')
            self.end_headers()
            return
        if path in ('/bridge-mac-v3.zip','/bridge-mac-v3.1.zip'):
            buf=io.BytesIO()
            with zipfile.ZipFile(buf,'w',zipfile.ZIP_DEFLATED) as z:
                for name in ('capture.py','sources.json','start.command','README.txt'):
                    z.write(ROOT/'mac'/name,path[1:-4]+'/'+name)
            return self.send(200,buf.getvalue(),'application/zip')
        if path=='/api/muse/status':
            if not self.auth():return self.js(401,{'error':'請確認管理金鑰'})
            with LOCK:return self.js(200,{'rows':muse.status(),'server_time':nowstr()})
        muse_preview=re.fullmatch(r'/api/muse/preview/(0[0-9]|1[0-3])/([0-9]{13})[.]jpg',path)
        if muse_preview:
            if not self.auth():return self.js(401,{'error':'請確認管理金鑰'})
            i=int(muse_preview[1]);stamp=int(muse_preview[2])
            with LOCK:
                frame=muse.frames.get(i)
                data=frame['data'] if frame and frame['at']==stamp else None
            if data:
                with Image.open(io.BytesIO(data)) as im:
                    im.thumbnail((320,180));buf=io.BytesIO();im.convert('RGB').save(buf,'JPEG',quality=72,optimize=True)
                return self.send(200,buf.getvalue(),'image/jpeg','no-store')
            return self.js(404,{'error':'此張影像已更新或不存在'})
        if path=='/api/cameras':
            if CONFIG.get('deck',72) and 6 <= (time.gmtime(time.time()+28800).tm_hour) < 18 and not muse.frames:snapshots.demand()
            return self.js(200,camera_list())
        if path=='/api/cloud-status':return self.js(200,snapshots.report())
        cam=re.fullmatch(r'/camera/([0-9]|1[0-5])/([0-9]{13})[.]jpg',path)
        if cam:
            with LOCK:
                camera_list()
                local=muse.current().get(int(cam[1])) or mac_cameras.get(int(cam[1]))
                manual=None if local else cameras.get(int(cam[1]))
                shot=local or manual or snapshots.current().get(int(cam[1]))
            if shot and shot[0]==int(cam[2]) and (not manual or time.time()*1000-manual[2]<60000):
                return self.send(200,shot[1],'image/jpeg','private, max-age=86400, immutable' if local else 'no-store')
            return self.js(404,{'error':'離線'})
        if path=='/api/mapshots':return self.js(200,map_list())
        shot=re.fullmatch(r'/mapshots/(air|sea)/([0-9]{13})[.]jpg',path)
        if shot:
            with LOCK:
                entry=mapshots.get(shot[1]) if map_list().get(shot[1])==int(shot[2]) else None
            if entry:return self.send(200,entry[1],'image/jpeg')
            return self.js(404,{'error':'圖資已撤下或更新'})
        if path=='/api/traffic':return self.js(200,traffic.snapshot())
        if path=='/traffic.js':return self.send(200,(ROOT/'traffic.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/api/wind':return self.js(200,wind.snapshot())
        if path=='/sky.js':return self.send(200,(ROOT/'sky.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/api/roads':return self.js(200,imagery.current_roads())
        m=re.fullmatch(r'/road/(\d{1,2})/(\d+)[.]jpg',path)
        if m:
            shot=imagery.shots.get(int(m[1]))
            if shot and shot[0]==int(m[2]) and time.time()-shot[0]<60:return self.send(200,shot[2],'image/jpeg')
            return self.js(404,{'error':'expired'})
        if path=='/api/imagery' :return self.js(200,imagery.manifest())
        photo=re.fullmatch(r'/(cloud)/([0-9]{1,12})[.]jpg',path)
        if photo:
            i=int(photo[2])
            data=imagery.clouds.get(i)
            if data:return self.send(200,data,'image/jpeg','public, max-age=3600')
            return self.js(404,{'error':'frame unavailable'})
        if path=='/scene3d.js':return self.send(200,(ROOT/'scene3d.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/deck.js':return self.send(200,(ROOT/'deck.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/wind.js':return self.send(200,(ROOT/'wind.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/sea.js':return self.send(200,(ROOT/'sea.js').read_bytes(),'text/javascript; charset=utf-8')
        if path=='/api/state':return self.js(200,state())
        if path=='/health':return self.js(200,{'ok':True})
        if path in ('/','/index.html','/monitor','/admin','/exhibit'):
            rev=os.getenv('RENDER_GIT_COMMIT','')
            body=(ROOT/'index.html').read_bytes()
            if re.fullmatch('[0-9a-f]{40}',rev):
                body=body.replace(b'__RELEASE_SHA__',rev.encode(),1)
            return self.send(200,body,'text/html; charset=utf-8')
        m_asset=re.fullmatch(r'/assets/bridge-(0[1-9]|10)(\.gif|-poster\.png)',path)
        if m_asset:
            p=ROOT/path.lstrip('/')
            if p.exists():return self.send(200,p.read_bytes(),'image/gif' if m_asset[2]=='.gif' else 'image/png','public, max-age=86400')
            p=ROOT/'assets'/f'bridge-{m_asset[1]}.svg'
            if p.exists():return self.send(200,p.read_bytes(),'image/svg+xml','no-cache')
        if re.fullmatch(r'/assets/bridge-\d\d\.svg',path):
            p=ROOT/path.lstrip('/')
            if p.exists():return self.send(200,p.read_bytes(),'image/svg+xml','public, max-age=86400')
        m=re.fullmatch(r'/art/([1-9]|10)',path)
        if m:
            p=DATA/f'bridge-{m[1]}.img'
            if p.exists():
                b=p.read_bytes();typ=image_type(b)
                if typ:return self.send(200,b,typ)
        return self.js(404,{'error':'找不到頁面'})
    def auth(self):return bool(ADMIN) and hmac.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+ADMIN).encode())
    def body(self,maxlen):
        n=int(self.headers.get('Content-Length','0'))
        if not 0<=n<=maxlen:raise ValueError('檔案或請求過大')
        return self.rfile.read(n)
    def do_POST(self):
        global CONFIG,MAIL_OPEN
        path=urlsplit(self.path).path
        if path=='/api/notes':
            if self.headers.get_content_type()!='application/json' or self.headers.get('Sec-Fetch-Site','same-origin')=='cross-site':
                return self.js(403,{'error':'請由留言頁送出。'})
            try:
                sender=self.headers.get('CF-Connecting-IP') or self.headers.get('X-Forwarded-For',self.client_address[0]).split(',')[0].strip()
                return self.js(*accept_note(json.loads(self.body(2048)),sender))
            except (ValueError,UnicodeError,RecursionError):return self.js(400,{'error':'請填妥三個欄位，署名與收件人各限 12 字，內文限 64 字。'})
        if path=='/api/muse':
            if not self.auth():return self.js(401,{'error':'請確認管理金鑰'})
            try:
                req=json.loads(self.body(2048))
                if not isinstance(req,dict):raise ValueError()
                action=req.get('action')
                i=req.get('i')
                result={}
                with LOCK:
                    if action=='issue' and req.get('approved') is True:
                        result['key']=muse.issue(req.get('ids'))
                    elif action in ('pause','resume','preview') and type(i) is int and 0<=i<14:
                        if action=='pause':
                            muse.paused.add(i)
                            muse.frames.pop(i,None)
                        elif action=='resume':
                            muse.paused.discard(i)
                        elif i in muse.frames:
                            result['preview']=base64.b64encode(muse.frames[i]['data']).decode()
                    elif action!='status':raise ValueError()
                    result['rows']=muse.status()
                return self.js(200,result)
            except (ValueError,RecursionError):return self.js(400,{'error':'請確認授權與景點設定'})
        upload=re.fullmatch(r'/upload/(0[0-9]|1[0-3])',path)
        if upload:
            i=int(upload[1])
            auth=self.headers.get('Authorization','')
            with LOCK:
                if not muse.allowed(auth,i):return self.js(401,{'error':'請確認批次金鑰、授權範圍與暫停狀態'})
            if self.headers.get_content_type() not in ('image/jpeg','image/png','image/webp'):
                return self.js(415,{'error':'請直接傳送 JPEG、PNG 或 WebP'})
            if not muse.LIMIT.acquire(False):return self.js(503,{'error':'請錯開上傳時間'})
            try:
                self.connection.settimeout(12)
                raw=self.body(4000000)
                stamp=muse.now()
                data=muse.encode(raw)
                with LOCK:
                    if not muse.allowed(auth,i):return self.js(401,{'error':'授權已變更'})
                    reply=muse.accept(i,stamp,data)
                return self.js(*reply)
            except (ValueError,OSError,Image.DecompressionBombError,SyntaxError):
                return self.js(400,{'error':'無效圖片或超出 4 MB / 900 萬像素'})
            finally:muse.LIMIT.release()
        ctl=re.fullmatch(r'/api/mac-control/([0-9]|1[0-5])/(issue|status|publish|stop)',path)
        if ctl:
            if not self.auth():return self.js(401,{'error':'管理驗證失敗'})
            i,action=int(ctl[1]),ctl[2]
            with LOCK:
                if action in ('issue','stop'):
                    mac_keys.pop(i,None);mac_pending.pop(i,None)
                    mac_active.discard(i);mac_cameras.pop(i,None)
                    if action=='issue':
                        mac_keys[i]=secrets.token_urlsafe(32)
                        return self.js(200,{'key':mac_keys[i]})
                    return self.js(200,{'state':'已回復原來源'})
                v=mac_pending.get(i)
                if not v:return self.js(200,{'state':'尚未收到本機影像'})
                stamp,data,count=v
                age=int(time.time()*1000)-stamp
                if action=='publish':
                    if count<3 or age>=15000:return self.js(409,{'error':'請先連續收到三張約 10 秒間隔的新影像'})
                    mac_active.add(i);mac_cameras[i]=(stamp,data,stamp,False)
                return self.js(200,{'state':('展演中' if i in mac_active else '測試中')+' · '+str(count)+' 張 · '+str(age//1000)+' 秒前','preview':base64.b64encode(data).decode(),'stale':age>=30000})
        local=re.fullmatch(r'/api/mac-camera/([0-9]|1[0-5])/([0-9]{13})',path)
        if local:
            i,stamp=map(int,local.groups())
            key=mac_keys.get(i)
            if not key or not hmac.compare_digest(self.headers.get('Authorization','').encode(),('Bearer '+key).encode()):return self.js(401,{'error':'影像金鑰錯誤'})
            try:
                if not -3000<=time.time()*1000-stamp<30000:raise ValueError('影像時間錯誤')
                data=self.body(1500000)
                with Image.open(io.BytesIO(data),formats=['JPEG']) as im:
                    if im.size!=(1280,720):raise ValueError('需 1280 × 720 JPEG')
                    buf=io.BytesIO(); im.convert('RGB').save(buf,'JPEG',quality=85)
                with LOCK:
                    prev,old,count=mac_pending.get(i,(0,None,0))
                    if key!=mac_keys.get(i) or stamp<=prev or time.time()*1000-stamp>=30000:raise ValueError()
                    if old==buf.getvalue():return self.js(409,{'error':'重複畫面'})
                    count=count+1 if 6000<=stamp-prev<=15000 else 1
                    mac_pending[i]=(stamp,buf.getvalue(),count)
                    if i in mac_active:mac_cameras[i]=(stamp,buf.getvalue(),stamp,False)
                return self.js(200,{'ok':True})
            except (ValueError,OSError,Image.DecompressionBombError):return self.js(400,{'error':'無效影像或時間'})
        if not self.auth():return self.js(401,{'error':'管理金鑰未設定或不正確'})
        try:
            if path in ('/api/archive','/api/archive/zip'):
                records=[]
                for name in sorted(os.environ):
                    if re.fullmatch('BRIDGE_AUTHOR_[0-9]{8}(_[0-9]+)?',name):
                        records.extend(json.loads(zlib.decompress(base64.b64decode(os.environ[name]))))
                if not records:return self.js(503,{'error':'原文資料尚未載入'})
                if path=='/api/archive':return self.js(200,records)
                out=io.BytesIO()
                with zipfile.ZipFile(out,'w') as z:
                    z.writestr('author.json',json.dumps(records,ensure_ascii=False,indent=2))
                    z.writestr('author.txt','\n\n'.join(f'[{n:03d}]\n{line}' for n,line in enumerate(records,1)))
                    z.write(ROOT/'archive/versions.json','versions.json')
                    z.write(ROOT/'archive/README.txt','README.txt')
                    for shot in sorted((ROOT/'archive/shots').glob('*.jpg')):
                        z.write(shot,'shots/'+shot.name)
                return self.send(200,out.getvalue(),'application/zip')
            if path in ('/api/notes/open','/api/notes/close','/api/notes/skip'):
                expected=json.loads(self.body(256)).get('start') if path.endswith('/skip') else None
                with LOCK:
                    current=notes_status(time.time())['current']
                    if path.endswith('/skip'):
                        if current and current['start']==expected:
                            NOTES.popleft()
                            for i,n in enumerate(NOTES):
                                n['start']=time.time()+.5+i*24
                                n['end']=n['start']+24
                    else:
                        MAIL_OPEN=path.endswith('/open')
                        if not MAIL_OPEN:NOTES.clear();SENDERS.clear()
                    status=notes_status(time.time())
                return self.js(200,status)
            cloud=re.fullmatch(r'/api/cloud/([0-9]|1[0-5])/(start|stop)',path)
            if cloud:
                snapshots.toggle(int(cloud[1]),cloud[2]=='start')
                return self.js(200,{'ok':True})
            hold=re.fullmatch(r'/api/camera/([0-9]|1[0-5])/hold/([0-9]{13})',path)
            if hold:
                with LOCK:
                    i=int(hold[1])
                    v=cameras.get(i)
                    now=time.time_ns()//1000000
                    if not v or v[0]!=int(hold[2]) or now-v[2]>=60000:
                        return self.js(404,{'error':'此截圖已撤下'})
                    data=v[1]
                    if not v[3]:
                        with Image.open(io.BytesIO(data)) as im:
                            buf=io.BytesIO()
                            im.convert('L').save(buf,'JPEG',quality=85)
                            data=buf.getvalue()
                    cameras[i]=(v[0],data,now,True)
                return self.js(200,{'ok':True})
            cam=re.fullmatch(r'/api/camera/([0-9]|1[0-5])/(stop|[0-9]{13})',path)
            chart=re.fullmatch(r'/api/mapshots/(air|sea)/(stop|[0-9]{13})',path)
            if cam or chart:
                store=mapshots if chart else cameras
                cam=chart or cam
                i=cam[1] if chart else int(cam[1])
                if cam[2]=='stop':
                    with LOCK:store.pop(i,None)
                    return self.js(200,{'ok':True})
                stamp=int(cam[2])
                data=self.body(1500000)
                if not data.startswith(b'\xff\xd8\xff'):raise ValueError('需 JPEG 截圖')
                try:
                    with Image.open(io.BytesIO(data),formats=['JPEG']) as im:
                        if im.size!=(1280,720):raise ValueError('需 1280 × 720 截圖')
                        buf=io.BytesIO()
                        rgb=im.convert('RGB')
                        rgb.info.clear()
                        rgb.save(buf,'JPEG',quality=85)
                except (Image.DecompressionBombError,OSError):raise ValueError('無效的截圖')
                with LOCK:
                    if not -3000<=time.time()*1000-stamp<(22000 if chart else 60000) or stamp<=store.get(i,(0,))[0]:
                        raise ValueError('影像過期或時間錯誤')
                    store[i]=(stamp,buf.getvalue()) if chart else (stamp,buf.getvalue(),stamp,False)
                return self.js(200,{'ok':True})
            if path=='/api/config':
                c=config_check(json.loads(self.body(32768)))
                with LOCK:write_json(DATA/'config.json',c);CONFIG=c
                return self.js(200,{'ok':True})
            if path=='/api/refresh':
                with LOCK:
                    if UPDATING:return self.js(200,{'ok':True,'message':'資料擷取進行中'})
                    if SNAP and (datetime.now(TZ)-datetime.fromisoformat(SNAP['fetched_at'])).total_seconds()<60:return self.js(429,{'error':'請至少間隔 60 秒再擷取'})
                WAKE.set();return self.js(202,{'ok':True,'message':'已排入擷取'})
            m=re.fullmatch(r'/api/art/([1-9]|10)',path)
            if m:
                b=self.body(8*1024*1024);p=DATA/f'bridge-{m[1]}.img'
                with LOCK:
                    if not b:p.unlink(missing_ok=True)
                    elif image_type(b):
                        tmp=p.with_suffix('.tmp');tmp.write_bytes(b);tmp.replace(p)
                    else:raise ValueError('僅接受 PNG、JPEG、WebP、GIF')
                return self.js(200,{'ok':True})
            return self.js(404,{'error':'找不到功能'})
        except (ValueError,TypeError,KeyError,UnicodeDecodeError) as e:return self.js(400,{'error':str(e)[:160]})
        except OSError:return self.js(500,{'error':'伺服器儲存失敗'})

if __name__=='__main__':
    traffic.start()
    threading.Thread(target=snapshots.collect,daemon=True).start()
    threading.Thread(target=prune_cameras,daemon=True).start()
    threading.Thread(target=imagery.satellite,daemon=True).start()
    threading.Thread(target=wind.collect,daemon=True).start()
    threading.Thread(target=marine.collect,daemon=True).start()
    threading.Thread(target=collector,daemon=True).start()
    port=int(os.getenv('PORT','8765'));host=os.getenv('HOST','0.0.0.0')
    print(f'Bridge V2 listening {host}:{port}',flush=True)
    ThreadingHTTPServer((host,port),Handler).serve_forever()
