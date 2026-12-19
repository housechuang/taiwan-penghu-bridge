"""Hourly marine model samples, west to east and north to south."""
from sources import get
from urllib.parse import urlencode
import json, time, math

POINTS = [(lat, lon) for lat in (23.92,23.70,23.48,23.26)
          for lon in (119.48,119.66,119.84,120.02)]
URL = 'https://marine-api.open-meteo.com/v1/marine?' + urlencode({
    'latitude': ','.join(str(p[0]) for p in POINTS),
    'longitude': ','.join(str(p[1]) for p in POINTS),
    'hourly':'wave_height,wave_direction,wave_period',
    'timeformat':'unixtime','forecast_days':2,'past_days':1,'cell_selection':'sea'})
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

def collect():
    global latest
    while True:
        try:
            rows=json.loads(get(URL))
            now=time.time()
            current=sample(rows,now)
            frames=[]
            for offset in range(4,0,-1):
                try:frames.append(sample(rows,now-3600*offset))
                except (ValueError,IndexError):pass
            latest={**current,'frames':frames+[current]}
            print('Marine forecast loaded',latest['hour'],flush=True)
            time.sleep(max(60,3610-time.time()%3600))
        except Exception as e:
            print('Marine forecast unavailable',type(e).__name__,flush=True)
            time.sleep(600)
