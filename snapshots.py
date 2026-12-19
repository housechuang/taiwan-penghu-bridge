"""On-demand public live preview sampler. No files or user-supplied URLs."""
import hashlib,io,time,threading
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError
from urllib.request import Request,urlopen
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageStat

# tw.live/travel/penghu/ public player IDs, indexed by stable deck slot.
feeds={
    0:'C6V5SLvLHVo',  # 澎湖機場候補櫃檯 · RIGDDp48PsU
    1:'EhS2ixdDXSY',  # 南海遊客中心碼頭 · nanhaifloatingpier
    2:'UOZdA4M4Lng',  # 七美南滬港碼頭 · qimeipier
    3:'YNCc2Xb3Ahk',  # 北寮奎壁山摩西分海 · beiliaoscenicarea
    4:'AFhDLutdwAc',  # 澎湖觀音亭海灣 B · penghuguanyintingbay
    5:'-bv8pG-vk1Y',  # 菓葉觀日樓 · guoyesunrise
    6:'nrUk484kIxc',  # 隘門沙灘 · aimenbeach
    7:'sJ7NWs2uK_I',  # 澎湖青灣 · gjhyyjyphqw2
    8:'T9QS6Y4i-9k',  # 內垵遊憩區 · neianbeach
    9:'tJSJMfxfivY',  # 澎湖觀音亭 · phgytqj
    10:'bEaNjS7xCJ0',  # 澎湖東嶼坪嶼 · dongyuping
    11:'cT8osP-vYps',  # 隘門沙灘海象 · penghuaimen
    12:'dHyIphM2vo8',  # 鎖港海灣 · gjhyyjysghw
    13:'fSE1qhkmadU',  # 澎湖觀音亭海灣 A · gjhyyjyphgythw1
} 
labels={i:'tw.live 澎湖 · YouTube' for i in feeds}
recent={}
lock=threading.RLock()
active=threading.Event()
until=0
latest={}
status={}
samples={}
disabled=set()

def demand():
    global until
    until=time.monotonic()+140
    active.set()

def current():
    with lock:
        for i,v in list(latest.items()):
            if time.time()*1000-v[0]>=60000 or i in disabled:latest.pop(i,None)
        return latest.copy()

def toggle(i,enable):
    with lock:
        if enable:disabled.discard(i)
        else:
            disabled.add(i)
            latest.pop(i,None)
            samples.pop(i,None)

def report():
    with lock:
        return {i:('已暫停' if i in disabled else status.get(i,'等待檢查')) for i in feeds}

def get(url,limit):
    req=Request(url,headers={'User-Agent':'TaiwanPenghuBridge/2.15 (+https://taiwan-penghu-bridge.onrender.com/)','Cache-Control':'no-cache'})
    with urlopen(req,timeout=6) as r:
        data=r.read(limit+1)
        if len(data)>limit:raise ValueError()
        if int(r.headers.get('Age','0'))>=60:raise ValueError('stale')
        return data,r.headers.get('Last-Modified')

def evaluate(i,data,modified):
    with Image.open(io.BytesIO(data),formats=['JPEG']) as im:
        if im.width<320 or im.height<180 or im.width*im.height>3000000:return '無有效尺寸'
        im=im.convert('RGB')
        small=im.resize((96,54)).convert('L')
        if ImageStat.Stat(small).stddev[0]<5:return '空白畫面'
        digest=hashlib.sha256(small.tobytes()).digest()
        now=time.time()
        stamp=parsedate_to_datetime(modified).timestamp() if modified else None
        with lock:
            if i in disabled:return '已暫停'
            prev=samples.get(i)
            samples[i]=(now,digest,stamp)
            history=recent.setdefault(i,[])
            seen=digest in history
            if not seen:history[:]=history[-7:]+[digest]
            if stamp and not -2<=now-stamp<60:return '圖檔已過期'
            if not prev or now-prev[0]>50:return '比對第一張'
            if digest==prev[1]:return '畫面未變'
            if stamp and prev[2] and stamp<=prev[2]:return '時間未前進'
            if seen:return '重複畫面'
            # Some live previews omit Last-Modified. Only report the retrieval
            # time of a newly observed frame, never claim a camera exposure time.
            buf=io.BytesIO()
            im.save(buf,'JPEG',quality=85)
            latest[i]=(int(min(now,stamp or now)*1000),buf.getvalue())
            return '已更新'

def sample(pair):
    i,video=pair
    with lock:
        if i in disabled:return
    try:
        data,modified=get('https://i.ytimg.com/vi/'+video+'/hqdefault_live.jpg?t='+str(int(time.time()//25)),600000)
        msg=evaluate(i,data,modified)
    except HTTPError as e:msg='HTTP '+str(e.code)
    except Exception as e:msg=type(e).__name__
    with lock:status[i]=msg

def collect():
    demand()  # Startup comparisons even before the first visitor.
    active.wait()
    with ThreadPoolExecutor(max_workers=2) as pool:
        while True:
            active.wait()
            active.clear()
            while time.monotonic()<until:
                start=time.monotonic()
                with lock:jobs=list(feeds.items())
                list(pool.map(sample,jobs))
                print('Penghu frame',report(),list(current()),flush=True)
                time.sleep(max(5,25-(time.monotonic()-start)))
