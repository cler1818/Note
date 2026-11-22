(()=>{'use strict';
if(location.protocol==='file:'){
 document.body.classList.add('file-mode');document.getElementById('directFileGuide').hidden=false;return;
}
const $=id=>document.getElementById(id);
let token=document.querySelector('meta[name=local-token]').content;
let state=null,selected='',cursor=null,lines=[],logVersion=0,logReadingVersion=null,polling=false,timer=null,historySignature='',fillLists={},starting=false,startingAction='',controlling=false,noticeKind='',consoleClosed=false;
const actionTitles={invites:'获取邀请链接',all:'全部环境运行',selected:'指定环境运行',open:'打开指定浏览器',smart:'智能打开并准备登录',capture:'采集浏览器','capture-current':'只采集当前打开浏览器',create:'新建浏览器',likes:'点赞',close:'关闭浏览器',reupload:'补传网站数据',install:'安装运行依赖'};
let stateVersion=0,feedbackJob=null;
const targetFields={all:'allIds',selected:'selectedIds',open:'openIds',smart:'openIds',invites:'inviteTargets',likes:'likeTargets',capture:'captureTargets',close:'closeIds'};
const inputRevisions=new WeakMap();let inputRevision=0;
function editedTarget(input){inputRevisions.set(input,++inputRevision);input.classList.remove('has-remaining');}
function targetInput(action){
 const shared=$('browserIds'),inline=targetFields[action]?$(targetFields[action]):null;
 if(!inline?.value.trim())return shared;
 if(!shared.value.trim())return inline;
 return (inputRevisions.get(shared)||0)>(inputRevisions.get(inline)||0)?shared:inline;
}
const saved=localStorage.getItem('localConsoleTheme');document.documentElement.dataset.theme=saved|| (matchMedia('(prefers-color-scheme:dark)').matches?'dark':'light');
$('themeButton').onclick=()=>{const theme=document.documentElement.dataset.theme==='dark'?'light':'dark';document.documentElement.dataset.theme=theme;localStorage.setItem('localConsoleTheme',theme);};
function requestError(message,kind=''){const error=Error(message);error.kind=kind;return error;}
async function request(path,options={}){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),15000);try{return await fetch(path,{...options,signal:controller.signal});}catch(error){throw requestError(error.name==='AbortError'?'本地服务响应超时，正在重新连接。':'本地连接暂时中断，正在重新连接；若持续提示，请双击运行.bat选择第7项。','connection');}finally{clearTimeout(timeout);}}
async function renewToken(){const response=await request('/',{cache:'no-store'});if(!response.ok)throw requestError('无法读取本地控制台，请重新打开运行.bat第7项。','connection');const html=new DOMParser().parseFromString(await response.text(),'text/html'),current=html.querySelector('meta[name=local-token]')?.content;if(!current||current==='__LOCAL_TOKEN__')throw requestError('本地页面已过期，请刷新页面。','connection');token=current;document.querySelector('meta[name=local-token]').content=current;}
async function api(path,body,retried=false){const response=await request(path,{method:body?'POST':'GET',cache:'no-store',headers:{'X-Local-Token':token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});let data;try{data=await response.json();}catch(error){throw requestError('本地服务返回异常，正在重新连接。','connection');}if(response.status===403&&!body&&!retried){await renewToken();return api(path,undefined,true);}if(!response.ok||!data.ok)throw requestError(data.message||'操作失败',response.status===403?'connection':'');return data;}
function notice(text,error=false,kind=''){noticeKind=kind;$('notice').textContent=text;$('notice').classList.toggle('error',error);}
function showError(error){notice(error.message,true,error.kind||'');}
function actionFeedback(action,text,error=false){
 const button=document.querySelector('[data-action="'+action+'"]'),card=button?.closest('article');
 if(card){let status=card.querySelector('.operation-status');if(!status){status=document.createElement('p');status.className='operation-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');card.querySelector('.op-note').append(status);}status.textContent=text;status.hidden=!text;status.classList.toggle('error',error);}
}
function finishFeedback(value){
 if(!feedbackJob)return;
 const id=feedbackJob.id,finished=value.history?.find(j=>j.id===id);
 if(value.active?.id===id)return;
 if(!finished||finished.status==='running')return;
 actionFeedback(feedbackJob.action,'');
 if(noticeKind==='task'&&$('notice').dataset.jobId===id)notice('');
 feedbackJob=null;
}
function showActionButtons(){document.querySelectorAll('[data-action]').forEach(button=>{
 button.dataset.label||=button.textContent;button.disabled=starting||!!state?.active||!!state?.external_running;
 const pending=starting&&button.dataset.action===startingAction;button.textContent=pending?'正在启动…':button.dataset.label;button.setAttribute('aria-busy',String(pending));
});}
function numberGroups(numbers){if(!numbers?.length)return '无';const groups=[];for(let i=0;i<numbers.length;i+=9)groups.push(numbers.slice(i,i+9).join(','));return groups.join(',,,,,,,,,,');}
function failedLists(summary){const groups=summary?.failed_groups||{},login=groups.not_logged_in||[];return {not_logged_in:login,other:groups.other??(summary?.failed_numbers||[]).filter(n=>!login.includes(n))};}
function classified(summary){const groups=failedLists(summary);return '未登录：'+numberGroups(groups.not_logged_in)+',,,其他：'+numberGroups(groups.other);}
function showOnline(online){
 $('pendingCount').textContent=state.pending_uploads;
 if(!online.ok){
  $('onlineStatus').textContent=online.message||'正在读取';
  $('pythonCount').textContent='—';$('anyCount').textContent='—';
  $('pythonTime').textContent='等待网站汇总';$('anyTime').textContent='等待网站汇总';
  $('pythonFailures').textContent='尚未取得当前失败编号';
  $('anyFailures').textContent='尚未取得当前失效编号';$('retentionNumbers').textContent='尚未取得当前续保编号';return;
 }
 const py=online.python_summary,any=online.any_summary;
 $('pythonCount').textContent=(py.success??0)+' / '+(py.total??0);
 $('pythonTime').textContent=py.updated_today?'最后同步：'+py.last_sync:'今天尚未更新';
 $('pythonFailures').textContent=classified(py);
 $('anyCount').textContent=(any.success??0)+' / '+(any.total??0);
 $('anyTime').textContent='已记录 '+(any.recorded??0)+' 个 · 最后同步：'+(any.last_sync||'尚无记录');$('anyFailures').textContent=numberGroups(any.invalid_numbers);
 $('retentionNumbers').textContent=numberGroups(online.retention_numbers);
 $('onlineStatus').textContent='账号信息共 '+online.forum_count+' 行 · Any账号 '+online.any_count+' 个 · '+(online.checked_at||'')+' 读取 · 日志按北京时间08:00至次日08:00，当前统计日：'+(py.day||state.daily?.day||'—');
 if(online.account_url)$('onlineLink').href=online.account_url;
}
function showControls(){
 const job=state?.active,paused=!!job?.paused,automatic=job&&['all','selected','likes'].includes(job.action);
 const phase=state?.external_running?'external':controlling?'busy':job?.stopping?'stopping':!job?'idle':!paused?'running':job.pause_state==='paused'?'paused':'draining';
 const actions={idle:'暂停',external:'暂停',running:'暂停',draining:'继续',paused:'继续',stopping:'正在停止…',busy:'处理中…'};
 document.querySelectorAll('[data-job-toggle]').forEach(button=>{
  button.disabled=controlling||!job||!!job.stopping;
  button.dataset.state=phase;
  button.querySelector('.control-action').textContent=actions[phase];
  button.setAttribute('aria-pressed',String(paused));
  button.setAttribute('aria-label',actions[phase]+'当前任务');
  button.title=phase==='external'?'请在原命令窗口按 P 暂停或继续':!job?'任务开始后可暂停或继续':phase==='running'?(automatic?'暂停补位，当前环境完成并关闭后暂停':'暂停当前任务及其子进程'):phase==='draining'?'取消暂停，继续原任务':phase==='paused'?'继续原任务':'等待当前操作完成';
 });
 $('stopJob').disabled=controlling||!job||!!job.stopping||['close','reupload','install','create'].includes(job.action);
 document.querySelectorAll('[data-force-stop]').forEach(button=>button.disabled=controlling||!job||!!job.force_stopping);
 $('pauseStatus').textContent=!job?'':job.force_stopping?'正在强制停止任务及其子进程。':job.stopping?'正在安全结束':!paused?'':!automatic?'本地任务及其子进程已暂停，点击“继续”恢复。':job.pause_state==='paused'?'本轮浏览器全部关闭，点击“继续”恢复。':job.pause_pending_uploads?'本轮浏览器已关闭，等待 '+job.pause_pending_uploads+' 条本轮上传确认；点“继续”可恢复运行。':'当前环境继续完成并关闭，手动打开的其他环境保留。';
}
function showState(value){state=value;finishFeedback(value);$('runtimePath').textContent=value.root;showOnline(value.online);fillLists={...failedLists(value.online.ok?value.online.python_summary:value.daily),retention:value.online.ok?value.online.retention_numbers||[]:value.daily?.retention_numbers||[],any:value.online.ok?value.online.any_summary?.invalid_numbers||[]:[]};document.querySelectorAll('[data-fill]').forEach(b=>b.disabled=!fillLists[b.dataset.fill]?.length);const b=value.browsers;$('refreshBrowsers').disabled=!!value.browser_busy;$('refreshBrowsers').textContent=value.browser_busy?'正在读取…':'刷新浏览器数量';$('browserStatus').textContent=b.ok?'浏览器 '+b.total+' 个 · 当前打开 '+b.opened.length+' 个：'+numberGroups(b.opened)+' · '+b.checked_at:b.message;const job=value.active;document.querySelectorAll('[data-action]').forEach(button=>button.disabled=!!job||!!value.external_running||starting);showControls();$('jobState').textContent=value.external_running?'BAT / Python 任务正在运行；请在原命令窗口查看日志、按 P 暂停或继续。':job?job.title+' · '+(job.force_stopping?'正在强制停止':job.stopping?'正在安全结束':!job.paused?'运行中':job.pause_state==='paused'?(job.pause_mode==='process'?'已暂停':'已暂停，本轮浏览器全部关闭'):'正在暂停，等待当前环境收尾并关闭')+' · '+job.started.replace('T',' '):'当前没有运行中的任务';
const sig=JSON.stringify(value.history.map(j=>[j.id,j.status,j.summary]));if(sig!==historySignature){historySignature=sig;const select=$('jobHistory');select.replaceChildren();if(!value.history.length)select.add(new Option('尚无任务',''));value.history.forEach(j=>select.add(new Option(j.started.replace('T',' ')+' · '+j.title+' · '+({running:'运行中',completed:'完成',failed:'有失败',cancelled:'已停止',forced:'已强制停止',interrupted:'控制台重启前任务'}[j.status]||j.status),j.id)));if(!value.history.some(j=>j.id===selected))selectJob(value.history[0]?.id||'');select.value=selected;}
showSelectedSummary();}
function showSelectedSummary(){const current=state?.history?.find(j=>j.id===selected),result=[current?.summary,current?.message].filter(Boolean).join('\n');$('finalSummary').hidden=!result;$('finalSummary').textContent=result;}
function selectJob(id){selected=id;logVersion++;cursor=null;lines=[];$('logStatus').textContent='';$('logOutput').textContent=id?'正在读取日志…':'尚无任务日志';showSelectedSummary();}
async function readLog(){if(!selected||logReadingVersion===logVersion)return;const requested=selected,version=logVersion;logReadingVersion=version;try{const data=await api('/api/task-output?task='+encodeURIComponent(requested)+(cursor===null?'':'&cursor='+cursor));if(version!==logVersion||consoleClosed)return;cursor=data.cursor;$('logStatus').textContent='';if(data.text){lines.push(...data.text.split('\n'));lines=lines.slice(-900);$('logOutput').textContent=lines.join('\n');if($('followLog').checked)$('logOutput').scrollTop=$('logOutput').scrollHeight;}}catch(error){if(version===logVersion&&!consoleClosed)$('logStatus').textContent=error.kind==='connection'?'日志暂未读取，正在重试；请检查浏览器对本机页面的拦截设置。':error.message;}finally{if(logReadingVersion===version)logReadingVersion=null;}}
async function refresh(){if(polling||starting||document.hidden||consoleClosed)return;polling=true;const version=stateVersion;try{const value=await api('/api/state');if(starting||consoleClosed||version!==stateVersion)return;showState(value);showActionButtons();if(noticeKind==='connection')notice('本地连接已恢复。');await readLog();}catch(e){if(!starting&&!consoleClosed&&version===stateVersion)showError(e);}finally{polling=false;clearTimeout(timer);if(!consoleClosed)timer=setTimeout(refresh,state?.browser_busy?500:state?.active||state?.external_running?1500:5000);}}
function confirmAction(title,text){const dialog=$('confirmDialog');$('confirmTitle').textContent=title;$('confirmText').textContent=text;dialog.returnValue='cancel';return new Promise(resolve=>{dialog.addEventListener('close',()=>resolve(dialog.returnValue==='yes'),{once:true});dialog.showModal();});}
function requestCaptureTargets(ids){if(ids.length>4096)throw Error('输入内容过长，请分次采集。');}
async function start(action){
 if(starting||state?.active||state?.external_running)return;starting=true;stateVersion++;startingAction=action;showActionButtons();
 const feedbackAction=action;
 try{
  const input=targetInput(action);
  const onlyCurrent=action==='capture-current'||(['capture','invites'].includes(action)&&document.querySelector('input[name='+action+'Scope]:checked').value==='current');
  const original=input.value,ids=onlyCurrent?'':original.trim();
  if(action==='all'&&ids)action='selected';
  if(action==='open'&&$('smartOpenChoice').checked)action='smart';
  if(action==='invites'&&!ids&&!onlyCurrent)throw Error('请输入邀请目标用户名或浏览器编号。');
  if(action==='capture'&&ids){requestCaptureTargets(ids);}
  if(['selected','open','smart'].includes(action)&&!/[0-9]/.test(ids))throw Error('请先输入或粘贴浏览器编号。');
  let count,targets,givenCount;
  if(action==='likes'){
   targets=ids;
   if(!targets)throw Error('请输入用户名或浏览器编号。');
   const readCount=id=>{const value=$(id).value.trim();if(!value)return 0;const n=Number(value);if(!/^[0-9]+$/.test(value)||!Number.isInteger(n)||n<0||n>1000)throw Error('数量请输入1至1000的整数，留空或0表示不执行该项。');return n;};
   count=readCount('likeCount');givenCount=readCount('givenLikeCount');
   if(!count&&!givenCount)throw Error('请填写被点赞数量或给别人点赞数量，至少填写一项。');
  }
  if(action==='create'){
   const value=$('createCount').value.trim();count=Number(value);
   if(!/^[0-9]+$/.test(value)||!Number.isInteger(count)||count<1||count>1000)throw Error('新建数量请输入1至1000的整数。');
   if(!await confirmAction('新建 '+count+' 个浏览器','将实时读取完整环境名单，按当前最大编号追加 '+count+' 个。设置、插件、脚本和书签使用本文件夹模板，登录资料独立。'))return;
  }
  if(action==='all'&&!await confirmAction('运行全部环境','将开始全部浏览器的三轮运行，结果继续同步到在线账号信息。'))return;
  if(action==='close'&&!await confirmAction(ids?'关闭指定浏览器':'关闭全部浏览器',ids?'只关闭编号框中的浏览器：'+ids+'。其他浏览器保持打开。':'编号框为空，将关闭VirtualBrowser当前所有已打开环境。'))return;
  const request={action,ids,parallel:Number($('parallel').value),limit:Number($('limit').value),close_on_success:document.querySelector('input[name=captureClose]:checked').value==='close'};
  if(['capture','capture-current','invites'].includes(action))request.only_current=onlyCurrent;
  if(action==='create')request.count=count;
  if(action==='invites'){request.upload_mode=document.querySelector('input[name=inviteUploadMode]:checked').value;request.close_on_success=document.querySelector('input[name=invitesClose]:checked').value==='close';}
  if(action==='likes'){request.targets=targets;request.count=count;request.received_count=count;request.given_count=givenCount;}
  if(['open','smart'].includes(action))request.first_nine=$('openFirstNine').checked;
  const pending='正在启动：'+actionTitles[action]+'，请稍候…';
  notice(pending,false,'task');actionFeedback(feedbackAction,pending);$('jobState').textContent=pending;
  const data=await api('/api/start',request);
  if(!onlyCurrent&&data.job.remaining_text!==undefined&&input.value===original){input.value=data.job.remaining_text;input.classList.toggle('has-remaining',!!data.job.remaining_text);}
  feedbackJob={id:data.job.id,action:feedbackAction};$('notice').dataset.jobId=data.job.id;
  state={...state,active:data.job};selectJob(data.job.id);showControls();
  $('jobState').textContent=data.job.title+' · 运行中 · '+data.job.started.replace('T',' ');
  const begun='已开始：'+data.job.title+(data.job.remaining_ids?.length?'；剩余 '+data.job.remaining_ids.length+' 个编号已保留，关闭本批后再点击打开。':'，进度请看实时日志。');
  notice(begun,false,'task');actionFeedback(feedbackAction,begun);
 }catch(e){showError(e);actionFeedback(feedbackAction,e.message,true);}finally{starting=false;startingAction='';if(!state?.active)$('jobState').textContent=state?.external_running?'BAT / Python 任务正在运行；请在原命令窗口查看日志。':'当前没有运行中的任务';showActionButtons();showControls();refresh();}
}
function updateTargetScopes(){
 for(const [action,field] of [['capture','captureTargets'],['invites','inviteTargets']]){
  $(field).disabled=document.querySelector('input[name='+action+'Scope]:checked').value==='current';
 }
}
document.querySelectorAll('input[name=captureScope],input[name=invitesScope]').forEach(input=>input.addEventListener('change',updateTargetScopes));
updateTargetScopes();
document.querySelectorAll('[data-action]').forEach(button=>button.onclick=()=>start(button.dataset.action));
document.querySelectorAll('[data-enter-action]').forEach(input=>input.onkeydown=event=>{
 if(event.key==='Enter'&&!event.isComposing&&!event.shiftKey&&!event.repeat){event.preventDefault();return start(input.dataset.enterAction);}
});
document.querySelectorAll('[data-enter-action],#browserIds').forEach(input=>input.addEventListener('input',()=>editedTarget(input)));
$('refreshOnline').onclick=async()=>{try{await api('/api/online',{});notice('正在刷新在线汇总');refresh();}catch(e){showError(e);}};
$('refreshBrowsers').onclick=async()=>{try{$('refreshBrowsers').disabled=true;await api('/api/browsers',{});notice('正在获取当前浏览器数量');clearTimeout(timer);await refresh();}catch(e){showError(e);$('refreshBrowsers').disabled=false;}};
document.querySelectorAll('[data-fill]').forEach(button=>button.onclick=()=>{const input=$('browserIds');input.value=numberGroups(fillLists[button.dataset.fill]);editedTarget(input);input.focus();notice('已填入'+button.textContent+'编号；下方操作将使用这批编号。');});
$('jobHistory').onchange=()=>{selectJob($('jobHistory').value);readLog();};
document.querySelectorAll('[data-job-toggle]').forEach(button=>button.onclick=async()=>{
 if(controlling||!state?.active||state.active.stopping)return;
 const jobId=state.active.id,operation=state.active.paused?'resume':'pause';
 controlling=true;showControls();
 try{
  await api('/api/control',{operation,id:jobId});
  if(state?.active?.id===jobId){state.active.paused=operation==='pause';state.active.pause_state=operation==='pause'?(['all','selected','likes'].includes(state.active.action)?'draining':'paused'):'running';}
  notice(operation==='pause'?(['all','selected','likes'].includes(state?.active?.action)?'已请求暂停：当前环境完成并关闭后暂停。':'当前任务及其子进程已暂停。'):'已继续：接着原任务运行。');
  await refresh();
 }catch(e){showError(e);}finally{controlling=false;showControls();}
});
async function stopCurrent(force){
 if(controlling||!state?.active)return;
 const jobId=state.active.id;
 if(!await confirmAction(force?'强制停止当前任务':'安全停止当前任务',force?'立即终止当前任务及其子进程，正在处理的步骤会中断。已保存结果和待上传队列保留，已打开浏览器保持当前状态。':'停止后续处理，等待当前页面取数、上传和收尾安全结束。'))return;
 controlling=true;showControls();
 try{
  await api('/api/control',{operation:force?'force_stop':'stop',id:jobId});
  notice(force?'当前任务已强制停止。':'已请求安全停止，正在等待当前流程收尾。');
  await refresh();
 }catch(e){showError(e);}finally{controlling=false;showControls();}
}
$('stopJob').onclick=()=>stopCurrent(false);
document.querySelectorAll('[data-force-stop]').forEach(button=>button.onclick=()=>stopCurrent(true));
$('copyLog').onclick=async()=>{try{await navigator.clipboard.writeText($('logOutput').textContent);notice('当前显示的日志已复制');}catch(e){notice('复制失败，请在日志框里手动选择复制。',true);}};
function readLink(){const values=new URLSearchParams(location.hash.slice(1));if(values.has('ids')){$('browserIds').value=values.get('ids');editedTarget($('browserIds'));notice('已从在线账号信息带入编号，点击所需操作即可。');}}
addEventListener('hashchange',readLink);document.addEventListener('visibilitychange',()=>{clearTimeout(timer);if(!document.hidden)refresh();});
$('shutdownConsole').onclick=async()=>{if(!await confirmAction('关闭本地控制台','关闭本地服务，之后可双击运行.bat选择第7项再次启动。'))return;try{await api('/api/shutdown',{});consoleClosed=true;clearTimeout(timer);notice('本地控制台已关闭，可关闭此页面。');}catch(e){showError(e);}};
readLink();refresh();
})();
