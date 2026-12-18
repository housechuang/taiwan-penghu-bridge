import unittest, tempfile, os
from datetime import datetime
os.environ['DATA_DIR']=tempfile.mkdtemp()
from app import compute, DEFAULT, config_check, image_type
from sources import flight_stats, weather_stats, TZ
class Tests(unittest.TestCase):
    def test_levels(self):
        base=dict(cancel=0,delay=0,wind=0,gust=0,rain=0,typhoon=False)
        self.assertEqual(compute(base,DEFAULT)['score'],100)
        self.assertEqual(compute(dict(base,cancel=80),DEFAULT)['level'],1)
        self.assertEqual(compute(dict(base,typhoon=True),DEFAULT)['score'],29)
        self.assertEqual(compute(dict(base,wind=18,gust=28,rain=80,delay=100,cancel=100),DEFAULT)['score'],0)
        self.assertIsNone(compute(dict(base,rain=-99),DEFAULT))
        with self.assertRaises(ValueError):config_check(dict(DEFAULT,weights=dict(DEFAULT['weights'],cancel=99)))
    def test_flight(self):
        rows=[['華信MDA','365','臺北TSA','ATR','08:15','08:25','09:15','09:21','已到Arrived'],['立榮UIA','8635','臺中RMQ','ATR','08:20','09:42','09:05','10:15','已到Arrived'],['立榮UIA','8691','高雄KHH','ATR','08:30','','09:10','','取消Cancelled'],['德安DAC','7016','七美CMJ','DHC','08:00','','09:00','','取消Cancelled'],['立榮UIA','8692','高雄KHH','ATR','18:30','','19:10','','準時On Time']]
        raw='<table>'+''.join('<tr>'+''.join(f'<td>{x}</td>' for x in r)+'</tr>' for r in rows)+'</table>'
        f=flight_stats(raw,True,12*60);self.assertEqual((f['eligible'],f['cancel'],f['delay'],f['unknown']),(3,1,1,0))
    def test_weather(self):
        dt=datetime(2026,12,18,14,50,tzinfo=TZ)
        d={'records':{'Station':[{'StationId':'467350','ObsTime':{'DateTime':dt.isoformat()},'WeatherElement':{'WindSpeed':5,'GustInfo':{'PeakGustSpeed':10},'Now':{'Precipitation':3}}}]}}
        self.assertEqual(weather_stats(d,dt)[0],{'wind':5,'gust':10,'rain':3})
    def test_img(self):
        self.assertEqual(image_type(b'\x89PNG\r\n\x1a\n'),'image/png');self.assertIsNone(image_type(b'<svg>'))
if __name__=='__main__':unittest.main()
