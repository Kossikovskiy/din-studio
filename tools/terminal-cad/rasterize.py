# Offline projection of a tessellated CAD mesh. No runtime dependency in DIN Studio.
import numpy as np, math
colors={'gray':(151,159,166),'blue':(44,132,195),'PE':(153,177,63),'orange':(230,135,55),'red':(198,78,70),'yellow':(222,192,42),'green':(70,148,98),'black':(68,73,79),'white':(224,226,229),'beige':(195,182,154)}
def axes(d,r):
 delta=np.array(d['max'])-np.array(d['min']);w=r['width'];l=r.get('length') or 55.3
 pairs=[(a,b) for a in range(3) for b in range(3) if a!=b]
 a,b=min(pairs,key=lambda p:abs(delta[p[0]]-w)/max(w,1)+abs(delta[p[1]]-l)/max(l,1))
 z=3-a-b
 return a,b,z,delta
def render(d,r,side,ppm=25):
 a,b,z,delta=axes(d,r);width,height=delta[a],delta[b]
 W,H=int(np.ceil(width*ppm))+2,int(np.ceil(height*ppm))+2
 dep=np.full((H,W),-np.inf,np.float32);img=np.zeros((H,W,3),np.uint8)
 base=np.array(colors.get(r.get('color','gray'),colors['gray']),float)
 # Front projection: longest installed footprint oriented vertically, pitch horizontally.
 # For the private pilot use CAD material colours where the vendor model has meaningful hues;
 # other parts use neutral grey, depth / normals supply relief.
 for mi,m in enumerate(d['meshes']):
  p=np.array(m['attributes']['position']['array'],dtype=float).reshape((-1,3))
  normal=np.array(m['attributes']['normal']['array'],dtype=float).reshape((-1,3))
  tri=np.array(m['index']['array'],dtype=int).reshape((-1,3))
  P=np.stack(((p[:,a]-d['min'][a])*ppm+1,(d['max'][b]-p[:,b])*ppm+1,p[:,z]*side),axis=1)
  mesh_rgb=np.tile(base,(len(tri),1))
  # CAD construction colours can be arbitrary; keep the case colour aligned to SKU and
  # show separately modelled metal/contact and actuator shapes in neutral tones.
  bbox=np.ptp(p,axis=0)
  if bbox[b]<delta[b]*.44 or bbox[a]<delta[a]*.8:
   mesh_rgb[:]=[153,158,161] if r.get('technology')=='screw' or r['kind']=='stop' else [111,119,126]
  if d['brand']=='DKC' and m.get('color'):
   col=np.array(m['color']);rgb=np.clip(255*np.power(np.maximum(col,0),1/2.2),0,255)
   if max(rgb)-min(rgb)<55 and r.get('color')=='gray':mesh_rgb[:]=.55*base+.45*rgb
  for f in m['brep_faces']:
   if f.get('color'):
    rgb=np.clip(255*np.power(np.array(f['color']),1/2.2),0,255)
    if d['brand']=='DKC' and rgb[0]>rgb[1]*1.13 and rgb[1]>rgb[2]*1.13:mesh_rgb[f['first']:f['last']+1]=[238,137,48]
    elif d['brand']=='DKC' and max(rgb)-min(rgb)<38 and r.get('color')=='gray':mesh_rgb[f['first']:f['last']+1]=rgb
  for ti,ids in enumerate(tri):
   v=P[ids];x0,y0,d0=v[0];x1,y1,d1=v[1];x2,y2,d2=v[2]
   denom=(y1-y2)*(x0-x2)+(x2-x1)*(y0-y2)
   if abs(denom)<1e-8:continue
   xl=max(0,int(math.floor(min(x0,x1,x2))));xr=min(W,int(math.ceil(max(x0,x1,x2)))+1)
   yl=max(0,int(math.floor(min(y0,y1,y2))));yr=min(H,int(math.ceil(max(y0,y1,y2)))+1)
   if xr<=xl or yr<=yl:continue
   yy,xx=np.ogrid[yl:yr,xl:xr];xx=xx+.5;yy=yy+.5
   u=((y1-y2)*(xx-x2)+(x2-x1)*(yy-y2))/denom
   v2=((y2-y0)*(xx-x2)+(x0-x2)*(yy-y2))/denom;w=1-u-v2
   valid=(u>=-1e-6)&(v2>=-1e-6)&(w>=-1e-6)
   zz=u*d0+v2*d1+w*d2
   current=dep[yl:yr,xl:xr];mask=valid&(zz>current+1e-5)
   if not mask.any():continue
   nv=normal[ids].mean(axis=0);norm=np.linalg.norm(nv)
   if norm>0:nv/=norm
   # diffuse shade emphasizes recesses / chamfers without claiming photographed material.
   light=max(0,abs(nv[z])*.66+(-nv[a]*.27+nv[b]*.13))
   shade=.58+.48*light
   c=np.clip(np.round(mesh_rgb[ti]*shade/6)*6,0,255).astype(np.uint8)
   current[mask]=zz[mask];img[yl:yr,xl:xr][mask]=c
 alpha=np.isfinite(dep).astype(np.uint8)*255
 # Mark the farther side of actual depth discontinuities.
 finite=np.isfinite(dep)
 edge=np.zeros_like(finite)
 for dy,dx in [(0,1),(1,0),(0,-1),(-1,0)]:
  shifted=np.roll(dep,(dy,dx),(0,1)); valid=finite&np.isfinite(shifted)
  with np.errstate(invalid='ignore'):
   edge|=valid&((shifted-dep)>.23)
 img[edge]=np.clip(np.round(img[edge].astype(float)*.63/6)*6,0,255).astype(np.uint8)
 rgba=np.dstack((img,alpha))
 # Derive meaningful cavity/material boundaries through depth discontinuities, but avoid tracing tessellation edges.
 clean=np.where(np.isfinite(dep),dep,np.nan)
 # thin exterior borders are a separate stroke not invented hardware
 return rgba,dep,(a,b,z),width,height
