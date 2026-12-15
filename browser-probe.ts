import RoutingWorker from './src/routing.worker?worker&inline';
import { blankProject, parseProject, registerEmbeddedFigures, exportFigureLibrary, setCustomFigures, validateFigure, wireColors, wireRoute, type Project } from './src/model';

const output = document.querySelector('#result')!;
const figure = validateFigure({
  id: 'probe-own', name: 'Probe', brand: 'Test', series: '', category: 'Test', code: 'probe', prefix: 'QF',
  width: 20, height: 50, svg: '<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="50"/></svg>',
  source: 'synthetic', license: 'test',
  contacts: [{id:'top', name:'Top', x:7, y:0, side:'top'},{id:'bottom', name:'Bottom', x:13, y:50, side:'bottom'}],
  snapPoints: [], snapLines: [], variants: []
});
const base = blankProject('Worker probe','free');
base.customFigures = [figure];
base.devices = [['start',0,0],['end',160,200],['block',68,104]].map(([id,x,y])=>({
  id:String(id), x:Number(x), y:Number(y), model:figure.id, label:String(id), notes:'', layerId:'base'
}));
base.wires = [
  {id:'auto', index:1, from:{device:'start', side:'bottom', pole:0, contactId:'bottom'}, to:{device:'end', side:'top', pole:0, contactId:'top'}, color:wireColors[0].value, section:1.5, avoidObstacles:true},
  {id:'manual', index:2, from:{device:'start', side:'bottom', pole:0, contactId:'bottom'}, to:{device:'end', side:'top', pole:0, contactId:'top'}, color:wireColors[0].value, section:1.5, waypoints:[{x:61,y:82},{x:61,y:187}]}
];
const obstacle = structuredClone(base);
obstacle.devices[2].x += 250;
const channel = structuredClone(obstacle);
channel.mounts = [{id:'duct', kind:'duct', name:'Duct', x:30, y:100, width:30, height:70}];
channel.guides = [{id:'guide',axis:'x',position:94}];
const parameters = structuredClone(channel);
parameters.wires[0].section = 4;
parameters.wires[0].avoidObstacles = false;
const alternateCatalog = structuredClone(base);
alternateCatalog.customFigures = [{...figure, contacts:figure.contacts.map(c=>({...c,x:c.x+2}))}];
const cases: [string, Project][] = [['initial',base],['obstacle',obstacle],['channel-and-guide',channel],['parameters',parameters],['undo-snapshot',channel],['redo-snapshot',parameters],['reopened',parseProject(JSON.stringify(base))],['alternate-catalog',alternateCatalog],['original-catalog',base]];

async function verify() {
  const worker = new RoutingWorker();
  try {
    const measurements = [];
    for (const [name, project] of cases) {
      setCustomFigures(project.customFigures);
      const expected = project.wires.map(wire=>({id:wire.id, points:wireRoute(project.devices,wire,project)}));
      if (expected.some(route=>route.points.length < 2)) throw new Error('Empty oracle ' + name);
      const started = performance.now();
      const actual = await new Promise((resolve,reject)=>{
        const limit = setTimeout(()=>reject(new Error('Timeout ' + name)),10000);
        worker.onmessage = ({data})=>{
          clearTimeout(limit);
          if (data.type !== 'results' || data.requestId !== name) reject(new Error(data.error ?? 'Wrong worker response'));
          else resolve(data.results);
        };
        worker.onerror = event=>{clearTimeout(limit);reject(new Error(event.message));};
        worker.postMessage({project,requestId:name});
      });
      if (JSON.stringify(actual)!==JSON.stringify(expected)) throw new Error('Route mismatch ' + name);
      const manual = expected.find(route=>route.id==='manual')!;
      if (!project.wires[1].waypoints!.every(p=>manual.points.some(q=>q.x===p.x&&q.y===p.y))) throw new Error('Manual point missing ' + name);
      measurements.push({name,routes:expected.length,elapsedMs:performance.now()-started});
    }
    const post = (message:unknown,isDone:(data:any)=>boolean):Promise<any>=>new Promise((resolve,reject)=>{
      const limit=setTimeout(()=>reject(new Error('Timeout worker')),10000);
      worker.onmessage=({data})=>{if(!isDone(data))return;clearTimeout(limit);resolve(data);};
      worker.onerror=event=>{clearTimeout(limit);reject(new Error(event.message));};
      worker.postMessage(message);
    });
    const embeddedFigure=validateFigure({
      id:'probe-embedded',name:'Probe embedded',brand:'Test',series:'',category:'Test',code:'probe-emb',prefix:'QF',
      width:20,height:50,svg:'<svg xmlns="http://www.w3.org/2000/svg"><rect width="20" height="50"/></svg>',
      source:'synthetic',license:'test',
      contacts:[{id:'top',name:'Top',x:7,y:0,side:'top'},{id:'bottom',name:'Bottom',x:13,y:50,side:'bottom'}],
      snapPoints:[],snapLines:[],variants:[]
    });
    const embeddedLibrary=exportFigureLibrary([embeddedFigure]);
    registerEmbeddedFigures(embeddedLibrary);
    const started=performance.now();
    await post({type:'catalog',text:embeddedLibrary},data=>data.type==='catalog-ready');
    const embeddedProject=structuredClone(base);
    embeddedProject.customFigures=[];
    embeddedProject.devices=embeddedProject.devices.map(device=>({...device,model:embeddedFigure.id}));
    const expected=embeddedProject.wires.map(wire=>({id:wire.id,points:wireRoute(embeddedProject.devices,wire,embeddedProject)}));
    if(expected.some(route=>route.points.length<2))throw new Error('Empty oracle embedded');
    const reply=await post({project:embeddedProject,requestId:'embedded'},data=>data.requestId==='embedded');
    if(reply.type!=='results')throw new Error(reply.error??'Wrong embedded response');
    if(JSON.stringify(reply.results)!==JSON.stringify(expected))throw new Error('Route mismatch embedded');
    const manual=expected.find(route=>route.id==='manual')!;
    if(!embeddedProject.wires[1].waypoints!.every(p=>manual.points.some(q=>q.x===p.x&&q.y===p.y)))throw new Error('Manual point missing embedded');
    measurements.push({name:'embedded-only',routes:expected.length,elapsedMs:performance.now()-started});
    const bad=await post({type:'catalog',text:'not-a-library'},data=>data.type==='catalog-error');
    if(typeof bad.error!=='string'||!bad.error)throw new Error('Empty catalog error');
    output.textContent = JSON.stringify({pass:true, measurements});
  } finally {
    worker.terminate();
  }
}
verify().catch(error=>{output.textContent=JSON.stringify({pass:false,error:String(error)});});
