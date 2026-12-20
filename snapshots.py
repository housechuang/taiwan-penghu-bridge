"""One in-memory JPEG per public live stream. Live frame first, then a clearly labelled preview."""
import hashlib,io,time,threading,subprocess,sys,shutil
from urllib.request import Request,urlopen
from urllib.parse import urlsplit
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
    14:'ZcO5dbciNU4',  # 北寮風景區
    15:'Cf9-LmoOgz0',  # 澎湖天后宮正殿
}
labels={i:('YouTube' if i in (14,15) else 'tw.live 澎湖 · YouTube') for i in feeds}
lock=threading.RLock()
active=threading.Event()
until=0
latest={}
streams={}
last_live={}
seen_preview={}
preview_status={}
preview_due={i:0 for i in feeds}
generation={i:0 for i in feeds}
due={i:0 for i in feeds}
failures={}
status={}
disabled={14,15}  # additional sources need explicit activation

def demand():
    global until
    until=time.monotonic()+140
    active.set()

def current():
    with lock:
        now=time.time()*1000
        for i,v in list(latest.items()):
            if now-v[0]>=60000 and not v[3]:
                fade(i)
                status[i]='超過 60 秒未更新'
        return latest.copy()

def fade(i):
    with lock:
        v=latest.get(i)
        if v and not v[3]:
            with Image.open(io.BytesIO(v[1])) as im:
                buf=io.BytesIO()
                im.convert('L').save(buf,'JPEG',quality=85)
            latest[i]=(v[0],buf.getvalue(),v[2],True,v[4])

def toggle(i,enable):
    with lock:
        if enable:
            disabled.discard(i)
            due[i]=preview_due[i]=0
            failures.pop(i,None)
        else:
            disabled.add(i)
            generation[i]+=1
            for d in (streams,latest,status,last_live,seen_preview,preview_status):d.pop(i,None)

def report():
    with lock:
        current()
        return {i:('已暫停' if i in disabled else ' · '.join(filter(None,[status.get(i,'等待直播'),preview_status.get(i)]))) for i in feeds}

class Offline(Exception):pass

def resolve(video):
    # Only configured video IDs. Never print the signed manifest or extractor logs.
    cmd=[sys.executable,'-m','yt_dlp','--ignore-config','--no-cache-dir',
         '--no-playlist','--no-progress','--socket-timeout','7','--retries','0',
         '--extractor-retries','0','--match-filter','is_live',
         '-f','best[protocol^=m3u8][height<=480]/worst[protocol^=m3u8]',
         '--print','%(live_status)s %(url)s']
    if shutil.which('node'):cmd+=['--js-runtimes','node']
    r=subprocess.run(cmd+['https://www.youtube.com/watch?v='+video],
                     capture_output=True,timeout=22)
    if r.returncode:
        err=r.stderr.lower()
        if b'sign in' in err or b'bot' in err:raise Offline('來源要求驗證')
        if b'timed out' in err:raise Offline('解析逾時')
        if b'not live' in err or b'ended' in err:raise Offline('未直播')
        if b'not available' in err:raise Offline('無可用直播格式')
        raise Offline('串流解析失敗')
    state,_,url=r.stdout.decode().strip().partition(' ')
    if state!='is_live':raise Offline('未直播')
    u=urlsplit(url)
    if u.scheme!='https' or not (u.hostname or '').endswith(('.googlevideo.com','.youtube.com')):
        raise Offline('無有效播放清單')
    return url

def capture(url):
    import imageio_ffmpeg
    cmd=[imageio_ffmpeg.get_ffmpeg_exe(),'-nostdin','-loglevel','error',
         '-protocol_whitelist','https,tls,tcp,crypto','-rw_timeout','7000000',
         '-analyzeduration','150000','-probesize','65536','-live_start_index','-1','-threads','1','-i',url,'-an','-sn','-dn',
         '-map','0:v:0','-frames:v','1','-vf','scale=640:360:force_original_aspect_ratio=increase,crop=640:360',
         '-threads','1','-c:v','mjpeg','-q:v','3','-f','image2pipe','pipe:1']
    r=subprocess.run(cmd,timeout=13,stdout=subprocess.PIPE,stderr=subprocess.DEVNULL)
    if r.returncode or not r.stdout:raise Offline('取幀失敗')
    return r.stdout

def inspect_frame(i,data):
    with Image.open(io.BytesIO(data),formats=['JPEG']) as im:
        if im.width<320 or im.height<180 or im.width*im.height>3000000:raise Offline('無有效尺寸')
        small=im.resize((96,54)).convert('L')
        if small.getextrema()[1]<5:raise Offline('黑畫面')
        hour=(time.time()/3600+8)%24
        sky=ImageStat.Stat(small.crop((10,10,86,25))).median[0]
        center=ImageStat.Stat(small.crop((10,10,86,43))).median[0]
        mismatch=i!=0 and (((hour>=20 or hour<5) and sky>=115 and center>=85)
                          or (8<=hour<17 and sky<35 and center<45))
        return hashlib.sha256(im.convert('RGB').tobytes()).hexdigest()[:24],mismatch

def evaluate(i,data):
    revision,mismatch=inspect_frame(i,data)
    if mismatch:return '日夜不符'
    if i in disabled:return '已暫停'
    if last_live.get(i)==revision:return '畫面未變'
    last_live[i]=revision
    latest[i]=(int(time.time()*1000),data,revision,False,'live')
    preview_status.pop(i,None)
    return '擷取成功'

def live_ready(i):
    v=latest.get(i)
    return v and v[4]=='live' and not v[3] and time.time()*1000-v[0]<60000

def preview(i):
    with lock:
        if i in disabled or live_ready(i):return
        gen=generation[i]
    try:
        url='https://i.ytimg.com/vi/'+feeds[i]+'/hqdefault_live.jpg?t='+str(int(time.time()//25))
        with urlopen(Request(url,headers={'Cache-Control':'no-cache'}),timeout=6) as r:
            data=r.read(600001)
        if len(data)>600000:raise Offline('預覽過大')
        revision,mismatch=inspect_frame(i,data)
        with lock:
            if gen!=generation[i] or i in disabled or live_ready(i):return
            now=time.time()
            old=seen_preview.get(i)
            seen_preview[i]=(now,revision)
            reason=('日夜不符' if mismatch else '等待比對' if not old or now-old[0]>=60
                    else '未變' if old[1]==revision else '')
            v=latest.get(i)
            if v and v[4]=='preview' and v[2]==revision:
                fade(i)
            else:
                latest[i]=(int(now*1000),data,revision,False,'preview')
                if reason:fade(i)
            preview_status[i]='預覽'+(reason or '已更新')
    except Exception:
        with lock:
            if gen!=generation[i] or live_ready(i):return
            fade(i)
            preview_status[i]='預覽無法讀取'

def sample(i):
    with lock:
        if i in disabled:return
        gen=generation[i]
        expires,url=streams.get(i,(0,None))
        if not latest.get(i):status[i]='解析直播中'
    try:
        if expires<=time.monotonic():
            url=resolve(feeds[i])
            with lock:
                if gen!=generation[i]:return
                streams[i]=(time.monotonic()+900,url)
        data=capture(url)
        with lock:
            if gen!=generation[i]:return
            msg=evaluate(i,data)
    except Offline as exc:msg=str(exc)
    except subprocess.TimeoutExpired:msg='串流逾時'
    except Exception:msg='無法擷取直播'
    with lock:
        if gen!=generation[i]:return
        status[i]=msg
        if msg=='擷取成功':
            failures[i]=0
            delay=25
        else:
            if i in latest and latest[i][4]=='live':
                fade(i)
                preview_due[i]=0
            if msg!='畫面未變':streams.pop(i,None)
            failures[i]=min(4,failures.get(i,0)+1)
            delay=25 if msg=='畫面未變' else 30*2**(failures[i]-1)
        due[i]=time.monotonic()+delay

def collect():
    # Keep slow or inaccessible sources from holding up the entire rotation.
    running={}
    checks={}
    with ThreadPoolExecutor(max_workers=2) as pool, ThreadPoolExecutor(max_workers=2) as previews:
        while True:
            active.wait()
            active.clear()
            while time.monotonic()<until:
                with lock:
                    checks={i:f for i,f in checks.items() if not f.done()}
                    for i in feeds:
                        if i not in disabled and i not in checks and not live_ready(i) and preview_due[i]<=time.monotonic():
                            preview_due[i]=time.monotonic()+25
                            checks[i]=previews.submit(preview,i)
                    running={i:f for i,f in running.items() if not f.done()}
                    ready=[i for i in feeds if i not in disabled and i not in running and due[i]<=time.monotonic()]
                    ready.sort(key=lambda i:(i not in streams,due[i]))
                    for i in ready[:2-len(running)]:running[i]=pool.submit(sample,i)
                time.sleep(1)
