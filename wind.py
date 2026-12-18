"""Forecast grid centered on 23.650 N, 119.900 E. Components in screen coordinates."""
import math,time,json,threading
from urllib.parse import urlencode
from sources import get

POINTS=[(23.65-y*.52,119.9+x*.62) for y in range(-1,2) for x in range(-3,4)]
URL='https://api.open-meteo.com/v1/forecast?'+urlencode({
    'latitude':','.join('%.3f'%lat for lat,lon in POINTS),
    'longitude':','.join('%.3f'%lon for lat,lon in POINTS),
    'hourly':'wind_speed_10m,wind_direction_10m','wind_speed_unit':'ms',
    'timeformat':'unixtime','forecast_days':2})
latest=None
lock=threading.Lock()
cached=None

def parse(rows,now):
    if not isinstance(rows,list) or len(rows)!=len(POINTS):raise ValueError('grid')
    base=int(now//3600)*3600
    grid=[]
    for row in rows:
        h=row['hourly']
        i=h['time'].index(base)
        vectors=[]
        for j in range(i,i+5):
            v=h['wind_speed_10m'][j]
            d=h['wind_direction_10m'][j]
            if v==0:d=0
            if h['time'][j]!=base+3600*(j-i) or not (0<=v<=150 and 0<=d<=360):raise ValueError('wind')
            a=math.radians(d)
            vectors.append((-v*math.sin(a),v*math.cos(a)))
        grid.append(vectors)
    return base,grid

def collect():
    global latest
    while True:
        try:
            latest=parse(json.loads(get(URL)),time.time())
            print('Wind grid ready',latest[0],flush=True)
            time.sleep(900)
        except Exception as e:
            print('Wind grid unavailable',type(e).__name__,getattr(e,'code',''),flush=True)
            time.sleep(300)

def snapshot():
    global cached
    now=int(time.time())
    with lock:
        if cached and cached['at']==now:return cached
        data=latest
        if not data or not 0<=now-data[0]<14400:return {'at':now,'grid':None}
        base,grid=data
        i,sec=divmod(now-base,3600)
        t=sec/3600
        field=[[round(a+(b-a)*t,4) for a,b in zip(p[i],p[i+1])] for p in grid]
        cached={'at':now,'from':base+i*3600,'grid':field,'old':i>0}
        return cached
