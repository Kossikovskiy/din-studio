"""Build review images, then a local SVG pack only from explicitly reviewed faces.
Usage: python tools/terminal-cad/project.py review catalog.json mesh-dir local-dir
       python tools/terminal-cad/project.py pack catalog.json mesh-dir local-dir orientation.json
Only local files; no vendor assets are bundled in this repository.
"""
import argparse, json, pathlib, math, cv2, numpy as np
from PIL import Image
from rasterize import axes, render
PPM=22
def number(x): return f'{x:.3f}'.rstrip('0').rstrip('.') or '0'
def paths(mask,scale,ox,oy):
    contours,_=cv2.findContours(mask.astype(np.uint8),cv2.RETR_LIST,cv2.CHAIN_APPROX_SIMPLE)
    values=[]
    for c in contours:
        if cv2.contourArea(c)<.5:continue
        p=cv2.approxPolyDP(c,.47,True).reshape((-1,2))
        if len(p)<3:continue
        pts=[(number((x-1)/PPM*scale+ox),number((y-1)/PPM*scale+oy)) for x,y in p]
        values.append('M'+'L'.join(x+' '+y for x,y in pts)+'Z')
    return ''.join(values)
def svg_for(arr,r,w,l):
    alpha=arr[:,:,3]>0;tw,th=r['width'],r['length']
    scale=min(1,tw/w,th/l);ox=(tw-w*scale)/2;oy=(th-l*scale)/2
    silhouette=paths(alpha,scale,ox,oy)
    if not silhouette:raise ValueError('empty silhouette')
    svg=[f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {tw:g} {th:g}">',f'<path d="{silhouette}" fill="#858d94" fill-rule="evenodd"/>']
    cols,counts=np.unique(arr[alpha,:3],axis=0,return_counts=True)
    for i in np.argsort(counts)[::-1]:
        if counts[i]<3:continue
        col=cols[i];p=paths(alpha&np.all(arr[:,:,:3]==col,axis=2),scale,ox,oy)
        if p:
            c='#'+''.join('%02x'%x for x in col)
            svg.append(f'<path d="{p}" fill="{c}" fill-rule="evenodd" stroke="{c}" stroke-width=".018"/>')
    svg.append('</svg>');return ''.join(svg)
def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('mode',choices=['review','pack']);p.add_argument('catalog',type=pathlib.Path);p.add_argument('meshes',type=pathlib.Path);p.add_argument('output',type=pathlib.Path);p.add_argument('orientation',type=pathlib.Path,nargs='?');args=p.parse_args()
    raw=json.loads(args.catalog.read_text(encoding='utf-8-sig'))
    catalog={(r['brand'],r['code'].lower()):r for r in raw}
    if args.mode=='pack' and not args.orientation:p.error('Explicit reviewed orientation JSON required')
    orientations=json.loads(args.orientation.read_text(encoding='utf8')) if args.orientation else {}
    args.output.mkdir(parents=True,exist_ok=True);reviews=args.output/'review';reviews.mkdir(exist_ok=True)
    audit=[];visuals=[]
    for file in sorted(args.meshes.glob('*.json')):
        d=json.loads(file.read_text(encoding='utf8'));key=(d['brand'],d['code'].lower());r=catalog.get(key)
        row={'brand':d['brand'],'code':d['code'],'source':d['source'],'stem':file.stem};audit.append(row)
        if not r or r['kind'] not in ('terminal','stop','plate','divider','cover') or not r.get('width'):
            row['rejected']='not a drawable catalog product';continue
        if not r.get('length'):
            hosts=[catalog.get((r['brand'],c.lower())) for c in r.get('compatible',[])]
            ls={h['length'] for h in hosts if h and h.get('length')}
            if r['kind']!='plate' or len(ls)!=1 or not all(h and h.get('length') for h in hosts):
                row['rejected']='no catalog envelope';continue
            r={**r,'length':next(iter(ls))}
        a,b,z,delta=axes(d,r);w,l=map(float,[delta[a],delta[b]])
        row.update(width=r['width'],height=r['length'],cadWidth=round(w,3),cadLength=round(l,3),axes=[a,b,z])
        if abs(w-r['width'])>max(.5,r['width']*.02) or abs(l-r['length'])>max(.8,r['length']*.015):
            row['rejected']='dimension mismatch';continue
        if args.mode=='review':
            for side,name in [(-1,'minus'),(1,'plus')]:
                rgba,_,_,_,_=render(d,r,side,ppm=PPM);Image.fromarray(rgba).save(reviews/(file.stem+'-'+name+'.png'))
        else:
            orientation=orientations.get(d['brand']+':'+d['code'])
            if orientation not in ('plus','minus'):
                row['rejected']='not reviewed';continue
            rgba,_,_,_,_=render(d,r,1 if orientation=='plus' else -1,ppm=PPM)
            row['direction']=orientation
            svg=svg_for(rgba,r,w,l)
            visuals.append({k:row[k] for k in ['brand','code','source','width','height','cadWidth','cadLength']}|{'license':'Official CAD, local project only; redistribution rights not checked.','svg':svg})
        print(d['code'],row.get('rejected','OK'),flush=True)
    (args.output/'projection-audit.json').write_text(json.dumps(audit,ensure_ascii=False,indent=2),encoding='utf8')
    if args.mode=='pack':
        (args.output/'terminal-visuals.local.json').write_text(json.dumps({'format':'din-studio-terminal-visuals','version':1,'visuals':visuals},ensure_ascii=False,separators=(',',':')),encoding='utf8')
        print('Pack visuals:',len(visuals))
if __name__=='__main__':main()
