import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
const source=process.env.DIN_STUDIO_LIBRARY || path.resolve('..', 'DIN Studio — библиотека Visio.json');
if(!fs.existsSync(source)){console.warn('Visio library is absent; building base catalog only. Set DIN_STUDIO_LIBRARY to the full JSON package.');process.exit(0);}
const raw=fs.readFileSync(source,'utf8').replace(/^\uFEFF/,'');
const parsed=JSON.parse(raw);
if(parsed.format!=='panel-workbench-figures'||parsed.version!==1||!Array.isArray(parsed.figures)||!parsed.figures.length)throw new Error('Invalid Visio library');
// Read observed defaults from the original local Visio export, never evaluate ShapeSheet formulas.
const rawDir=process.env.DIN_STUDIO_VISIO_RAW || path.resolve('..','Visio-import','raw');
const names={Nominal:'Номинал',Curve:'Характеристика',Leakage:'Ток утечки',Type:'Тип',Color:'Цвет',Model:'Модель',Contacts:'Контакты',Switch:'Положение',Breaker:'Положение выключателя'};
const metadata=new Map();
if(fs.existsSync(rawDir)){
 for(const filename of fs.readdirSync(rawDir).filter(x=>x.endsWith('.json'))){
  let doc;try{doc=JSON.parse(fs.readFileSync(path.join(rawDir,filename),'utf8').replace(/^\uFEFF/,''));}catch{continue;}
  for(const record of doc.records??[]){const attrs={};for(const [key,label] of Object.entries(names)){const value=record.properties?.['Prop.'+key]?.value;if(typeof value==='string'&&value.trim()&&value.length<=250)attrs[label]=value.trim();}if(Object.keys(attrs).length)metadata.set(record.id,attrs);}
 }
}
let enriched=0;for(const figure of parsed.figures){const attrs=metadata.get(figure.id);if(attrs){figure.attributes={...figure.attributes,...attrs};enriched++;}}
const payload=gzipSync(Buffer.from(JSON.stringify(parsed)),{level:9}).toString('base64');
console.log('Visio figures with observed properties: '+enriched);
const output='dist/index.html';
const html=fs.readFileSync(output,'utf8');
if(!html.includes('</head>'))throw new Error('Missing HTML head');
fs.writeFileSync(output,html.replace('</head>', `<script id="din-embedded-library" type="application/octet-stream">${payload}</script></head>`));
console.log(`Embedded ${parsed.figures.length} figures; compressed base64 ${payload.length} bytes`);
