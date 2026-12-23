"""Scoped Muse credentials and latest-frame gate. Caller serializes state with LOCK."""
import base64, hashlib, hmac, io, os, re, secrets, threading, time
from PIL import Image, ImageOps

SECRET = os.getenv('MUSE_SIGNING_KEY', '').encode()
LIMIT = threading.BoundedSemaphore(2)
frames = {}
paused = set()
selected = None
STALE = 240000

def now():
    return time.time_ns() // 1000000

def sign(payload):
    return hmac.new(SECRET, payload.encode(), hashlib.sha256).hexdigest()

def issue(ids):
    global selected
    if len(SECRET) < 32 or not isinstance(ids, list) or not ids or any(
            type(i) is not int or not 0 <= i < 14 for i in ids):
        raise ValueError('請選擇已授權的景點，並確認已設定簽署金鑰')
    payload = 'm1.%04x.%s' % (sum(1 << i for i in set(ids)), secrets.token_hex(12))
    selected = payload
    paused.clear()
    for i in set(frames)-set(ids):
        del frames[i]
    return payload + '.' + sign(payload)

def allowed(auth, i):
    m = re.fullmatch(r'Bearer (m1\.([0-9a-f]{4})\.[0-9a-f]{24})\.([0-9a-f]{64})', auth)
    if not m or len(SECRET)<32 or not hmac.compare_digest(m[3], sign(m[1])):
        return False
    return bool((selected is None or selected == m[1]) and int(m[2],16)&(1<<i) and i not in paused)

def status():
    rows = []
    for i in range(14):
        f = frames.get(i)
        rows.append(dict(i=i, paused=i in paused, at=f['at'] if f else None,
                         age=max(0,(now()-f['at'])//1000) if f else None,
                         count=f['count'] if f else 0, live=bool(f and f['live'])))
    return rows

def encode(data):
    with Image.open(io.BytesIO(data),formats=['JPEG','PNG','WEBP']) as im:
        if im.width*im.height>9000000 or min(im.size)<100 or getattr(im,'is_animated',False):
            raise ValueError()
        frame = ImageOps.fit(ImageOps.exif_transpose(im).convert('RGB'),(640,360))
        buf = io.BytesIO()
        for quality in (65,50,35,25,15,8):
            buf.seek(0); buf.truncate()
            frame.save(buf,'JPEG',quality=quality,optimize=True)
            if buf.tell()<=15000:break
        return buf.getvalue()

def accept(i, stamp, data):
    prev = frames.get(i)
    delta = stamp-prev['at'] if prev else 0
    digest = hashlib.sha256(data).digest()
    if prev and (delta<=0 or prev['digest']==digest):
        return 409,dict(error='重複或過期影像')
    count = prev['count']+1 if 60000<=delta<=150000 else 1
    live = count>=3 or bool(prev and prev['live'])
    frames[i]=dict(at=stamp,data=data,digest=digest,count=count,live=live,gray=False)
    return 200,dict(ok=True,i=i,count=count,live=live,at=stamp)

def current():
    out={}
    for i,f in frames.items():
        if not f['live']:
            continue
        if not f['gray'] and now()-f['at']>=STALE:
            with Image.open(io.BytesIO(f['data'])) as im:
                buf=io.BytesIO()
                im.convert('L').save(buf,'JPEG',quality=85)
                f.update(gray=True,data=buf.getvalue())
        out[i]=(f['at'],f['data'],f['at'],f['gray'])
    return out
