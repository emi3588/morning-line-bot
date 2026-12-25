// No public route. Only the scheduled time crosses this boundary.
export function updateSlot(date){
  const h=date.getUTCHours(),m=date.getUTCMinutes();
  return (h===22&&m===30)||((h===23||h<=2)&&(m===0||m===30))||(h===2&&m===55);
}
export default {
  async scheduled(event,env){
    const at=new Date(event.scheduledTime);
    const age=Date.now()-at.getTime();
    const scheduled=(at.getUTCHours()===22 && [0,5].includes(at.getUTCMinutes()))||updateSlot(at);
    const minute=new Date(Math.floor(at.getTime()/60000)*60000).toISOString();
    const mode=scheduled?'daily':minute===env.VERIFY_AT?'verify':minute===env.CHECK_AT?'check':null;
    if(!mode||env.MODE!=='daily'||env.FREE_CONFIRMED!=='yes'||age>600000||age< -5000)return;
    if(!env.DISPATCH_TOKEN)throw Error('DISPATCH_MISSING');
    const token=env.DISPATCH_TOKEN.trim();
    if(!/^github_pat_[a-zA-Z0-9_]+$/.test(token))throw Error('DISPATCH_FORMAT');
    if(token!==env.DISPATCH_TOKEN)console.warn('DISPATCH_TRIMMED');
    let result;
    try{
      result=await fetch('https://api.github.com/repos/emi3588/morning-line-bot/actions/workflows/signal-private.yml/dispatches',{
        method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+token,
          'Content-Type':'application/json','User-Agent':'private-morning-signal'},
        body:JSON.stringify({ref:'main',inputs:{mode,at:minute}})
      });
    }catch{throw Error('DISPATCH_NETWORK')}
    if(result.status>=300&&result.status<400)throw Error('DISPATCH_REDIRECT');
    if(!result.ok){
      const msg=await result.json().then(x=>String(x.message)).catch(()=>'');
      const reason=/rate limit/i.test(msg)?'LIMIT':/Bad credentials/i.test(msg)?'AUTH':
        /permission|not accessible/i.test(msg)?'ACCESS':/not found/i.test(msg)?'NOT_FOUND':'OTHER';
      throw Error('DISPATCH_'+result.status+'_'+reason);
    }
    console.log('DISPATCH_OK',mode,result.status);
  }
};
