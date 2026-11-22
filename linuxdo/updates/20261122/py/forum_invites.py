"""Fetch invitations through the helper without starting forum maintenance."""
import argparse
import concurrent.futures
import json
import os
import re
import sys
import time
import uuid
import urllib.request
from pathlib import Path
from capture_selection import parse_capture_targets
from forum_target_names import resolve_numbers
from site_sync import SiteSync
from window_layout import slots_for_running, append_slot

def invitation_failure(message,trust_level=None):
    message=str(message).strip()
    wait=re.search(r'请(?:再)?等待\s*(\d+(?:\.\d+)?)\s*(小时|分钟|秒|天)\s*后再试',message)
    if wait:
        seconds=float(wait[1])*{'小时':3600,'分钟':60,'秒':1,'天':86400}[wait[2]]
        return {'error_kind':'cooldown','retryable':False,'reason':message,'retry_after_seconds':int(seconds)}
    if re.search(r'无邀请权限|没有邀请权限|没有权限|权限不足|等级不够|等级不足|not permitted|forbidden',message,re.I):
        if trust_level==3:
            return {'error_kind':'transient','retryable':True,'reason':'TL3 邀请接口异常，已新开论坛页复核：'+message}
        return {'error_kind':'permission_denied','retryable':False,
                'reason':'没有邀请权限（等级不够或权限限制）：'+message}
    if re.search(r'未登录|尚未登录|请先登录|login required',message,re.I):
        return {'error_kind':'not_logged_in','retryable':False,'reason':message}
    if '账号已变化' in message:
        return {'error_kind':'account_changed','retryable':False,'reason':message}
    return {'error_kind':'transient','retryable':True,'reason':message}

def request_invitation(app,page,user):
    request_id=uuid.uuid4().hex
    command=json.dumps({'action':'invite','id':request_id,'username':user})
    page.ev("document.dispatchEvent(new CustomEvent('ldh-command',{detail:"+json.dumps(command)+"}))")
    deadline=time.monotonic()+180
    while time.monotonic()<deadline and not app._cancel_flag.is_set():
        reply=page.evj("document.documentElement.getAttribute('data-ldh-invite-result')")
        if isinstance(reply,str):
            try:reply=json.loads(reply)
            except ValueError:reply={}
        if isinstance(reply,dict) and reply.get('id')==request_id and reply.get('status') in ('ok','failed'):
            return reply
        time.sleep(.5)
    raise RuntimeError('已停止' if app._cancel_flag.is_set() else '获取邀请链接超时')

def fresh_forum_invitation(app,result,user):
    """Older installed helpers also get one fresh document before TL3 is classified."""
    page=app.CDP(result['port'],url='about:blank',timeout=12)
    try:
        mode=page.send('Page.addScriptToEvaluateOnNewDocument',{'source':"if(location.hostname==='linux.do'){sessionStorage.setItem('ldh_python_managed','1');sessionStorage.setItem('ldh_python_managed_document',String(performance.timeOrigin));sessionStorage.setItem('ldh_forum_only','1');}"})
        if mode.get('error'):raise RuntimeError('无法设置邀请复核页面模式，未开始获取')
        page.send('Page.navigate',{'url':'https://linux.do/'})
        deadline=time.monotonic()+60
        while time.monotonic()<deadline and not app._cancel_flag.is_set():
            state=page.evj(app.JS_STATE) or {};health=state.get('health') or {}
            current=str(health.get('user') or '').casefold()
            if health.get('account')=='authenticated' and current and current!=user:
                raise RuntimeError('论坛账号已变化，停止获取邀请链接')
            if current==user and health.get('account')=='authenticated' and health.get('ready'):
                return request_invitation(app,page,user)
            time.sleep(.5)
        raise RuntimeError('TL3 新论坛标签页未就绪，请完成验证后重试')
    finally:
        try:page.send('Target.closeTarget',{'targetId':page.target_id})
        finally:page.close()

def select_targets(root,all_ids,text,log=print,resolver=resolve_numbers):
    targets=parse_capture_targets(text)
    if not targets:raise ValueError('请输入邀请目标用户名或浏览器编号。')
    identities=resolver(root,all_ids,lambda s:log(s.replace('点赞目标','邀请目标'))) if any(isinstance(t,str) for t in targets) else {}
    selected=[];missing=[]
    for target in targets:
        matches=([target] if target in all_ids else []) if type(target) is int else [
            number for number,identity in identities.items() if identity['username'].casefold()==target.casefold()]
        if not matches:missing.append(str(target))
        selected.extend(matches)
    if missing:raise ValueError('邀请目标无法匹配：'+','.join(missing)+'。请检查用户名或改填编号。')
    return list(dict.fromkeys(selected))

def existing_invitation_page(app,number,port):
    """Use a live forum document only after checking its current server session."""
    with urllib.request.urlopen('http://127.0.0.1:%d/json/list'%port,timeout=12) as response:
        tabs=json.load(response)
    for tab in tabs:
        if tab.get('type')!='page' or not re.match(r'^https://linux\.do(?:/|$)',tab.get('url','')):continue
        page=app.CDP(port,target_id=tab['id'],timeout=12)
        try:
            state=page.evj(app.JS_STATE) or {};health=state.get('health') or {}
            if health.get('running'):raise RuntimeError('该浏览器正在刷帖，请结束后再获取邀请链接')
            session=app.probe_session(page)
            user=str(session.get('username') or '').casefold()
            if (session.get('status')=='authenticated' and user and state.get('panel') and state.get('r1')
                    and health.get('account')=='authenticated' and str(health.get('user') or '').casefold()==user):
                state.update(sessionStatus='authenticated',sessionUser=user)
                return {'ok':True,'port':port,'state':state,'cdp':page,'reused_forum':True}
        except BaseException:
            page.close();raise
        page.close()
    return None

def fetch_one(app,number,slot,only_current=False,keep_until_upload=False):
    row={'env_id':number,'ok':False};result={};began=time.monotonic();already_open=False
    try:
        browser=app.running_browsers().get(number) if hasattr(app,'running_browsers') else None
        already_open=browser is not None
        if only_current and not already_open:
            row['skipped_closed']=True
            raise RuntimeError('本次只获取当前打开浏览器，该环境已关闭，未重新启动')
        port=(browser or {}).get('debuggingPort')
        if already_open:
            if not port:raise RuntimeError('已打开浏览器暂未提供调试端口')
            result=existing_invitation_page(app,number,port) or {}
            if not result:
                app.log('邀请 env%d：复用已打开浏览器，新论坛页确认登录后获取'%number)
                if only_current:
                    # A single existing-port check cannot enter the browser restart path.
                    result=app.run_one(number,existing_port=port,normal_bounds=app.bounds_for_slot(slot)) or {}
                else:result=app.start_one(number,slot,preserve_browser=True,existing_port=port) or {}
            else:app.log('邀请 env%d：直接复用已打开论坛页获取'%number)
        else:
            result=(app.start_one(number,slot,preserve_browser=True) if keep_until_upload else app.start_one(number,slot)) or {}
        if port or result.get('port'):row['browser_port']=port or result['port']
        row['reused_browser']=already_open
        if not result.get('ok'):raise RuntimeError(result.get('note') or '浏览器或登录未就绪')
        state=result.get('state') or {};user=str(state.get('sessionUser') or (state.get('health') or {}).get('user') or '').casefold()
        if not re.fullmatch(r'[A-Za-z0-9_.-]{1,64}',user):raise RuntimeError('当前登录用户名未确认')
        row['username']=user
        level=re.search(r'\bTL([0-3])\b',state.get('r1') or '')
        if level:row['trust_level']=int(level[1])
        reply=request_invitation(app,result['cdp'],user)
        if type(reply.get('trust_level')) is int:row['trust_level']=reply['trust_level']
        if (reply.get('status')=='failed' and not reply.get('fresh_tab_retried')
                and row.get('trust_level')==3 and invitation_failure(reply.get('error'),3).get('error_kind')=='transient'
                and invitation_failure(reply.get('error')).get('error_kind')=='permission_denied'):
            app.log('邀请 env%d：TL3 返回无权限，新开论坛标签页复核'%number)
            row['fresh_tab_retried']=True
            reply=fresh_forum_invitation(app,result,user)
            if type(reply.get('trust_level')) is int:row['trust_level']=reply['trust_level']
        row['fresh_tab_retried']=bool(row.get('fresh_tab_retried') or reply.get('fresh_tab_retried'))
        if reply.get('status')=='failed':raise RuntimeError(reply.get('error') or '邀请获取失败')
        if reply.get('username')!=user or not re.fullmatch(r'https://linux\.do/invites/[A-Za-z0-9_-]+(?:[/?#][^\s]*)?',reply.get('link','')):raise RuntimeError('邀请链接或账号核验失败')
        row.update(ok=True,username=user,link=reply['link'],acquired_at=reply['acquired_at'],created=reply.get('created',False))
    except Exception as error:
        row['error']=str(error)[:500]
        row.update(invitation_failure(row['error'],row.get('trust_level')))
        if row.get('skipped_closed'):row.update(error_kind='browser_closed',retryable=False)
    finally:
        if result.get('cdp'):
            try:result['cdp'].close()
            except Exception as error:row['debug_close_error']=type(error).__name__
        if keep_until_upload:row.update(closed=False,kept_open=already_open or bool(result.get('port')),close_deferred=True)
        elif already_open or only_current:row.update(closed=False,kept_open=already_open)
        else:
            try:row['closed']=app.stop(number)
            except Exception as error:row.update(closed=False,browser_close_error=type(error).__name__)
        row['observed_at']=int(time.time()*1000)
        row['seconds']=round(time.monotonic()-began,2)
    app.log('邀请 env%d：%s'%(number,(row.get('username','')+' '+row['link']) if row['ok'] else row.get('error','失败')))
    return row

def main(argv=None,app=None,batch_ids=None):
    parser=argparse.ArgumentParser(description='获取邀请链接并上传到账号页顶部的邀请列表')
    targets=parser.add_mutually_exclusive_group(required=True)
    targets.add_argument('--targets');targets.add_argument('--targets-env')
    targets.add_argument('--current-open-only',action='store_true',help='只获取本次开始时已打开浏览器，不启动关闭的环境')
    parser.add_argument('--startup-parallel',type=int,choices=(1,2,3),default=3)
    parser.add_argument('--batch',type=int,choices=range(1,10),default=9)
    parser.add_argument('--upload-mode',choices=('replace','append'),default='replace',help='替换全部结果或新增链接并更新账号状态')
    closing=parser.add_mutually_exclusive_group()
    closing.add_argument('--close-on-success',dest='close_on_success',action='store_const',const=True,default=None,help='网站确认上传成功后关闭成功获取的浏览器')
    closing.add_argument('--keep-open',dest='close_on_success',action='store_const',const=False,help='获取和上传后保持浏览器打开')
    args=parser.parse_args(argv)
    if app is None:import autorun as app
    root=Path(app.APP_DIR)
    if args.close_on_success is not None and batch_ids is None:return run_upload_batches(args,app)
    try:
        if batch_ids is not None:ids=list(batch_ids)
        elif args.current_open_only:
            ids=sorted(app.running_browsers())
            if not ids:
                app.log('当前没有打开的浏览器，未获取或上传邀请链接。')
                return 0
            app.log('本次只获取当前打开浏览器：'+','.join(map(str,ids)))
        else:
            text=os.environ.get(args.targets_env,'') if args.targets_env else args.targets
            ids=select_targets(root,app.list_envs(),text,app.log)
    except ValueError as error:parser.error(str(error))
    batch_id=uuid.uuid4().hex;batch_started_at=int(time.time()*1000)
    app.start_key_listener();results={};remaining=ids
    for round_number in range(1,4):
        if not remaining or app._cancel_flag.is_set():break
        app.log('获取邀请第%d轮：%s'%(round_number,','.join(map(str,remaining))))
        positions=slots_for_running(app.running_browsers())
        assigned={n:append_slot(positions,n) for n in remaining}
        with concurrent.futures.ThreadPoolExecutor(max_workers=min(args.batch,args.startup_parallel)) as executor:
            futures={executor.submit(fetch_one,app,n,assigned[n],only_current=args.current_open_only,keep_until_upload=args.close_on_success is not None):n for n in remaining}
            for future in concurrent.futures.as_completed(futures):
                number=futures[future];row=future.result();row['rounds']=round_number;results[number]=row
        skipped=[n for n in remaining if not results[n].get('ok') and not results[n].get('retryable',True)]
        for n in skipped:app.log('邀请 env%d：%s；已确认本次无法获取，%s'%(n,results[n]['reason'],'保留当前浏览器，不再补跑' if args.current_open_only else '关闭后不再补跑'))
        remaining=[n for n in ids if not results.get(n,{}).get('ok') and results.get(n,{}).get('retryable',True)]
    items=[{k:r[k] for k in ('env_id','username','link','acquired_at')} for n in ids if (r:=results.get(n,{})).get('ok')]
    failures=[{'env_id':n,'username':r.get('username',''),'reason':r.get('reason') or r.get('error','获取失败'),
               'error_kind':r.get('error_kind','transient'),'observed_at':r['observed_at']}
              for n in ids if (r:=results.get(n,{})) and not r.get('ok')]
    batch_completed_at=int(time.time()*1000)
    batch={'mode':args.upload_mode,'batch_id':batch_id,'batch_started_at':batch_started_at,
        'batch_completed_at':batch_completed_at,'items':items,'failures':failures}
    uploaded=False;receipt={}
    client=SiteSync(root,app.log)
    if (items or failures) and client.enabled:
        request_id=client.queue({'invite_links':batch})
        for attempt in range(3):
            client.flush_once(force=True,request_ids={request_id})
            receipt=client.upload_receipt(request_id)
            if receipt.get('status')=='uploaded':uploaded=True;break
            if app._cancel_flag.is_set():break
    if uploaded and args.close_on_success:
        for number in ids:
            row=results.get(number,{})
            if not row.get('ok'):continue
            try:
                current=app.running_browsers().get(number)
                if not current:row.update(closed=True,kept_open=False)
                elif row.get('browser_port') and current.get('debuggingPort')!=row['browser_port']:
                    row['browser_close_error']='浏览器已重新打开，保留当前窗口'
                else:row.update(closed=bool(app.stop(number)))
            except Exception as error:row.update(closed=False,browser_close_error=type(error).__name__)
            row['kept_open']=not row.get('closed',False)
            if row['kept_open']:row.setdefault('browser_close_error','关闭未确认')
            app.log('邀请 env%d：上传已确认，%s'%(number,'已关闭浏览器' if row.get('closed') else '关闭未确认，保留窗口'))
    elif args.close_on_success is not None:
        app.log('邀请浏览器%s'%('保持打开' if uploaded else '上传尚未确认，全部保留'))
    path=root/'log'/'邀请链接结果.json';path.parent.mkdir(parents=True,exist_ok=True)
    from daily_summary import atomic_write
    atomic_write(path,json.dumps({'results':[results[n] for n in ids if n in results],'uploaded':uploaded,
        'invite_batch':batch,'website_result':receipt.get('invite_result'),'close_on_success':args.close_on_success},ensure_ascii=False,indent=2))
    failed=[n for n in ids if not results.get(n,{}).get('ok')]
    verb='已用本次结果替换网站邀请列表' if args.upload_mode=='replace' else '已新增邀请链接并更新本次账号状态'
    app.log('获取邀请结果：成功%d/%d 失败：%s；%s'%(len(items),len(ids),','.join(map(str,failed)) or '无',verb if uploaded else '已保留结果，上传尚未确认'))
    final=receipt.get('invite_result') if uploaded else None
    links=final.get('items',items) if isinstance(final,dict) else items
    missing=final.get('failures',failures) if isinstance(final,dict) else failures
    app.log('【邀请链接最终汇总开始】')
    app.log('%s：%d 条链接，%d 个未获取账号'%('网站最终列表' if isinstance(final,dict) else '本次结果',len(links),len(missing)))
    app.log('编号 / 用户名 / 邀请链接或未获取原因')
    for row in sorted(links,key=lambda r:(r['env_id'],r['link'])):
        app.log('+%d / %s / %s'%(row['env_id'],row['username'],row['link']))
    for row in sorted(missing,key=lambda r:r['env_id']):
        app.log('+%d / %s / %s'%(row['env_id'],row.get('username') or '未确认',row['reason']))
    app.log('【邀请链接最终汇总结束】')
    return 0 if not failed and uploaded and not any(row.get("browser_close_error") for row in results.values()) else 1


def run_upload_batches(args,app):
    """Keep each batch open until its upload receipt; respect the existing total limit."""
    root=Path(app.APP_DIR)
    try:
        initial=app.running_browsers()
        text=os.environ.get(args.targets_env,'') if args.targets_env else args.targets
        ids=sorted(initial) if args.current_open_only else select_targets(root,app.list_envs(),text,app.log)
    except (ValueError,RuntimeError,OSError) as error:
        app.log('邀请目标或浏览器读取失败：'+str(error));return 1
    if not ids:app.log('当前没有打开的浏览器，未获取或上传邀请链接。');return 0
    pending=list(ids);results={};batches=[];last={};stop_reason='';all_uploaded=True
    while pending and not app._cancel_flag.is_set():
        try:running=app.running_browsers()
        except Exception as error:stop_reason='浏览器接口失联：'+type(error).__name__;break
        opened=[n for n in pending if n in running][:args.batch]
        room=max(0,args.batch-len(running))
        closed=[n for n in pending if n not in running][:min(room,args.batch-len(opened))]
        selected=pending[:args.batch] if args.current_open_only else opened+closed
        if not selected:
            stop_reason='已打开浏览器达到总上限%d个；保留窗口，剩余编号未启动'%args.batch;break
        app.log('【邀请第%d批】%s；总上限%d个'%(len(batches)+1,','.join(map(str,selected)),args.batch))
        mode=args.upload_mode if not batches else 'append'
        options=(['--current-open-only'] if args.current_open_only else ['--targets',','.join(map(str,selected))])+[
            '--startup-parallel',str(args.startup_parallel),'--batch',str(args.batch),'--upload-mode',mode,
            '--close-on-success' if args.close_on_success else '--keep-open']
        code=main(options,app,batch_ids=selected)
        path=root/'log'/'邀请链接结果.json'
        last=json.loads(path.read_text(encoding='utf-8'))
        rows={row['env_id']:row for row in last['results']};results.update(rows)
        batches.append({'numbers':selected,'uploaded':last['uploaded'],'exit_code':code})
        pending=[n for n in pending if n not in rows]
        if not last['uploaded']:
            all_uploaded=False;stop_reason='本批上传尚未确认，保留浏览器，未启动后续编号';break
    if pending and not stop_reason:stop_reason='任务已停止，剩余编号未开始'
    for n in pending:results[n]={'env_id':n,'ok':False,'not_started':True,'error':stop_reason,'reason':stop_reason,'retryable':False}
    if stop_reason:app.log(stop_reason)
    failed=[n for n in ids if not results.get(n,{}).get('ok')]
    from daily_summary import atomic_write
    path=root/'log'/'邀请链接结果.json';path.parent.mkdir(parents=True,exist_ok=True)
    atomic_write(path,json.dumps(dict(last,results=[results[n] for n in ids if n in results],
        uploaded=all_uploaded and bool(batches),batches=batches,not_started_numbers=pending,
        close_on_success=args.close_on_success,stop_reason=stop_reason),ensure_ascii=False,indent=2))
    app.log('获取邀请结果：成功%d/%d 失败：%s；%s'%(len(ids)-len(failed),len(ids),','.join(map(str,failed)) or '无',
        '全部已确认上传' if all_uploaded and batches else '保留结果，上传尚未确认'))
    return 0 if not failed and all_uploaded and batches and all(batch['exit_code']==0 for batch in batches) and not app._cancel_flag.is_set() else 1

if __name__=='__main__':
    from run_guard import run_guard
    try:
        with run_guard(Path(__file__).resolve().parent):raise SystemExit(main())
    except RuntimeError as error:
        print(str(error),flush=True);raise SystemExit(1)
