const crypto=require('crypto');
const ZONES=['wib','wita','wit'];
function valid(s,offset){
 if(!s||typeof s.endpoint!=='string'||s.endpoint.length>1000||!s.keys)return null;
 let u;try{u=new URL(s.endpoint);}catch{return null;}
 const host=u.hostname;const allowed=host==='fcm.googleapis.com'||host.endsWith('.push.services.mozilla.com')||host.endsWith('.notify.windows.com')||host==='push.apple.com'||host.endsWith('.push.apple.com');
 if(!allowed||u.protocol!=='https:'||u.port||u.username||u.password||u.hash||!u.pathname||u.pathname==='/')return null;
 const {p256dh,auth}=s.keys;
 if(typeof p256dh!=='string'||typeof auth!=='string'||!/^[-_A-Za-z0-9]{87}$/.test(p256dh)||!/^[-_A-Za-z0-9]{22}$/.test(auth))return null;
 const pub=Buffer.from(p256dh,'base64url'),secret=Buffer.from(auth,'base64url');
 if(pub.length!==65||pub[0]!==4||secret.length!==16||pub.toString('base64url')!==p256dh||secret.toString('base64url')!==auth)return null;
 try{crypto.ECDH.convertKey(pub,'prime256v1');}catch{return null;}
 return {id:crypto.createHash('sha256').update(s.endpoint).digest('hex'),zone:offset===540?'wit':offset===480?'wita':'wib',subscription:{endpoint:s.endpoint,keys:{p256dh,auth}}};
}
// Redis atomic: prove possession of existing subscription keys before modifying, validate capacity first.
const mutate=`local id=ARGV[1]; local method=ARGV[2]; local zone=tonumber(ARGV[3]); local sub=cjson.decode(ARGV[4]);
for i=1,3 do local old=redis.call('HGET',KEYS[i],id); if old then local x=cjson.decode(old); if x.keys.auth~=sub.keys.auth or x.keys.p256dh~=sub.keys.p256dh then return -1 end end end
if method=='POST' and redis.call('HEXISTS',KEYS[zone],id)==0 and redis.call('HLEN',KEYS[zone])>=5000 then return -2 end
for i=1,3 do if method=='DELETE' or i~=zone then redis.call('HDEL',KEYS[i],id) end end
if method=='POST' then redis.call('HSET',KEYS[zone],id,ARGV[4]) end; return 1`;
const rate=`local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n`;
module.exports={valid,ZONES,mutate,rate};
