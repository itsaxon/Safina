const { contextBridge } = require('electron');
const homeDir = 'C:/Demo';
const project = 'C:/Demo/pi-studio';
let bot = { name: 'Pi', avatar: 'π', enabled:true, purpose: '', memory:'', cwd:project };
let listener, onTasks, onInbox, fileLoads=0;
let inbox = { enabled: false, hasKey:false, listening:false, endpoint:'http://127.0.0.1:43127/bot/inbox', items: [] };
const created = [], responses = [], prompts = [];
const stamp = Date.now();
const sessions = [
  { id:'p', name:'界面设计规范', cwd:project },
  { id:'n', name:'本周日程', cwd:homeDir },
  { id:'b', name:'检查最近提交', cwd:project, botId:'pi', status:'running' },
  { id:'c', name:'整理版本说明', cwd:project, botId:'pi' },
].map(item => ({createdAt:stamp,status:'idle',...item}));
const tasks = [
  {id:'review',title:'更新 Windows 安装文档',status:'review',schedule:null},
  {id:'todo',title:'检查桌面端依赖',status:'todo',schedule:null},
  {id:'sched',title:'工作日项目摘要',status:'todo',schedule:{kind:'daily',time:'09:00'},nextRunAt:stamp+86400000},
].map(t => ({...t,createdAt:stamp,updatedAt:stamp,cwd:project,prompt:t.title,paused:false,botId:'pi'}));
localStorage.setItem('pi-studio:theme','dark');
localStorage.setItem('pi-studio:locale','zh');
localStorage.setItem('pi-studio:sidebar-config-v2',JSON.stringify({navOrder:['newChat','board','schedule','media','more']}));
contextBridge.exposeInMainWorld('pi', {
  bot: {
    get: async () => bot, save: async patch => (bot = {...bot,...patch}),
    createWorker: async () => 'C:/Demo/worker',
  },
  botInbox: {
    get: async () => inbox,
    onChange: cb => { onInbox = cb; return () => { onInbox = undefined; }; },
    remove: async id => { inbox.items = inbox.items.filter(item => item.id !== id); onInbox?.(inbox); return inbox; },
  },
  tasks: {
    list: async () => tasks,
    onChange: handler => { onTasks = handler; return () => { onTasks = undefined; }; },
    save: async input => {
      const task = {...input, id:'t'+tasks.length,createdAt:stamp,updatedAt:stamp,paused:false};
      tasks.push(task); onTasks?.(tasks); return task;
    },
    setPaused: async (id,paused) => { const item = tasks.find(t => t.id === id); item.paused = paused; onTasks?.(tasks); return item; },
  },
  info: async () => ({platform:'win32',version:'0.3.0', homeDir}),
  listSessions: async () => sessions,
  listWorkspaceFiles: async () => { fileLoads++; return [{path:'README.md',name:'README.md',dir:''}]; },
  getTranscript: async () => [],
  listGlobalModels: async () => ({models:[]}),
  onEvent: cb => { listener = cb; return () => { listener = undefined; }; },
  createSession: async input => {
    created.push(input);
    const meta = {...input,id:'job'+created.length,name:'检查构建',status:'idle',createdAt:Date.now()};
    sessions.push(meta);
    return meta;
  },
  prompt: async (id,text) => {
    prompts.push({id,text});
    listener({sessionId:id,kind:'meta',meta:{status:'idle',titleGenerating:false}});
  },
  respondExtensionUi: async (id,value) => responses.push({id,value}),
});
contextBridge.exposeInMainWorld('fixture',{
  state: () => ({created,prompts,bot,responses,tasks,fileLoads}),
  ask: () => listener({kind:'extension_ui',sessionId:'b',request:{sessionId:'b',id:'r',method:'confirm',title:'确认变更范围'}}),
  event: () => {
    inbox.items = [{id:'external',text:'! test', title:'Test',receivedAt: Date.now(),source:'local'}];
    onInbox?.(inbox);
  },
});
