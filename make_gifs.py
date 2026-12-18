"""Build ten looping GIFs from the original bridge drawings; preserve SVG masters."""
from pathlib import Path
from io import BytesIO
import math,re
import xml.etree.ElementTree as ET
import cairosvg
from PIL import Image,ImageEnhance,ImageChops

ROOT=Path(__file__).resolve().parent
ASSETS=ROOT/'assets'
WIDTH,HEIGHT=960,540
N=24
DURATION=125
ET.register_namespace('', 'http://www.w3.org/2000/svg')

def render(level):
    src=ASSETS/f'bridge-{level:02d}.svg'
    root=ET.fromstring(src.read_bytes())
    waves=[]; clouds=[]; rain=[]
    for p in root.iter('{http://www.w3.org/2000/svg}path'):
        d=p.get('d',''); m=re.match(r'M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+([ql])',d)
        if not m:continue
        x,y=float(m[1]),float(m[2]); op=p.get('opacity','')
        if m[3]=='q' and ' t' in d and op=='.28' and y<220:clouds.append((p,x,y))
        elif m[3]=='q' and ' t' in d and y>260:waves.append((p,x,y))
        elif m[3]=='l' and p.get('stroke')=='#d9e4df':rain.append((p,x,y))
    strength=(10-level)/9
    sat=0.035+1.80*((level-1)/9)**1.2
    bright=.82+.22*((level-1)/9)
    frames=[]
    for i in range(N):
        t=2*math.pi*i/N
        for p,x,y in waves:
            phase=x*.009+y*.016
            dx=(14+30*strength)*math.sin(t+phase);dy=(2.5+8*strength)*math.cos(t+phase)
            p.set('transform',f'translate({dx:.2f} {dy:.2f})')
            p.set('opacity',f'{.32+.12*strength+.11*math.sin(t+phase):.3f}')
        for p,x,y in clouds:
            p.set('transform',f'translate({(24+40*strength)*math.sin(t+x*.005):.2f} {3*math.sin(t+x*.005):.2f})')
            p.set('opacity',f'{.40+.10*math.sin(t+x*.005):.3f}')
        for p,x,y in rain:
            phase=(i/N+(x*.013+y*.007))%1
            distance=90+65*strength
            p.set('transform',f'translate({-phase*distance*.46:.2f} {phase*distance:.2f})')
            p.set('opacity',f'{(.38+.32*strength)*math.sin(math.pi*phase):.3f}')
        raw=cairosvg.svg2png(bytestring=ET.tostring(root),output_width=WIDTH,output_height=HEIGHT)
        im=Image.open(BytesIO(raw)).convert('RGB')
        im=ImageEnhance.Color(im).enhance(sat)
        im=ImageEnhance.Brightness(im).enhance(bright)
        frames.append(im)
    palette=frames[0].quantize(colors=192,method=Image.Quantize.MEDIANCUT)
    encoded=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    target=ASSETS/f'bridge-{level:02d}.gif'
    encoded[0].save(target,save_all=True,append_images=encoded[1:],duration=DURATION,loop=0,optimize=True,disposal=1)
    frames[0].save(ASSETS/f'bridge-{level:02d}-poster.png',optimize=True)
    with Image.open(target) as gif:
        assert gif.n_frames==N and gif.info.get('loop')==0, f'{target.name}: incomplete animation'
        first=gif.convert('RGB');gif.seek(N//4)
        diff=ImageChops.difference(first,gif.convert('RGB'))
        assert diff.getbbox() is not None, f'{target.name}: static frames'
    print(f'{target.name} {target.stat().st_size:,} bytes; waves={len(waves)} clouds={len(clouds)} rain={len(rain)}',flush=True)

if __name__=='__main__':
    for level in range(1,11):render(level)
