"""Convert Visio master SVG exports into safe, flat DIN Studio figure packages.
No scripts, macros, foreign objects, hyperlinks or external resources retained."""
import argparse, collections, hashlib, json, re, xml.etree.ElementTree as ET
from pathlib import Path
SVG='http://www.w3.org/2000/svg'; NS='{'+SVG+'}'; XLINK='{http://www.w3.org/1999/xlink}href'
ET.register_namespace('',SVG)
TAGS=set('svg g path rect circle ellipse line polyline polygon text tspan defs linearGradient radialGradient stop clipPath mask title desc use'.split())
ATTRS=set('viewBox width height x y x1 y1 x2 y2 cx cy r rx ry d points fill stroke stroke-width stroke-linecap stroke-linejoin stroke-dasharray stroke-miterlimit stroke-dashoffset fill-opacity fill-rule stroke-opacity opacity transform id font-family font-size font-weight text-anchor dominant-baseline dx dy offset stop-color stop-opacity gradientUnits gradientTransform clip-path clip-rule mask maskUnits preserveAspectRatio stroke-miterlimit font-stretch overflow'.split())
CSS=re.compile(r'\.([\w-]+)\s*\{([^{}]*)\}')
URL=re.compile(r'url\(\s*[\'"]?#([\w.-]+)[\'"]?\s*\)',re.I)
def safeval(v):
 v=URL.sub(lambda m:'url(#'+m.group(1)+')',v)
 if 'url' in v.lower() and not re.fullmatch(r'url\(#[\w.-]+\)',v.strip()):return None
 if re.search(r'javascript:|data:|https?://|[<>]',v,re.I):return None
 return v
def declarations(text):
 return {k.strip():v.strip() for part in text.split(';') if ':' in part for k,v in [part.split(':',1)] if k.strip() in ATTRS and safeval(v.strip()) is not None}
def clean_svg(file):
 root=ET.parse(file).getroot()
 css={}
 for n in root.iter(NS+'style'):
  for cls,body in CSS.findall(n.text or ''):css[cls]=declarations(body)
 def clean(n):
  if not n.tag.startswith(NS):return None
  tag=n.tag.removeprefix(NS)
  if tag=='switch':
   out=ET.Element(NS+'g')
   for c in n:
    if c.tag==NS+'foreignObject':continue
    q=clean(c)
    if q is not None:out.append(q);break
   return out if len(out) else None
  if tag=='a':
   # Preserve drawing children but remove hyperlink and event behavior.
   tag='g'
  if tag not in TAGS:return None
  if n.get('id','').startswith('xlinkMenu'):return None
  out=ET.Element(NS+tag)
  for cls in n.get('class','').split():
   for k,v in css.get(cls,{}).items():out.set(k,safeval(v))
  for k,v in n.attrib.items():
   if k in ATTRS and (val:=safeval(v)) is not None:out.set(k,val)
  for k,v in declarations(n.get('style','')).items():out.set(k,safeval(v))
  if tag=='use':
   ref=n.get(XLINK,n.get('href',''))
   if not re.fullmatch(r'#[\w.-]+',ref):return None
   out.set('href',ref)
  if tag in ('text','tspan','title','desc'):
   out.text=re.sub(r'https?://[^\s<]+','',n.text or '',flags=re.I)
  if n.tail and n.tail.strip():out.tail=n.tail
  for c in n:
   q=clean(c)
   if q is not None:out.append(q)
  return out
 out=clean(root)
 if out is None:raise ValueError('no SVG')
 # Normalize ID references, remove Visio metadata and collapse whitespace.
 # ET escapes angle brackets and entities; root's size attributes are redundant in image embedding.
 out.attrib.pop('width',None);out.attrib.pop('height',None)
 svg=ET.tostring(out,encoding='unicode',short_empty_elements=True)
 if len(svg)>2000000:raise ValueError(f'SVG exceeds 2 MB ({len(svg)})')
 if len(list(out.iter()))>30000:raise ValueError('too many SVG elements')
 if not any(n.tag in (NS+'path',NS+'rect',NS+'circle',NS+'ellipse',NS+'text',NS+'use') for n in out.iter()):raise ValueError('empty artwork')
 return svg
def category(r):
 t=(r['source']+' '+r['name']).lower()
 if any(x in t for x in ['блоки питания','блок питания','mean well']):return 'Питание'
 if any(x in t for x in ['шкаф','щит','рама','бокс','din-рейк']):return 'Монтаж'
 if any(x in t for x in ['клемм','колодк','шин','кросс-модул','распределительн']):return 'Клеммы и шины'
 if any(x in t for x in ['автомат','авдт','узо','вдт','выключатель','узип','предохран','рубильник']):return 'Защита'
 return 'Автоматика'
def convert(r,raw):
 w,h=round(float(r['width'])*25.4,3),round(float(r['height'])*25.4,3)
 if min(w,h)<1 or max(w,h)>10000:raise ValueError('invalid dimensions')
 svg=clean_svg(raw/r['svg'])
 contacts=[];snaps=[];seen=set()
 for i,p in enumerate(r.get('ports',[])):
  x,y=round(float(p['x'])*25.4,3),round(h-float(p['y'])*25.4,3)
  if not(-.1<=x<=w+.1 and -.1<=y<=h+.1):continue
  x,y=max(0,min(w,x)),max(0,min(h,y))
  key=p['key'];label=(p['label'] or '').strip()
  if (re.search(r'TVC\d+',key,re.I) or (re.search(r'Connections\.X\d+$',key,re.I) and (y<2 or h-y<2) and .1<x<w-.1)) and (x,y) not in seen:
   seen.add((x,y));contacts.append({'id':'c'+str(i),'name':label or key.split('.')[-1],'x':x,'y':y,'side':'top' if y<h/2 else 'bottom'})
  elif (x<.1 or w-x<.1) and abs(y-h/2)<1:
   snaps.append({'id':'s'+str(i),'name':'Боковая привязка','compatibility':'visio-side','x':x,'y':y})
 cat=category(r);name=r['displayName'] or r['name'];code=r['article'] or r['model']
 if str(code).strip()=='0':code=''
 return {'id':r['id'],'name':name[:100],'brand':r['brand'],'series':r['name'][:100],'category':cat,'code':code[:100],'prefix':'QF' if cat=='Защита' else 'XT' if cat=='Клеммы и шины' else 'A','width':w,'height':h,'svg':svg,'source':('Локальный Visio: '+r['source'])[:500],'license':'Пользовательская локальная фигура; права на исходный трафарет сохраняются у правообладателя.','contacts':contacts,'snapPoints':snaps,'snapLines':[],'variants':[]}
def main():
 ap=argparse.ArgumentParser();ap.add_argument('raw',type=Path);ap.add_argument('destination',type=Path);a=ap.parse_args()
 a.destination.mkdir(parents=True,exist_ok=True)
 by_brand=collections.defaultdict(list);errors=[];dupes=[];seen=set();sources=0
 for path in sorted(a.raw.glob('*.json')):
  try:d=json.loads(path.read_text(encoding='utf-8-sig'))
  except Exception:continue
  source=d['source'];parts=source.split('\\');file=parts[-1]
  if parts[0]=='TimVisio' and not re.match(r'^(Дин рейки|Клипсы|Коробка|Перфорированные кабель|Рама с динрейками|Резисторы|Шина соединительная|Шина TimVisio|Шины нулевые)',file,re.I):continue
  if parts[0]=='Новый' and not file.startswith('Блок питания'):continue
  if re.match(r'^(Провода|Провода перемычки|Провод |Наклейки|Наклейка|Земля\.vss)',file,re.I):continue
  sources+=1
  for err in d['errors']:errors.append({'source':d['source'],'error':err})
  for r in d['records']:
   try:
    f=convert(r,a.raw)
    # Deduplicate copied directories using article/name, exact size, and normalized graphic hash where article absent.
    key=(f['brand'].lower(),f['code'].lower(),f['name'].lower(),f['width'],f['height'], hashlib.sha256(f['svg'].encode()).hexdigest())
    if key in seen:dupes.append({'source':r['source'],'name':f['name'],'code':f['code']});continue
    seen.add(key);by_brand[f['brand']].append(f)
   except Exception as e:errors.append({'source':r['source'],'name':r['name'],'error':str(e)})
 inventory=[]
 for brand,figures in by_brand.items():
  chunks=[];current=[];size=0
  for f in figures:
   n=len(json.dumps(f,ensure_ascii=False).encode('utf-8'))
   if current and (len(current)>=80 or size+n>7_500_000):chunks.append(current);current=[];size=0
   current.append(f);size+=n
  if current:chunks.append(current)
  for i,chunk in enumerate(chunks,1):
   name=f'{brand} — часть {i:02}.json'
   (a.destination/name).write_text(json.dumps({'format':'panel-workbench-figures','version':1,'figures':chunk},ensure_ascii=False,separators=(',',':')),encoding='utf-8')
   inventory.append({'brand':brand,'file':name,'figures':len(chunk),'contacts':sum(len(f['contacts']) for f in chunk)})
 report={'sources':sources,'figures':sum(x['figures'] for x in inventory),'contacts':sum(x['contacts'] for x in inventory),'duplicates':dupes,'errors':errors,'packages':inventory}
 (a.destination/'report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf-8')
 print(json.dumps({k:len(v) if isinstance(v,list) else v for k,v in report.items()},ensure_ascii=False))
if __name__=='__main__':main()
