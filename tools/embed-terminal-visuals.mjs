import fs from 'node:fs';
import path from 'node:path';
import {gzipSync} from 'node:zlib';
// Optional private visual pack. Deliberately no default or network fetch.
const source=process.env.DIN_STUDIO_TERMINAL_VISUALS;
if(!source){console.log('No local terminal CAD pack; built-in schematic graphics remain available.');process.exit(0);}
const raw=fs.readFileSync(path.resolve(source),'utf8').replace(/^\uFEFF/,'');
if(raw.length>24*1024*1024)throw Error('CAD pack too large');
const pack=JSON.parse(raw);
if(pack.format!=='din-studio-terminal-visuals'||pack.version!==1||!Array.isArray(pack.visuals)||pack.visuals.length>500)throw Error('Invalid local CAD pack');
const filename='dist/index.html';const html=fs.readFileSync(filename,'utf8');
if(!html.includes('</head>')||html.includes('id="din-terminal-visuals"'))throw Error('Unexpected HTML state');
const payload=gzipSync(Buffer.from(raw),{level:9}).toString('base64');
fs.writeFileSync(filename,html.replace('</head>', '<script id="din-terminal-visuals" type="application/octet-stream">'+payload+'</script></head>'));
console.log('Embedded local CAD visuals:',pack.visuals.length,'compressed bytes',payload.length);
