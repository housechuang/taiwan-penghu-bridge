"""Synthetic checks only. Never save public cameras to disk."""
import io
from unittest.mock import patch
from PIL import Image
import snapshots as sn,app

def frame(color):
    b=io.BytesIO()
    Image.new('RGB',(640,360),color).save(b,'JPEG')
    return b.getvalue()

with patch('snapshots.resolve',return_value='mock'),patch('snapshots.capture') as grab,patch('time.time') as clock:
    clock.return_value=1797774600
    grab.side_effect=sn.Offline('未直播')
    sn.sample(3)
    assert not app.camera_list()
    grab.side_effect=None
    grab.return_value=frame('red')
    sn.sample(3)
    first=app.camera_list()[0]
    assert not first['stale']
    clock.return_value+=25
    grab.side_effect=sn.Offline('取幀失敗')
    sn.sample(3)
    last=app.camera_list()[0]
    assert last['stale'] and last['at']==first['at'] and last['revision']!=first['revision']
    assert Image.open(io.BytesIO(sn.current()[3][1])).mode=='L'
    clock.return_value+=300
    assert last==app.camera_list()[0]
    grab.side_effect=None
    sn.sample(3)
    assert last==app.camera_list()[0]
    grab.return_value=frame('green')
    sn.sample(3)
    assert not app.camera_list()[0]['stale']
    assert Image.open(io.BytesIO(sn.current()[3][1])).mode=='RGB'
    clock.return_value+=60
    assert app.camera_list()[0]['stale']
    sn.toggle(3,False)
    assert not app.camera_list()
print('PASS live, failed, frozen, recovered, expired, disabled')

with patch('snapshots.urlopen') as fetch,patch('time.time') as clock,patch('snapshots.resolve',return_value='mock'),patch('snapshots.capture') as grab:
    clock.return_value=1797774600
    def check(color):
        clock.return_value+=25
        fetch.return_value.__enter__.return_value.read.return_value=frame(color)
        sn.preview(5)
        return app.camera_list()[0]
    first=check('red')
    assert first['source']=='preview' and first['stale']
    assert check('red')==first
    fresh=check('green')
    assert not fresh['stale']
    grab.side_effect=sn.Offline('未直播')
    sn.sample(5)
    assert fresh==app.camera_list()[0]
    frozen=check('green')
    assert frozen['stale'] and frozen['at']==fresh['at']
    assert check('skyblue')['stale']
    grab.side_effect=None
    grab.return_value=frame('blue')
    sn.sample(5)
    live=app.camera_list()[0]
    assert live['source']=='live' and not live['stale']
    assert check('red')==live
    grab.side_effect=sn.Offline('未直播')
    sn.sample(5)
    fetch.side_effect=TimeoutError()
    sn.preview(5)
    last=app.camera_list()[0]
    assert last['stale'] and last['at']==live['at']
    sn.toggle(5,False)
    assert not app.camera_list()
print('PASS fallback, preview freshness, night filter, live priority and retention')
