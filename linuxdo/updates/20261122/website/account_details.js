(() => {
  'use strict';
  const $ = selector => document.querySelector(selector);
  const initial = JSON.parse($('#acctd-initialData').textContent);
  const fields = ['email', 'username', 'password', 'registered', 'github', 'pop', 'notes'];
  const labels = {email:'邮箱', username:'用户名', password:'密码', registered:'注册日期', github:'github账号', pop:'POP密码', notes:'备注'};
  let accounts = structuredClone(initial.accounts);
  let baseline = structuredClone(initial.baseline);
  let revision = initial.revision;
  let editing = null, busy = false, syncPlan = null, syncGeneration = 0;
  const deletedRows = [];
  const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[char]));
  const pair = row => ({username:row.username, password:row.password});
  const samePair = (before, after) => before && before.username === after.username && before.password === after.password;
  function toast(message) {
    $('#acctd-toast').textContent = message;
    $('#acctd-toast').hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { $('#acctd-toast').hidden = true; }, 4000);
  }
  function setBusy(value) {
    busy = value;
    for (const selector of ['#acctd-addRow', '#acctd-undoDelete', '#acctd-syncPreview', '#acctd-closeEdit', '#acctd-submitEdit', '#acctd-closeSync', '#acctd-importOpen', '#acctd-importClose', '#acctd-importParse', '#acctd-applyImport']) $(selector).disabled = value;
    $('#acctd-editFields').disabled = value;
    $('#acctd-importFields').disabled = value;
    document.querySelectorAll('#acctd-accountRows .acctd-delete').forEach(button => { button.disabled = value; });
    $('#acctd-applyImport').disabled = value || !importRows.length || $('#acctd-importError').dataset.parseInvalid === 'true';
  }
  function changes() {
    return accounts.filter((row, index) => !samePair(baseline[index], row));
  }
  function validate(rows) {
    const seen = new Set();
    for (const row of rows) {
      if (row.deleted || (!row.username && !row.password)) continue;
      if (!row.username || !row.password) return row.number + ' 的用户名和密码需同时填写。';
      if (/[\s\x00-\x1f\x7f]/.test(row.username + row.password)) return row.number + ' 的用户名或密码含空格、换行或无效字符。';
      if (seen.has(row.username.toLowerCase())) return '用户名 ' + row.username + ' 重复，请检查。';
      seen.add(row.username.toLowerCase());
    }
    return '';
  }
  function cell(row, field) {
    let value = row[field] || '';
    if (!value) return field === 'notes' ? '' : '<span class="acctd-empty">' + (row.number === 77 && field === 'username' ? '空行' : '—') + '</span>';
    let css = 'acctd-value';
    if (field === 'password' || field === 'pop') {
      value = $('#acctd-showSecrets').checked ? value : '••••••••••';
      css += ' acctd-secret';
    }
    if (field === 'registered') {
      value = /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : value;
      css += ' acctd-date';
    }
    return '<span class="' + css + '">' + esc(value) + '</span>';
  }
  function render() {
    const term = $('#acctd-search').value.trim().toLowerCase().replace(/^\+/, '');
    const active = accounts.filter(row => !row.deleted);
    const rows = active.filter(row => !term || [row.number, row.email, row.username, row.github, row.notes].some(value => String(value).toLowerCase().includes(term))).sort((a, b) => a.number - b.number);
    $('#acctd-totalCount').textContent = active.length + ' 行';
    $('#acctd-matchStatus').textContent = changes().length ? changes().length + ' 行待同步 GitHub' : '用户名、密码与 GitHub 一致';
    $('#acctd-accountRows').innerHTML = rows.map(row => '<tr data-number="' + row.number + '" tabindex="0"><td>' + row.number + '</td>' + fields.map(field => {
      const hide = (field === 'password' || field === 'pop') && !$('#acctd-showSecrets').checked;
      const title = hide ? '双击编辑 ' + labels[field] : row[field] || '双击编辑 ' + labels[field];
      return '<td data-field="' + field + '" title="' + esc(title) + '">' + cell(row, field) + '</td>';
    }).join('') + '<td><button type="button" class="acctd-delete" data-delete="' + row.number + '" aria-label="删除编号 ' + row.number + '"' + (busy ? ' disabled' : '') + '>删除</button></td></tr>').join('');
    $('#acctd-emptyState').hidden = rows.length > 0;
    $('#acctd-rangeText').textContent = term ? '找到 ' + rows.length + ' / ' + active.length + ' 行' : '已显示全部 ' + active.length + ' 行';
    $('#acctd-undoDelete').hidden = !deletedRows.length;
    $('#acctd-addRow').disabled = busy || (accounts.length >= 999 && !accounts.some(row => row.deleted));
  }
  async function api(path, body) {
    const config = $('#arConfig');
    const response = await fetch(config.dataset.admin + '/account-details/' + path, {method:'POST', credentials:'same-origin', headers:{'Content-Type':'application/json', 'X-CSRF-Token':config.dataset.csrf}, body:JSON.stringify(body)});
    const result = await response.json();
    if (!response.ok || !result.ok) throw Error(result.error || result.message || '操作未完成');
    return result;
  }
  function accept(data) {
    accounts = structuredClone(data.accounts);
    baseline = structuredClone(data.baseline);
    revision = data.revision;
    initial.github = data.github;
    $('#acctd-savedState').textContent = '已保存到网页';
    window.dispatchEvent(new CustomEvent('anyrouter:account-data'));
    render();
  }
  async function save(rows) {
    const error = validate(rows);
    if (error) throw Error(error);
    const result = await api('save', {accounts:rows, revision});
    accept(result);
  }
  function parseImportText(text, tailMode='auto') {
    const parsed=[], errors=[];
    for (const [index, raw] of text.split(/\r?\n/).entries()) {
      if (!raw.trim()) continue;
      try {
        let line=raw.trim().replace(/\[([^\]]*)\]\(([^)]+)\)/g, (_,label,url)=>url.startsWith('mailto:')?url.slice(7):url);
        const prefix=line.match(/^\+?(\d+)\s*编号(?:的)?\s*[:：]\s*/);
        if (prefix) line=line.slice(prefix[0].length);
        const cells=line.includes('\t')?line.split('\t').map(s=>s.trim()):(line.match(/\d{4}[/-]\d{1,2}[/-]\d{1,2}[ T]\d{1,2}:\d{2}(?::\d{2})?|\S+/g)||[]);
        const [email,username,password,registered,numberText]=cells;
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email||'')) throw Error('未识别邮箱，请保留原来的列顺序');
        if (!username || !password) throw Error('用户名或密码缺失');
        if (!/^\d{4}[/-]\d{1,2}[/-]\d{1,2}(?:[ T]\d{1,2}:\d{2}(?::\d{2})?)?$/.test(registered||'')) throw Error('注册日期格式未识别');
        const number=Number(numberText);
        if (!/^\d+$/.test(numberText||'') || !Number.isInteger(number) || number<1 || number>999) throw Error('编号需为 1—999');
        if (prefix && Number(prefix[1])!==number) throw Error('行首编号与文本中的编号不一致');
        const urlIndex=cells.findIndex((cell,i)=>i>=5&&/^https:\/\/linux\.do\/u\//i.test(cell));
        if (urlIndex<0) throw Error('未识别论坛个人主页链接');
        const profile=cells[urlIndex].match(/^https:\/\/linux\.do\/u\/([^/?#]+)(?:[/?#].*)?$/i);
        if (!profile || decodeURIComponent(profile[1]).toLowerCase()!==username.toLowerCase()) throw Error('个人主页用户名与用户名列不一致');
        const tail=cells.slice(urlIndex+1).filter(Boolean), data={email,username,password,registered};
        const mode=tailMode==='auto'?(tail.length===2?'github-pop':tail.length===1?'pop':'none'):tailMode;
        if (mode==='github-pop') {
          if (tail.length!==2) throw Error('GitHub + POP 格式需要两个尾部字段');
          [data.github,data.pop]=tail;
        } else if (mode==='pop' || mode==='github') {
          if (tail.length!==1) throw Error('该尾部格式需要一个字段');
          data[mode]=tail[0];
        } else if (tail.length) throw Error('尾部字段数量未识别，请选择格式或整理文本');
        parsed.push({number,data,line:index+1});
      } catch (error) { errors.push('第 '+(index+1)+' 行：'+error.message); }
    }
    return {parsed,errors};
  }
  function mergeImportRows(original,updates) {
    const rows=structuredClone(original), seen=new Set();
    if (!updates.length) throw Error('请至少选择一行');
    for (const item of updates) {
      if (!Number.isInteger(item.number)||item.number<1||item.number>999) throw Error('编号需为 1—999');
      if (seen.has(item.number)) throw Error('编号 '+item.number+' 重复，请检查');
      seen.add(item.number);
    }
    for (const item of [...updates].sort((a,b)=>a.number-b.number)) {
      if (item.number>rows.length+1) throw Error('新增编号必须接在现有 '+rows.length+' 行之后，请先补齐中间编号');
      const previous=rows[item.number-1]||{number:item.number,...Object.fromEntries(fields.map(key=>[key,'']))};
      const next={...previous,...item.data,number:item.number};
      if (next.username && next.password) delete next.deleted;
      if (item.number>rows.length) rows.push(next); else rows[item.number-1]=next;
    }
    return rows;
  }
  let importRows=[];
  function showImportPreview() {
    const result=parseImportText($('#acctd-importText').value,$('#acctd-importTail').value);
    importRows=result.parsed;
    $('#acctd-importError').textContent=result.errors.join('；');
    $('#acctd-importError').dataset.parseInvalid=String(!!result.errors.length);
    $('#acctd-importSummary').textContent='识别到 '+importRows.length+' 行。编号和字段均可调整；空白的未识别字段保留原值。';
    $('#acctd-importRows').innerHTML=importRows.map((item,index)=>{
      const previous=accounts[item.number-1];
      const status=!previous?'新增':previous.deleted?'恢复删除行':'更新已有行';
      return '<tr data-import-index="'+index+'"><td><input type="checkbox" data-import-selected checked aria-label="选择第 '+item.line+' 行"></td><td><input type="number" data-import-number min="1" max="999" value="'+item.number+'" aria-label="目标编号"></td>'+fields.map(field=>{
        const secret=field==='password'||field==='pop';
        return '<td><input data-import-field="'+field+'" type="'+(secret&&!$('#acctd-importSecrets').checked?'password':'text')+'" value="'+esc(item.data[field]||'')+'" placeholder="'+(field in item.data?'':'保留原值')+'" aria-label="'+labels[field]+'" autocomplete="off"></td>';
      }).join('')+'<td>'+status+'</td></tr>';
    }).join('');
    $('#acctd-importPreview').hidden=!importRows.length;
    $('#acctd-applyImport').disabled=!!result.errors.length||!importRows.length||busy;
  }
  $('#acctd-importOpen').addEventListener('click',()=>{
    if (busy) return;
    $('#acctd-importDialog').showModal();$('#acctd-importText').focus();
  });
  $('#acctd-importParse').addEventListener('click',showImportPreview);
  $('#acctd-importText').addEventListener('input',()=>{
    importRows=[];$('#acctd-importPreview').hidden=true;$('#acctd-applyImport').disabled=true;$('#acctd-importError').textContent='';
  });
  $('#acctd-importTail').addEventListener('change',()=>{if ($('#acctd-importText').value.trim()) showImportPreview();});
  $('#acctd-importSecrets').addEventListener('change',()=>{
    document.querySelectorAll('#acctd-importRows [data-import-field="password"],#acctd-importRows [data-import-field="pop"]').forEach(input=>input.type=$('#acctd-importSecrets').checked?'text':'password');
  });
  $('#acctd-importClose').addEventListener('click',()=>{if (!busy) $('#acctd-importDialog').close();});
  $('#acctd-importDialog').addEventListener('cancel',event=>{if (busy) event.preventDefault();});
  $('#acctd-importDialog').addEventListener('close',()=>{
    $('#acctd-importText').value='';$('#acctd-importRows').replaceChildren();importRows=[];
    $('#acctd-importPreview').hidden=true;$('#acctd-applyImport').disabled=true;$('#acctd-importError').textContent='';
  });
  $('#acctd-applyImport').addEventListener('click',async()=>{
    if (busy||!importRows.length) return;
    const updates=[];
    try {
      document.querySelectorAll('#acctd-importRows tr').forEach(row=>{
        if (!row.querySelector('[data-import-selected]').checked) return;
        const item=importRows[Number(row.dataset.importIndex)],data={};
        row.querySelectorAll('[data-import-field]').forEach(input=>{
          const key=input.dataset.importField;
          if (key in item.data || input.value!=='') data[key]=input.value;
        });
        updates.push({number:Number(row.querySelector('[data-import-number]').value),data});
      });
      const rows=mergeImportRows(accounts,updates),error=validate(rows);
      if (error) throw Error(error);
      setBusy(true);
      await save(rows);
      for (let i=deletedRows.length-1;i>=0;i--) if (updates.some(item=>item.number===deletedRows[i].number)) deletedRows.splice(i,1);
      $('#acctd-importDialog').close();render();toast('已按编号保存 '+updates.length+' 行；用户名和密码可继续点“同步 GitHub”');
    } catch (error) { $('#acctd-importError').textContent=error.message; }
    finally {setBusy(false);render();}
  });

  function newNumber() {
    return accounts.find(row => row.deleted)?.number || accounts.length + 1;
  }
  function openEdit(number, field, isNew = false) {
    if (busy) return;
    const row = isNew ? {number, ...Object.fromEntries(fields.map(key => [key, '']))} : accounts.find(item => item.number === number && !item.deleted);
    if (!row) return;
    editing = {number, isNew};
    $('#acctd-editTitle').textContent = isNew ? '新增账号行' : '编辑账号详情';
    $('#acctd-editNumber').textContent = '编号 ' + number + ' · 对应 GitHub 第 ' + number + ' 行';
    $('#acctd-submitEdit').textContent = isNew ? '增加并保存' : '保存修改';
    fields.forEach(key => { $('#acctd-editForm').elements[key].value = row[key] || ''; });
    $('#acctd-formError').textContent = '';
    $('#acctd-editDialog').showModal();
    if (field && $('#acctd-editForm').elements[field]) $('#acctd-editForm').elements[field].focus();
  }
  $('#acctd-search').addEventListener('input', render);
  $('#acctd-showSecrets').addEventListener('change', render);
  $('#acctd-clearFilters').addEventListener('click', () => { $('#acctd-search').value = ''; render(); });
  $('#acctd-addRow').addEventListener('click', () => { if (newNumber() <= 999) openEdit(newNumber(), 'username', true); });
  $('#acctd-accountRows').addEventListener('dblclick', event => {
    if (event.target.closest('button')) return;
    const row = event.target.closest('tr[data-number]');
    if (row) openEdit(Number(row.dataset.number), event.target.closest('td')?.dataset.field);
  });
  $('#acctd-accountRows').addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.target.closest('button')) return;
    const row = event.target.closest('tr[data-number]');
    if (row) { event.preventDefault(); openEdit(Number(row.dataset.number)); }
  });
  $('#acctd-closeEdit').addEventListener('click', () => { if (!busy) $('#acctd-editDialog').close(); });
  $('#acctd-editDialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  $('#acctd-syncDialog').addEventListener('cancel', event => { if (busy) event.preventDefault(); });
  $('#acctd-editForm').addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !editing) return;
    const {number, isNew} = editing;
    const candidate = {number, ...Object.fromEntries(fields.map(key => [key, $('#acctd-editForm').elements[key].value]))};
    const rows = structuredClone(accounts);
    if (number > rows.length) rows.push(candidate); else rows[number - 1] = candidate;
    setBusy(true);
    try {
      await save(rows);
      const previousDelete = deletedRows.findIndex(row => row.number === number);
      if (previousDelete >= 0) deletedRows.splice(previousDelete, 1);
      $('#acctd-editDialog').close();
      render();
      toast(number + (isNew ? ' 已增加并保存到网页' : ' 已保存，账号信息已更新'));
    } catch (error) { $('#acctd-formError').textContent = error.message; }
    finally { setBusy(false); render(); }
  });
  $('#acctd-accountRows').addEventListener('click', async event => {
    const button = event.target.closest('button[data-delete]');
    if (!button || busy) return;
    const number = Number(button.dataset.delete);
    const previous = structuredClone(accounts[number - 1]);
    const rows = structuredClone(accounts);
    rows[number - 1] = {number, deleted:true, ...Object.fromEntries(fields.map(key => [key, '']))};
    setBusy(true);
    try {
      await save(rows);
      deletedRows.push(previous);
      render();
      toast('已删除 ' + number + '，其他编号不变；可点“撤销删除”恢复');
    } catch (error) { toast(error.message); }
    finally { setBusy(false); render(); }
  });
  $('#acctd-undoDelete').addEventListener('click', async () => {
    if (busy || !deletedRows.length) return;
    const previous = deletedRows[deletedRows.length - 1];
    const rows = structuredClone(accounts);
    rows[previous.number - 1] = previous;
    setBusy(true);
    try { await save(rows); deletedRows.pop(); render(); toast('已恢复 ' + previous.number); }
    catch (error) { toast(error.message); }
    finally { setBusy(false); render(); }
  });
  const usernameText = () => accounts.map(row => row.username ? row.username + '\t' + row.password : '').join('\n') + '\n';
  const displayPair = value => value?.username ? value.username + '  ' + ($('#acctd-showSecrets').checked ? value.password : '••••••••••') : '空行';
  $('#acctd-syncPreview').addEventListener('click', async () => {
    if (busy) return;
    const generation = ++syncGeneration;
    syncPlan = null;
    $('#acctd-confirmSync').disabled = true;
    $('#acctd-syncError').textContent = '';
    $('#acctd-syncSummary').textContent = 'cler1818 / Personal-Backup · linuxdo/username.txt · 保留 ' + accounts.length + ' 个行号';
    const pending = changes();
    $('#acctd-syncDiff').innerHTML = pending.length ? pending.map(row => '<div class="acctd-diff-row"><strong>编号 ' + row.number + '</strong><div class="acctd-before">原：' + esc(baseline[row.number - 1] ? displayPair(baseline[row.number - 1]) : '不存在（新增行）') + '</div><div class="acctd-after">新：' + esc(displayPair(row)) + (row.deleted ? '（已删除，保留空行）' : '') + '</div></div>').join('') : '<div class="acctd-diff-row">用户名和密码没有待同步修改。</div>';
    $('#acctd-syncFileText').value = usernameText();
    $('#acctd-syncStatus').textContent = '正在核对 GitHub 最新内容…';
    $('#acctd-syncDialog').showModal();
    try {
      const result = await api('preview', {revision});
      if (generation !== syncGeneration) return;
      syncPlan = result;
      $('#acctd-syncFileText').value = result.text;
      $('#acctd-syncStatus').textContent = result.count ? '已核对，有 ' + result.count + ' 行待同步。' : '已核对，没有需要提交的修改。';
      $('#acctd-confirmSync').disabled = !result.count;
    } catch (error) { if (generation === syncGeneration) $('#acctd-syncError').textContent = error.message; }
  });
  $('#acctd-closeSync').addEventListener('click', () => { if (!busy) $('#acctd-syncDialog').close(); });
  $('#acctd-syncDialog').addEventListener('close', () => { syncGeneration++; syncPlan = null; });
  $('#acctd-confirmSync').addEventListener('click', async () => {
    if (busy || !syncPlan?.count) return;
    const plan = syncPlan;
    setBusy(true);
    $('#acctd-confirmSync').disabled = true;
    $('#acctd-syncStatus').textContent = '正在同步到 GitHub…';
    try {
      const result = await api('commit', {planId:plan.planId});
      result.pairs.forEach((value, index) => { Object.assign(accounts[index], value); });
      baseline = structuredClone(result.pairs);
      revision = result.revision;
      initial.github.sha = result.sha;
      syncPlan = null;
      $('#acctd-syncFileText').value = result.text;
      $('#acctd-syncStatus').textContent = result.committed ? '同步成功，已更新 GitHub。' : 'GitHub 已是相同内容。';
      if (result.commitUrl) {
        const link = document.createElement('a');
        link.href = result.commitUrl; link.target = '_blank'; link.rel = 'noopener'; link.textContent = '查看提交';
        $('#acctd-syncStatus').append(' ', link);
      }
      window.dispatchEvent(new CustomEvent('anyrouter:account-data'));
      render(); toast('GitHub 同步完成');
    } catch (error) { $('#acctd-syncError').textContent = error.message; syncPlan = null; }
    finally { setBusy(false); render(); }
  });
  async function copy(text) {
    try { await navigator.clipboard.writeText(text); toast('已复制'); }
    catch { toast('复制未完成，请展开文件内容后手动复制。'); }
  }
  function download(name, text, type = 'text/plain;charset=utf-8') {
    const url = URL.createObjectURL(new Blob([text], {type}));
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  $('#acctd-copySyncFile').addEventListener('click', () => copy(syncPlan?.text || $('#acctd-syncFileText').value));
  $('#acctd-exportUsername').addEventListener('click', () => download('username.txt', syncPlan?.text || $('#acctd-syncFileText').value));
  $('#acctd-exportAll').addEventListener('click', () => download('账号完整资料.json', JSON.stringify({version:2, accounts, github:initial.github}, null, 2), 'application/json;charset=utf-8'));
  render();
})();
