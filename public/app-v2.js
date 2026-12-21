// Static prototype. All records live only in this browser; replace storage functions with an API later.
const STORAGE_KEY = 'formline-demo-v2';
const OLD_STORAGE_KEY = 'formline-demo-v1';
const AUTH_KEY = 'formline-demo-auth-v1';
const SESSION_KEY = 'formline-demo-session-v1';
const app = document.querySelector('#app');
const fonts = {system:'system-ui, sans-serif', inter:'Inter, system-ui, sans-serif', georgia:'Georgia, serif', arial:'Arial, sans-serif'};
const plans = [
  {id:'start',name:'Старт',price:'0 ₽',limit:10,maxForms:1,fit:'До 10 отправок форм в месяц',features:['1 форма','Базовая аналитика','Демо-интеграции']},
  {id:'team',name:'Команда',price:'990 ₽ / мес.',limit:1000,maxForms:Infinity,fit:'До 1 000 отправок форм в месяц',features:['Неограниченные формы','Несколько CRM для формы','Список заявок']},
  {id:'business',name:'Бизнес',price:'4 990 ₽ / мес.',limit:10000,maxForms:Infinity,fit:'До 10 000 отправок форм в месяц',features:['Всё из тарифа «Команда»','Приоритетная обработка','Для растущих команд']}
];
const icon = {
  overview:'▦',forms:'▤',submissions:'▣',analytics:'▥',plans:'◇'
};
const uid = () => crypto.randomUUID?.() || 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)});
const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const dateISO = date => {const d=new Date(date);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`};
const dateLabel = value => new Date(value).toLocaleDateString('ru-RU');
const nextMonth = () => {const d=new Date();d.setMonth(d.getMonth()+1);return dateISO(d)};
const deepCopy = value => structuredClone(value);
const validColor = (value,fallback) => /^#[0-9a-f]{6}$/i.test(value||'')?value:fallback;
const clampRadius = value => Math.max(0,Math.min(60,Number(value)||0));

function newIntegration(name='Новая интеграция',type='webhook',url=''){
  return {id:uid(),name,type,url};
}
function newForm(name='Новая форма',defaults=[]){
  return {
    id:uid(),name,status:'active',created:Date.now(),description:'Оставьте заявку, и мы свяжемся с вами',
    fields:[
      {id:uid(),label:'Ваше имя',type:'text',required:true,aliases:{}},
      {id:uid(),label:'Телефон',type:'tel',required:true,aliases:{}}
    ],
    integrations:defaults.map(x=>({...deepCopy(x),id:uid()})),
    font:'system',background:'#ffffff',text:'#1d2840',accent:'#315bdc',border:'#27364f',
    cardRadius:22,heroRadius:0,fieldRadius:12,buttonRadius:12,imageUrl:'',imageData:'',
    buttonText:'Отправить',consentText:'Согласен на обработку персональных данных',
    stats:{opens:0,submits:0,today:0,lastDay:dateISO(Date.now())}
  };
}
function normalizeForm(raw){
  const base=newForm(raw.name||'Форма');
  const f={...base,...raw};
  f.integrations=Array.isArray(raw.integrations)?raw.integrations:[];
  if(!f.integrations.length && raw.integrationType && raw.integrationType!=='none'){
    f.integrations=[newIntegration('Интеграция 1',raw.integrationType,raw.integrationUrl||'')];
  }
  f.fields=(raw.fields||base.fields).map(field=>{
    const aliases={...(field.aliases||{})};
    if(field.alias && f.integrations.length) aliases[f.integrations[0].id]=field.alias;
    return {...field,aliases};
  });
  f.stats={...base.stats,...(raw.stats||{})};
  return f;
}
function initialState(key=STORAGE_KEY,migrate=true){
  let saved;try{saved=JSON.parse(localStorage.getItem(key))}catch{}
  if(!saved&&migrate){try{const old=JSON.parse(localStorage.getItem(OLD_STORAGE_KEY));if(old?.forms)saved={...old,submissions:[]}}catch{}}
  if(!saved?.forms) saved={forms:[newForm('Форма заявки')],submissions:[],opens:[],account:{}};
  saved.forms=saved.forms.map(normalizeForm);
  saved.submissions=Array.isArray(saved.submissions)?saved.submissions:[];
  saved.submissions=saved.submissions.map(s=>({status:'queued',isTest:false,...s}));
  saved.opens=Array.isArray(saved.opens)?saved.opens:[];
  saved.account={name:'Демо пользователь',email:'',company:'',plan:'start',planEnds:nextMonth(),defaultIntegrations:[],...(saved.account||{})};
  if(!Array.isArray(saved.account.defaultIntegrations))saved.account.defaultIntegrations=[];
  saved.ui={sidebarCollapsed:false,accountMenu:false,loggedOut:false,...(saved.ui||{})};
  return saved;
}
let authStore;try{authStore=JSON.parse(localStorage.getItem(AUTH_KEY))}catch{}
if(!authStore?.users)authStore={users:{}};
let authSession=sessionStorage.getItem(SESSION_KEY);
if(authSession!=='guest'&&!authStore.users[authSession])authSession=null;
const userDataKey=email=>`formline-user-${authStore.users[email].id}`;
let state=initialState(authSession&&authSession!=='guest'?userDataKey(authSession):STORAGE_KEY,authSession==='guest');
let filters={submissions:{formIds:[],from:'',to:'',query:''},analytics:{formIds:[],from:'',to:'',query:''}};
let testModalFormId=null;
let publicContext=null;
let authMode=Object.keys(authStore.users).length?'login':'register';
function save(){try{localStorage.setItem(authSession&&authSession!=='guest'?userDataKey(authSession):STORAGE_KEY,JSON.stringify(state))}catch{notify('Не удалось сохранить: хранилище браузера заполнено')}}
function savePublic(){if(!publicContext)return;try{localStorage.setItem(publicContext.key,JSON.stringify(publicContext.data))}catch{notify('Не удалось сохранить заявку: хранилище браузера заполнено')}}
function findPublishedForm(id){
  const keys=[STORAGE_KEY,...Object.keys(authStore.users).map(userDataKey)];
  for(const key of keys){
    let data;try{data=JSON.parse(localStorage.getItem(key))}catch{}
    if(!data?.forms)continue;
    const form=data.forms.find(x=>x.id===id);
    if(form)return {key,data,form};
  }
  return null;
}
function notify(message){const el=document.querySelector('#toast');el.textContent=message;el.classList.add('show');clearTimeout(notify.timer);notify.timer=setTimeout(()=>el.classList.remove('show'),3500)}
const currentPlan = () => plans.find(p=>p.id===state.account.plan)||plans[0];
const usedCount = () => state.submissions.filter(s=>!s.isTest).length;
const remainingCount = () => Math.max(0,currentPlan().limit-usedCount());
const currentRoute = () => (location.hash.slice(1)||'/overview').split('/').filter(Boolean);
const currentForm = () => state.forms.find(f=>f.id===currentRoute()[1]);
function nav(key,label){const route=currentRoute()[0];const active=route===key||(key==='forms'&&route==='editor');return `<a class="${active?'active':''}" href="#/${key}" title="${label}"><span class="nav-symbol">${icon[key]}</span><span class="nav-text">${label}</span></a>`}
function heading(title,subtitle,actions=''){return `<div class="page-head"><div><h1>${title}</h1><p>${subtitle}</p></div>${actions}</div>`}
function quotaDonut(size='small'){const left=remainingCount(),total=currentPlan().limit,pct=Math.max(0,Math.min(100,left/total*100));return `<div class="quota-donut ${size}" role="img" aria-label="Осталось ${left} из ${total} отправок" style="--quota-pct:${pct}%"><span>${size==='small'?'':left}</span></div>`}
function shell(title,body){
  app.innerHTML=`<div class="shell ${state.ui.sidebarCollapsed?'collapsed':''}"><aside class="sidebar"><div class="side-head"><div class="brand"><span class="brand-mark">▦</span><span class="brand-name">formline</span></div><button class="side-toggle" data-action="sidebar" title="Свернуть или раскрыть меню" aria-label="Свернуть или раскрыть меню">☰</button></div><div class="side-label">Рабочее пространство</div><nav class="nav">${nav('overview','Обзор')}${nav('forms','Формы')}${nav('submissions','Заявки')}${nav('analytics','Аналитика')}${nav('plans','Тарифы')}</nav><div class="side-bottom"><strong>Демо-режим</strong>Настройки хранятся только в этом браузере.</div></aside><div class="main"><header class="topbar"><div><div class="crumb">Панель управления</div><div class="top-title">${escapeHtml(title)}</div></div><div class="top-right">${quotaDonut()}<div class="quota"><strong>${usedCount()} / ${currentPlan().limit}</strong><span>отправлено · осталось ${remainingCount()}</span></div><div class="account-wrap"><button class="account-trigger" data-action="account-menu" aria-label="Меню аккаунта" aria-expanded="${state.ui.accountMenu}"><span class="avatar">${escapeHtml((state.account.name||'Д')[0].toUpperCase())}</span><span class="account-chevron">⌄</span></button>${state.ui.accountMenu?`<div class="account-menu"><div class="account-menu-head">${escapeHtml(state.account.name)}<small>${escapeHtml(currentPlan().name)} · до ${dateLabel(state.account.planEnds)}</small></div><a href="#/account" data-action="close-menu">Личный кабинет</a><button data-action="logout">Выйти</button></div>`:''}</div></div></header><main class="content">${body}</main></div></div>`;
}
function metrics(){const opens=state.forms.reduce((n,f)=>n+f.stats.opens,0),submits=usedCount(),today=state.submissions.filter(s=>!s.isTest&&dateISO(s.created)===dateISO(Date.now())).length;return [{label:'Заявок сегодня',value:today,note:'Без тестовых'},{label:'Открытий',value:opens,note:'Без предпросмотров'},{label:'Отправок',value:submits,note:'Без тестовых'},{label:'Конверсия',value:opens?`${(submits/opens*100).toFixed(1)}%`:'0%',note:'Отправки / открытия'}]}
function metricCards(){return `<div class="stats">${metrics().map(m=>`<div class="card stat"><div class="stat-label">${m.label}</div><div class="stat-value">${m.value}</div><div class="stat-note">${m.note}</div></div>`).join('')}</div>`}
function overview(){const recent=state.forms.slice().sort((a,b)=>b.created-a.created).slice(0,4);shell('Обзор',`${heading('Обзор','Формы, заявки и показатели за сегодня.',`<button class="button primary" data-action="create">＋ Создать форму</button>`)}<div class="notice">Прототип без бекенда: статистика и заявки сохраняются в этом браузере.</div>${metricCards()}<div class="grid-2"><section class="card card-pad"><div class="section-title"><h2>Последние формы</h2><a class="button small" href="#/forms">Все формы</a></div><div class="list">${recent.length?recent.map(formCard).join(''):'<div class="empty">Форм пока нет</div>'}</div></section><section class="card card-pad"><h2>Остаток заявок</h2><div class="overview-quota">${quotaDonut('large')}<div class="plan-summary"><strong>${currentPlan().name}</strong><span>Осталось ${remainingCount()} из ${currentPlan().limit}</span><span>Действует до ${dateLabel(state.account.planEnds)}</span></div></div><a class="button" href="#/plans">Смотреть тарифы</a></section></div>`)}
function conversion(f){return f.stats.opens?`${(f.stats.submits/f.stats.opens*100).toFixed(1)}%`:'0%'}
function formCard(f){return `<div class="card form-row"><div class="form-icon">▤</div><div class="grow"><div class="row-title">${escapeHtml(f.name)}</div><div class="row-sub">${f.integrations.length} интеграций · Создана ${dateLabel(f.created)}</div></div><span class="badge ${f.status==='paused'?'paused':''}">${f.status==='paused'?'Остановлена':'Активна'}</span><div class="row-actions"><a class="button small" href="#/editor/${f.id}">Редактировать</a><button class="button small" data-action="preview" data-id="${f.id}">Просмотр</button><button class="button small" data-action="copy-link" data-id="${f.id}">Ссылка</button></div></div>`}
function forms(){shell('Формы',`${heading('Формы','Управление формами и короткими ссылками.',`<button class="button primary" data-action="create">＋ Новая форма</button>`)}<div class="notice warn">GUID-ссылки работают с данными этого браузера. Чтобы форму по ссылке открывали другие пользователи, нужен сервер с базой данных.</div><section class="card table-wrap"><table class="table"><thead><tr><th>Название</th><th>Открытия</th><th>Отправки</th><th>Конверсия</th><th>Статус</th><th></th></tr></thead><tbody>${state.forms.map(f=>`<tr><td><strong>${escapeHtml(f.name)}</strong></td><td>${f.stats.opens}</td><td>${f.stats.submits}</td><td>${conversion(f)}</td><td><span class="badge ${f.status==='paused'?'paused':''}">${f.status==='paused'?'Остановлена':'Активна'}</span></td><td class="actions"><a class="button small" href="#/editor/${f.id}">Изменить</a> <button class="button small" data-action="toggle" data-id="${f.id}">${f.status==='paused'?'Запустить':'Остановить'}</button> <button class="button small" data-action="copy-link" data-id="${f.id}">Ссылка</button> <button class="button small" data-action="duplicate" data-id="${f.id}">Копия</button> <button class="button small danger" data-action="delete" data-id="${f.id}">Удалить</button></td></tr>`).join('')||'<tr><td colspan="6"><div class="empty">Форм пока нет</div></td></tr>'}</tbody></table></section>`)}

function fieldEditor(f,field,index){
  return `<div class="field-row draggable-field" draggable="true" data-field-row="${field.id}"><div class="field-row-head"><strong><span class="drag-handle" title="Перетащите для перемещения">⋮⋮</span> Поле ${index+1}</strong><div class="field-order"><button class="icon-button" data-action="move-up" data-field="${field.id}" ${index===0?'disabled':''} title="Поднять поле" aria-label="Поднять поле">↑</button><button class="icon-button" data-action="move-down" data-field="${field.id}" ${index===f.fields.length-1?'disabled':''} title="Опустить поле" aria-label="Опустить поле">↓</button><button class="icon-button" data-action="remove-field" data-field="${field.id}" title="Удалить поле" aria-label="Удалить поле">×</button></div></div><div class="field-row-grid"><div class="field"><label>Название в форме</label><input class="input" data-field-id="${field.id}" data-field-key="label" value="${escapeHtml(field.label)}"></div><div class="field"><label>Тип поля</label><select class="select" data-field-id="${field.id}" data-field-key="type">${[['text','Текст'],['tel','Телефон'],['email','Email'],['number','Число'],['textarea','Большой текст']].map(([value,label])=>`<option value="${value}" ${field.type===value?'selected':''}>${label}</option>`).join('')}</select></div></div><label class="inline-check"><input type="checkbox" data-field-id="${field.id}" data-field-key="required" ${field.required?'checked':''}> Обязательное поле</label><div class="alias-list">${f.integrations.length?f.integrations.map(integration=>`<div class="field"><label>Алиас в CRM: ${escapeHtml(integration.name)}</label><input class="input" data-alias-field="${field.id}" data-integration-id="${integration.id}" value="${escapeHtml(field.aliases?.[integration.id]||'')}" placeholder="Например, CLIENT_NAME"></div>`).join(''):'<div class="field-help">Добавьте интеграцию, чтобы задать алиас CRM.</div>'}</div></div>`;
}
function integrationEditor(integration,scope){
  const prefix=scope==='defaults'?'default':'integration';
  return `<div class="integration-row"><div class="field-row-head"><strong>${escapeHtml(integration.name)}</strong><button class="icon-button" data-action="remove-${prefix}" data-id="${integration.id}" title="Удалить интеграцию" aria-label="Удалить интеграцию">×</button></div><div class="split-fields"><div class="field"><label>Название</label><input class="input" data-${prefix}-id="${integration.id}" data-${prefix}-key="name" value="${escapeHtml(integration.name)}" placeholder="Например, Битрикс продаж"></div><div class="field"><label>Тип</label><select class="select" data-${prefix}-id="${integration.id}" data-${prefix}-key="type"><option value="bitrix" ${integration.type==='bitrix'?'selected':''}>Битрикс24</option><option value="webhook" ${integration.type==='webhook'?'selected':''}>Webhook</option></select></div></div><div class="field"><label>URL интеграции</label><input class="input" type="url" data-${prefix}-id="${integration.id}" data-${prefix}-key="url" value="${escapeHtml(integration.url)}" placeholder="https://crm.example.com/webhook"></div></div>`;
}
function editor(id){
  const f=state.forms.find(x=>x.id===id);
  if(!f){location.hash='#/forms';return}
  shell('Редактор формы',`${heading('Редактор формы','Настройте поля, оформление и интеграции.',`<div class="toolbar"><button class="button" data-action="copy-link" data-id="${f.id}">Скопировать GUID-ссылку</button><button class="button primary" data-action="preview" data-id="${f.id}">Открыть форму</button></div>`)}<div class="editor-layout"><div class="editor-controls"><section class="card card-pad"><h2>Основное</h2><div class="field"><label>Название формы</label><input class="input" data-form-key="name" value="${escapeHtml(f.name)}"></div><div class="field"><label>Подпись над полями</label><input class="input" data-form-key="description" value="${escapeHtml(f.description)}"></div><div class="field"><label>Текст кнопки</label><input class="input" data-form-key="buttonText" value="${escapeHtml(f.buttonText)}"></div><div class="field"><label>Текст согласия</label><input class="input" data-form-key="consentText" value="${escapeHtml(f.consentText)}"></div></section><section class="card card-pad"><div class="section-title"><h2>Поля формы</h2><button class="button small" data-action="add-field">＋ Добавить поле</button></div><p class="field-help">Перетаскивайте карточки за пунктирную рамку. Для каждой интеграции у поля есть отдельный алиас.</p><div id="field-controls">${f.fields.map((field,index)=>fieldEditor(f,field,index)).join('')}</div></section><section class="card card-pad"><div class="section-title"><h2>Интеграции этой формы</h2><button class="button small" data-action="add-integration">＋ Добавить</button></div><div class="notice warn">Демо: интеграции не отправляют запросы. Не вводите реальные токены и секретные URL.</div>${f.integrations.map(x=>integrationEditor(x,'form')).join('')||'<p class="muted">Интеграций пока нет. Алиасы появятся в каждом поле после добавления.</p>'}${state.account.defaultIntegrations.length?'<button class="button small" data-action="apply-defaults">Добавить интеграции кабинета</button>':''}</section><section class="card card-pad"><h2>Оформление</h2><div class="split-fields"><div class="field"><label>Шрифт</label><select class="select" data-form-key="font">${[['system','Системный'],['inter','Inter'],['georgia','Georgia'],['arial','Arial']].map(([value,label])=>`<option value="${value}" ${f.font===value?'selected':''}>${label}</option>`).join('')}</select></div><div class="field"><label>Фон формы</label><input class="color-input" type="color" data-form-key="background" value="${validColor(f.background,'#ffffff')}"></div><div class="field"><label>Цвет текста</label><input class="color-input" type="color" data-form-key="text" value="${validColor(f.text,'#1d2840')}"></div><div class="field"><label>Цвет кнопки</label><input class="color-input" type="color" data-form-key="accent" value="${validColor(f.accent,'#315bdc')}"></div><div class="field"><label>Цвет обводки</label><input class="color-input" type="color" data-form-key="border" value="${validColor(f.border,'#27364f')}"></div><div class="field"><label>Скругление карточки, px</label><input class="input" type="number" min="0" max="60" data-form-key="cardRadius" value="${clampRadius(f.cardRadius)}"></div><div class="field"><label>Скругление картинки, px</label><input class="input" type="number" min="0" max="60" data-form-key="heroRadius" value="${clampRadius(f.heroRadius)}"></div><div class="field"><label>Скругление полей, px</label><input class="input" type="number" min="0" max="60" data-form-key="fieldRadius" value="${clampRadius(f.fieldRadius)}"></div><div class="field"><label>Скругление кнопки, px</label><input class="input" type="number" min="0" max="60" data-form-key="buttonRadius" value="${clampRadius(f.buttonRadius)}"></div></div><div class="field"><label>URL картинки</label><input class="input" type="url" data-form-key="imageUrl" value="${escapeHtml(f.imageUrl)}" placeholder="https://example.com/image.jpg"></div><div class="field"><label>Или загрузить для локального просмотра</label><input class="input" type="file" id="image-upload" accept="image/*"><span class="field-help">До 800 КБ. Файл останется только в этом браузере.</span></div><button class="button small" data-action="clear-image">Убрать картинку</button></section></div><aside class="preview-column"><div class="preview-header"><h2>Предпросмотр</h2><span class="muted">Телефон</span></div><div class="preview-wrap"><div class="phone"><div class="phone-top"><span class="notch"></span></div><div id="preview"></div></div></div><div class="preview-actions"><button class="button" data-action="copy-link" data-id="${f.id}">Скопировать ссылку</button><button class="button" data-action="toggle" data-id="${f.id}">${f.status==='paused'?'Запустить':'Остановить'} форму</button></div><p class="muted" style="font-size:12px">GUID не меняется при правке формы. В этом демо он работает только в текущем браузере.</p></aside></div>`);
  renderPreview(f);
}
function formMarkup(f,interactive=false){
  const css=`--form-bg:${validColor(f.background,'#ffffff')};--form-text:${validColor(f.text,'#1d2840')};--form-accent:${validColor(f.accent,'#315bdc')};--form-border:${validColor(f.border,'#27364f')};--form-font:${fonts[f.font]||fonts.system};--field-radius:${clampRadius(f.fieldRadius)}px;--button-radius:${clampRadius(f.buttonRadius)}px;border-radius:${clampRadius(f.cardRadius)}px`;
  const image=f.imageData||f.imageUrl;
  const hero=image?`<img src="${escapeHtml(image)}" alt="Изображение формы">`:'Картинка';
  return `<div class="public-card" style="${css}"><div class="form-hero" style="border-radius:${clampRadius(f.heroRadius)}px">${hero}</div><form class="form-body" ${interactive?'id="public-form"':''}><div class="form-caption">${escapeHtml(f.description)}</div>${f.fields.map(field=>field.type==='textarea'?`<textarea class="public-input" name="${field.id}" placeholder="${escapeHtml(field.label)}${field.required?' *':''}" ${field.required?'required':''} ${interactive?'':'tabindex="-1"'}></textarea>`:`<input class="public-input" type="${escapeHtml(field.type)}" name="${field.id}" placeholder="${escapeHtml(field.label)}${field.required?' *':''}" ${field.required?'required':''} ${interactive?'':'tabindex="-1"'}>`).join('')}<button class="submit-button" type="${interactive?'submit':'button'}" ${interactive?'':'disabled'}>${escapeHtml(f.buttonText)}</button><label class="consent"><input type="checkbox" ${interactive?'required':'disabled'}><span>${escapeHtml(f.consentText)}</span></label>${interactive?'<div id="send-result" class="form-note" role="status"></div>':''}</form></div>`;
}
function renderPreview(f){const box=document.querySelector('#preview');if(box)box.innerHTML=formMarkup(f)}
function publicPage(){return publicPageV3()}

function showLimitDialog(){
  document.querySelector('#limit-dialog')?.remove();
  document.body.insertAdjacentHTML('beforeend',`<div class="modal-backdrop" id="limit-dialog"><div class="modal-card limit-card" role="dialog" aria-modal="true" aria-labelledby="limit-title"><button class="modal-close" data-action="close-limit" aria-label="Закрыть">×</button><div class="limit-icon">!</div><h2 id="limit-title">Лимит форм достигнут</h2><p>На вашем аккаунте активен тариф «${escapeHtml(currentPlan().name)}». Он позволяет создать ${currentPlan().maxForms} форму. Сейчас у вас ${state.forms.length}.</p><p class="muted">Чтобы добавить ещё одну форму, удалите ненужную или выберите другой демонстрационный тариф.</p><div class="modal-actions"><button class="button" data-action="close-limit">Понятно</button><a class="button primary" href="#/plans" data-action="close-limit">Тарифы</a></div></div></div>`);
}
function showTestModal(f){
  testModalFormId=f.id;
  document.querySelector('#test-modal')?.remove();
  document.body.insertAdjacentHTML('beforeend',`<div class="modal-backdrop" id="test-modal"><div class="modal-card test-card" role="dialog" aria-modal="true" aria-labelledby="test-title"><div class="modal-head"><div><h2 id="test-title">Тест формы «${escapeHtml(f.name)}»</h2><p class="muted">Тестовая отправка появится в заявках без списания лимита и без учёта в аналитике.</p></div><button class="modal-close" data-action="close-test" aria-label="Закрыть">×</button></div><button class="button small" data-action="fill-test">Заполнить примером</button><div class="test-form-frame">${formMarkup(f,true).replace('id="public-form"','id="test-form"')}</div></div></div>`);
}
function authPage(){
  const register=authMode==='register';
  app.innerHTML=`<div class="auth-page"><div class="auth-panel"><div class="brand"><span class="brand-mark">▦</span>formline</div><h1>${register?'Создать аккаунт':'Войти в аккаунт'}</h1><p class="muted">Локальная демонстрация без серверной авторизации.</p><div class="auth-tabs"><button class="${register?'active':''}" data-action="auth-mode" data-mode="register">Регистрация</button><button class="${!register?'active':''}" data-action="auth-mode" data-mode="login">Вход</button></div><form id="auth-form">${register?'<div class="field"><label>Имя</label><input class="input" name="name" required autocomplete="name"></div>':''}<div class="field"><label>Email</label><input class="input" type="email" name="email" required autocomplete="email"></div><div class="field"><label>Пароль</label><input class="input" type="password" name="password" required minlength="8" autocomplete="${register?'new-password':'current-password'}"></div>${register?'<div class="field"><label>Повторите пароль</label><input class="input" type="password" name="confirm" required minlength="8" autocomplete="new-password"></div>':''}<div id="auth-error" class="auth-error" role="alert"></div><button class="button primary auth-submit" type="submit">${register?'Зарегистрироваться':'Войти'}</button></form><button class="auth-guest" data-action="login-demo">Продолжить старое демо без аккаунта</button><p class="auth-note">Новый аккаунт получает бесплатный тариф: 1 форма и 10 отправок. Пароль проверяется только на этом устройстве; для реальных пользователей нужен бекенд.</p></div></div>`;
}
async function passwordHash(password,salt){const bytes=new TextEncoder().encode(`${salt}:${password}`);const digest=await crypto.subtle.digest('SHA-256',bytes);return [...new Uint8Array(digest)].map(x=>x.toString(16).padStart(2,'0')).join('')}
function authError(message){const el=document.querySelector('#auth-error');if(el)el.textContent=message}
function renderV3(){
  if(new URLSearchParams(location.search).has('form')){publicPage();return}
  if(!authSession){authPage();return}
  const [page,id]=currentRoute();if(page==='editor'){editor(id);return}
  ({overview,forms,submissions,analytics,account,plans:tariffs}[page]||overview)();
  if(page==='account'&&authSession!=='guest'){
    const emailField=app.querySelector('[data-account-key="email"]');
    if(emailField){emailField.readOnly=true;emailField.title='Email для входа в локальный демо-аккаунт';}
  }
}
document.addEventListener('click',event=>{
  const button=event.target.closest('[data-action],[data-filter-reset],[data-picker-remove]');if(!button)return;
  if(button.dataset.filterReset){filters[button.dataset.filterReset]={formIds:[],from:'',to:'',query:''};render();return}
  if(button.dataset.pickerRemove){const filter=filters[button.dataset.pickerScope];filter.formIds=filter.formIds.filter(x=>x!==button.dataset.pickerRemove);render();return}
  const action=button.dataset.action;
  if(action==='close-limit'){document.querySelector('#limit-dialog')?.remove();return}
  if(action==='close-test'){document.querySelector('#test-modal')?.remove();testModalFormId=null;return}
  if(action==='fill-test'){
    const form=document.querySelector('#test-form'),f=state.forms.find(x=>x.id===testModalFormId);if(!form||!f)return;
    f.fields.forEach(field=>{const input=[...form.elements].find(x=>x.name===field.id);if(!input)return;input.value=field.type==='tel'?'+79111111111':field.type==='email'?'test@example.com':field.type==='number'?'1':'test'});
    const consent=form.querySelector('input[type="checkbox"]');if(consent)consent.checked=true;return;
  }
  if(action==='auth-mode'){authMode=button.dataset.mode;authPage()}
});
document.addEventListener('input',event=>{
  const scope=event.target.dataset.pickerQuery;if(!scope)return;
  const input=event.target,position=input.selectionStart;
  filters[scope].query=input.value;
  const root=document.querySelector(`[data-picker-root="${scope}"]`);root.innerHTML=pickerMarkup(scope);
  const next=root.querySelector('[data-picker-query]');next.focus();next.setSelectionRange(position,position);
});
document.addEventListener('change',event=>{
  const t=event.target;
  if(t.dataset.pickerId){const filter=filters[t.dataset.pickerScope],ids=new Set(filter.formIds);t.checked?ids.add(t.dataset.pickerId):ids.delete(t.dataset.pickerId);filter.formIds=[...ids];render();return}
  if(t.dataset.rangeDate){filters[t.dataset.rangeScope][t.dataset.rangeDate]=t.value;render();return}
  if(t.dataset.submissionStatus){const s=state.submissions.find(x=>x.id===t.dataset.submissionStatus);if(s){s.status=t.value;save();notify('Демо-статус изменён')}return}
});
document.addEventListener('submit',async event=>{
  if(event.target.id==='test-form'){
    event.preventDefault();const f=state.forms.find(x=>x.id===testModalFormId);if(!f)return;
    const data=new FormData(event.target),values={};f.fields.forEach(field=>values[field.label]=String(data.get(field.id)||''));
    state.submissions.push({id:uid(),formId:f.id,formName:f.name,created:Date.now(),values,status:'sent',isTest:true});save();
    document.querySelector('#test-modal')?.remove();testModalFormId=null;notify('Тестовая заявка добавлена в список без списания лимита');return;
  }
  if(event.target.id!=='auth-form')return;
  event.preventDefault();const data=new FormData(event.target),email=String(data.get('email')||'').trim().toLowerCase(),password=String(data.get('password')||'');
  if(authMode==='register'){
    const name=String(data.get('name')||'').trim();if(!name){authError('Введите имя');return}
    if(password.length<8){authError('Пароль должен содержать минимум 8 символов');return}
    if(password!==data.get('confirm')){authError('Пароли не совпадают');return}
    if(authStore.users[email]){authError('Аккаунт с таким email уже существует в этом браузере');return}
    const salt=uid(),hash=await passwordHash(password,salt);authStore.users[email]={id:uid(),name,salt,hash};localStorage.setItem(AUTH_KEY,JSON.stringify(authStore));
    authSession=email;sessionStorage.setItem(SESSION_KEY,email);state=initialState(userDataKey(email),false);state.account={...state.account,name,email,plan:'start',planEnds:nextMonth()};save();location.hash='#/overview';render();notify('Аккаунт создан: 1 форма и 10 отправок');return;
  }
  const user=authStore.users[email];if(!user||await passwordHash(password,user.salt)!==user.hash){authError('Неверный email или пароль');return}
  authSession=email;sessionStorage.setItem(SESSION_KEY,email);state=initialState(userDataKey(email),false);state.ui.accountMenu=false;location.hash='#/overview';render();notify('Вы вошли в демо-аккаунт');
});
function submissions(){
  const selected=new Set(submissionFilters.formIds),from=submissionFilters.from,to=submissionFilters.to;
  const rows=state.submissions.filter(s=>(!selected.size||selected.has(s.formId))&&(!from||dateISO(s.created)>=from)&&(!to||dateISO(s.created)<=to)).sort((a,b)=>b.created-a.created);
  shell('Заявки',`${heading('Полученные данные','Тестовые отправки форм с фильтрами.') }<div class="notice">В этой версии заявки сохраняются только в текущем браузере. Данные не отправляются в CRM.</div><section class="card card-pad filter-card"><div class="filter-head"><h2>Фильтры</h2><button class="button small" data-action="reset-filters">Сбросить</button></div><div class="form-filter"><span class="field-label">Формы (можно выбрать несколько)</span><div class="filter-options">${state.forms.map(f=>`<label class="filter-option"><input type="checkbox" data-filter-form="${f.id}" ${selected.has(f.id)?'checked':''}> ${escapeHtml(f.name)}</label>`).join('')||'<span class="muted">Форм пока нет</span>'}</div></div><div class="date-filters"><div class="field"><label>Дата с</label><input class="input" type="date" data-filter-date="from" value="${escapeHtml(from)}"></div><div class="field"><label>Дата по</label><input class="input" type="date" data-filter-date="to" value="${escapeHtml(to)}"></div></div></section><section class="card table-wrap"><table class="table"><thead><tr><th>Дата и время</th><th>Форма</th><th>Полученные данные</th></tr></thead><tbody>${rows.map(s=>`<tr><td>${new Date(s.created).toLocaleString('ru-RU')}</td><td><strong>${escapeHtml(s.formName)}</strong></td><td>${Object.entries(s.values||{}).map(([label,value])=>`<div class="submission-value"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(value)}</div>`).join('')}</td></tr>`).join('')||'<tr><td colspan="3"><div class="empty">Заявок по выбранным фильтрам нет</div></td></tr>'}</tbody></table></section>`);
}
function analytics(){const max=Math.max(1,...state.forms.map(f=>f.stats.opens));shell('Аналитика',`${heading('Аналитика','Тестовые просмотры и отправки.')}${metricCards()}<div class="grid-2"><section class="card card-pad"><h2>Открытия по формам</h2><div class="bar-list">${state.forms.map(f=>`<div class="bar-item"><span>${escapeHtml(f.name)}</span><div class="bar-track"><div class="bar-fill" style="width:${f.stats.opens/max*100}%"></div></div><strong>${f.stats.opens}</strong></div>`).join('')||'<div class="empty">Пока нет форм</div>'}</div></section><section class="card card-pad"><h2>Отправки и тариф</h2><p class="muted">Тарификация в прототипе считается по числу отправок форм. Тариф «${currentPlan().name}» включает ${currentPlan().limit.toLocaleString('ru-RU')} отправок. Осталось ${remainingCount().toLocaleString('ru-RU')}.</p><div class="notice warn">Счётчик и данные локальны. На реальном сервере подсчёт должен выполняться там же.</div></section></div>`)}
function account(){const a=state.account;shell('Личный кабинет',`${heading('Личный кабинет','Профиль и интеграции по умолчанию.') }<div class="account-grid"><section class="card card-pad"><h2>Учётные данные</h2><div class="field"><label>Имя</label><input class="input" data-account-key="name" value="${escapeHtml(a.name)}"></div><div class="field"><label>Email</label><input class="input" type="email" data-account-key="email" value="${escapeHtml(a.email)}" placeholder="name@example.com"></div><div class="field"><label>Компания</label><input class="input" data-account-key="company" value="${escapeHtml(a.company)}" placeholder="Название компании"></div><button class="button primary" data-action="save-account">Сохранить</button><div class="notice warn" style="margin-top:16px">Локальный демо-аккаунт. Для настоящей авторизации потребуется сервер.</div></section><section class="card card-pad"><h2>Активный тариф</h2><div class="plan-summary"><strong>${currentPlan().name}</strong><span>Действует до ${dateLabel(a.planEnds)}</span><span>Отправлено: ${usedCount()} · Осталось: ${remainingCount()}</span></div><a class="button" href="#/plans">Смотреть тарифы</a></section></div><section class="card card-pad" style="margin-top:18px"><div class="section-title"><h2>Интеграции по умолчанию</h2><button class="button small" data-action="add-default">＋ Добавить</button></div><p class="muted" style="font-size:13px">Новые формы автоматически получают копии этих интеграций. Для существующей формы их можно добавить в редакторе.</p><div class="defaults-grid">${a.defaultIntegrations.map(x=>integrationEditor(x,'defaults')).join('')||'<div class="empty">Интеграций по умолчанию пока нет</div>'}</div><div class="notice warn" style="margin-top:15px">Адреса сохраняются только в браузере. Рабочие токены и секреты CRM сюда не вводите.</div></section>`)}
function tariffs(){shell('Тарифы',`${heading('Тарифы','Демонстрационные цены и лимиты отправок.') }<div class="notice">Это макет тарификации. Выбор плана меняет данные локального демо, оплата не проводится.</div><div class="plans">${plans.map(p=>`<section class="card plan ${p.id==='business'?'business':''}"><div class="plan-tag">${p.id==='business'?'Для бизнеса':p.id===state.account.plan?'Активный тариф':'Тариф'}</div><h2>${p.name}</h2><div class="plan-price">${p.price}</div><p class="plan-fit">${p.fit}</p><ul>${p.features.map(x=>`<li>${x}</li>`).join('')}</ul><button class="button ${p.id==='business'?'primary':''}" data-action="choose-plan" data-id="${p.id}" ${p.id===state.account.plan?'disabled':''}>${p.id===state.account.plan?'Текущий тариф':'Выбрать для демо'}</button></section>`).join('')}</div><p class="muted" style="font-size:12px;margin-top:18px">Активный тариф «${currentPlan().name}» действует до ${dateLabel(state.account.planEnds)}. В демо отправки считаются накопительно.</p>`)}
function loggedOut(){app.innerHTML=`<div class="public-page"><div class="card card-pad logout-card"><div class="brand"><span class="brand-mark">▦</span>formline</div><h1>Вы вышли из демо</h1><p class="muted">Здесь пока нет настоящей авторизации. Данные в этом браузере сохранены.</p><button class="button primary" data-action="login-demo">Войти в демо</button></div></div>`}
function render(){
  if(new URLSearchParams(location.search).has('form')){publicPage();return}
  if(state.ui.loggedOut){loggedOut();return}
  const [page,id]=currentRoute();
  if(page==='editor'){editor(id);return}
  ({overview,forms,submissions,analytics,account,plans:tariffs}[page]||overview)();
}
async function copyGuidLink(f){
  const url=new URL(location.href);url.search='';url.hash='';url.searchParams.set('form',f.id);
  try{await navigator.clipboard.writeText(url.toString());notify('Короткая GUID-ссылка скопирована')}
  catch{prompt('Скопируйте ссылку',url.toString())}
}
function moveField(f,fieldId,direction){
  const index=f.fields.findIndex(x=>x.id===fieldId),target=index+direction;
  if(index<0||target<0||target>=f.fields.length)return;
  [f.fields[index],f.fields[target]]=[f.fields[target],f.fields[index]];
  save();editor(f.id);
}
function canAddForm(){if(state.forms.length<currentPlan().maxForms)return true;showLimitDialog();return false}
function createForm(){if(!canAddForm())return;const f=newForm('Новая форма',state.account.defaultIntegrations);state.forms.unshift(f);save();location.hash=`#/editor/${f.id}`}
function duplicateForm(f){if(!canAddForm())return;const copy=deepCopy(f);copy.id=uid();copy.name=`${f.name} — копия`;copy.created=Date.now();copy.stats={opens:0,submits:0,today:0,lastDay:dateISO(Date.now())};const ids=new Map();copy.integrations.forEach(x=>{const old=x.id;x.id=uid();ids.set(old,x.id)});copy.fields.forEach(x=>{x.id=uid();x.aliases=Object.fromEntries(Object.entries(x.aliases||{}).map(([id,alias])=>[ids.get(id)||id,alias]))});state.forms.unshift(copy);save();render();notify('Копия создана')}
function removeIntegration(f,id){f.integrations=f.integrations.filter(x=>x.id!==id);f.fields.forEach(field=>delete field.aliases[id]);save();editor(f.id)}

document.addEventListener('click',async event=>{
  const button=event.target.closest('[data-action]');
  if(!button){if(state.ui.accountMenu&&!event.target.closest('.account-wrap')){state.ui.accountMenu=false;save();render()}return}
  const action=button.dataset.action,id=button.dataset.id,f=state.forms.find(x=>x.id===id);
  if(action==='sidebar'){state.ui.sidebarCollapsed=!state.ui.sidebarCollapsed;save();render();return}
  if(action==='account-menu'){state.ui.accountMenu=!state.ui.accountMenu;save();render();return}
  if(action==='close-menu'){state.ui.accountMenu=false;save();return}
  if(action==='logout'){authSession=null;sessionStorage.removeItem(SESSION_KEY);state.ui.accountMenu=false;render();return}
  if(action==='login-demo'){authSession='guest';sessionStorage.setItem(SESSION_KEY,'guest');state=initialState();render();return}
  if(action==='create'){createForm();return}
  if(action==='preview'&&f){showTestModal(f);return}
  if(action==='copy-link'&&f){await copyGuidLink(f);return}
  if(action==='toggle'&&f){f.status=f.status==='active'?'paused':'active';save();render();notify(f.status==='active'?'Форма запущена':'Форма остановлена');return}
  if(action==='duplicate'&&f){duplicateForm(f);return}
  if(action==='delete'&&f){if(confirm(`Удалить форму «${f.name}» и её локальные заявки?`)){state.forms=state.forms.filter(x=>x.id!==f.id);state.submissions=state.submissions.filter(x=>x.formId!==f.id);save();render();notify('Форма удалена')}return}
  if(action==='move-up'||action==='move-down'){const current=currentForm();if(current)moveField(current,button.dataset.field,action==='move-up'?-1:1);return}
  if(action==='add-field'){const current=currentForm();if(!current)return;current.fields.push({id:uid(),label:'Новое поле',type:'text',required:false,aliases:{}});save();editor(current.id);return}
  if(action==='remove-field'){const current=currentForm();if(!current)return;current.fields=current.fields.filter(x=>x.id!==button.dataset.field);save();editor(current.id);return}
  if(action==='add-integration'){const current=currentForm();if(!current)return;current.integrations.push(newIntegration(`Интеграция ${current.integrations.length+1}`));save();editor(current.id);return}
  if(action==='remove-integration'){const current=currentForm();if(current)removeIntegration(current,id);return}
  if(action==='apply-defaults'){const current=currentForm();if(!current)return;state.account.defaultIntegrations.forEach(x=>current.integrations.push({...deepCopy(x),id:uid()}));save();editor(current.id);notify('Интеграции кабинета добавлены');return}
  if(action==='add-default'){state.account.defaultIntegrations.push(newIntegration(`Интеграция ${state.account.defaultIntegrations.length+1}`));save();account();return}
  if(action==='remove-default'){state.account.defaultIntegrations=state.account.defaultIntegrations.filter(x=>x.id!==id);save();account();return}
  if(action==='clear-image'){const current=currentForm();if(!current)return;current.imageUrl='';current.imageData='';save();editor(current.id);return}
  if(action==='save-account'){save();notify('Профиль сохранён в этом браузере');return}
  if(action==='choose-plan'){if(!plans.some(x=>x.id===id))return;state.account.plan=id;state.account.planEnds=nextMonth();save();tariffs();notify('Демо-тариф изменён');return}
  if(action==='reset-filters'){filters.submissions={formIds:[],from:'',to:'',query:''};submissions()}
});

document.addEventListener('input',event=>{
  const t=event.target,current=currentForm();
  if(t.dataset.accountKey){state.account[t.dataset.accountKey]=t.value;save();return}
  if(t.dataset.defaultId){const integration=state.account.defaultIntegrations.find(x=>x.id===t.dataset.defaultId);if(!integration)return;integration[t.dataset.defaultKey]=t.value;save();return}
  if(!current)return;
  if(t.dataset.formKey){let value=t.value;if(['cardRadius','heroRadius','fieldRadius','buttonRadius'].includes(t.dataset.formKey))value=clampRadius(value);current[t.dataset.formKey]=value;save();renderPreview(current);return}
  if(t.dataset.fieldId){const field=current.fields.find(x=>x.id===t.dataset.fieldId);if(!field)return;field[t.dataset.fieldKey]=t.dataset.fieldKey==='required'?t.checked:t.value;save();renderPreview(current);return}
  if(t.dataset.aliasField){const field=current.fields.find(x=>x.id===t.dataset.aliasField);if(!field)return;field.aliases[t.dataset.integrationId]=t.value;save();return}
  if(t.dataset.integrationId){const integration=current.integrations.find(x=>x.id===t.dataset.integrationId);if(!integration)return;integration[t.dataset.integrationKey]=t.value;save()}
});
document.addEventListener('change',event=>{
  const t=event.target;
  if(t.dataset.filterForm){const ids=new Set(submissionFilters.formIds);t.checked?ids.add(t.dataset.filterForm):ids.delete(t.dataset.filterForm);submissionFilters.formIds=[...ids];submissions();return}
  if(t.dataset.filterDate){submissionFilters[t.dataset.filterDate]=t.value;submissions();return}
  if(t.id==='image-upload'){const f=currentForm(),file=t.files?.[0];if(!f||!file)return;if(file.size>800000||!file.type.startsWith('image/')){notify('Нужна картинка размером до 800 КБ');t.value='';return}const reader=new FileReader();reader.onload=()=>{f.imageData=String(reader.result);save();renderPreview(f);notify('Картинка добавлена для локального просмотра')};reader.readAsDataURL(file);return}
  if(t.dataset.formKey||t.dataset.fieldId||t.dataset.integrationId||t.dataset.defaultId){t.dispatchEvent(new Event('input',{bubbles:true}));if(t.dataset.integrationKey==='name'||t.dataset.defaultKey==='name'){const current=currentForm();current?editor(current.id):account()}}
});
document.addEventListener('submit',event=>{
  if(event.target.id!=='public-form')return;
  event.preventDefault();
  const f=publicContext?.form;
  if(!f||f.status!=='active')return;
  const formData=new FormData(event.target),values={};
  f.fields.forEach(field=>values[field.label]=String(formData.get(field.id)||''));
  publicContext.data.submissions ||= [];
  publicContext.data.submissions.push({id:uid(),formId:f.id,formName:f.name,created:Date.now(),values,status:'queued',isTest:false});
  f.stats.submits++;if(f.stats.lastDay!==dateISO(Date.now())){f.stats.lastDay=dateISO(Date.now());f.stats.today=0}f.stats.today++;
  savePublic();event.target.reset();document.querySelector('#send-result').textContent='Заявка сохранена в этом браузере. В CRM она не отправлена.';
});
let draggedFieldId=null;
document.addEventListener('dragstart',event=>{const row=event.target.closest('.draggable-field');if(!row)return;draggedFieldId=row.dataset.fieldRow;event.dataTransfer.effectAllowed='move'});
document.addEventListener('dragover',event=>{if(event.target.closest('.draggable-field'))event.preventDefault()});
document.addEventListener('drop',event=>{const row=event.target.closest('.draggable-field'),f=currentForm();if(!row||!f||!draggedFieldId)return;event.preventDefault();const from=f.fields.findIndex(x=>x.id===draggedFieldId),to=f.fields.findIndex(x=>x.id===row.dataset.fieldRow);if(from>=0&&to>=0&&from!==to){const [field]=f.fields.splice(from,1);f.fields.splice(to,0,field);save();editor(f.id)}draggedFieldId=null});

// Shared searchable multi-select used wherever forms can be filtered.
function pickerMarkup(scope){
  const filter=filters[scope],selected=new Set(filter.formIds),query=filter.query.trim().toLocaleLowerCase('ru-RU');
  const matches=query.length>=3?state.forms.filter(f=>f.name.toLocaleLowerCase('ru-RU').includes(query)):[];
  return `<div class="picker-selected">${filter.formIds.length?filter.formIds.map(id=>{const f=state.forms.find(x=>x.id===id);return f?`<button class="picker-chip" data-picker-remove="${id}" data-picker-scope="${scope}" title="Убрать форму">${escapeHtml(f.name)} ×</button>`:''}).join(''):'<span class="muted">Все формы</span>'}</div><input class="input picker-search" data-picker-query="${scope}" value="${escapeHtml(filter.query)}" placeholder="Введите минимум 3 символа названия"><div class="picker-results">${query.length<3?'<span class="field-help">Список появится после 3 символов</span>':matches.length?matches.map(f=>`<label class="picker-option"><input type="checkbox" data-picker-id="${f.id}" data-picker-scope="${scope}" ${selected.has(f.id)?'checked':''}> ${escapeHtml(f.name)}</label>`).join(''):'<span class="field-help">Совпадений нет</span>'}</div>`;
}
function filterPanel(scope){
  const filter=filters[scope];
  return `<section class="card card-pad filter-card"><div class="filter-head"><h2>Фильтры</h2><button class="button small" data-filter-reset="${scope}">Сбросить</button></div><div class="field"><label>Формы</label><div class="form-picker" data-picker-root="${scope}">${pickerMarkup(scope)}</div></div><div class="date-filters"><div class="field"><label>Дата с</label><input class="input" type="date" data-range-date="from" data-range-scope="${scope}" value="${escapeHtml(filter.from)}"></div><div class="field"><label>Дата по</label><input class="input" type="date" data-range-date="to" data-range-scope="${scope}" value="${escapeHtml(filter.to)}"></div></div></section>`;
}
function inFilter(record,filter){
  const date=dateISO(record.created);
  return (!filter.formIds.length||filter.formIds.includes(record.formId))&&(!filter.from||date>=filter.from)&&(!filter.to||date<=filter.to);
}
function maskedValue(label,value){
  const raw=String(value??'').trim();
  if(!raw)return '******';
  const digits=raw.replace(/\D/g,'');
  if((/^\+?[\d\s()\-]{7,}$/.test(raw)&&digits.length>=7)||/телефон|номер|phone|mobile/i.test(label)){
    const prefix=raw.startsWith('+')?`+${digits[0]||''}`:digits[0]||'';
    return prefix+'*'.repeat(Math.max(6,digits.length-1));
  }
  if(/имя|фио|name|client/i.test(label))return [...raw][0]+'*'.repeat(Math.max(6,[...raw].length-1));
  return '*'.repeat(Math.max(6,Math.min(12,[...raw].length)));
}
function submissionTable(rows,masked=false){
  return `<section class="card table-wrap"><table class="table"><thead><tr><th>Дата и время</th><th>Форма</th><th>Данные</th><th>Статус</th></tr></thead><tbody>${rows.map(s=>`<tr><td>${new Date(s.created).toLocaleString('ru-RU')}</td><td><strong>${escapeHtml(s.formName)}</strong>${s.isTest?'<span class="test-tag">Тест</span>':''}</td><td>${Object.entries(s.values||{}).map(([label,value])=>`<div class="submission-value"><strong>${escapeHtml(label)}:</strong> ${escapeHtml(masked?maskedValue(label,value):value)}</div>`).join('')}</td><td><select class="select status-select" data-submission-status="${s.id}" aria-label="Статус заявки"><option value="sent" ${s.status==='sent'?'selected':''}>Отправлено</option><option value="queued" ${s.status==='queued'?'selected':''}>В очереди</option><option value="error" ${s.status==='error'?'selected':''}>Ошибка</option></select></td></tr>`).join('')||`<tr><td colspan="4"><div class="empty">${masked?'Заявок сверх тарифа нет':'Заявок по выбранным фильтрам нет'}</div></td></tr>`}</tbody></table></section>`;
}
function submissionsV3(){
  const accessibleIds=new Set(state.submissions.filter(s=>!s.isTest).slice(0,currentPlan().limit).map(s=>s.id));
  const rows=state.submissions.filter(s=>inFilter(s,filters.submissions)).sort((a,b)=>b.created-a.created);
  const visible=rows.filter(s=>s.isTest||accessibleIds.has(s.id));
  const excess=rows.filter(s=>!s.isTest&&!accessibleIds.has(s.id));
  shell('Заявки',`${heading('Полученные данные','Отправки форм и тестовые заявки.') }<div class="notice">Тестовые заявки не списываются с тарифа и не входят в аналитику. Все данные и статусы здесь демонстрационные и хранятся в этом браузере.</div>${filterPanel('submissions')}<h2 class="submissions-heading">Доступные заявки <span>${visible.length}</span></h2>${submissionTable(visible)}<section class="excess-block"><div class="excess-head"><div><h2>Заявки сверх тарифа <span>${excess.length}</span></h2><p>${excess.length?'Выберите более расширенный тариф, чтобы увидеть их полностью.':'Все полученные заявки доступны в текущем тарифе.'}</p></div>${excess.length?'<a class="button primary" href="#/plans">Смотреть тарифы</a>':''}</div>${submissionTable(excess,true)}</section>`);
}
function monthOf(timestamp){return dateISO(timestamp).slice(0,7)}
function monthLabel(month){return new Date(`${month}-01T12:00:00`).toLocaleDateString('ru-RU',{month:'long',year:'numeric'})}
function analyticsV3(){
  const filter=filters.analytics;
  const opens=state.opens.filter(x=>inFilter(x,filter));
  const sends=state.submissions.filter(x=>!x.isTest&&inFilter(x,filter));
  const months=[...new Set([...opens,...sends].map(x=>monthOf(x.created)))].sort().reverse();
  if(!months.length)months.push(monthOf(Date.now()));
  const includedForms=filter.formIds.length?state.forms.filter(f=>filter.formIds.includes(f.id)):state.forms;
  const count=(arr,month,formId)=>arr.filter(x=>monthOf(x.created)===month&&(!formId||x.formId===formId)).length;
  const percent=(sent,opened)=>opened?`${(sent/opened*100).toFixed(1)}%`:'0%';
  const overall=months.map(month=>{const o=count(opens,month),s=count(sends,month);return `<tr><td>${monthLabel(month)}</td><td>${o}</td><td>${s}</td><td>${percent(s,o)}</td></tr>`}).join('');
  const byForm=months.flatMap(month=>includedForms.map(f=>{const o=count(opens,month,f.id),s=count(sends,month,f.id);return `<tr><td>${monthLabel(month)}</td><td>${escapeHtml(f.name)}</td><td>${o}</td><td>${s}</td><td>${percent(s,o)}</td></tr>`})).join('');
  shell('Аналитика',`${heading('Аналитика','Открытия, отправки и конверсия по месяцам.')}<div class="notice">Помесячная история открытий записывается с этого обновления. Тестовые предпросмотры и заявки исключены.</div>${filterPanel('analytics')}<div class="stats analytics-stats"><div class="card stat"><div class="stat-label">Открытий</div><div class="stat-value">${opens.length}</div></div><div class="card stat"><div class="stat-label">Отправок</div><div class="stat-value">${sends.length}</div></div><div class="card stat"><div class="stat-label">Конверсия</div><div class="stat-value">${percent(sends.length,opens.length)}</div></div></div><section class="card table-wrap analytics-table"><div class="card-pad"><h2>Все выбранные формы по месяцам</h2></div><table class="table"><thead><tr><th>Месяц</th><th>Открытия</th><th>Отправки</th><th>Конверсия</th></tr></thead><tbody>${overall}</tbody></table></section><section class="card table-wrap analytics-table"><div class="card-pad"><h2>По каждой форме</h2></div><table class="table"><thead><tr><th>Месяц</th><th>Форма</th><th>Открытия</th><th>Отправки</th><th>Конверсия</th></tr></thead><tbody>${byForm||'<tr><td colspan="5"><div class="empty">Нет форм</div></td></tr>'}</tbody></table></section>`);
}
function fieldEditorV3(f,field,index){
  return `<div class="field-row draggable-field" draggable="true" data-field-row="${field.id}"><div class="field-row-head"><strong><span class="drag-handle" title="Перетащите поле">⋮⋮</span> Поле ${index+1}</strong><button class="icon-button" data-action="remove-field" data-field="${field.id}" title="Удалить поле" aria-label="Удалить поле">×</button></div><div class="field-row-grid"><div class="field"><label>Название в форме</label><input class="input" data-field-id="${field.id}" data-field-key="label" value="${escapeHtml(field.label)}"></div><div class="field"><label>Тип поля</label><select class="select" data-field-id="${field.id}" data-field-key="type">${[['text','Текст'],['tel','Телефон'],['email','Email'],['number','Число'],['textarea','Большой текст']].map(([value,label])=>`<option value="${value}" ${field.type===value?'selected':''}>${label}</option>`).join('')}</select></div></div><label class="inline-check"><input type="checkbox" data-field-id="${field.id}" data-field-key="required" ${field.required?'checked':''}> Обязательное поле</label><div class="alias-list">${f.integrations.length?f.integrations.map(integration=>`<div class="field"><label>Алиас в CRM: ${escapeHtml(integration.name)}</label><input class="input" data-alias-field="${field.id}" data-integration-id="${integration.id}" value="${escapeHtml(field.aliases?.[integration.id]||'')}" placeholder="Например, CLIENT_NAME"></div>`).join(''):'<div class="field-help">Добавьте интеграцию, чтобы задать алиас CRM.</div>'}</div></div>`;
}
function publicPageV3(){
  const id=new URLSearchParams(location.search).get('form');
  publicContext=findPublishedForm(id);
  const f=publicContext?.form;
  if(!f){app.innerHTML='<div class="public-page"><div class="card card-pad"><h2>Форма не найдена</h2><p class="muted">В демо GUID-ссылка работает только в браузере, где создана форма.</p><a class="button" href="/">Открыть панель</a></div></div>';return}
  f.stats.opens++;publicContext.data.opens ||= [];publicContext.data.opens.push({id:uid(),formId:f.id,created:Date.now()});savePublic();document.title=`${f.name} — Formline`;
  const interactive=f.status==='active';
  app.innerHTML=`<div class="public-page"><div class="public-shell">${formMarkup(f,interactive)}<div class="public-status">${f.status==='paused'?'Форма остановлена':'Демо: данные сохраняются только в этом браузере'}</div></div></div>`;
}
submissions=submissionsV3;
analytics=analyticsV3;
fieldEditor=fieldEditorV3;
publicPage=publicPageV3;
render=renderV3;
window.addEventListener('hashchange',()=>{if(!location.search)render()});
render();

