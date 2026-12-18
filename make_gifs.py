"""Render ten independent looping GIFs from the unchanged SVG bridge masters."""
from pathlib import Path
from io import BytesIO
import math,re,sys
import xml.etree.ElementTree as ET
from concurrent.futures import ProcessPoolExecutor
import cairosvg
from PIL import Image,ImageEnhance,ImageChops

ROOT=Path(__file__).resolve().parent
ASSETS=ROOT/'assets'
WIDTH,HEIGHT=960,540
N=48
DURATION=120
NS='http://www.w3.org/2000/svg'
ET.register_namespace('',NS)
PAIR=re.compile(r'(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)')
TAU=2*math.pi

def smoothstep(x):
    x=max(0,min(1,x));return x*x*(3-2*x)

def envelope(q,edge=.12):
    return smoothstep(q/edge)*smoothstep((1-q)/edge)

def layer(root,index,markup):
    g=ET.fromstring(f'<g xmlns="{NS}">{markup}</g>')
    root.insert(index,g)
    return g

PLANE='''<g stroke="#35494e" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">
<path d="M-57 -1 L-65 -20 L-57 -20 L-38 -4 L-12 -4 L-29 -24 L-18 -26 L14 -5 L41 -5 Q56 -4 61 2 Q59 7 44 9 L15 9 L-15 29 L-26 27 L-13 9 L-45 7 L-62 4 Z" fill="#f7f1da"/>
<path d="M-42 3 Q0 7 44 4" stroke="#3a7885" stroke-width="3.2" fill="none"/>
<path d="M43 -3 L52 0 L45 1 Z" fill="#425f66" stroke="none"/>
<path d="M-4 6 L-25 25 L-16 26 L14 8" fill="#bdc9b7"/>
<path d="M-13 0 h3 M-5 0 h3 M3 0 h3 M11 0 h3 M19 0 h3 M27 0 h3" stroke="#415b63" stroke-width="2.1"/>
</g>'''
BOAT='''<g stroke="#314d56" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round">
<path d="M-62 6 Q-40 9 -12 8 L59 4 L47 18 Q5 25 -49 19 Z" fill="#e6c792"/>
<path d="M-57 12 Q-10 18 51 10 L47 18 Q5 25 -49 19 Z" fill="#367c88"/>
<path d="M-37 6 L-31 -13 L18 -13 L35 6 Z" fill="#f5ebd4"/>
<path d="M-22 -13 L-15 -25 L8 -25 L17 -13 Z" fill="#e9e6cc"/>
<path d="M-25 -10 H-13 V-1 H-25 Z M-7 -10 H5 V-1 H-7 Z M11 -10 H21 L27 -1 H11 Z" fill="#538b96" stroke-width="1.1"/>
<path d="M-8 -25 V-37 M-8 -36 L12 -32 L-8 -29" fill="#c7754a"/>
<path d="M-43 4 V-4 M42 4 V-5 M-43 -3 H-33 M35 -3 H42" fill="none"/>
</g>'''

def render(level):
    src=ASSETS/f'bridge-{level:02d}.svg'
    root=ET.fromstring(src.read_bytes())
    children=list(root)
    start=next(i for i,p in enumerate(children) if p.get('fill')=='#7e7e65')
    end=next((i for i,p in enumerate(children) if i>start and p.get('stroke')=='#d9e4df'),len(children)-1)
    bridge=[(p,p.get('d')) for p in children[start:end] if p.tag==f'{{{NS}}}path' and p.get('d')]
    assert bridge and all(not re.search(r'[A-KN-Yak-z]',d) for _,d in bridge), 'unexpected bridge path format'
    waves=[];clouds=[];rain=[]
    for p in children:
        if p.tag!=f'{{{NS}}}path':continue
        d=p.get('d','');m=re.match(r'M(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+([ql])',d)
        if not m:continue
        x,y=float(m[1]),float(m[2]);op=p.get('opacity','')
        if m[3]=='q' and ' t' in d and op=='.28' and y<220:clouds.append((p,x,y))
        elif m[3]=='q' and ' t' in d and y>260:waves.append((p,x,y))
        elif m[3]=='l' and p.get('stroke')=='#d9e4df':rain.append((p,x,y))
    # Aircraft and boat are part of every rendered frame, not browser overlays.
    plane=layer(root, start, PLANE)
    vessel=layer(root,start+1,BOAT)
    wake=layer(root,start+1,'<path d="M-65 16 Q-99 7 -140 18 M-64 22 Q-105 28 -153 21" fill="none" stroke="#e9f1df" stroke-width="3.2" stroke-linecap="round"/>')
    severity=(10-level)/9;good=1-severity
    sat=.035+1.80*good**1.2;bright=.82+.22*good
    frames=[]
    for i in range(N):
        q=i/N;t=TAU*q
        for p,x,y in waves:
            phase=x*.009+y*.016
            p.set('transform',f'translate({(12+30*severity)*math.sin(t+phase):.2f} {(2+8*severity)*math.cos(t+phase):.2f})')
            p.set('opacity',f'{.29+.12*severity+.09*math.sin(t+phase):.3f}')
        for p,x,y in clouds:
            p.set('transform',f'translate({(20+36*severity)*math.sin(t+x*.005):.2f} 0)')
        for p,x,y in rain:
            ph=(q*2+x*.013+y*.007)%1;distance=90+65*severity
            p.set('transform',f'translate({-ph*distance*.46:.2f} {ph*distance:.2f})')
            p.set('opacity',f'{(.32+.30*severity)*math.sin(math.pi*ph):.3f}')
        # Preserve perspective and disconnected gaps; use identical deformation field for deck, edges and cracks.
        amp=1.2+36*severity**1.4
        def deform(m):
            x,y=float(m[1]),float(m[2]);u=max(0,min(1,x/1038));anchor=math.sin(math.pi*u)**.75
            dy=amp*anchor*(.76*math.sin(2*t-3.8*u)+.24*math.sin(4*t+2.2*u))
            dx=amp*.22*anchor*math.sin(2*t-4.1*u+.9)
            return f'{x+dx:.2f},{y+dy:.2f}'
        for p,d in bridge:p.set('d',PAIR.sub(deform,d))
        # Air: full crossing in good conditions, shortened and more irregular flight as conditions degrade.
        if level>=8:
            px=-90+1380*q;opacity=1.0
        elif level>=4:
            progress=q-.10*severity*math.sin(TAU*q)/TAU*6
            px=-70+(700+65*level)*progress;opacity=envelope(q,.10)
        else:
            progress=smoothstep(q)
            px=60+(130+85*level)*progress-26*severity*math.sin(2*t)
            opacity=envelope(q,.16)*(0.90 if level==3 else .72)
        py=145+(2+27*severity**1.35)*math.sin(2*t+.2)+10*severity*math.sin(5*t)
        roll=(.8+15*severity**1.5)*math.sin(2*t+.5)+4*severity*math.sin(4*t)
        plane.set('transform',f'translate({px:.2f} {py:.2f}) rotate({roll:.2f}) scale(.94)')
        plane.set('opacity',f'{opacity:.3f}')
        # Sea: steer through the right-hand open sea, with increasing pitch and heave.
        distance=420*good**1.4+45
        bx=755+distance*(q-.085*severity*math.sin(t))+15*severity*math.sin(3*t)
        by=486+(2+32*severity**1.3)*math.sin(2*t+1.1)+5*severity*math.sin(4*t)
        pitch=(1+25*severity**1.4)*math.sin(2*t+.4)
        bopacity=envelope(q,.13)
        vessel.set('transform',f'translate({bx:.2f} {by:.2f}) rotate({pitch:.2f}) scale(1.02)')
        vessel.set('opacity',f'{bopacity:.3f}')
        wake.set('transform',f'translate({bx:.2f} {by+8:.2f}) scale({.45+.55*good:.2f} 1)')
        wake.set('opacity',f'{bopacity*(.40+.22*good):.3f}')
        raw=cairosvg.svg2png(bytestring=ET.tostring(root),output_width=WIDTH,output_height=HEIGHT)
        im=Image.open(BytesIO(raw)).convert('RGB');im=ImageEnhance.Color(im).enhance(sat);im=ImageEnhance.Brightness(im).enhance(bright)
        frames.append(im)
    # Sample a frame with both vehicles for a shared palette and the static thumbnail.
    palette=frames[N//3].quantize(colors=224,method=Image.Quantize.MEDIANCUT)
    encoded=[f.quantize(palette=palette,dither=Image.Dither.NONE) for f in frames]
    target=ASSETS/f'bridge-{level:02d}.gif'
    encoded[0].save(target,save_all=True,append_images=encoded[1:],duration=DURATION,loop=0,optimize=True,disposal=1)
    frames[N//3].save(ASSETS/f'bridge-{level:02d}-poster.png',optimize=True)
    with Image.open(target) as gif:
        assert gif.n_frames==N and gif.info.get('loop')==0, f'{target.name}: animation incomplete'
        gif.seek(N//4);a=gif.convert('RGB');gif.seek(N//2);b=gif.convert('RGB')
        assert all(ImageChops.difference(a.crop(box),b.crop(box)).getbbox() for box in [(0,70,960,170),(120,200,600,450),(600,320,960,490)]),f'{target.name}: missing motion region'
    print(f'{target.name}: {N} frames, {N*DURATION/1000:.2f}s loop, {target.stat().st_size:,} bytes, bridge paths={len(bridge)}',flush=True)

if __name__=='__main__':
    levels=[int(x) for x in sys.argv[1:]] or list(range(1,11))
    with ProcessPoolExecutor(max_workers=2) as pool:list(pool.map(render,levels))
