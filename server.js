"use strict";
const http=require('http'),fs=require('fs'),path=require('path'),crypto=require('crypto');
const {WebSocketServer,WebSocket}=require('ws');
const ROOT=__dirname,PORT=Number(process.env.PORT||3000),rooms=new Map(),sessions=new Map();
const MAX=4;
const cues93=new Set(["cultivar","axe", "bat", "cross", "fuel", "gate", "glass", "hammer", "hurt", "inner", "katana", "knife", "lighter", "lunge", "outer", "paneHit", "pistol", "pry", "shards", "shotgun", "smg", "start", "treeFall", "window", "woodHit"]);
// Todas las acciones llegan a este proceso por el bucle de eventos de Node.
// Se aceptan en orden de recepción del servidor, con condición de valor anterior.
const ALLOWED_PATHS=new Set(['agricultural','hospital','ds','loot','searched','homes','police','shopLoot','parkingBins','dropped','fires','cars','burned','treeHits','station','parking','shop','throwables']);
const DEPOT_TRUCK='farm-depot-truck',BACKHOE='farm-backhoe';
const protectedVehicle=id=>id===DEPOT_TRUCK||id===BACKHOE;
const TRUCK_HALF_WIDTH=78,TRUCK_HALF_LENGTH=278;
function truckParts(car){
 const angle=car.trailerAngle??car.angle;
 const cab={x:car.x,y:car.y,angle:car.angle,hw:78,hl:111};
 if(car.trailerLost)return [cab];
 return [cab,{
  x:car.x-Math.sin(car.angle)*113-Math.sin(angle)*175,
  y:car.y+Math.cos(car.angle)*113+Math.cos(angle)*175,angle,hw:75,hl:175
 }];
}
function truckDistance(p,car){
 return Math.min(...truckParts(car).map(part=>{
  const dx=p.x-part.x,dy=p.y-part.y,c=Math.cos(part.angle),sn=Math.sin(part.angle);
  return Math.hypot(Math.max(0,Math.abs(dx*c+dy*sn)-part.hw),
                   Math.max(0,Math.abs(dy*c-dx*sn)-part.hl));
 }));
}
const own=(o,k)=>Object.prototype.hasOwnProperty.call(o,k);
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
function at(root,path){let node=root;for(const key of path){if(!node||typeof node!=='object'||!own(node,key))return undefined;node=node[key]}return node}
function commitPatch(room,patch){
 const path=patch?.path;
 if(!Array.isArray(path)||path.length<1||path.length>9||!ALLOWED_PATHS.has(path[0]))return {ok:false,reason:'Ruta inválida'};
 if(path[0]==='agricultural'){
  const [,field,index]=path;
  const valid=field==='wateringUses'?path.length===2:path.length===3&&(
   field==='pens'&&Number.isInteger(index)&&index>=0&&index<4||
   field==='plots'&&Number.isInteger(index)&&index>=0&&index<60||
   field==='outerAnimalGates'&&['north','south'].includes(index)||
   field==='outerFarmGates'&&['west','east'].includes(index));
  if(!valid)return {ok:false,reason:'Ruta agrícola inválida'};
 }
 for(const key of path)if(!(typeof key==='string'&&key.length<=64&&key!=='__proto__'&&key!=='prototype'&&key!=='constructor'||Number.isInteger(key)&&key>=0&&key<100000))return {ok:false,reason:'Ruta inválida'};
 let parent=room.world;
 for(let i=0;i<path.length-1;i++){
  if(!parent||typeof parent!=='object'||!own(parent,path[i]))return {ok:false,reason:'Elemento inexistente'};
  parent=parent[path[i]];
 }
 if(!parent||typeof parent!=='object')return {ok:false,reason:'Elemento inexistente'};
 const last=path[path.length-1],current=own(parent,last)?parent[last]:null;
 if(!eq(current,patch.before))return {ok:false,reason:'Otro jugador modificó este objeto primero',value:current};
 if(path[0]==='agricultural'&&!validFarmState(path[1],current,patch.after))
  return {ok:false,reason:'Estado agrícola inválido',value:current};
 if(JSON.stringify(patch.after).length>180000)return {ok:false,reason:'Acción demasiado grande'};
 if(patch.after===null&&Array.isArray(parent)&&Number.isInteger(last))parent.splice(last,1);
 else parent[last]=patch.after;
 return {ok:true};
}
function validFarmState(field,current,next){
 if(field==='wateringUses')return Number.isInteger(next)&&next>=0&&next<=5;
 if(!current||!next||typeof next!=='object'||Array.isArray(next))return false;
 if(field==='plots')return next.x===current.x&&next.y===current.y&&next.cropType===current.cropType&&
  (next.planted===null||next.planted===next.cropType)&&Number.isInteger(next.stage)&&next.stage>=0&&next.stage<=3&&
  typeof next.tilled==='boolean'&&typeof next.wateredStage==='boolean';
 return typeof next.open==='boolean'&&Number.isFinite(next.hits)&&next.hits>=0&&next.hits<=(next.metal?60:40)&&
  (next.motionFrom===undefined||Number.isFinite(next.motionFrom))&&
  (next.motionStart===undefined||Number.isFinite(next.motionStart));
}
const send=(ws,m)=>{if(ws?.readyState===WebSocket.OPEN)ws.send(JSON.stringify(m))};
const all=(room,msg)=>{for(const p of room.players.values())send(p.ws,msg)};
const publicPlayers=room=>[...room.players.values()].map(p=>({animAction:p.animAction||'caminar',animPhase:p.animPhase||0,id:p.id,name:p.name,skin:p.skin,vw:p.vw,vh:p.vh,x:p.x,y:p.y,in:p.in,home:p.home,seat:p.seat,car:p.car,facing:p.facing,stride:p.stride,coopItem:p.coopItem??null,weaponAngle:p.weaponAngle??0,flashlightOn:!!p.flashlightOn,tentSleeping:!!p.tentSleeping,hose:p.hose??null,hospitalMode:!!p.hospitalMode}));
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.webmanifest':'application/manifest+json','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ico':'image/x-icon','.txt':'text/plain; charset=utf-8'};
const httpServer=http.createServer((req,res)=>{
 let pathname;try{pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname)}catch{res.writeHead(400);return res.end()}
 if(pathname==='/health'){res.writeHead(200,{'Content-Type':'application/json'});return res.end(JSON.stringify({ok:true,rooms:rooms.size}))}
 if(pathname==='/'||pathname.endsWith('/'))pathname+='index.html';
 const f=path.resolve(ROOT,'.'+pathname);
 if(!f.startsWith(ROOT+path.sep)||/(?:^|\/)(?:node_modules|\.git)(?:\/|$)/.test(f)||['server.js','package.json','package-lock.json'].includes(path.basename(f))){res.writeHead(403);return res.end()}
 fs.stat(f,(err,stat)=>{if(err||!stat.isFile()){res.writeHead(404);return res.end('No encontrado')}
 res.writeHead(200,{'Content-Type':mime[path.extname(f)]||'application/octet-stream','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});fs.createReadStream(f).pipe(res)});
});
const wss=new WebSocketServer({server:httpServer,path:'/coop',perMessageDeflate:{threshold:1024,serverNoContextTakeover:true,clientNoContextTakeover:true,zlibDeflateOptions:{level:2}},maxPayload:2*1024*1024});
function newCode(){let c;do{c=crypto.randomBytes(3).toString('hex').toUpperCase()}while(rooms.has(c));return c}
function close(room,why='El anfitrión cerró la partida'){
 all(room,{type:'closed',reason:why});rooms.delete(room.code);
 for(const p of room.players.values()){sessions.delete(p.ws);try{p.ws.close()}catch{}}
}
function notify(room){all(room,{type:'players',hostId:room.host,players:publicPlayers(room)})}
function disconnect(ws){const p=sessions.get(ws);if(!p)return;sessions.delete(ws);const room=rooms.get(p.room);if(!room)return;
 if(room.host===p.id)return close(room,'El anfitrión se desconectó; la sala se cerró');
 if(p.tentSleeping)leaveTent(room,p);
 room.players.delete(p.id);delete room.seats[p.id];all(room,{type:'seats',seats:room.seats});notify(room)
}
const clamp=(n,min,max)=>Math.max(min,Math.min(max,n));
function join(ws,room,name){const id=crypto.randomUUID();const used=new Set([...room.players.values()].map(q=>q.skin));const skin=[0,1,2,3].find(i=>!used.has(i));const p={id,skin,ws,room:room.code,name:String(name||'Jugador').slice(0,20).replace(/[<>]/g,''),x:0,y:0,in:false,hospitalMode:false,home:0,seat:null,car:null,facing:'S',stride:0,animAction:'caminar',animPhase:0,coopItem:null,weaponAngle:0,flashlightOn:false};
 room.players.set(id,p);sessions.set(ws,p);
 send(ws,{type:'joined',id,host:room.host===id||!room.host,hostId:room.host||id,code:room.code,players:publicPlayers(room),world:room.world,seats:room.seats,revision:room.revision});notify(room);return p
}
// Botín con arbitraje único del servidor: primera solicitud válida gana.
// Las pertenencias (inventario) no forman parte del estado compartido.
function lootTarget(world,source,player){
 if(!world||!source||typeof source!=='object')return null;
 const i=source.index,h=source.home;
 if(!Number.isInteger(i)||i<0||i>500)return null;
 if(source.type==='depot-cabinet'){
  const cabinet=world.agricultural?.depot?.cabinets?.[i];
  return cabinet&&player&&(cabinet.kind!=='safe'||player.depotCode)&&!player.in&&!player.hospitalMode&&!player.seat&&
   Math.hypot(player.x-cabinet.x,player.y-cabinet.y)<=136?cabinet.contents:null;
 }
 if(source.type==='barn-wardrobe'){
  const cabinet=world.agricultural?.barnWardrobe;
  return i===0&&cabinet&&player&&!player.in&&!player.hospitalMode&&!player.seat&&
   Math.hypot(player.x-cabinet.x,player.y-cabinet.y)<=135?cabinet.contents:null;
 }
 if(source.type==='home'){
  if(!Number.isInteger(h)||h<0||h>500)return null;
  return world.homes?.[h]?.loot?.[i]??null;
 }
 if(source.type==='police'||source.type==='armory')return world.police?.loot?.[i]??null;
 if(source.type==='shop')return world.shopLoot?.[i]??null;
 if(source.type==='bin')return world.parkingBins?.[i]??null;
 if(source.type==='hospital')return world.hospital?.storage?.[i]??null;
 return null;
}
function nearDepotPoint(player,point,range){
 return !!point&&!player.in&&!player.hospitalMode&&!player.seat&&Math.hypot(player.x-point.x,player.y-point.y)<=range;
}
function depotGateState(room,open){
 const depot=room.world?.agricultural?.depot;
 if(!depot)return;
 if(depot.open!==open){depot.open=open;room.revision++;}
 if(!open)room.depotFootClose=false;
 all(room,{type:'depot-gate',open:depot.open,revision:room.revision});
}
function garageThresholdOccupied(room){
 const box=room.world?.agricultural?.depot?.threshold?.opening;
 if(!box)return false;
 const [l,t,r,b]=box;
 const actors=[...room.players.values(),...(room.world.z||[]).filter(z=>z.hp>0)];
 if(actors.some(o=>!o.in&&!o.seat&&!o.tentSleeping&&o.x>l-22&&o.x<r+22&&o.y>t-22&&o.y<b+22))return true;
 return (room.world.cars||[]).filter(c=>!c.in).some(car=>{
  const parts=car.id===DEPOT_TRUCK?truckParts(car):[{...car,hw:car.id===BACKHOE?198:47,hl:car.id===BACKHOE?164:66}];
  return parts.some(part=>{
   const cos=Math.abs(Math.cos(part.angle)),sin=Math.abs(Math.sin(part.angle));
   const rx=part.hw*cos+part.hl*sin,ry=part.hl*cos+part.hw*sin;
   return part.x>l-rx&&part.x<r+rx&&part.y>t-ry&&part.y<b+ry;
  });
 });
}
function trackDepotFootCross(room,p,previous){
 const depot=room.world?.agricultural?.depot,g=depot?.threshold;
 if(!g||!depot.open||p.in||p.hospitalMode||p.seat||p.tentSleeping||previous.in)return;
 if((previous.y<g.y)!==(p.y<g.y)&&Math.hypot(previous.x-p.x,previous.y-p.y)<185&&
  Math.abs(p.x-g.x)<g.halfWidth&&Math.abs(previous.x-g.x)<g.halfWidth)room.depotFootClose=true;
}
function closeDepotWhenClear(room){
 if(room.depotFootClose&&!garageThresholdOccupied(room))depotGateState(room,false);
}
function partDistance(p,part){
 const dx=p.x-part.x,dy=p.y-part.y,c=Math.cos(part.angle),sn=Math.sin(part.angle);
 return Math.hypot(Math.max(0,Math.abs(dx*c+dy*sn)-part.hw),Math.max(0,Math.abs(dy*c-dx*sn)-part.hl));
}
function heavyVehicleBurning(room,id){
 return Array.from(room.heavyVehicleFires?.values()||[]).some(fire=>fire.vehicle===id);
}
function igniteHeavyVehicle(room,p,m){
 const car=room.world?.cars?.find(c=>c.id===m.vehicle);
 if(!car||!protectedVehicle(car.id)||car.in||car.wreck||p.coopItem!==21||p.in||p.hospitalMode||p.seat||p.tentSleeping)return;
 const section=m.part==='trailer'?'trailer':'body';
 const body=car.id===DEPOT_TRUCK?truckParts(car)[section==='trailer'?1:0]:section==='body'?{...car,hw:198,hl:164}:null;
 if(!body||partDistance(p,body)>116)return;
 const id='car:'+car.id+(section==='trailer'?':trailer':'');
 room.heavyVehicleFires??=new Map();
 if(room.heavyVehicleFires.has(id)){send(p.ws,{type:'notice',message:'Ya está ardiendo'});return;}
 const fire={id,vehicle:car.id,part:section,x:body.x,y:body.y,r:section==='trailer'?150:132,in:false,ends:room.world.day+10};
 room.heavyVehicleFires.set(id,fire);
 (room.world.fires??=[]).push(fire);
 Object.assign(car,{speed:0,motor:false,siren:false});
 room.revision++;
 all(room,{type:'heavy-vehicle-fire',fire,by:p.id,revision:room.revision});
}
function synchronizeHeavyFires(room,world){
 if(!room.heavyVehicleFires)room.heavyVehicleFires=new Map((world.fires||[]).filter(f=>f.vehicle&&protectedVehicle(f.vehicle)).map(f=>[f.id,f]));
 const destroyed=room.heavyDestroyed??=new Set();
 let seatsChanged=false;
 for(const [id,fire] of room.heavyVehicleFires){
  if(world.day<fire.ends)continue;
  room.heavyVehicleFires.delete(id);
  if(fire.part==='trailer')room.trailerLost=true;
  else{
   destroyed.add(fire.vehicle);
   for(const p of room.players.values())if(p.car===fire.vehicle){
    delete room.seats[p.id];p.car=null;p.seat=null;seatsChanged=true;
   }
  }
  room.revision++;
  all(room,{type:'heavy-vehicle-fire-end',fire,revision:room.revision});
 }
 if(seatsChanged){all(room,{type:'seats',seats:room.seats});notify(room);}
 world.cars=(world.cars||[]).filter(car=>!destroyed.has(car.id));
 for(const car of world.cars){
  if(car.id===DEPOT_TRUCK&&room.trailerLost)car.trailerLost=true;
  if(heavyVehicleBurning(room,car.id))Object.assign(car,{speed:0,motor:false,siren:false});
 }
 world.fires=(world.fires||[]).filter(f=>!f.vehicle||!protectedVehicle(f.vehicle)).concat([...room.heavyVehicleFires.values()]);
}
function depotRoomDoor(room,p,m){
 const d=room.world?.agricultural?.depot?.doors?.[m.index];
 if(!d||!Number.isInteger(m.index)||m.index<0||m.index>6)return;
 const action=m.action,zombie=action==='zombie',now=Date.now();
 if(zombie){
  if(p.id!==room.host||now-(room.depotZombieStrikes?.[m.index]||0)<720)return;
  (room.depotZombieStrikes??=[])[m.index]=now;
 }else if(!nearDepotPoint(p,d,139))return;
 if(action==='toggle'){
  if(!d.hp||d.boards||d.locked&&p.coopItem!==22)return;
 }else if(action==='board'){
  if(!d.hp||d.boards||p.coopItem!==23||p.depotWood<2)return;
 }else if(action==='hit'||zombie){
  if(!d.boards&&(!d.hp||d.open)||!zombie&&![1,2,22,73].includes(p.coopItem))return;
 }else return;
 if(action==='board'||action==='toggle'&&d.open){
  const [l,t,r,b]=d.threshold;
  const inThreshold=o=>!o.in&&o.hp!==0&&o.x>l-22&&o.x<r+22&&o.y>t-22&&o.y<b+22;
  if([...room.players.values(),...(room.world.z||[])].some(inThreshold)){
   send(p.ws,{type:'notice',message:'Umbral ocupado'});return;
  }
 }
 if(action==='toggle'){d.open=!d.open;d.locked=false;}
 else if(action==='board'){d.open=false;d.boards=10;p.depotWood-=2;}
 else if(d.boards)d.boards--;
 else if(--d.hp===0){d.open=true;d.locked=false;}
 room.revision++;
 all(room,{type:'depot-room-door',index:m.index,state:d,action,by:p.id,revision:room.revision});
}
function depotComputer(room,p,m){
 const device=room.world?.agricultural?.depot?.computer;
 const gun=[4,5,6].includes(m.weapon);
 if(!device||device.hits>=2||p.coopItem!==m.weapon||
    ![0,1,2,3,4,5,6,22,30,67,73].includes(m.weapon)||!nearDepotPoint(p,device.front,gun?560:150))return;
 device.hits++;
 const drops=device.hits===2?device.salvage:[];
 for(const item of drops){
  (room.world.dropped??=[]).push(item);
  (room.recentDrops??=new Map()).set(item.dropId,{at:Date.now(),item});
 }
 room.revision++;
 all(room,{type:'depot-computer',hits:device.hits,drops,weapon:m.weapon,by:p.id,revision:room.revision});
}
function leaveTent(room,p){
 if(room.tentOccupant!==p.id)return;
 room.tentOccupant=null;
 p.tentSleeping=false;
 all(room,{type:'tent-occupant',id:null});
 notify(room);
}
function tentAccess(room,p,enter){
 const tent=room.world?.agricultural?.forest?.tent;
 if(!tent||typeof enter!=='boolean')return;
 if(!enter){leaveTent(room,p);return;}
 if(!tent.hp||room.tentOccupant||!nearDepotPoint(p,tent.door,140)){
  send(p.ws,{type:'notice',message:tent.hp?'La carpa está ocupada o lejos':'Carpa destruida'});
  return;
 }
 const enteredFrom={x:p.x,y:p.y};
 room.tentOccupant=p.id;
 p.tentSleeping=true;
 p.x=tent.x;p.y=tent.y;
 p.sleepStartedAt=Date.now();
 all(room,{type:'tent-occupant',id:p.id,enteredFrom});
 notify(room);
}
function tentHit(room,p){
 const tent=room.world?.agricultural?.forest?.tent;
 const sleeper=room.players.get(room.tentOccupant);
 const now=Date.now();
 if(p.id!==room.host||!tent?.hp||!sleeper||now-(room.lastTentHit||0)<900)return;
 room.lastTentHit=now;
 tent.hp--;room.revision++;
 all(room,{type:'tent-health',hp:tent.hp,revision:room.revision});
 if(!tent.hp){
  send(sleeper.ws,{type:'notice',message:'La carpa se rompió'});
  leaveTent(room,sleeper);
 }
}
function publishCamp(room,state,by=null,action=null){
 room.revision++;
 all(room,{type:'forest-campfire',state,by,action,revision:room.revision});
}
function advanceCamp(room,now=Date.now()){
 const state=room.world?.agricultural?.forest?.camp;
 if(!state?.nextBurnAt||now<state.nextBurnAt)return;
 const amount=Math.floor((now-state.nextBurnAt)/180000)+1;
 state.wood=Math.max(0,state.wood-amount);
 state.nextBurnAt=state.wood?state.nextBurnAt+amount*180000:0;
 publishCamp(room,state);
}
function campAction(room,p,action){
 const state=room.world?.agricultural?.forest?.camp;
 if(!nearDepotPoint(p,state,148))return;
 const now=Date.now();
 if(now-(p.campActionAt||0)<140)return;
 p.campActionAt=now;
 advanceCamp(room,now);
 if(action==='fuel'&&p.coopItem===23&&p.depotWood>0){
  p.depotWood--;state.wood++;publishCamp(room,state,p.id,action);
 }else if(action==='ignite'&&p.coopItem===21){
  if(state.nextBurnAt||state.wood<2){
   send(p.ws,{type:'notice',message:state.nextBurnAt?'La fogata ya está encendida':'Necesitás al menos 2 de Madera para encenderla'});
   return;
  }
  state.nextBurnAt=now+180000;publishCamp(room,state,p.id,action);
 }
}
function depotYardGate(room,p,index){
 const gate=room.world?.agricultural?.depot?.yardGates?.[index];
 if(!Number.isInteger(index)||!gate||p.in||p.hospitalMode||p.seat)return;
 const [l,t,r,b]=gate.deck,[x]=gate.center;
 if(Math.abs(p.x-x)>166||p.y<t-36||p.y>b+36)return;
 if(gate.open){
  const people=[...room.players.values(),...(room.world.z||[]).filter(z=>z.hp>0)];
  const peopleBlock=people.some(o=>!o.in&&!o.seat&&o.x>l-18&&o.x<r+18&&o.y>t-18&&o.y<b+18);
  const carBlocks=(room.world.cars||[]).some(car=>{
   if(car.in)return false;
   const parts=car.id===DEPOT_TRUCK?truckParts(car):[{...car,hw:car.id===BACKHOE?198:47,hl:car.id===BACKHOE?164:66}];
   return parts.some(part=>{
    const cos=Math.abs(Math.cos(part.angle)),sin=Math.abs(Math.sin(part.angle));
    const rx=part.hw*cos+part.hl*sin,ry=part.hl*cos+part.hw*sin;
    return part.x>l-rx&&part.x<r+rx&&part.y>t-ry&&part.y<b+ry;
   });
  });
  if(peopleBlock||carBlocks){send(p.ws,{type:'notice',message:'El portón está ocupado'});return;}
 }
 const now=room.world.day;
 const progress=gate.start===undefined?Number(gate.open):gate.from+(Number(gate.open)-gate.from)*clamp((now-gate.start)/.65,0,1);
 Object.assign(gate,{open:!gate.open,from:progress,start:now});
 room.revision++;
 all(room,{type:'depot-yard-gate',index,state:gate,revision:room.revision});
}
function applyBackhoePushes(room,p,backhoe,pushes){
 if(!Array.isArray(pushes))return;
 for(const move of pushes.slice(0,8)){
  const car=room.world.cars.find(c=>String(c.id)===move?.id);
  if(!car||car===backhoe||car.in||heavyVehicleBurning(room,car.id)||Math.abs(car.speed||0)>5||!Number.isFinite(move.x)||!Number.isFinite(move.y)||
   Object.values(room.seats).some(seat=>seat.car===move.id)||
   Math.hypot(backhoe.x-car.x,backhoe.y-car.y)>490||Math.hypot(move.x-car.x,move.y-car.y)>155)continue;
  Object.assign(car,{x:move.x,y:move.y,speed:0});
  (room.backhoePushes??=new Map()).set(move.id,{x:car.x,y:car.y,at:Date.now()});
  for(const q of room.players.values())if(q!==p)send(q.ws,{type:'vehicle',car:move.id,state:{
   x:car.x,y:car.y,angle:car.angle,trailerAngle:car.trailerAngle,in:false,home:null,speed:0,fuel:car.fuel,condition:car.condition,motor:!!car.motor,unlocked:car.unlocked,siren:!!car.siren
  }});
 }
}
function takeLoot(room,p,m){
 const source=m.source,contents=lootTarget(room.world,source,p),index=m.index;
 if(!Array.isArray(contents)||!Number.isInteger(index)||index<0||index>=contents.length){
  send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:false,reason:'Ya no está disponible'});return;
 }
 const armory=source.type==='armory';
 const entry=armory?{id:contents[index],slot:index}:contents[index];
 if(entry==null||entry.id==null&&armory||!eq(entry,m.expected)){
  send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:false,reason:'Ya no está disponible'});
  all(room,{type:'loot-updated',source,contents,revision:room.revision});return;
 }
 const id=typeof entry==='number'?entry:entry.id;
 if(!Number.isInteger(id)||id<0||id>100)return;
 if(armory)contents[index]=null;else contents.splice(index,1);
 if(source.type==='home'&&!contents.length){
  const h=room.world.homes[source.home];if(h?.searched)h.searched[source.index]=true;
 }
 room.revision++;
 all(room,{type:'loot-updated',source,contents,revision:room.revision});
 send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:true,entry,revision:room.revision});
}
function takeAllLoot(room,p,m){
 const source=m.source,contents=lootTarget(room.world,source,p);
 if(!Array.isArray(contents)||!contents.length){send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:false,reason:'Ya no está disponible'});return}
 const armory=source.type==='armory';
 const entries=armory?contents.map((id,slot)=>id==null?null:{id,slot}).filter(Boolean):contents.slice();
 if(!entries.length){send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:false,reason:'Ya no está disponible'});return}
 if(armory)contents.fill(null);else contents.splice(0,contents.length);
 if(source.type==='home'){const h=room.world.homes[source.home];if(h?.searched)h.searched[source.index]=true}
 room.revision++;
 all(room,{type:'loot-updated',source,contents,revision:room.revision});
 send(p.ws,{type:'loot-result',requestId:m.requestId,source,ok:true,entries,revision:room.revision});
}

// Hospital v0.84: botín interior y equipos destructibles compartidos.
// Soltar pilas enteras: una petición atómica por persona y validación por
// orden de recepción. El servidor inserta el objeto una sola vez en el mundo.

function roomDrops(world,inside,home,hospital=false){
 if(!world)return null;
 if(inside&&hospital)return world.hospital?.dropped??null;
 if(inside)return world.homes?.[home]?.dropped??null;
 return world.dropped??(world.dropped=[]);
}
// A host snapshot is not allowed to erase a newly approved dropped item.
function mergeRecentDrops(room,world){
 const now=Date.now();
 for(const [id,entry] of room.recentDrops||[]){
  if(now-entry.at>20000){room.recentDrops.delete(id);continue}
  const items=roomDrops(world,entry.item.in,entry.item.home,entry.item.hospital);
  if(Array.isArray(items)&&!items.some(d=>d.dropId===id))items.push({...entry.item});
 }
}
function claimFloorDrop(room,p,m){
 const id=String(m.dropId||'').slice(0,160);
 if(!id||!room.world)return;
 const list=roomDrops(room.world,p.in,p.home,p.hospitalMode);
 if(!Array.isArray(list))return;
 const index=list.findIndex(d=>d.dropId===id);
 if(index<0)return;
 const item=list[index];
 if(item.in!==p.in||item.in&&!!item.hospital!==!!p.hospitalMode||item.in&&!p.hospitalMode&&item.home!==p.home||Math.hypot(item.x-p.x,item.y-p.y)>110)return;
 list.splice(index,1);room.recentDrops?.delete(id);room.revision++;
 if(id.startsWith('depot:'))(room.claimedDepotDrops??=new Set()).add(id);
 all(room,{type:'floor-drop-claimed',dropId:id,claimant:p.id,item,revision:room.revision});
}
function farmGameMinutes(world){
 const t=Math.max(0,(Number(world.day)||0)+(Number(world.sleepNightBonus)||0))*2;
 if(t<1200)return 480+Math.floor(t*.6);
 const elapsed=t-1200,days=Math.floor(elapsed/1900),phase=elapsed%1900;
 return 1200+days*1440+Math.floor(phase<500?phase*1.2:600+(phase-500)*.6);
}
function repairBarnDoor(room,p,requestId){
 if(typeof requestId!=='string'||requestId.length<1||requestId.length>40)return;
 p.barnRepairRequests??=new Set();
 if(p.barnRepairRequests.has(requestId))return;
 p.barnRepairRequests.add(requestId);
 if(p.barnRepairRequests.size>64)p.barnRepairRequests.delete(p.barnRepairRequests.values().next().value);
 const reply=(ok,reason)=>send(p.ws,{type:'barn-door-repair-result',requestId,ok,reason});
 const ag=room.world?.agricultural,door=ag?.barnThreshold;
 if(!door||p.in||p.hospitalMode||p.seat||p.coopItem!==71||
    !(Math.abs(p.x-door.x)<157&&Math.abs(p.y-door.y)<155)){
  reply(false,'Acercate a la puerta con las placas en la mano');return;
 }
 if(!Number.isInteger(ag.barnDoorHp)||ag.barnDoorHp>=20){
  reply(false,'La puerta está en perfecto estado');return;
 }
 ag.barnDoorHp=20;room.revision++;
 all(room,{type:'barn-door-repaired',by:p.id,revision:room.revision});
 reply(true);
}
function claimFarmHarvest(room,p,animalId){
 if(!room.world||p.in||p.hospitalMode||p.seat||typeof animalId!=='string')return;
 const animal=room.world.agricultural?.animals?.find(a=>a.id===animalId&&a.hp>0);
 if(animal?.type===0?p.coopItem!==75:animal?.type!==1||!p.farmShears)return;
 const item=animal.type===0?59:60;
 if(!animal||Math.hypot(animal.x-p.x,animal.y-p.y)>145){
  send(p.ws,{type:'farm-harvest-unavailable',left:0});return;
 }
 const now=farmGameMinutes(room.world);
 if(animal.harvestUntil>now){
  send(p.ws,{type:'farm-harvest-unavailable',left:animal.harvestUntil-now});return;
 }
 const until=animal.harvestUntil=now+10;
 room.revision++;
 all(room,{type:'farm-harvested',animalId,claimant:p.id,item,until,revision:room.revision});
}
function inventoryStackDrop(room,p,m){
 const requestId=String(m.requestId||'').slice(0,80);
 if(!room.world||!requestId||!Array.isArray(m.drops)||!m.drops.length||m.drops.length>150)return;
 p.stackRequests??=new Set();
 if(p.stackRequests.has(requestId))return;
 const validated=[];
 for(const entry of m.drops){
  const id=Number(entry?.id),qty=Number(entry?.qty);
  if(!Number.isInteger(id)||id<0||id>100||!Number.isInteger(qty)||qty<1||qty>9999)return;
  const item={id,qty,x:p.x,y:p.y,in:p.in,home:p.home,hospital:p.hospitalMode};
  if(typeof entry.keyFor==='string'&&entry.keyFor.length<=80)item.keyFor=entry.keyFor;
  if(Number.isInteger(entry.gateFor)&&entry.gateFor>=0&&entry.gateFor<=300)item.gateFor=entry.gateFor;
  validated.push(item);
 }
 p.stackRequests.add(requestId);
 if(p.stackRequests.size>100)p.stackRequests.delete(p.stackRequests.values().next().value);
 const hospital=p.in&&p.hospitalMode;
 const target=hospital?(room.world.hospital?.dropped??[]):p.in?(room.world.homes?.[p.home]?.dropped??[]):(room.world.dropped??=[]);
 if(hospital&&room.world.hospital)room.world.hospital.dropped=target;
 else if(p.in&&room.world.homes?.[p.home])room.world.homes[p.home].dropped=target;
 if(!Array.isArray(target))return;
 for(const [i,item] of validated.entries()){
  const dropped={...item,dropId:p.id+':'+requestId+':'+i};
  target.push(dropped);validated[i]=dropped;
  room.recentDrops??=new Map();room.recentDrops.set(dropped.dropId,{at:Date.now(),item:dropped});
 }
 room.revision++;
 all(room,{type:'inventory-stack-dropped',from:p.id,requestId,drops:validated,hospital,revision:room.revision});
 send(p.ws,{type:'inventory-stack-drop-result',requestId,ok:true});
}

// Aparatos del hospital: orden único de recepción, dos golpes, un único botín.
const HOSPITAL_APPLIANCES_84=[[477,816],[477,796],[475,856],[477,493],[477,474],[475,533],[1056,493],[1062,474],[1050,532],[1056,816],[1062,796],[1050,856],[1000,224],[1122,234],[745,1174],[803,1175]];
const H85_APPLIANCE_MATERIALS=[[40,42,43],[37,43,44],[40,42,43],[40,42,43],[37,43,44],[40,42,43],[40,42,43],[37,43,44],[40,42,43],[40,42,43],[37,43,44],[40,42,43],[37,42,44],[37,43,44],[37,43,44],[40,42,43]];
const H85_APPLIANCE_DROPS=[[477.0,983],[477.0,983],[475.0,983],[477.0,675],[477.0,675],[475.0,675],[1056.0,676],[1062.0,676],[1049.5,676],[1056.0,985],[1062.0,985],[1049.5,985],[1010,376],[1122.5,376],[944,1276],[944,1276]];

function hospitalApplianceHit(room,p,m){
 const i=Number(m.index),world=room.world,h=world?.hospital;
 if(!h||h.interiorVersion!==86||!p.in||!p.hospitalMode||!Number.isInteger(i)||i<0||i>=h.appliances.length||i>=HOSPITAL_APPLIANCES_84.length)return;
 const [x,y]=HOSPITAL_APPLIANCES_84[i];
 const weapon=Number(m.weapon);
 if(!Number.isInteger(weapon)||![0,1,2,3,4,5,6,22,30].includes(weapon))return;
 const reach=[4,5,6].includes(weapon)?580:190;
 if(Math.hypot(p.x-x,p.y-y)>reach)return;
 const hits=h.appliances[i]||0;
 if(hits>=2)return;
 h.appliances[i]=hits+1;
 const drops=[];
 if(h.appliances[i]===2){
  const ids=H85_APPLIANCE_MATERIALS[i];
  const floor=H85_APPLIANCE_DROPS[i];
  for(let j=0;j<3;j++){
   const item={id:ids[j],qty:1,x:floor[0]+(j-1)*12,y:floor[1]+(j%2)*9,in:true,hospital:true,dropId:'hosp85:'+i+':'+j,salvageId:'hospital-85-'+i+'-'+j};
   drops.push(item);(h.dropped??=[]).push(item);
  }
 }
 room.revision++;
 all(room,{type:'hospital-appliance-update',index:i,hits:h.appliances[i],weapon,by:p.id,ok:true,drops,revision:room.revision});
}

function seatOccupied(room,car){return Object.values(room.seats).filter(x=>x.car===car).map(x=>x.seat)}
function seatChange(room,p,m){
 if(m.car===null){
  const prior=room.seats[p.id];
  if(prior?.seat==='driver'){
   const car=room.world?.cars?.find(c=>String(c.id)===prior.car);
   if(car){car.speed=0;all(room,{type:'vehicle',car:prior.car,state:{x:car.x,y:car.y,angle:car.angle,in:!!car.in,home:car.home??null,speed:0,fuel:car.fuel,condition:car.condition,motor:!!car.motor,unlocked:!!car.unlocked,siren:!!car.siren}})}
  }
  delete room.seats[p.id];p.seat=null;p.car=null;all(room,{type:'seats',seats:room.seats});notify(room);return}
 if(p.seat||p.car||p.tentSleeping)return;
 const car=String(m.car||'').slice(0,80);if(!car)return;
 const carObj=room.world?.cars?.find(c=>String(c.id)===car);
 if(!carObj||heavyVehicleBurning(room,car)||!!carObj.in!==!!p.in||(carObj.in&&carObj.home!==p.home)||(car===DEPOT_TRUCK?truckDistance(p,carObj)>130:Math.hypot((carObj.x||0)-p.x,(carObj.y||0)-p.y)>260)){send(p.ws,{type:'notice',message:'Acercate al vehículo para subir'});return}
 // El primer conductor puede desbloquearlo con su propia llave; el servidor
 // actualiza el vehículo de TODOS, incluso si quien lo abrió es invitado.
 const existingDriver=Object.values(room.seats).some(entry=>entry.car===car&&entry.seat==='driver');
 if(!existingDriver&&!carObj.unlocked){
  if(!m.hasKey){send(p.ws,{type:'notice',message:'Necesitás la llave de este vehículo'});return}
  carObj.unlocked=true;room.revision++;
  all(room,{type:'vehicle-unlocked',car,revision:room.revision});
  send(p.ws,{type:'car-key-consumed',car});
 }
 const taken=seatOccupied(room,car);const options=['driver','passenger1','passenger2','passenger3'];const seat=options.find(x=>!taken.includes(x));
 if(!seat){send(p.ws,{type:'notice',message:'Todos los asientos están ocupados'});return}
 room.seats[p.id]={car,seat};p.seat=seat;p.car=car;all(room,{type:'seats',seats:room.seats});all(room,{type:'vehicle',car,state:{x:carObj.x,y:carObj.y,angle:carObj.angle,trailerAngle:carObj.trailerAngle,in:!!carObj.in,home:carObj.home??null,speed:carObj.speed||0,fuel:carObj.fuel,condition:carObj.condition,motor:!!carObj.motor,unlocked:!!carObj.unlocked,siren:!!carObj.siren}});notify(room)
}

// Una mochila es un objeto mundial único. Node procesa solicitudes de forma secuencial.
function dropBackpack(room,p,m){
 if(!room.world||!m.inventory||typeof m.inventory!=='object')return;
 const inventory=m.inventory;
 const items={};
 for(const [key,value] of Object.entries(inventory.items||{})){
  const id=Number(key),qty=Number(value);
  if(Number.isInteger(id)&&id>=0&&(id<48||id===71||id===76)&&Number.isInteger(qty)&&qty>0)items[id]=Math.min(9999,qty);
 }
 const keys=x=>Array.isArray(x)?x.filter(v=>typeof v==='string'||Number.isInteger(v)).slice(0,200):[];
 const mag={};for(const id of [4,5,6])mag[id]=Math.max(0,Math.min(100,Math.floor(Number(inventory.magazines?.[id])||0)));
 const bag={kind:'backpack',bagId:crypto.randomUUID(),owner:p.name,inventory:{items,magazines:mag,carKeys:keys(inventory.carKeys),gateKeys:keys(inventory.gateKeys),toolWear:Object.fromEntries(Object.entries(inventory.toolWear||{}).filter(([k,v])=>Number.isInteger(Number(k))&&Number(k)>=0&&Number(k)<48&&Number.isFinite(Number(v))).map(([k,v])=>[k,Math.max(0,Math.min(100,Number(v)))]))},x:p.x,y:p.y,in:p.in,home:p.home};
 room.world.deathBags??=[];
 room.world.deathBags.push(bag);
 room.revision++;
 all(room,{type:'bag-added',bag,revision:room.revision});
}
function claimBackpack(room,p,m){
 const arr=room.world?.deathBags;if(!Array.isArray(arr))return;
 const i=arr.findIndex(d=>d.kind==='backpack'&&d.bagId===m.bagId);
 if(i<0)return;
 const bag=arr[i];
 if(!!bag.in!==p.in||(bag.in&&bag.home!==p.home)||Math.hypot(bag.x-p.x,bag.y-p.y)>115)return;
 arr.splice(i,1);
 room.revision++;
 all(room,{type:'bag-claimed',bagId:bag.bagId,bag,claimant:p.id,revision:room.revision});
}
wss.on('connection',ws=>{
 ws.isAlive=true;ws.on('pong',()=>{ws.isAlive=true});
 ws.on('message',raw=>{let m;try{m=JSON.parse(String(raw))}catch{return}
 let p=sessions.get(ws);
 if(!p){
  if(m.type==='create'){const room={code:newCode(),host:null,world:null,players:new Map(),seats:{},lastWorld:0,revision:0};rooms.set(room.code,room);p=join(ws,room,m.name);room.host=p.id;send(ws,{type:'host'});return}
  if(m.type==='join'){const room=rooms.get(String(m.code||'').trim().toUpperCase());if(!room)return send(ws,{type:'error',message:'No se encontró la sala'});if(room.players.size>=MAX)return send(ws,{type:'error',message:'La sala está completa'});if(!room.world)return send(ws,{type:'error',message:'La partida todavía no está lista'});join(ws,room,m.name);return}
  return;
 }
 const room=rooms.get(p.room);if(!room)return;
 if(m.type==='world'&&room.host===p.id){
  if(Date.now()-room.lastWorld<210)return;
  if(!m.world||typeof m.world!=='object')return;
  // No aceptar una imagen anterior a la última transacción aprobada.
  if(Number(m.revision||0)<room.revision){send(p.ws,{type:'resync',revision:room.revision,world:room.world});return}
  room.lastWorld=Date.now();
   if(m.world.hospital){
    const prior=room.world?.hospital;
    // Al entrar por primera vez se acepta la semilla creada por el anfitrión.
    // Después, el servidor mantiene la autoridad sobre botín y equipos para
    // evitar que un snapshot antiguo vuelva a crear objetos retirados.
    if(prior?.interiorVersion===86&&prior.lootSeeded){
     for(const field of ['storage','appliances','dropped','lootSeeded','interiorVersion'])
      if(prior[field]!==undefined)m.world.hospital[field]=structuredClone(prior[field]);
    }
   }
   const wardrobe=room.world?.agricultural?.barnWardrobe;
   if(wardrobe&&m.world.agricultural)m.world.agricultural.barnWardrobe=wardrobe;
   const oldDepot=room.world?.agricultural?.depot,newDepot=m.world?.agricultural?.depot;
   if(oldDepot&&newDepot&&oldDepot.layout===newDepot.layout)
    m.world.agricultural.depot=oldDepot;
   if(room.world?.agricultural?.forest&&m.world.agricultural)
    m.world.agricultural.forest=room.world.agricultural.forest;
   mergeRecentDrops(room,m.world);
   if(room.claimedDepotDrops&&Array.isArray(m.world.dropped))
    m.world.dropped=m.world.dropped.filter(d=>!room.claimedDepotDrops.has(d.dropId));
   // Los adelantos al levantarse son autoritativos y nunca se revierten por un snapshot atrasado.
   if(room.world) m.world.sleepNightBonus=Math.max(Number(m.world.sleepNightBonus)||0,Number(room.world.sleepNightBonus)||0);
   if(room.world?.cars&&m.world?.cars){for(const previous of room.world.cars){const fresh=m.world.cars.find(c=>String(c.id)===String(previous.id));if(fresh){
  const guestDriver=[...room.players.values()].find(q=>q.id!==room.host&&room.seats[q.id]?.car===String(previous.id)&&room.seats[q.id]?.seat==='driver');
  if(guestDriver){for(const key of ['x','y','angle','trailerAngle','in','home','speed','fuel','condition','motor','siren','unlocked'])fresh[key]=previous[key]}
  const push=room.backhoePushes?.get(String(previous.id));
  if(push&&Date.now()-push.at<1600&&!Object.values(room.seats).some(v=>v.car===String(previous.id)&&v.seat==='driver'))
   Object.assign(fresh,{x:push.x,y:push.y,speed:0});
  if(previous.id===BACKHOE)fresh.condition=previous.condition;
  fresh.unlocked=!!(fresh.unlocked||previous.unlocked);if(previous.coopRefueledAt&&Date.now()-previous.coopRefueledAt<3000){fresh.fuel=Math.max(Number(fresh.fuel)||0,Number(previous.fuel)||0);fresh.coopRefueledAt=previous.coopRefueledAt;}if(Object.values(room.seats).some(v=>v.car===String(previous.id)&&v.seat==='driver')){Object.assign(fresh,{x:previous.x,y:previous.y,angle:previous.angle,trailerAngle:previous.trailerAngle,speed:previous.speed,fuel:previous.fuel,condition:previous.condition,motor:!!previous.motor,siren:!!previous.siren});}}}}synchronizeHeavyFires(room,m.world);room.world=m.world;closeDepotWhenClear(room);
  for(const q of room.players.values())if(q.id!==p.id&&q.ws.bufferedAmount<65536)send(q.ws,{type:'world',world:m.world});
 }else if(m.type==='sleep-start'){
  // Registrar el inicio en el servidor evita duplicaciones de adelanto por reintentos.
  if(room.world&&(p.in||p.tentSleeping)&&!p.seat)p.sleepStartedAt=Date.now();
 }else if(m.type==='sleep-finished'){
  if(!room.world||!Number.isFinite(p.sleepStartedAt))return;
  const elapsed=Math.max(0,(Date.now()-p.sleepStartedAt)/1000);
  p.sleepStartedAt=null;
  const requested=Number(m.bonusSeconds);
  if(!Number.isFinite(requested)||requested<=0)return;
  // Sólo se cuenta hasta tres segundos de adelanto por segundo realmente acostado.
  const bonus=clamp(requested,0,Math.min(elapsed*3+0.5,10800));
  if(bonus<=0)return;
  room.world.sleepNightBonus=(Number(room.world.sleepNightBonus)||0)+bonus;
  all(room,{type:'sleep-time',sleepNightBonus:room.world.sleepNightBonus,by:p.id});
 }else if(m.type==='motion'&&room.host===p.id){
  if(!Array.isArray(m.rows)||m.rows.length>8000)return;
  const rows=m.rows.filter(r=>Array.isArray(r)&&r.length===7&&typeof r[0]==='string'&&r[0].length<80&&r.slice(1).every(Number.isFinite));
  const doors=Number(m.revision)===room.revision&&Array.isArray(m.doors)?m.doors.slice(0,60).filter(d=>Array.isArray(d)&&d.length===5&&d.every(Number.isInteger)&&d[0]>=0&&d[1]>=0&&d[1]<12):[];
  if(rows.length||doors.length)for(const guest of room.players.values())if(guest!==p&&guest.ws.bufferedAmount<65536)send(guest.ws,{type:'motion',rows,doors,revision:room.revision});
 }else if(m.type==='zombie-frame'&&room.host===p.id){
  if(!m.hospital||!Array.isArray(m.zombies)||m.zombies.length>150)return;
  const valid=m.zombies.filter(z=>Array.isArray(z)&&z.length===5&&typeof z[0]==='string'&&z.slice(1).every(Number.isFinite));
  const payload={type:'zombie-frame',hospital:true,zombies:valid};
  for(const guest of room.players.values())if(guest.id!==p.id&&guest.in&&guest.hospitalMode)send(guest.ws,payload);
 }else if(m.type==='pose'){
  const x=Number(m.x),y=Number(m.y);if(!Number.isFinite(x)||!Number.isFinite(y))return;
  const previous={x:p.x,y:p.y,in:p.in};
  p.vw=clamp(Number(m.vw)||1800,300,16000);p.vh=clamp(Number(m.vh)||1000,200,9000);p.x=clamp(x,-100000,100000);p.y=clamp(y,-100000,100000);p.in=!!m.in;p.hospitalMode=!!m.hospitalMode;p.home=clamp(Number(m.home)||0,0,300);p.facing=['N','S','E','W'].includes(m.facing)?m.facing:'S';p.stride=Number(m.stride)||0;p.animAction=['caminar','ataque','disparo','recarga','dano','muerte'].includes(m.animAction)?m.animAction:'caminar';p.animPhase=clamp(Number(m.animPhase)||0,0,1);p.coopItem=Number.isInteger(m.coopItem)&&m.coopItem>=0&&m.coopItem<100?m.coopItem:null;p.weaponAngle=Number.isFinite(Number(m.weaponAngle))?Number(m.weaponAngle):0;p.flashlightOn=!!m.flashlightOn&&!p.seat;p.farmShears=m.farmShears===true;p.depotCode=m.depotCode===true;p.depotWood=clamp(Math.floor(Number(m.depotWood)||0),0,9999);
  p.hose=m.hose&&Number.isFinite(Number(m.hose.x))&&Number.isFinite(Number(m.hose.y))?{x:Number(m.hose.x),y:Number(m.hose.y),car:m.hose.car??null}:null;
  trackDepotFootCross(room,p,previous);closeDepotWhenClear(room);
  for(const q of room.players.values())if(q.id!==p.id)send(q.ws,{type:'pose',player:{id:p.id,name:p.name,skin:p.skin,animAction:p.animAction,animPhase:p.animPhase,vw:p.vw,vh:p.vh,x:p.x,y:p.y,in:p.in,hospitalMode:p.hospitalMode,home:p.home,facing:p.facing,stride:p.stride,seat:p.seat,car:p.car,coopItem:p.coopItem,weaponAngle:p.weaponAngle,flashlightOn:p.flashlightOn,tentSleeping:!!p.tentSleeping,hose:p.hose}})
 }else if(m.type==='transaction'&&room.host!==p.id){
  if(!room.world||!Array.isArray(m.patches)||m.patches.length<1||m.patches.length>90||String(JSON.stringify(m)).length>380000)return;
  const result=[];const approved=[];
  // Procesamiento sin await: no pueden entremezclarse dos transacciones.
  for(const patch of m.patches){const r=commitPatch(room,patch);result.push({path:patch.path,ok:r.ok,reason:r.reason,value:r.value});if(r.ok)approved.push({path:patch.path,after:patch.after})}
  if(approved.length){room.revision++;all(room,{type:'transaction-applied',from:p.id,revision:room.revision,patches:approved});}
  send(p.ws,{type:'transaction-result',id:String(m.id).slice(0,60),revision:room.revision,result});
 }else if(m.type==='inventory-stack-drop'){
  inventoryStackDrop(room,p,m);
 }else if(m.type==='floor-drop-claim'){
  claimFloorDrop(room,p,m);
 }else if(m.type==='kitchen-glow'){
   const home=Number(m.home),now=Date.now();
   if(!room.world||!p.in||p.hospitalMode||p.seat||!Number.isInteger(home)||p.home!==home||
      Math.hypot(p.x-577,p.y-244)>425||now-(p.lastKitchenGlowAt||0)<450)return;
   p.lastKitchenGlowAt=now;
   all(room,{type:'kitchen-glow',home});
 }else if(m.type==='tent-access'){
  tentAccess(room,p,m.enter);
 }else if(m.type==='tent-hit'){
  tentHit(room,p);
 }else if(m.type==='depot-yard-gate'){
  depotYardGate(room,p,m.index);
 }else if(m.type==='forest-campfire'){
  campAction(room,p,m.action);
 }else if(m.type==='backhoe-damage'){
  const car=room.world?.cars?.find(c=>c.id===BACKHOE);
  if(room.host!==p.id||!car||car.wreck||car.condition<=0||Date.now()-(room.backhoeHitAt||0)<600)return;
  room.backhoeHitAt=Date.now();car.condition=Math.max(0,car.condition-5);room.revision++;
  all(room,{type:'backhoe-damage',condition:car.condition,revision:room.revision});
 }else if(m.type==='ignite-heavy-vehicle'){
  igniteHeavyVehicle(room,p,m);
 }else if(m.type==='depot-gate'){
  const depot=room.world?.agricultural?.depot;
  if(!depot||p.in||p.hospitalMode||typeof m.open!=='boolean'||
     p.seat&&p.car!==DEPOT_TRUCK)return;
  const position=p.seat?room.world?.cars?.find(c=>c.id===p.car):p;
  if(!position)return;
  const gate=depot.threshold;
  if(!gate||Math.abs(position.x-gate.x)>gate.halfWidth+60||
     Math.abs(position.y-gate.y)>(p.seat?(p.car===DEPOT_TRUCK?735:480):214))return;
  if(!m.open&&garageThresholdOccupied(room)){
   send(p.ws,{type:'depot-gate',open:depot.open,revision:room.revision});return;
  }
  depotGateState(room,m.open);
 }else if(m.type==='depot-room-door'){
  depotRoomDoor(room,p,m);
 }else if(m.type==='depot-computer'){
  depotComputer(room,p,m);
 }else if(m.type==='depot-truck-hit'){
  const car=room.world?.cars?.find(c=>c.id===DEPOT_TRUCK);
  const now=Date.now();
  if(!car||car.wreck||car.condition<=0||!Number.isFinite(m.damage))return;
  if(m.zombie===true){if(room.host!==p.id)return;}
  else {
   if(p.in||p.hospitalMode||truckDistance(p,car)>1900||now-(p.lastTruckHit||0)<90)return;
   p.lastTruckHit=now;
  }
  car.condition=Math.max(0,car.condition-clamp(m.damage,0,m.zombie===true?5:74)*.5);
  room.revision++;
  all(room,{type:'depot-truck-condition',condition:car.condition,revision:room.revision});
 }else if(m.type==='barn-door-repair'){
  repairBarnDoor(room,p,m.requestId);
 }else if(m.type==='farm-barn-enter'&&room.host!==p.id&&!p.in&&!p.hospitalMode&&!p.seat){
  send(room.players.get(room.host)?.ws,{type:'farm-barn-enter',from:p.id});
 }else if(m.type==='farm-harvest'){
  claimFarmHarvest(room,p,m.animalId);
 }else if(m.type==='farm-animal-hit'&&room.host!==p.id){
  // A guest's actual attack requests a single target to be resolved by the host.
  const animalId=String(m.animalId||'').slice(0,80);
  if(!room.world||!animalId||p.in||p.hospitalMode||p.seat||
     !Number.isInteger(p.coopItem)||!([0,1,2,3,4,5,6,22,30,67,73].includes(p.coopItem)))return;
  // A shotgun can hit several different animals in one instant: throttle by
  // animal ID rather than globally, while still limiting abusive request floods.
  const now=Date.now();p.recentAnimalHits??=new Map();
  for(const [id,at] of p.recentAnimalHits)if(now-at>1000)p.recentAnimalHits.delete(id);
  if(p.recentAnimalHits.size>=28||now-(p.recentAnimalHits.get(animalId)||0)<180)return;
  p.recentAnimalHits.set(animalId,now);
  send(room.players.get(room.host)?.ws,{type:'farm-animal-hit',from:p.id,animalId});
 }else if(m.type==='farm-animal-egg'&&room.host!==p.id){
  const id=Number(m.eggId),x=Number(m.x),y=Number(m.y),requestId=String(m.requestId||'').slice(0,64),now=Date.now();
  if(!room.world||!Number.isInteger(id)||id<62||id>66||!Number.isFinite(x)||!Number.isFinite(y)||
     p.in||p.hospitalMode||p.seat||Math.hypot(x-p.x,y-p.y)>260||now-(p.lastFarmEggAt||0)<160)return;
  p.lastFarmEggAt=now;
  send(room.players.get(room.host)?.ws,{type:'farm-animal-egg',from:p.id,eggId:id,x,y,requestId});
 }else if(m.type==='farm-animal-egg-result'&&room.host===p.id){
  const target=room.players.get(String(m.target||''));
  if(target&&target.id!==p.id)send(target.ws,{type:'farm-animal-egg-result',requestId:String(m.requestId||'').slice(0,64),ok:!!m.ok});
 }else if(m.type==='loot-take'){
  takeLoot(room,p,m);
 }else if(m.type==='loot-take-all'){
  takeAllLoot(room,p,m);
 }else if(m.type==='hospital-appliance-hit'){
   hospitalApplianceHit(room,p,m);
  }else if((m.type==='hospital-yard'||m.type==='hospital-activate')&&room.host!==p.id){
  const host=room.players.get(room.host);send(host?.ws,{type:m.type});
 }else if(m.type==='passenger-molotov'&&room.host!==p.id){
  const own=room.seats[p.id];const car=room.world?.cars?.find(c=>String(c.id)===own?.car);
  const x=Number(m.x),y=Number(m.y);
  if(!own||!own.seat.startsWith('passenger')||String(m.car)!==own.car||!car||!Number.isFinite(x)||!Number.isFinite(y))return;
  if(Math.hypot(x-car.x,y-car.y)>1900)return;
  p.lastPassengerThrow??=0;const now=Date.now();if(now-p.lastPassengerThrow<400)return;
  p.lastPassengerThrow=now;
  send(room.players.get(room.host)?.ws,{type:'passenger-molotov',car:own.car,x,y,from:p.id});
 }else if(m.type==='fx93'){
  const a=m.p,now=Date.now();if(!cues93.has(m.name)||!a||!Number.isFinite(a.x)||!Number.isFinite(a.y))return;
  if(now-(p.cueWindow||0)>=1000){p.cueWindow=now;p.cueCount=0}
  if(++p.cueCount>(room.host===p.id?64:18))return;
  const packet={type:'fx93',name:m.name,p:{x:a.x,y:a.y,in:!!a.in,home:clamp(Number(a.home)||0,0,300),hospital:!!a.hospital}};
  for(const other of room.players.values())if(other!==p&&other.ws.bufferedAmount<65536)send(other.ws,packet);
 }else if(m.type==='sound'&&room.host!==p.id){
  const kind=m.kind;
  if(!['run','treeHit','shards','boards','glassBreak','forcedDoor','doorBreak','gun'].includes(kind))return;
  const x=Number(m.x),y=Number(m.y),now=Date.now();
  if(!Number.isFinite(x)||!Number.isFinite(y)||!!m.in!==!!p.in||Math.hypot(x-p.x,y-p.y)>320||now-(p.lastNoise||0)<70)return;
  p.lastNoise=now;send(room.players.get(room.host)?.ws,{type:'sound',kind,x,y,in:p.in,home:p.home,hospital:p.hospitalMode,access:Number.isInteger(m.access)&&m.access>=0&&m.access<12?m.access:-1});
 }else if(m.type==='tree-hit-noise'&&room.host!==p.id){
  const x=Number(m.x),y=Number(m.y);if(!p.in&&Number.isFinite(x)&&Number.isFinite(y)&&Math.hypot(x-p.x,y-p.y)<160)send(room.players.get(room.host)?.ws,{type:'tree-hit-noise',x,y,from:p.id});
 }else if(m.type==='zombie-hit'&&room.host!==p.id){
  const host=room.players.get(room.host);if(!Number.isFinite(Number(m.damage)))return;
  send(host?.ws,{type:'zombie-hit',index:m.index,x:m.x,y:m.y,damage:m.damage,angle:m.angle,split:m.split,in:!!m.in,home:m.home,hospital:!!m.hospital,from:p.id});
 }else if(m.type==='player-damage'&&room.host===p.id){const target=room.players.get(String(m.target));if(target&&target.id!==p.id&&Number.isFinite(Number(m.damage))){send(target.ws,{type:'player-damage',damage:clamp(Number(m.damage),0,20)})}}
 else if(m.type==='bag-drop'){dropBackpack(room,p,m)}
 else if(m.type==='bag-claim'){claimBackpack(room,p,m)}
 else if(m.type==='seat')seatChange(room,p,m);
 else if(m.type==='vehicle'){
  if(room.seats[p.id]?.seat!=='driver'||room.seats[p.id]?.car!==m.car)return;
  const car=m.state;if(!car||!Number.isFinite(car.x)||!Number.isFinite(car.y)||!Number.isFinite(car.angle))return;
  const existing=room.world?.cars?.find(c=>String(c.id)===String(m.car));
  if(!existing||heavyVehicleBurning(room,existing.id))return;
  const articulation=existing?.id===DEPOT_TRUCK&&Number.isFinite(car.trailerAngle)?car.trailerAngle:existing?.trailerAngle;
  if(existing)Object.assign(existing,{trailerAngle:articulation,x:car.x,y:car.y,angle:car.angle,in:!!car.in,home:car.home??null,speed:Number(car.speed)||0,fuel:car.fuel,condition:protectedVehicle(m.car)?existing.condition:car.condition,motor:!!car.motor,unlocked:!!(existing.unlocked||car.unlocked),siren:!!car.siren});
  if(existing?.id===BACKHOE)applyBackhoePushes(room,p,existing,m.pushes);
  for(const q of room.players.values())if(q.id!==p.id)send(q.ws,{type:'vehicle',car:m.car,state:{x:car.x,y:car.y,angle:car.angle,trailerAngle:articulation,in:!!car.in,home:car.home??null,speed:Number(car.speed)||0,fuel:car.fuel,condition:protectedVehicle(m.car)?existing?.condition:car.condition,motor:!!car.motor,unlocked:!!(existing?.unlocked||car.unlocked),siren:!!car.siren}})
 }else if(m.type==='refuel'){
  const car=room.world?.cars?.find(c=>String(c.id)===String(m.car));
  const px=Number(m.pump?.x),py=Number(m.pump?.y);
  if(!car||!Number.isFinite(px)||!Number.isFinite(py)||p.in||car.in||p.seat)return;
  if(Math.hypot(p.x-car.x,p.y-car.y)>240||Math.hypot(p.x-px,p.y-py)>680)return;
  if(Math.hypot(car.x-px,car.y-py)>850)return;
  // Cada solicitante puede cargar como máximo 5 unidades por segundo.
  const now=Date.now();p.lastRefuel??=new Map();const previous=p.lastRefuel.get(String(car.id))||0;
  if(now-previous<400)return;
  p.lastRefuel.set(String(car.id),now);
  if(Number(car.fuel)>=100)return;
  car.fuel=Math.min(100,Math.max(0,Number(car.fuel)||0)+2.5);
  car.coopRefueledAt=now;
  all(room,{type:'fuel-update',car:String(car.id),fuel:car.fuel});
 }else if(m.type==='leave'){disconnect(ws);try{ws.close()}catch(e){}}
 else if(m.type==='close'&&p.id===room.host)close(room);
 });
 ws.on('close',()=>disconnect(ws));ws.on('error',()=>disconnect(ws));
});
setInterval(()=>{for(const ws of wss.clients){if(!ws.isAlive){ws.terminate();continue}ws.isAlive=false;ws.ping()}},30000).unref();
setInterval(()=>{for(const room of rooms.values())advanceCamp(room);},1000).unref();
httpServer.listen(PORT,'0.0.0.0',()=>console.log('Zombie-nvenidos COOP v1.21.26 on port',PORT));
