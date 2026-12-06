import fs from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
const source=process.env.DIN_STUDIO_LIBRARY || path.resolve('..', 'DIN Studio — библиотека Visio.json');
if(!fs.existsSync(source)){console.warn('Visio library is absent; building base catalog only. Set DIN_STUDIO_LIBRARY to the full JSON package.');process.exit(0);}
const raw=fs.readFileSync(source,'utf8').replace(/^\uFEFF/,'');
const parsed=JSON.parse(raw);
if(parsed.format!=='panel-workbench-figures'||parsed.version!==1||!Array.isArray(parsed.figures)||!parsed.figures.length)throw new Error('Invalid Visio library');
const payload=gzipSync(Buffer.from(raw),{level:9}).toString('base64');
const output='dist/index.html';
const html=fs.readFileSync(output,'utf8');
if(!html.includes('</head>'))throw new Error('Missing HTML head');
fs.writeFileSync(output,html.replace('</head>', `<script id="din-embedded-library" type="application/octet-stream">${payload}</script></head>`));
console.log(`Embedded ${parsed.figures.length} figures; compressed base64 ${payload.length} bytes`);
