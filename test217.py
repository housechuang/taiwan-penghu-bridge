import snapshots as sn,io,time,app
from PIL import Image,ImageDraw
from email.utils import formatdate
def frame(x):
    buf=io.BytesIO();im=Image.new('RGB',(480,360))
    ImageDraw.Draw(im).rectangle((x,20,x+80,200),'white')
    im.save(buf,'JPEG')
    return buf.getvalue()
from unittest.mock import patch
night=12*3600 # 20:00 in Taiwan
def sample(i,seconds,data):
    with patch('time.time',return_value=night+seconds):
        return sn.evaluate(i,data),sn.current().get(i)
for i in range(14):
    assert sample(i,0,frame(1))[1] is None
    assert sample(i,25,frame(1))[1] is None
    new=sample(i,50,frame(2))[1]
    assert new and sample(i,75,frame(2))[1]==new
    assert sample(i,100,frame(2))[1]==new
    assert sample(i,110,frame(2))[1] is None
    assert sample(i,135,frame(3))[1]
    assert sample(i,201,frame(4))[1] is None
    sn.toggle(i,False)
    sn.toggle(i,True)
    assert sample(i,225,frame(5))[1] is None
buf=io.BytesIO()
Image.new('RGB',(480,360),'skyblue').save(buf,'JPEG')
assert sample(1,250,buf.getvalue())==('夜間疑似日景',None)
assert sample(0,250,buf.getvalue())[1]
assert sample(2,-25,frame(1))[1] is None
assert sample(2,-10,buf.getvalue())[1]
print('PASS preview freshness and night check')
