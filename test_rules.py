from unittest.mock import patch
import app,sources
c=app.config_check(app.DEFAULT)
v={k:100 for k in app.KEYS};v['short']=0
assert app.compute(v,c)['score']==10
assert app.compute(dict(v,typhoon=True),c)['level']==1
assert app.compute(dict(v,typhoon=False),c)['level']==2
assert app.compute(dict(c['simulation'],typhoon=True),c)['score']==9
def flights(raw,arrival,now):
 return dict(matched=40,eligible=1,cancel=1,delay=0,unknown=0,rows=[])
with patch.object(sources,'flight_stats',flights),patch.object(sources,'get',return_value=''),patch.object(sources,'get_weather',return_value=({'wind':5.5,'gust':13.3,'rain':0},'time')):
 data=sources.build_live()
 assert data['ok'] and data['values']['cancel']==2.5 and 'delay' not in data['values']
 print(app.compute(data['values'],c))
