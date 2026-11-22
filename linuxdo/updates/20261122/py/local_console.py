"""Loopback-only control panel with fixed commands and the existing sync identity."""
import argparse
import hmac
import json
import os
import re
import secrets
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from datetime import datetime, timezone, timedelta
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

PORT = 18765
TZ = timezone(timedelta(hours=8))
ACTIONS = {
    'all': '全部环境运行', 'selected': '指定环境运行', 'open': '打开指定浏览器',
    'smart': '智能打开并准备登录', 'capture': '采集浏览器', 'capture-current': '只采集当前打开浏览器', 'create': '新建浏览器', 'likes': '点赞', 'close': '关闭浏览器',
    'invites': '获取邀请链接', 'reupload': '补传网站数据', 'install': '安装运行依赖',
}
SECRET_RE = re.compile(r'(?:session=[A-Za-z0-9_+/=-]{20,}|sk-[A-Za-z0-9_-]{16,})')
METADATA_WARNING = '任务状态暂未保存，请检查磁盘空间或文件权限；当前控制台保留真实任务状态。'
LOG_LIMIT = 128000
DRAIN_PAUSE_ACTIONS = ('all', 'selected', 'likes')
LONG_LINE_NOTICE = '[日志单行过长，已跳过该行显示；原日志文件保留。]'


def clean_log(text):
    return SECRET_RE.sub('[已隐藏密钥]', text)


def task_summary(text):
    lines = text.splitlines() if isinstance(text, str) else text
    manual, total, success, failure = '', '', '', ''
    for line in lines:
        line = line.rstrip('\r\n')
        if re.search(r'成功\d+/\d+\s+失败：', line) or '点赞结果：' in line or '获取邀请结果：' in line:manual = line
        for pattern, name in ((r'环境总数\s*:\s*(\d+)', 'total'),
                              (r'成功刷帖\s*:\s*(\d+)', 'success'),
                              (r'【有问题的环境】\s*\d+\s*个:\s*([^\r\n]+)', 'failure')):
            matches = re.findall(pattern, line)
            if matches:
                if name == 'total':total = matches[-1]
                elif name == 'success':success = matches[-1]
                else:failure = matches[-1]
    if manual:return manual
    if total and success and failure:
        return '成功%s/%s  失败：%s' % (success,total,failure)
    return ''


def valid_online(value):
    if not isinstance(value, dict) or value.get('ok') is not True:return False
    for key in ('python_summary', 'any_summary'):
        summary = value.get(key)
        if not isinstance(summary, dict):return False
        required = ('total', 'success') if key == 'python_summary' else ('total', 'recorded')
        if any(name not in summary for name in required):return False
        for name in ('total', 'recorded', 'success', 'failed'):
            if name in summary and (type(summary[name]) is not int or summary[name] < 0):return False
        for name in ('failed_numbers', 'ordered_failed_numbers', 'invalid_numbers', 'banned_numbers'):
            numbers = summary.get(name, [])
            if not isinstance(numbers, list) or any(type(n) is not int or not 1 <= n <= 10**7 for n in numbers):return False
        groups = summary.get('failed_groups', {})
        if not isinstance(groups, dict):return False
        if any(not isinstance(numbers, list) or any(type(n) is not int or not 1 <= n <= 10**7 for n in numbers)
               for numbers in groups.values()):return False
    for field in ('retention_numbers', 'incomplete_numbers'):
        numbers = value.get(field, [])
        if not isinstance(numbers, list) or any(type(n) is not int or not 1 <= n <= 10**7 for n in numbers):return False
    return True


def skip_line(source, budget=None):
    """Discard an oversized or partial line in bounded chunks without displaying it."""
    remaining = budget
    while remaining is None or remaining > 0:
        limit = LOG_LIMIT if remaining is None else min(LOG_LIMIT, remaining)
        raw = source.readline(limit)
        if remaining is not None:remaining -= len(raw)
        if not raw or raw.endswith(b'\n'):return True
    return False


def write_json(path, value):
    temp = path.with_suffix('.tmp')
    temp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    temp.replace(path)


def command_request(payload):
    action = payload.get('action')
    if action not in ACTIONS:
        raise ValueError('操作无效。')
    if action == 'all':
        ids = payload.get('ids', '')
        if not isinstance(ids, str):raise ValueError('浏览器编号无效。')
        if ids.strip():action = 'selected'
    parallel, limit = payload.get('parallel', 3), payload.get('limit', 9)
    if type(parallel) is not int or parallel not in (1, 2, 3):
        raise ValueError('同时启动检查必须为1至3。')
    if type(limit) is not int or not 1 <= limit <= 9:
        raise ValueError('浏览器总上限必须为1至9。')
    request = {'action': action}
    selected = action in ('selected', 'open', 'smart')
    if selected:
        ids = payload.get('ids', '')
        if not isinstance(ids, str) or len(ids) > 4096 or not re.search(r'\d', ids):
            raise ValueError('请输入浏览器编号，也可粘贴网站的未登录/其他整段提示。')
        request['ids'] = ids
    if action in ('open', 'smart'):
        first_nine = payload.get('first_nine', True)
        if type(first_nine) is not bool:
            raise ValueError('每批9个的选择无效。')
        from browser_selection import select_batch
        request.update(select_batch(ids, first_nine))
        request['first_nine'] = first_nine
    elif action == 'selected':
        from browser_selection import select_batch
        request.update(select_batch(ids, False))
        request['first_nine'] = False
    if action == 'all':
        args = ['--all']
    elif action == 'selected':
        args = ['--ids-env', 'LOCAL_BROWSER_IDS', '--retry-failed']
    elif action == 'open':
        args = ['--open', '--ids-env', 'LOCAL_BROWSER_IDS']
    elif action == 'close':
        ids = payload.get('ids', '')
        if not isinstance(ids, str) or len(ids) > 4096:
            raise ValueError('浏览器编号无效。')
        if ids.strip():
            from browser_selection import select_batch
            request.update(select_batch(ids, False))
            request['first_nine'] = False
            args = ['--close', '--ids-env', 'LOCAL_BROWSER_IDS']
        else:
            args = ['--close-all']
    elif action in ('capture', 'capture-current'):
        close = payload.get('close_on_success', True)
        if type(close) is not bool:
            raise ValueError('关闭选择无效。')
        request['close_on_success'] = close
        only_current = action == 'capture-current' or payload.get('only_current', False)
        if type(only_current) is not bool:raise ValueError('采集范围选择无效。')
        targets = '' if only_current else payload.get('ids', '')
        request['only_current'] = only_current
        from capture_selection import parse_capture_targets
        parse_capture_targets(targets)
        request['targets'] = targets
        request['remaining_text'] = ''
        args = ['--capture-open'] + ([] if close else ['--capture-keep-open'])
        if only_current:args += ['--capture-current-only']
        if targets.strip():args += ['--capture-targets', targets]
    elif action == 'smart':
        args = ['--smart-open', '--ids-env', 'LOCAL_BROWSER_IDS']
    elif action == 'invites':
        from capture_selection import parse_capture_targets
        only_current=payload.get('only_current',False)
        if type(only_current) is not bool:raise ValueError('邀请获取范围选择无效。')
        targets='' if only_current else payload.get('ids','');inputs=parse_capture_targets(targets)
        if not inputs and not only_current:raise ValueError('请输入邀请目标用户名或浏览器编号。')
        request.update(targets=targets,remaining_text='',only_current=only_current)
        mode=payload.get('upload_mode','replace')
        if mode not in ('replace','append'):raise ValueError('邀请上传方式无效。')
        close=payload.get('close_on_success',True)
        if type(close) is not bool:raise ValueError('邀请关闭选择无效。')
        request.update(upload_mode=mode,close_on_success=close)
        args=(['--current-open-only'] if only_current else ['--targets',targets])+['--startup-parallel',str(parallel),'--batch',str(limit),'--upload-mode',mode,'--close-on-success' if close else '--keep-open']
    elif action == 'likes':
        from forum_likes import parse_targets, counts
        targets = payload.get('targets', '')
        inputs=parse_targets(targets)
        count,given=counts(payload.get('received_count',payload.get('count')),payload.get('given_count'))
        if given and any(type(n) is not int for n in inputs):
            raise ValueError('给别人点赞时请输入浏览器编号，例如100-108、1,2或1.2。')
        request.update(targets=targets,count=count,received_count=count,given_count=given)
        request['remaining_text'] = ''
        args = ['--targets', targets, '--count', str(count), '--given-count',str(given),'--startup-parallel', str(parallel), '--batch', str(limit)]
    elif action == 'create':
        count=payload.get('count')
        if type(count) is not int or not 1<=count<=1000:
            raise ValueError('新建数量请输入1至1000的整数。')
        request['count']=count
        args=[]
    else:
        args = []
    if action in ('all', 'selected', 'capture', 'capture-current', 'smart'):
        args += ['--startup-parallel', str(parallel)]
    if action in ('all', 'selected', 'capture', 'capture-current'):
        args += ['--batch', str(limit)]
    request['args'] = args
    return request


class Console:
    def __init__(self, root):
        self.root = Path(root).resolve()
        from log_maintenance import maintain
        maintain(self.root,compact=False)
        self.jobs = self.root/'log/本地控制台'
        self.jobs.mkdir(parents=True, exist_ok=True)
        self.token = secrets.token_urlsafe(32)
        self.lock = threading.RLock()
        self.active = None
        self.unsaved_finished = {}
        self.shutdown_requested = False
        self.online = {'ok': False, 'message': '尚未读取网站汇总'}
        self.online_at = 0
        self.online_busy = False
        self.browsers = {'ok': False, 'message': '尚未读取浏览器列表'}
        self.browser_busy = False
        self.browser_at = float('-inf')
        self.online_url = 'https://any.909724.xyz/lzhp529'

    def live_job(self):
        if self.active:
            value = dict(self.active['meta'])
            value['pause_state'] = 'running'
            if value.get('paused'):
                value['pause_state'] = 'draining'
                if value.get('pause_mode') == 'process':
                    value['pause_state'] = 'paused'
                    return value
                try:
                    status = json.loads((self.active['folder']/'pause_state.json').read_text(encoding='utf-8'))
                    if not isinstance(status, dict):return value
                    revision = status.get('pause_revision')
                    active_count = status.get('active_count')
                    opened = status.get('opened_ids')
                    pending = status.get('pending_uploads')
                    if (type(revision) is int and revision >= 0
                            and revision == self.active['control'].get('pause_revision', 0)
                            and status.get('state') in ('draining', 'paused')
                            and type(active_count) is int and active_count >= 0
                            and type(pending) is int and pending >= 0
                            and isinstance(opened, list)
                            and all(type(n) is int and n > 0 for n in opened)
                            and (status['state'] != 'paused' or
                                 (active_count == 0 and not opened and pending == 0))):
                        value['pause_state'] = status['state']
                        value['pause_active_count'] = status.get('active_count', 0)
                        value['pause_opened_ids'] = status.get('opened_ids', [])
                        value['pause_pending_uploads'] = status.get('pending_uploads', 0)
                except (OSError, ValueError, KeyError):
                    pass
            return value
        return None

    def history(self):
        self.reap_finished()
        day=datetime.now(TZ).date()
        if getattr(self,'logs_maintained_day',None)!=day:
            from log_maintenance import maintain
            maintain(self.root,compact=False)
            self.logs_maintained_day=day
        rows = []
        with self.lock:
            self.retry_finished()
            paths = {p.parent.name: p for p in self.jobs.glob('*/job.json')}
            for identity, job in self.unsaved_finished.items():paths[identity] = job['folder']/'job.json'
            active = self.active
            if active:paths[active['meta']['id']] = active['folder']/'job.json'
            snapshots = {identity: dict(job['meta']) for identity, job in self.unsaved_finished.items()}
            if active:snapshots[active['meta']['id']] = dict(active['meta'])
        for identity in sorted(paths, reverse=True):
            path = paths[identity]
            try:
                row = snapshots.get(identity)
                if row is None:row = json.loads(path.read_text(encoding='utf-8'))
                if (not isinstance(row, dict) or not isinstance(row.get('id'), str)
                        or row['id'] != identity or not re.fullmatch(r'\d{8}_\d{6}_\d{6}', identity)
                        or row.get('status') not in ('running','completed','failed','cancelled','forced','interrupted')
                        or any(key in row and not isinstance(row[key], str)
                               for key in ('started','title','summary','message','ended','action'))):continue
                row.setdefault('started', '')
                row.setdefault('title', ACTIONS.get(row.get('action'), '历史任务'))
                if row.get('status') == 'running' and (not active or row['id'] != active['meta']['id']):
                    row['status'] = 'interrupted'
                if not row.get('summary') and row.get('status') in ('completed','failed','cancelled','forced'):
                    try:row['summary']=self.read_summary(row['id'])
                    except (OSError,ValueError):pass
                rows.append(row)
                if len(rows) == 20:break
            except (OSError, ValueError, KeyError):
                continue
        return rows

    def retry_finished(self):
        with self.lock:
            for identity, job in list(self.unsaved_finished.items()):
                if self.save_meta(job):del self.unsaved_finished[identity]

    def save_meta(self, job):
        meta = dict(job['meta'])
        if METADATA_WARNING in meta.get('message', ''):
            meta['message'] = meta['message'].replace(METADATA_WARNING, '任务状态已重新保存。')
        try:
            write_json(job['folder']/'job.json', meta)
            job['meta'].update(meta)
            return True
        except OSError:
            previous = job['meta'].get('message', '')
            if METADATA_WARNING not in previous:
                job['meta']['message'] = (previous+' '+METADATA_WARNING).strip()
            return False

    def state(self):
        self.reap_finished()
        self.refresh_online()
        if time.monotonic()-self.browser_at >= 60:
            self.refresh_browsers()
        from daily_summary import read as daily_read
        daily = daily_read(self.root)
        with self.lock:
            external_running = False
            if not self.active and (self.root/'log/当前任务.lock').exists():
                from run_guard import run_guard
                try:
                    with run_guard(self.root):pass
                except RuntimeError:
                    external_running = True
            return {'ok': True, 'root': str(self.root), 'active': self.live_job(),
                    'external_running': external_running,
                    'daily': daily,
                    'history': self.history(), 'online': dict(self.online),
                    'online_busy': self.online_busy, 'online_url': self.online_url,
                    'browsers': dict(self.browsers), 'browser_busy': self.browser_busy,
                    'pending_uploads': len(list((self.root/'log/网站同步待上传').glob('*.json')))}

    def start(self, payload):
        request = command_request(payload)
        self.reap_finished()
        with self.lock:
            if self.shutdown_requested:
                raise ValueError('本地控制台正在关闭，请在新页面继续。')
            if self.active:
                raise ValueError('已有任务运行，请等待完成或先停止当前任务。')
            self.retry_finished()
            if len(self.unsaved_finished) >= 20:
                raise ValueError('任务状态尚未保存，请恢复磁盘空间或文件权限后再开始。')
            from run_guard import run_guard
            try:
                with run_guard(self.root):pass
            except RuntimeError as error:raise ValueError(str(error)) from None
            identity = datetime.now(TZ).strftime('%Y%m%d_%H%M%S_%f')
            folder = self.jobs/identity
            folder.mkdir()
            write_json(folder/'request.json', request)
            control = {'paused': False, 'cancel': False, 'pause_revision': 0}
            write_json(folder/'control.json', control)
            meta = {'id': identity, 'action': request['action'], 'title': ACTIONS[request['action']],
                    'status': 'running', 'started': datetime.now(TZ).strftime('%Y-%m-%dT%H:%M:%S'),
                    'paused': False, 'stopping': False,
                    'pause_mode': 'drain' if request['action'] in DRAIN_PAUSE_ACTIONS else 'process'}
            if 'ids' in request:meta['ids'] = request['ids']
            if 'selected_ids' in request:
                for key in ('selected_ids','remaining_ids','remaining_text','first_nine'):
                    meta[key] = request[key]
            elif 'remaining_text' in request:meta['remaining_text'] = request['remaining_text']
            if 'close_on_success' in request:meta['close_on_success'] = request['close_on_success']
            if 'count' in request:meta['count'] = request['count']
            write_json(folder/'job.json', meta)
            args = [sys.executable, str(self.root/'local_worker.py'), '--job', str(folder)]
            environment = dict(os.environ, PYTHONIOENCODING='utf-8', PYTHONUNBUFFERED='1')
            output = None
            try:
                output = (folder/'stdout.log').open('wb')
                process = subprocess.Popen(args, cwd=self.root, env=environment, stdin=subprocess.DEVNULL,
                    stdout=output, stderr=subprocess.STDOUT,
                    creationflags=getattr(subprocess, 'CREATE_NO_WINDOW', 0))
            except Exception:
                if output:
                    try:output.close()
                    except OSError:pass
                meta.update(status='failed', message='任务启动失败',
                    ended=datetime.now(TZ).strftime('%Y-%m-%dT%H:%M:%S'),paused=False)
                failed={'folder': folder, 'meta': meta, 'control': control}
                if not self.save_meta(failed):self.unsaved_finished[identity]=failed
                raise ValueError('任务启动失败，请确认Python和文件夹完整。') from None
            meta['pid'] = process.pid
            self.active = {'meta': meta, 'process': process, 'folder': folder, 'control': control}
            try:output.close()
            except OSError:
                meta['message']='父进程日志句柄关闭未确认，任务已启动并继续监视。'
            self.browser_at = float('-inf')
            self.save_meta(self.active)
            try:threading.Thread(target=self.finish, args=(self.active,), daemon=True).start()
            except (OSError,RuntimeError):
                meta['message']=(meta.get('message','')+' 后台监视暂未启动，网页刷新时会检查任务是否结束。').strip()
                self.save_meta(self.active)
            return dict(meta)

    def reap_finished(self):
        """Page polling also observes children if their watcher could not start."""
        with self.lock:job=self.active
        if not job or not job.get('process'):return
        try:code=job['process'].poll()
        except OSError:
            with self.lock:
                if self.active is job:
                    message='进程状态暂未确认，请稍后刷新。'
                    if message not in job['meta'].get('message',''):
                        job['meta']['message']=(job['meta'].get('message','')+' '+message).strip()
                        self.save_meta(job)
            return
        if type(code) is int:self.finish(job,code)

    def finish(self, job, code=None):
        with self.lock:
            if job.get('_finished'):return
        if code is None:code = job['process'].wait()
        with self.lock:
            if job.get('_finished'):return
            job['_finished']=True
            if job.get('task_process'):job['task_process'].close()
            meta = job['meta']
            meta.update(status='forced' if meta.get('force_stopping') else 'cancelled' if meta.get('stopping') else 'completed' if code == 0 else 'failed',
                        exit_code=code, ended=datetime.now(TZ).strftime('%Y-%m-%dT%H:%M:%S'), paused=False)
            try:
                try:
                    meta['summary'] = self.read_summary(meta['id'])
                except (OSError, ValueError):
                    meta['summary'] = ''
                    meta['message'] = (meta.get('message', '')+' 任务已结束，但日志无法读取，请检查日志文件。').strip()
                if not self.save_meta(job):
                    self.unsaved_finished[meta['id']] = job
            finally:
                if self.active is job:self.active = None
                self.online_at = 0
        self.refresh_browsers()

    def control(self, operation, identity=None):
        self.reap_finished()
        with self.lock:
            if not self.active:raise ValueError('当前没有运行中的任务。')
            job = self.active
            if identity is not None and identity != job['meta']['id']:
                raise ValueError('原任务已结束，请刷新后操作当前任务。')
            if operation not in ('pause','resume','stop','force_stop'):
                raise ValueError('控制操作无效。')
            if operation in ('pause','resume') and job['meta'].get('stopping'):
                raise ValueError('任务正在停止，请等待结束。')
            from task_process import TaskProcess
            native = job.setdefault('task_process', TaskProcess(job['process']))
            if operation == 'force_stop':
                # Forced termination must still work when the disk is unavailable.
                try:native.force_stop()
                except (OSError,ValueError,subprocess.TimeoutExpired):
                    native.resume()
                    raise ValueError('强制停止暂未确认，请重试。') from None
                job['meta'].update(stopping=True, force_stopping=True, paused=False,
                    message='任务及其子进程已强制停止；已保存结果和待上传队列保留，已打开浏览器保持当前状态。')
                self.finish(job, job['process'].returncode)
                return
            control, meta = dict(job['control']), dict(job['meta'])
            if operation == 'stop':
                if job['meta']['action'] in ('install','close','reupload','create'):
                    raise ValueError('此操作可暂停或强制停止。')
                control.update(cancel=True, paused=False)
                meta.update(stopping=True, paused=False)
            else:
                control['pause_revision'] = control.get('pause_revision', 0) + 1
                control['paused'] = operation == 'pause'
                meta['paused'] = operation == 'pause'
            write_json(job['folder']/'control.json', control)
            try:
                if job['meta'].get('pause_mode') == 'process':
                    (native.pause if operation == 'pause' else native.resume)()
            except (OSError,ValueError):
                # Restore the control file if native suspension was rejected.
                write_json(job['folder']/'control.json', job['control'])
                raise
            job['control'].update(control)
            job['meta'].update(meta)
            self.save_meta(job)

    def read_log(self, identity, cursor=None, max_lines=500):
        if not re.fullmatch(r'\d{8}_\d{6}_\d{6}', identity or ''):
            raise ValueError('任务编号无效。')
        path = self.jobs/identity/'stdout.log'
        if not path.is_file():raise ValueError('日志尚未生成。')
        with self.lock:
            running=bool(self.active and self.active['meta'].get('id')==identity
                         and self.active['meta'].get('status','running')=='running')
        lines = []
        with path.open('rb') as source:
            size = os.fstat(source.fileno()).st_size
            start = max(0, size-96000) if cursor is None else min(max(0, int(cursor)), size)
            source.seek(start)
            if start > 0:
                source.seek(start-1)
                if source.read(1) != b'\n' and not skip_line(source, LOG_LIMIT*8):
                    return {'ok': True, 'id': identity, 'cursor': source.tell(), 'text': ''}
            consumed = 0
            while source.tell() < size and consumed < LOG_LIMIT and (cursor is None or len(lines) < max_lines):
                begin = source.tell()
                raw = source.readline(min(LOG_LIMIT+1, size-begin))
                if not raw:break
                if len(raw) > LOG_LIMIT:
                    if not raw.endswith(b'\n'):skip_line(source, LOG_LIMIT*8)
                    lines.append(LONG_LINE_NOTICE)
                elif not raw.endswith(b'\n') and running:
                    source.seek(begin)
                    break
                else:
                    if consumed + len(raw) > LOG_LIMIT and lines:
                        source.seek(begin)
                        break
                    lines.append(clean_log(raw.decode('utf-8', errors='replace').rstrip('\r\n')))
                consumed += source.tell()-begin
            end = source.tell()
        return {'ok': True, 'id': identity, 'cursor': end, 'text': '\n'.join(lines[-max_lines:])}

    def read_summary(self, identity):
        if not re.fullmatch(r'\d{8}_\d{6}_\d{6}', identity or ''):
            raise ValueError('任务编号无效。')
        with (self.jobs/identity/'stdout.log').open('rb') as source:
            def lines():
                while True:
                    raw = source.readline(LOG_LIMIT+1)
                    if not raw:break
                    if len(raw) > LOG_LIMIT:
                        if not raw.endswith(b'\n'):skip_line(source)
                        continue
                    yield clean_log(raw.decode('utf-8', errors='replace'))
            return task_summary(lines())

    def refresh_browsers(self):
        with self.lock:
            if self.browser_busy:return
            self.browser_busy = True
            self.browser_at = time.monotonic()
        def fetch():
            try:
                import autorun
                all_ids = autorun.list_envs()
                running = sorted(autorun.running_browsers())
                value = {'ok': True, 'total': len(all_ids), 'opened': running,
                         'checked_at': datetime.now(TZ).strftime('%H:%M:%S')}
            except Exception as error:
                value = {'ok': False, 'message': '浏览器接口暂不可用，请确认VirtualBrowser已启动（%s）' % type(error).__name__}
            with self.lock:self.browsers = value;self.browser_busy = False
        try:threading.Thread(target=fetch, daemon=True).start()
        except (OSError,RuntimeError) as error:
            with self.lock:
                self.browsers={'ok':False,'message':'浏览器读取线程暂未启动（%s），请稍后刷新' % type(error).__name__}
                self.browser_busy=False

    def refresh_online(self, force=False):
        with self.lock:
            interval = 10 if self.active else 30
            if self.online_busy or not force and time.monotonic()-self.online_at < interval:return
            self.online_at = time.monotonic();self.online_busy = True
        def fetch():
            try:
                config = json.loads((self.root/'网站同步配置.json').read_text(encoding='utf-8-sig'))
                if not config.get('enabled'):raise ValueError('网站同步已关闭')
                parsed = urllib.parse.urlsplit(config['endpoint'])
                if parsed.scheme != 'https' or not parsed.hostname:raise ValueError('网站地址无效')
                url = urllib.parse.urlunsplit((parsed.scheme, parsed.netloc, '/api/local-console/status', '', ''))
                req = urllib.request.Request(url, data=b'{}', method='POST', headers={
                    'Authorization': 'Bearer '+config['key'], 'Content-Type': 'application/json',
                    'User-Agent': 'Mozilla/5.0 ForumLocalConsole/1.0'})
                with urllib.request.urlopen(req, timeout=12) as response:
                    value = json.loads(response.read(65536))
                if not valid_online(value):raise ValueError('网站汇总格式不正确')
                value['checked_at'] = datetime.now(TZ).strftime('%H:%M:%S')
            except Exception as error:
                value = {'ok': False, 'message': '网站汇总暂未取得（%s），脚本仍按原配置上传' % type(error).__name__}
            with self.lock:self.online = value;self.online_busy = False
        try:threading.Thread(target=fetch, daemon=True).start()
        except (OSError,RuntimeError) as error:
            with self.lock:
                self.online={'ok':False,'message':'网站读取线程暂未启动（%s），请稍后刷新' % type(error).__name__}
                self.online_busy=False


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):pass

    def send(self, value, status=200, content_type='application/json; charset=utf-8'):
        data = json.dumps(value, ensure_ascii=False).encode('utf-8') if content_type.startswith('application/json') else value
        self.send_response(status)
        self.send_header('Content-Type', content_type)
        self.send_header('Content-Length', str(len(data)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers();self.wfile.write(data)

    def trusted_host(self):
        port = self.server.server_port
        return self.headers.get('Host') in ('127.0.0.1:%d'%port, 'localhost:%d'%port)

    def authorized(self):
        return self.trusted_host() and hmac.compare_digest(self.headers.get('X-Local-Token',''), self.server.console.token)

    def do_GET(self):
        if not self.trusted_host():return self.send({'ok':False,'message':'仅允许本机访问'},403)
        parsed = urllib.parse.urlsplit(self.path)
        if parsed.path == '/health':return self.send({'ok':True,'app':'forum-local-console','root':str(self.server.console.root)})
        if parsed.path in ('/', '/local_console.css', '/local_console.js'):
            filename = 'local_console.html' if parsed.path == '/' else parsed.path[1:]
            data = (self.server.console.root/filename).read_bytes()
            if filename.endswith('.html'):data = data.replace(b'__LOCAL_TOKEN__', self.server.console.token.encode())
            return self.send(data, content_type='text/html; charset=utf-8' if filename.endswith('.html') else
                'text/css; charset=utf-8' if filename.endswith('.css') else 'text/javascript; charset=utf-8')
        if not self.authorized():return self.send({'ok':False,'message':'本地页面已过期，请刷新'},403)
        try:
            if parsed.path == '/api/state':return self.send(self.server.console.state())
            # Keep the original route for older pages. Some browser filters
            # classify /api/log as telemetry, although this reads local output.
            if parsed.path in ('/api/task-output', '/api/log'):
                query = urllib.parse.parse_qs(parsed.query)
                key = 'task' if parsed.path == '/api/task-output' else 'id'
                return self.send(self.server.console.read_log(query.get(key,[''])[0], query.get('cursor',[None])[0]))
        except (ValueError,OSError):return self.send({'ok':False,'message':'无法读取日志'},400)
        return self.send({'ok':False},404)

    def do_POST(self):
        self.close_connection = True
        origin = self.headers.get('Origin')
        allowed = ('http://127.0.0.1:%d'%self.server.server_port,'http://localhost:%d'%self.server.server_port)
        if not self.authorized() or (origin and origin not in allowed) or self.headers.get('Sec-Fetch-Site') == 'cross-site':
            # Drain a bounded request body before closing. Windows otherwise
            # resets the connection before the browser receives the 403 response.
            try:
                length = int(self.headers.get('Content-Length','0'))
                if 0 < length <= 16384:
                    self.connection.settimeout(1)
                    self.rfile.read(length)
            except (ValueError,OSError):pass
            return self.send({'ok':False,'message':'请求来源无效'},403)
        try:
            length = int(self.headers.get('Content-Length','0'))
            if not 0 < length <= 16384:raise ValueError('请求内容无效')
            if self.headers.get('Content-Type','').split(';')[0] != 'application/json':raise ValueError('请使用JSON')
            payload = json.loads(self.rfile.read(length))
            if not isinstance(payload,dict):raise ValueError('请求内容无效')
            path = urllib.parse.urlsplit(self.path).path
            console = self.server.console
            if path == '/api/start':return self.send({'ok':True,'job':console.start(payload)})
            if path == '/api/control':
                if 'id' in payload:console.control(payload.get('operation'), payload['id'])
                else:console.control(payload.get('operation'))
            elif path == '/api/browsers':console.refresh_browsers()
            elif path == '/api/online':console.refresh_online(force=True)
            elif path == '/api/shutdown':
                console.reap_finished()
                with console.lock:
                    if console.active:raise ValueError('请先等待当前任务结束，再关闭控制台。')
                    console.retry_finished()
                    if console.unsaved_finished:
                        raise ValueError('任务状态尚未保存，请恢复磁盘空间或文件权限后再关闭控制台。')
                    console.shutdown_requested = True
                    try:
                        threading.Thread(target=self.server.shutdown,daemon=True).start()
                    except (OSError,RuntimeError) as error:
                        # Failed allocation must leave this server usable for tasks and retry.
                        console.shutdown_requested = False
                        raise ValueError('关闭线程暂未启动（%s），控制台仍在运行，请稍后重试。' % type(error).__name__) from None
            else:return self.send({'ok':False},404)
            return self.send({'ok':True})
        except (ValueError,TypeError,OSError) as error:
            return self.send({'ok':False,'message':str(error)[:150]},400)


def create_server(root, port=PORT):
    server = ThreadingHTTPServer(('127.0.0.1',port),Handler)
    server.daemon_threads = True
    server.console = Console(root)
    return server


def main():
    parser = argparse.ArgumentParser(description='LINUX DO本地控制台')
    parser.add_argument('--serve',action='store_true')
    parser.add_argument('--no-open',action='store_true')
    parser.add_argument('--interactive',action='store_true',help='端口被占用时提供关闭并重新启动的选择')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    url = 'http://127.0.0.1:%d/'%PORT
    if not args.serve:
        from console_port import prepare_port,health,same_console
        outcome=prepare_port(root,PORT,interactive=args.interactive)
        if outcome=='cancel':return 1
        if outcome=='free':
            with open(os.devnull,'wb') as sink:
                subprocess.Popen([sys.executable,str(root/'local_console.py'),'--serve'],cwd=root,
                    stdin=subprocess.DEVNULL,stdout=sink,stderr=sink,
                    creationflags=getattr(subprocess,'CREATE_NO_WINDOW',0))
            for _ in range(40):
                if same_console(health(PORT),root):break
                time.sleep(.15)
            else:print('本地控制台启动失败。');return 1
        if not args.no_open:webbrowser.open(url)
        print('本地控制台：'+url)
        return 0
    try:server=create_server(root)
    except OSError:print('本地控制台端口已占用。');return 1
    server.console.refresh_browsers();server.console.refresh_online(force=True)
    try:server.serve_forever(poll_interval=.3)
    finally:server.server_close()
    return 0


if __name__=='__main__':raise SystemExit(main())
