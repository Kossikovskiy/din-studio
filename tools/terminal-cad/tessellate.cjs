/* Offline only: manufacturer STEP -> mesh JSON. No runtime CAD dependency or network fetch.
Usage: node tools/terminal-cad/tessellate.cjs manifest.json mesh-directory
manifest = [{brand,code,file,source}], paths relative to manifest file. */
const fs=require('node:fs'),path=require('node:path');
const [manifestPath,dest]=process.argv.slice(2);if(!manifestPath||!dest)throw Error('Expected manifest and output directory');
const manifest=JSON.parse(fs.readFileSync(manifestPath,'utf8'));
if(!Array.isArray(manifest)||manifest.length>500)throw Error('Invalid manifest');
const load=require(process.env.OCCT_IMPORT_JS||'occt-import-js'),base=path.dirname(path.resolve(manifestPath));
(async()=>{const occt=await load();fs.mkdirSync(dest,{recursive:true});let failed=0;
 for(const v of manifest){try{
  if(!v||!['EKF','DKC'].includes(v.brand)||typeof v.code!=='string'||typeof v.file!=='string'||typeof v.source!=='string')throw Error('Invalid entry');
  const file=path.resolve(base,v.file),data=fs.readFileSync(file);if(data.length>40*1024*1024||!data.subarray(0,32).toString().includes('ISO-10303-21'))throw Error('Not supported STEP');
  const r=occt.ReadStepFile(data,{linearUnit:'millimeter',linearDeflectionType:'absolute_value',linearDeflection:0.065,angularDeflection:0.35});if(!r.success||!r.meshes.length)throw Error('CAD import failed');
  const min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(const m of r.meshes){const p=m.attributes.position.array;for(let i=0;i<p.length;i++){min[i%3]=Math.min(min[i%3],p[i]);max[i%3]=Math.max(max[i%3],p[i]);}}
  const filename=v.brand+'-'+v.code.replace(/[^\w.-]/g,c=>'_'+c.charCodeAt(0).toString(16)+'_')+'.json',target=path.join(dest,filename);
  fs.writeFileSync(target,JSON.stringify({brand:v.brand,code:v.code,source:v.source,file:v.file,min,max,meshes:r.meshes}));console.log(v.code,max.map((a,i)=>+(a-min[i]).toFixed(3)));
 }catch(e){failed++;console.error(v?.code,e.message);}}
 if(failed)process.exitCode=1;
})().catch(e=>{console.error(e);process.exitCode=1});
