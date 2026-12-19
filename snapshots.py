"""On-demand public live preview sampler. No files or user-supplied URLs."""
import hashlib,io,re,time,threading
from email.utils import parsedate_to_datetime
from urllib.error import HTTPError
from urllib.request import Request,urlopen
from concurrent.futures import ThreadPoolExecutor
from PIL import Image,ImageStat

feeds={1:'EhS2ixdDXSY',2:'CAZ-CbzrIs0',3:'qH3ov5Wez8c',4:'AFhDLutdwAc',10:'bEaNjS7xCJ0'}
labels={1:'澎管處',2:'澎管處',3:'澎管處',4:'國家海洋研究院',5:'澎管處',8:'澎管處',10:'海洋國家公園管理處'}
lock=threading.RLock()
active=threading.Event()
until=0
latest={}
status={}
samples={}
disabled=set()

def demand():
    global until
    until=time.monotonic()+75
    active.set()

def current():
    with lock:
        return {i:v for i,v in latest.items() if time.time()*1000-v[0]<60000 and i not in disabled}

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
            if stamp and not -2<=now-stamp<60:return '圖檔已過期'
            if not prev or now-prev[0]>50:return '比對第一張'
            if digest==prev[1]:return '畫面未變'
            if stamp and prev[2] and stamp<=prev[2]:return '時間未前進'
            if not stamp:return '缺少影像時間'
            buf=io.BytesIO()
            im.save(buf,'JPEG',quality=85)
            latest[i]=(int(min(now,stamp)*1000),buf.getvalue())
            return '已更新'

def sample(pair):
    i,video=pair
    with lock:
        if i in disabled:return
    try:
        data,modified=get('https://i.ytimg.com/vi/'+video+'/hqdefault_live.jpg',600000)
        msg=evaluate(i,data,modified)
    except HTTPError as e:msg='HTTP '+str(e.code)
    except Exception as e:msg=type(e).__name__
    with lock:status[i]=msg

def discover():
    for i,uid,place in [(5,30101,'菓葉'),(8,30097,'內垵'),(3,24232,'摩西分海'),(1,30099,'南海')]:
        try:
            html=get('https://www.taiwan.net.tw/m1.aspx?keystring=10016&sNo=0042331&uid='+str(uid),1000000)[0].decode('utf8','ignore')
            ids=set(re.findall(r'(?:youtube(?:-nocookie)?\.com/(?:embed/|watch\?v=)|youtu\.be/)([\w-]{11})',html))
            if place in html[:3000] and len(ids)==1:
                with lock:feeds[i]=ids.pop()
            print('Penghu catalog',i,len(ids),feeds.get(i),flush=True)
        except Exception as e:print('Penghu catalog',i,type(e).__name__,flush=True)

def collect():
    demand()  # Two startup comparisons even before the first visitor.
    active.wait()
    threading.Thread(target=discover,daemon=True).start()
    with ThreadPoolExecutor(max_workers=2) as pool:
        while True:
            active.wait()
            active.clear()
            while time.monotonic()<until:
                start=time.monotonic()
                with lock:jobs=list(feeds.items())
                list(pool.map(sample,jobs))
                print('Penghu frame',report(),list(current()),flush=True)
                time.sleep(max(5,30-(time.monotonic()-start)))
