// No public route. Only the scheduled time crosses this boundary.
export default {
  async scheduled(event,env){
    const at=new Date(event.scheduledTime);
    if(env.MODE!=='daily'||env.FREE_CONFIRMED!=='yes'|| !env.DISPATCH_TOKEN ||
       at.getUTCHours()!==22 || ![0,5].includes(at.getUTCMinutes()) ||
       Date.now()-at.getTime()>600000)return;
    const result=await fetch('https://api.github.com/repos/emi3588/morning-line-bot/actions/workflows/signal-private.yml/dispatches',{
      method:'POST',redirect:'error',headers:{Authorization:'Bearer '+env.DISPATCH_TOKEN,
        'Content-Type':'application/json','User-Agent':'private-morning-signal'},
      body:JSON.stringify({ref:'main',inputs:{mode:'daily',at:at.toISOString()}})
    });
    if(!result.ok)throw Error('DISPATCH_FAILED');
  }
};
