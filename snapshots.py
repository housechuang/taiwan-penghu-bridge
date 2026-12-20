"""On-demand public live preview sampler. No files or user-supplied URLs."""
import hashlib,io,time,threading
from urllib.error import HTTPError
from urllib.request import Request,urlopen
from concurrent.futures import ThreadPoolExecutor
from PIL import Image, ImageStat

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
lock=threading.RLock()
active=threading.Event()
until=0
latest={}
samples={}
status={}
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
            samples.pop(i,None)
            latest.pop(i,None)

def report():
    with lock:
        return {i:('已暫停' if i in disabled else status.get(i,'等待檢查')) for i in feeds}

def get(url,limit):
    req=Request(url,headers={'User-Agent':'TaiwanPenghuBridge/2.17 (+https://taiwan-penghu-bridge.onrender.com/)','Cache-Control':'no-cache'})
    with urlopen(req,timeout=6) as r:
        data=r.read(limit+1)
        if len(data)>limit:raise ValueError()
        return data

def evaluate(i,data):
    with Image.open(io.BytesIO(data),formats=['JPEG']) as im:
        if im.width<320 or im.height<180 or im.width*im.height>3000000:return '無有效尺寸'
        im=im.convert('RGB')
        small=im.resize((96,54)).convert('L')
        if small.getextrema()[1]<5:return '黑畫面'
        buf=io.BytesIO()
        im.save(buf,'JPEG',quality=85)
        jpg=buf.getvalue()
        now=time.time()
        revision=hashlib.sha256(jpg).hexdigest()[:24]
        # Penghu outdoor cameras only. Exclude letterboxing and bright edges.
        hour=(now/3600+8)%24
        daylight=False
        if i!=0 and (hour>=20 or hour<5):
            sky=ImageStat.Stat(small.crop((10,10,86,25))).median[0]
            center=ImageStat.Stat(small.crop((10,10,86,43))).median[0]
            daylight=sky>=115 and center>=85
        with lock:
            if i in disabled:return '已暫停'
            previous=samples.get(i)
            samples[i]=(now,revision)
            if daylight:
                latest.pop(i,None)
                return '夜間疑似日景'
            if not previous or not 0<=now-previous[0]<60:
                latest.pop(i,None)
                return '等待預覽更新'
            if previous[1]==revision:
                return '預覽未變'
            latest[i]=(int(now*1000),jpg,revision)
            return '擷取成功'

def sample(pair):
    i,video=pair
    with lock:
        if i in disabled:return
    try:
        data=get('https://i.ytimg.com/vi/'+video+'/hqdefault_live.jpg?t='+str(int(time.time()//25)),600000)
        msg=evaluate(i,data)
    except HTTPError as e:msg='HTTP '+str(e.code)
    except Exception as e:msg=type(e).__name__
    with lock:status[i]=msg

def collect():
    demand()  # Fetch previews even before the first visitor.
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
