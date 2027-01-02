const crypto=require('crypto');
const redis=require('../lib/redis');
const {valid,ZONES,mutate,rate}=require('../lib/push-security');
module.exports=async(req,res)=>{
 if(!['POST','DELETE'].includes(req.method))return res.status(405).end();
 if(!String(req.headers['content-type']||'').startsWith('application/json'))return res.status(415).end();
 const origin=req.headers.origin,host=req.headers.host;
 if(origin&&origin!==`https://${host}`)return res.status(403).end();
 try{
  const {subscription,offset}=req.body||{};
  if(req.method==='POST'&&(!Number.isInteger(offset)||offset< -840||offset>840))return res.status(400).json({error:'Zona waktu tidak valid'});
  const v=valid(subscription,offset);if(!v)return res.status(400).json({error:'Langganan tidak valid'});
  const ip=String(req.headers['x-real-ip']||req.headers['x-forwarded-for']||req.socket?.remoteAddress||'unknown').split(',')[0].trim();
  const id=crypto.createHash('sha256').update(ip).digest('hex');
  if(await redis('EVAL',rate,1,`push:rate:ip:${id}`)>30||await redis('EVAL',rate,1,`push:rate:sub:${v.id}`)>10)return res.status(429).json({error:'Terlalu banyak percobaan'});
  const result=await redis('EVAL',mutate,3,...ZONES.map(z=>`push:${z}`),v.id,req.method,String(ZONES.indexOf(v.zone)+1),JSON.stringify(v.subscription));
  if(result===-1)return res.status(403).json({error:'Kunci langganan berbeda'});
  if(result===-2)return res.status(503).json({error:'Kuota penuh'});
  if(result!==1)throw new Error('Redis tidak mengonfirmasi perubahan');
  return res.status(200).json({ok:true});
 }catch(e){return res.status(503).json({error:'Gagal menyimpan langganan'});}
};
