"""Hourly marine model samples, west to east and north to south."""
from sources import get
from urllib.parse import urlencode
import json, time, math

POINTS = [(lat, lon) for lat in (23.92,23.70,23.48,23.26)
          for lon in (119.48,119.66,119.84,120.02)]
# Each cross-section runs west to east. Follow the coast offshore,
# avoiding inland samples at the cities. The original index grid stays independent.
SECTIONS={
    'taipei': [(25.24,120.91,121.30),(24.70,120.23,120.72),(24.10,119.86,120.28),(23.58,119.45,119.87)],
    'kaohsiung': [(23.58,119.45,119.87),(23.26,119.61,120.00),(22.93,119.78,120.08),(22.60,119.93,120.21)],
    'tainan': [(23.61,119.46,119.84),(23.42,119.59,119.93),(23.21,119.71,120.01),(22.99,119.83,120.10)]
}
def grid(sections):
    return [(lat,round(w+(e-w)*i/3,4)) for lat,w,e in sections for i in range(4)]

def url(points):
    return 'https://marine-api.open-meteo.com/v1/marine?' + urlencode({
        'latitude': ','.join(str(p[0]) for p in points),
        'longitude': ','.join(str(p[1]) for p in points),
        'hourly':'wave_height,wave_direction,wave_period',
        'timeformat':'unixtime','forecast_days':2,'past_days':1,'cell_selection':'sea'})
URL=url(POINTS)
latest = None

def sample(rows, now):
    if len(rows)!=len(POINTS): raise ValueError('grid size')
    hour = int(now//3600)*3600
    cells=[]
    for row in rows:
        hourly=row['hourly']
        i=hourly['time'].index(hour)
        cell=[hourly[k][i] for k in ('wave_height','wave_direction','wave_period')]
        if not all(type(v) in (int,float) and math.isfinite(v) and 0<=v<=limit
                   for v,limit in zip(cell,[40,360,60])) or not cell[2]:
            cell=None
        cells.append(cell)
    if cells.count(None)>8: raise ValueError('incomplete field')
    return {'hour':hour,'cells':cells}

def series(rows,now):
    current=sample(rows,now)
    frames=[]
    for offset in range(4,0,-1):
        try:frames.append(sample(rows,now-3600*offset))
        except (ValueError,IndexError,KeyError,TypeError):pass
    return {**current,'frames':frames+[current]}

def collect():
    global latest
    while True:
        now=time.time()
        hour=int(now//3600)*3600
        try:
            if not latest or latest['hour']!=hour:
                latest=series(json.loads(get(URL)),now)
            routes=dict(latest.get('routes',{}))
            for key,sections in SECTIONS.items():
                if key in routes:continue
                try:
                    routes[key]=series(json.loads(get(url(grid(sections)))),now)
                    latest={**latest,'routes':routes.copy()}
                except Exception as exc:
                    print('Marine region unavailable',key,type(exc).__name__,flush=True)
            print('Marine forecast loaded',hour,list(routes),flush=True)
            pause=max(60,3610-time.time()%3600)
            time.sleep(pause if len(routes)==3 else min(300,pause))
        except Exception as e:
            print('Marine forecast unavailable',type(e).__name__,flush=True)
            time.sleep(600)
