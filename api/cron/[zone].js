const webpush=require('web-push');
const redis=require('../../lib/redis');
const {valid,ZONES}=require('../../lib/push-security');
const removeIfSame=`if redis.call('HGET',KEYS[1],ARGV[1])==ARGV[2] then return redis.call('HDEL',KEYS[1],ARGV[1]) end;return 0`;
module.exports=async(req,res)=>{
 if(req.method!=='GET')return res.status(405).end();
 const secret=process.env.CRON_SECRET;if(!secret||req.headers.authorization!==`Bearer ${secret}`)return res.status(401).end();
 const zone=req.query.zone;if(!ZONES.includes(zone))return res.status(404).end();
 try{
  webpush.setVapidDetails(process.env.VAPID_SUBJECT,process.env.VAPID_PUBLIC_KEY,process.env.VAPID_PRIVATE_KEY);
  const day=new Date(Date.now()+({wib:7,wita:8,wit:9}[zone])*3600000).toISOString().slice(0,10);
  const flat=(await redis('HGETALL',`push:${zone}`))||[];
  if(await redis('SET',`push:sent:${zone}:${day}`,'1','NX','EX',172800)!=='OK')return res.status(200).json({zone,skipped:true});
  const payload=JSON.stringify({title:'Arta Baki',body:'Cek jatuh tempo, pesanan, dan anggaranmu hari ini.'});
  let sent=0,removed=0,failed=0;
  for(let i=0;i<flat.length;i+=40){const jobs=[];for(let k=i;k<Math.min(i+40,flat.length);k+=2){jobs.push((async()=>{
   try{const s=JSON.parse(flat[k+1]);if(!valid(s,0)){failed++;return;}await webpush.sendNotification(s,payload,{TTL:43200,timeout:8000,topic:'arta-baki-daily'});sent++;}
   catch(e){if(e.statusCode===404||e.statusCode===410){try{removed+=Number(await redis('EVAL',removeIfSame,1,`push:${zone}`,flat[k],flat[k+1]))||0;}catch{failed++;}}else failed++;}
  })());}await Promise.all(jobs);}
  return res.status(200).json({zone,sent,removed,failed});
 }catch(e){return res.status(503).json({error:'Pengiriman tidak dapat diselesaikan'});}
};
