"""Official data source adapters. Python standard library only."""
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
from html.parser import HTMLParser
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.parse import urlencode, urlsplit
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone, timedelta
import json, re, os, time, threading, webbrowser
BASE=Path(__file__).resolve().parent
TZ=timezone(timedelta(hours=8))
ARR='https://www.mkport.gov.tw/Flight/moreArrival.aspx?1=1&MenuID=5F8C5942FDC5D1C4'
DEP='https://www.mkport.gov.tw/Flight/moreDeparture.aspx?1=1&MenuID=059C94DDF3E4E522'
CWA='https://opendata.cwa.gov.tw'
MAINLAND={'TSA','RMQ','CYI','TNN','KHH','TPE','HUN','TTT','PIF','HSZ'}

def get(url):
    with urlopen(Request(url,headers={'User-Agent':'Mozilla/5.0 (Taiwan-Penghu art prototype; educational use)','Accept':'*/*'}),timeout=15) as response:
        return response.read().decode(response.headers.get_content_charset() or 'utf-8',errors='replace')

class Rows(HTMLParser):
    def __init__(self):super().__init__();self.rows=[];self.row=None;self.cell=None
    def handle_starttag(self,tag,attrs):
        if tag=='tr':self.row=[]
        elif tag in ('td','th') and self.row is not None:self.cell=[]
    def handle_data(self,data):
        if self.cell is not None:self.cell.append(data)
    def handle_endtag(self,tag):
        if tag in ('td','th') and self.cell is not None:
            if self.row is not None:self.row.append(' '.join(''.join(self.cell).split()))
            self.cell=None
        elif tag=='tr' and self.row is not None:
            self.rows.append(self.row);self.row=None;self.cell=None

def minutes(text):
    m=re.search(r'(?<!\d)([01]?\d|2[0-3]):([0-5]\d)(?!\d)',text)
    return int(m[1])*60+int(m[2]) if m else None

def flight_stats(raw,arrival,now):
    parser=Rows();parser.feed(raw);eligible=cancel=delay=unknown=matched=0;keys=set()
    rows=[]
    for row in parser.rows:
        if len(row)<(9 if arrival else 7):continue
        if not any(re.search(r'(?<![A-Z])'+code+r'(?![A-Z])',row[2],re.I) for code in MAINLAND):continue
        if not re.search(r'\d',row[1]):continue
        
        scheduled=minutes(row[6 if arrival else 4]);actual=minutes(row[7 if arrival else 5]);remark=row[8 if arrival else 6].lower()
        if scheduled is None:raise ValueError('航班表定時間欄位缺漏或版型改變')
        key=(row[0],row[1],row[2],scheduled)
        if key in keys:continue
        keys.add(key);matched+=1
        canceled=bool(re.search(r'取消|cancel',remark));delayed=bool(re.search(r'延誤|延遲|delay',remark));finished=bool(re.search(r'已到|已飛|arrived|departed',remark))
        # Include past-due flights, completed flights, and announced cancellations; future delay alone not counted.
        if scheduled>now and not (canceled or finished):continue
        eligible+=1;status='未知／待確認'
        diff=None if actual is None else actual-scheduled
        if diff is not None:
            if diff<-720:diff+=1440
            elif diff>720:diff-=1440
        if canceled:cancel+=1;status='取消'
        elif delayed or (diff is not None and diff>=15):delay+=1;status='延誤'
        elif finished and diff is not None:status='正常'
        else:unknown+=1
        rows.append({'flight':row[0]+' '+row[1],'airport':row[2],'scheduled':f'{scheduled//60:02d}:{scheduled%60:02d}','reported_time':row[7 if arrival else 5],'remark':row[8 if arrival else 6],'status':status})
    if not matched:raise ValueError('未辨識出本島航班，可能為網站異常或版型變更')
    return {'matched':matched,'eligible':eligible,'cancel':cancel,'delay':delay,'unknown':unknown,'rows':rows}

def weather_stats(data,now):
    records=data.get('records',data.get('cwaopendata',{}))
    stations=records.get('Station',records.get('dataset',{}).get('Station',[]))
    if isinstance(stations,dict):stations=[stations]
    station=next((s for s in stations if str(s.get('StationId',s.get('StationID','')))=='467350'),None)
    if not station:raise ValueError('找不到澎湖測站 467350')
    w=station['WeatherElement']; stamp=station['ObsTime']['DateTime']
    dt=datetime.fromisoformat(stamp.replace('Z','+00:00'));dt=dt if dt.tzinfo else dt.replace(tzinfo=TZ)
    if not -300 <= (now-dt).total_seconds() <= 5400:raise ValueError('測站資料超過90分鐘或時間異常')
    def number(v,rain=False):
        if rain and (str(v).strip().upper()=='T' or str(v)=='-98'):return 0.0
        n=float(v)
        if not 0<=n<1000:raise ValueError('測站有缺值或異常值')
        return n
    gust=w.get('GustInfo',{}).get('PeakGustSpeed',w.get('PeakGustSpeed'))
    vals={'wind':number(w['WindSpeed']),'gust':number(gust),'rain':number(w['Now']['Precipitation'],True)}
    return vals,dt.astimezone(TZ).strftime('%Y-%m-%d %H:%M')

def get_weather(now):
    key=os.environ.get('CWA_API_KEY','').strip()
    if not key:
        keyfile=BASE/'cwa_key.txt'
        if keyfile.exists():key=keyfile.read_text(encoding='utf-8-sig').strip()
    if key:
        url=CWA+'/api/v1/rest/datastore/O-A0003-001?'+urlencode({'Authorization':key,'StationId':'467350','format':'JSON'})
    else:
        # Published government data.gov.tw dataset 9178 public file download link.
        url=CWA+'/fileapi/v1/opendataapi/O-A0003-001?'+urlencode({'Authorization':'rdec-key-123-45678-011121314','format':'JSON'})
    try:return weather_stats(json.loads(get(url)),now)
    except Exception as e:raise ValueError('中央氣象署讀取失敗（'+type(e).__name__+'）；請確認網路，或將申請的 API 金鑰存入 cwa_key.txt。若已有金鑰，請檢查金鑰及測站資料。') from None

def airport_visibility(now):
    # NOAA Aviation Weather Center METAR, RCQC (Penghu).
    rows=json.loads(get('https://aviationweather.gov/api/data/metar?ids=RCQC&format=json'))
    if not isinstance(rows,list) or not rows:raise ValueError('無 METAR')
    row=rows[0]
    stamp=datetime.fromtimestamp(float(row['obsTime']),timezone.utc)
    if not -300 <= (now-stamp).total_seconds() <= 5400:raise ValueError('METAR 過期')
    raw=str(row.get('rawOb',''))
    # International METAR: visibility follows wind, optionally variable direction.
    m=re.search(r'\b(?:\d{3}|VRB)\d{2,3}(?:G\d{2,3})?(?:KT|MPS)\s+(?:\d{3}V\d{3}\s+)?(CAVOK|\d{4})(?=\s|$)',raw)
    if m:
        value=10000 if m[1] in ('CAVOK','9999') else int(m[1])
    else:
        vis=str(row.get('visib','')).rstrip('+')
        value=round(float(vis)*1609.344)
    if not 0<=value<=100000:raise ValueError('能見度異常')
    return value,stamp.astimezone(TZ).isoformat(timespec='seconds')

def build_live():
    now=datetime.now(TZ);n=now.hour*60+now.minute
    res={'ok':False,'checked_at':now.strftime('%Y-%m-%d %H:%M:%S（臺灣時間）'),'values':{},'errors':[]}
    with ThreadPoolExecutor(max_workers=4) as pool:
        futures=[pool.submit(lambda u,a:flight_stats(get(u),a,n),ARR,True),pool.submit(lambda u,a:flight_stats(get(u),a,n),DEP,False),pool.submit(get_weather,now),pool.submit(airport_visibility,now)]
        flights=[]
        for name,f in zip(('到站','離站'),futures[:2]):
            try:flights.append(f.result())
            except Exception as e:res['errors'].append(name+'班表讀取失敗：'+str(e)[:180])
        if len(flights)==2:
            total={k:sum(f[k] for f in flights) for k in ('matched','eligible','cancel','delay','unknown')};e=total['eligible'];c=total['cancel'];d=total['delay'];u=total['unknown'];known=e-u
            res['flights']={'arrival':flights[0],'departure':flights[1],'total':total,'coverage':round(100*known/e,1) if e else None}
            res['flight_message']=f"航空站：到站 {flights[0]['eligible']}／離站 {flights[1]['eligible']} 班納入；取消 {c}，延誤 {d}，未知 {u}。"
            daily=total['matched']
            operated=known-c
            res['flight_message']+=f" 全天去重 {daily} 班，已知未取消 {operated} 班。"
            res['values']['cancel']=round(c/daily*100,2)
            if operated and operated/(operated+u)>=.8:
                res['values']['delay']=round(d/operated*100,2)
            else:
                res['flight_message']+=" 延誤樣本不足，暫不列入。"
        else:res['flight_message']='航空站：至少一個方向未取得。'
        try:
            w,stamp=futures[2].result();res['values'].update(w);res['weather_message']='氣象署澎湖站：觀測 '+stamp;res['weather_observed_at']=stamp
        except Exception as e:res['weather_message']='氣象署：未取得有效觀測。';res['errors'].append(str(e))
        try:
            vis,stamp=futures[3].result();res['values']['visibility']=vis;res['visibility_observed_at']=stamp
        except Exception:
            res['visibility_message']='機場能見度未取得或過期'
    res['ferry_message']='客輪資料尚未串接 TDX'
    res['ok']=all(k in res['values'] for k in ('cancel','wind','gust','rain')) and not res['errors'];return res

