export type Locale = 'zh' | 'en';

const STORAGE_KEY = 'safina:locale';

export function loadLocale(): Locale {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === 'en' || raw === 'zh') return raw;
  } catch {
    /* ignore */
  }
  return 'zh';
}

export function saveLocale(locale: Locale): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, locale);
  } catch {
    /* ignore */
  }
}

export const MESSAGES = {
  zh: {
    appName: 'Safina',
    // Sidebar
    search: '搜索',
    sidebarLabel: '侧栏',
    sidebarNavLabel: '主导航',
    clearSearch: '清空搜索',
    noProjects: '暂无项目',
    searchPlaceholder: '搜索对话或项目…',
    newSession: '新对话',
    newChatButton: '新建对话',
    hideSidebar: '收起侧栏',
    showSidebar: '展开侧栏',
    back: '后退',
    forward: '前进',
    toggleRightSidebar: '切换工作台',
    rightSidebarTitle: '工作台',
    mediaStudio: '图像创作',
    videoStudio: '视频创作',
    noGeneratedYet: '暂无生成内容',
    allWorkspaces: '全部',
    addFolder: '添加工作目录',
    filterWorkspaces: '管理工作目录',
    visibleWorkspacesTitle: '显示的工作目录',
    hideOtherWorkspaces: '仅显示此工作目录',
    hiddenWorkspacesHint: (n: number) => `已隐藏 ${n} 个工作目录`,
    sectionActive: '进行中',
    sectionToday: '今天',
    sectionEarlier: '更早',
    sectionPinned: '置顶',
    sectionProjects: '项目',
    sectionSessions: '对话',
    sectionRecents: '对话',
    sectionWorkspaces: '项目',
    workingDirectory: '工作目录',
    currentChat: '当前对话',
    defaultWorkspace: '默认工作区',
    selectProject: '选择项目',
    workingLocationLabel: (label: string) => `工作位置：${label}`,
    piMissingTitle: 'pi 运行时不可用',
    piMissingBody: 'Safina 内置的 pi 运行时不可用。请重新安装 Safina 以恢复内置运行时，或设置 PI_BIN 环境变量。',
    openSettings: '打开设置',
    projectContextLabel: (name: string) => `项目：${name}`,
    updatedAtLabel: (time: string) => `更新于 ${time}`,
    newChatInProject: '在此项目中开始新对话',
    navQuickSpaces: '项目',
    navGenerated: '生成内容',
    navMore: '更多',
    gallery: '我的图库',
    showMore: '显示更多',
    showLess: '收起',
    customizeSidebar: '自定义边栏',
    sidebarFilterTab: '筛选',
    sidebarCustomizeTab: '自定义',
    filterAll: '全部',
    filterChatsOnly: '仅对话',
    filterGeneratedOnly: '生成内容',
    sidebarNavItemsLabel: '快捷入口',
    sidebarPinnedLabel: '常驻侧边栏',
    sidebarHiddenLabel: '收起至「更多」',
    sidebarDragHint: '拖拽调整顺序',
    sidebarDone: '完成',
    sidebarPin: '固定到侧边栏',
    sidebarUnpin: '收起到「更多」',
    sidebarDragItem: '拖动排序',
    pinItem: '置顶',
    unpinItem: '取消置顶',
    moveUp: '上移',
    moveDown: '下移',
    contentKindPage: '页面',
    contentKindSlides: '幻灯片',
    contentKindDoc: '文档',
    contentKindDiagram: '图表',
    previewPage: '预览页面',
    previewSlides: '播放幻灯片',
    previewContent: '预览',
    viewerPreview: '预览',
    viewerSource: '源码',
    viewerPrevSlide: '上一张幻灯片',
    viewerNextSlide: '下一张幻灯片',
    viewerLoadingOrFile: '暂无预览，可在项目中打开文件。',
    homeDisclaimer: 'Safina 可能会出错，请核查重要改动。',
    plusAddImage: '添加图片',
    plusPasteImage: '粘贴图片',
    statusError: '异常',
    statusWorking: '运行中',
    noSessions: '暂无对话',
    noMatchingSessions: '没有匹配的对话',
    closeSession: '停止进程',
    renameSession: '重命名',
    generatingTitle: '正在生成标题…',
    deleteSession: '删除对话',
    deletePrefix: '确定删除「',
    deleteSuffix: '」吗？',
    deletingChat: '正在删除…',
    loadingChat: '正在加载对话…',
    retryLoad: '重新加载',
    chatError: '对话出错',
    taskCompleted: '任务已完成',
    settings: '设置',
    // Titlebar
    openInEditor: '在编辑器中打开',
    openInExplorer: '在资源管理器中打开',
    openWith: '打开方式',
    moreActions: '更多操作',
    compactContext: '压缩上下文',
    compacting: '正在压缩…',
    // Home
    homePlaceholderWithFolder: (folder: string) => `在 ${folder} 中提问或安排任务…`,
    homePlaceholderNoFolder: '提问或安排任务…',
    chooseFolder: '选择工作目录',
    chooseAnotherFolder: '选择其他工作目录…',
    // Composer
    composerPlaceholder: '继续追问…',
    composerRunningPlaceholder: '补充指令或排队追问…',
    composerStarting: '正在启动…',
    suggestionAcceptHint: '按 Tab 填入输入框，可编辑后发送',
    send: '发送',
    attachImage: '添加图片（也支持粘贴或拖拽）',
    removeImage: '移除图片',
    tooManyImages: (limit: number) => `每条消息最多添加 ${limit} 张图片`,
    imageReadError: '无法读取图片，请检查文件格式或重新添加。',
    thinkingInProgress: '正在思考…',
    answeringLive: '正在回答…',
    processDetails: '过程明细',
    thoughtDone: (sec: number) => (sec > 0 ? `用时 ${sec} 秒` : '查看思考过程'),
    steer: '补充指令',
    steerTitle: '当前步骤结束后补充指令',
    followUp: '排队追问',
    followUpTitle: '本轮结束后发送追问',
    queueSteerTag: '补充指令',
    queueFollowTag: '排队追问',
    clearQueue: '清空',
    stop: '停止',
    model: '模型',
    thinking: '思考',
    defaultLabel: '默认',
    loadingModels: '正在加载模型…',
    modelSwitchUnavailable: '当前版本不支持此操作，请更新 Safina。',
    noModels: '暂无可用模型',
    noMatchingModels: '没有匹配的模型',
    searchModels: '搜索模型…',
    thinkingOff: '关闭',
    thinkingOn: '开启',
    thinkingMinimal: '极简',
    thinkingLow: '低',
    thinkingMedium: '中',
    thinkingHigh: '高',
    thinkingXHigh: '超高',
    thinkingMax: '最高',
    thinkingUltra: '极致',
    thinkingSliderTitle: '思考强度',
    thinkingDescOff: '关闭模型的显式思考模式',
    thinkingDescOn: '启用模型的思考模式',
    thinkingDescMinimal: '轻量快速思考，适合简单问答与微调',
    thinkingDescLow: '适度推演，平衡响应速度与准确度',
    thinkingDescMedium: '标准推理深度，适合日常编码与重构',
    thinkingDescHigh: '深度分析，适合复杂逻辑与多文件改动',
    thinkingDescXHigh: '使用超高推理强度',
    thinkingDescMax: '使用模型支持的最高推理强度',
    thinkingDescUltra: '最高推理强度',
    // Phase C: Slash, Diff, Branch Tree, Export, Ext UI
    editMessage: '编辑并重发',
    retryMessage: '重试',
    responseAborted: '已停止生成',
    saveAndSend: '发送',
    forkFromHere: '从此处分支',
    branchTree: '分支树',
    branchTreeTitle: '对话分支树',
    branchClone: '克隆当前分支',
    branchActiveBadge: '当前分支',
    branchLeafBadge: '当前位置',
    branchEmpty: '暂无对话分支',
    branchForkedHint: '已创建新分支，原提示词已填入输入框',
    changesLabel: '变更',
    diffTitle: '项目文件变更',
    diffClean: '没有未提交的文件变更',
    diffNotGit: '当前工作目录不是 Git 仓库',
    diffReviewWithAi: '让 AI 审查改动',
    reviewDiffPrompt: (files: string) => `请审查当前项目中尚未提交的代码变更，重点检查潜在错误、边界情况和性能问题。\n${files}`,
    diffUnavailable: '无法加载文件变更，请刷新重试。',
    diffFileUnavailable: '此文件没有可预览的变更内容。',
    diffRefresh: '刷新',
    exportHtml: '导出为 HTML',
    exportMarkdown: '导出为 Markdown',
    exportedOk: (p: string) => `已导出到 ${p}`,
    slashHeader: '命令与技能',
    bashHint: '直接运行终端命令（输出将带入下一轮上下文）',
    desktopNotifyLabel: '长任务完成通知',
    confirmBtn: '确认',
    cancelBtn: '取消',
    submitBtn: '提交',
    extUiDefaultTitle: '扩展交互请求',
    usageAvgSpeed: '平均速度',
    usageLiveSpeed: '实时速度',
    // Transcript & Tools
    jumpToLatest: '回到底部',
    copy: '复制',
    copied: '已复制',
    working: 'Safina 正在处理…',
    startingTitle: '正在启动 Safina',
    startingHint: '正在检查本地对话…',
    toolRead: '读取',
    toolEdit: '编辑',
    toolWrite: '写入',
    toolBash: '运行',
    toolSearch: '搜索',
    toolGeneric: '调用',
    toolInput: '输入',
    toolOutput: '输出',
    toolNoDetails: '暂无详细信息',
    toolErrors: (n: number) => `失败 ${n} 次`,
    summaryRead: (n: number) => `文件读取 ${n} 次`,
    summarySearch: (n: number) => `搜索了 ${n} 次`,
    summaryEdit: (n: number) => `编辑了 ${n} 个文件`,
    summaryWrite: (n: number) => `文件写入 ${n} 次`,
    summaryBash: (n: number) => `运行了 ${n} 条命令`,
    summaryOther: (n: number) => `执行了 ${n} 次工具调用`,
    summaryRunning: (name: string) => `正在执行 ${name}…`,
    turnDuration: (s: string) => `用时 ${s}`,
    linesCount: (n: number) => `${n} 行`,
    // Usage & Telemetry
    usageTurnsSteps: (turns: number, steps: number) => `${turns} 轮 · 调用工具 ${steps} 次`,
    usageTitle: '对话用量与上下文',
    usageContextWindow: '上下文窗口',
    usageCompactNow: '压缩',
    usageInput: '输入',
    usageOutput: '输出',
    usageCacheRead: '缓存命中',
    usageCacheHit: '缓存命中率',
    usageCacheWrite: '缓存写入',
    usageThroughput: '生成速度',
    usageThisSession: '当前对话',
    usageAllSessions: '已加载对话',
    usageTotalTokens: '累计用量',
    // Settings modal
    settingsTitle: '设置',
    appearance: '外观',
    themeSystem: '跟随系统',
    themeDark: '深色',
    themeLight: '浅色',
    language: '语言',
    notDetected: '未检测到',
    close: '关闭',
    // Time
    justNow: '刚刚',
    minutesAgo: (m: number) => `${m} 分钟前`,
    hoursAgo: (h: number) => `${h} 小时前`,
    yesterday: '昨天',
    daysAgo: (d: number) => `${d} 天前`,
    dismiss: '关闭提示',
    // Errors
    errOpenEditor: (e: string) => `无法打开编辑器，请检查安装路径。${e}`,
    errOpenFolder: (e: string) => `无法打开文件夹：${e}`,
    errLoadSessions: (e: string) => `无法加载对话列表：${e}`,
    errCreateSession: (e: string) => `无法创建对话：${e}`,
    errCloseSession: (e: string) => `无法关闭对话：${e}`,
    errDeleteSession: (e: string) => `无法删除对话：${e}`,
    errRenameSession: (e: string) => `重命名失败：${e}`,
    errPickFolder: (e: string) => `无法打开目录选择器：${e}`,
    errSwitchModel: (e: string) => `切换模型失败：${e}`,
    errSwitchThinking: (e: string) => `切换思考强度失败：${e}`,
    errCompact: (e: string) => `压缩上下文失败：${e}`,
    errAbort: (e: string) => `停止回复失败：${e}`,
    errTranscript: (e: string) => `无法加载对话记录：${e}`,
    errPrompt: (e: string) => `发送失败：${e}`,
    errPiMissing: 'Safina 无法启动 pi。请重新安装 Safina，或设置 PI_BIN 环境变量。',
    errPiAuth: '模型供应商拒绝了这次请求。请检查 设置 → 文本模型 中的密钥和权限。',
    errPiNetwork: '无法连接到模型供应商。请检查网络连接后重试。',
  },
  en: {
    appName: 'Safina',
    search: 'Search',
    sidebarLabel: 'Sidebar',
    sidebarNavLabel: 'Main navigation',
    clearSearch: 'Clear search',
    noProjects: 'No projects yet',
    searchPlaceholder: 'Search chats or projects…',
    newSession: 'New chat',
    newChatButton: 'New chat',
    hideSidebar: 'Hide sidebar',
    showSidebar: 'Show sidebar',
    back: 'Back',
    forward: 'Forward',
    toggleRightSidebar: 'Toggle workspace',
    rightSidebarTitle: 'Workspace',
    mediaStudio: 'Create images',
    videoStudio: 'Create videos',
    noGeneratedYet: 'No generated content yet',
    allWorkspaces: 'All',
    addFolder: 'Add working directory',
    filterWorkspaces: 'Manage working directories',
    visibleWorkspacesTitle: 'Visible working directories',
    hideOtherWorkspaces: 'Only this directory',
    hiddenWorkspacesHint: (n: number) => `${n} working director${n === 1 ? 'y' : 'ies'} hidden`,
    sectionActive: 'Active',
    sectionToday: 'Today',
    sectionEarlier: 'Earlier',
    sectionPinned: 'Pinned',
    sectionProjects: 'Projects',
    sectionSessions: 'Chats',
    sectionRecents: 'Chats',
    sectionWorkspaces: 'Projects',
    workingDirectory: 'Working directory',
    currentChat: 'Current chat',
    defaultWorkspace: 'Default workspace',
    selectProject: 'Select project',
    workingLocationLabel: (label: string) => `Working location: ${label}`,
    piMissingTitle: 'pi runtime unavailable',
    piMissingBody: 'Safina’s bundled pi runtime is unavailable. Reinstall Safina to restore the bundled runtime, or set the PI_BIN environment variable.',
    openSettings: 'Open settings',
    projectContextLabel: (name: string) => `Project: ${name}`,
    updatedAtLabel: (time: string) => `Updated ${time}`,
    newChatInProject: 'New chat in project',
    navQuickSpaces: 'Projects',
    navGenerated: 'Generated content',
    navMore: 'More',
    gallery: 'Gallery',
    showMore: 'Show more',
    showLess: 'Show less',
    customizeSidebar: 'Customize sidebar',
    sidebarFilterTab: 'Filter',
    sidebarCustomizeTab: 'Customize',
    filterAll: 'All',
    filterChatsOnly: 'Chats only',
    filterGeneratedOnly: 'Generated content',
    sidebarNavItemsLabel: 'Quick navigation',
    sidebarPinnedLabel: 'Pinned to sidebar',
    sidebarHiddenLabel: 'Hidden under More',
    sidebarDragHint: 'Drag to reorder',
    sidebarDone: 'Done',
    sidebarPin: 'Pin to sidebar',
    sidebarUnpin: 'Move to More',
    sidebarDragItem: 'Drag to reorder',
    pinItem: 'Pin',
    unpinItem: 'Unpin',
    moveUp: 'Move up',
    moveDown: 'Move down',
    contentKindPage: 'Page',
    contentKindSlides: 'Slides',
    contentKindDoc: 'Doc',
    contentKindDiagram: 'Diagram',
    previewPage: 'Preview page',
    previewSlides: 'Present slides',
    previewContent: 'Preview',
    viewerPreview: 'Preview',
    viewerSource: 'Source',
    viewerPrevSlide: 'Previous slide',
    viewerNextSlide: 'Next slide',
    viewerLoadingOrFile: 'No preview available. Open the file in your project.',
    homeDisclaimer: 'Safina can make mistakes.',
    plusAddImage: 'Attach image',
    plusPasteImage: 'Paste clipboard image',
    statusError: 'Error',
    statusWorking: 'Running',
    noSessions: 'No chats yet',
    noMatchingSessions: 'No matching chats',
    closeSession: 'Stop process',
    renameSession: 'Rename',
    generatingTitle: 'Generating title…',
    deleteSession: 'Delete chat',
    deletePrefix: 'Delete “',
    deleteSuffix: '”?',
    deletingChat: 'Deleting…',
    loadingChat: 'Loading chat…',
    retryLoad: 'Reload',
    chatError: 'Chat error',
    taskCompleted: 'Task completed',
    settings: 'Settings',
    openInEditor: 'Open in Editor',
    openInExplorer: 'Reveal in Explorer',
    openWith: 'Open with',
    moreActions: 'More actions',
    compactContext: 'Compact context',
    compacting: 'Compacting…',
    homePlaceholderWithFolder: (folder: string) => `Ask anything in ${folder}…`,
    homePlaceholderNoFolder: 'Ask anything…',
    chooseFolder: 'Choose working directory',
    chooseAnotherFolder: 'Choose another working directory…',
    composerPlaceholder: 'Follow up…',
    composerRunningPlaceholder: 'Steer or queue a follow-up…',
    composerStarting: 'Starting…',
    suggestionAcceptHint: 'Press Tab to add this suggestion to your draft',
    send: 'Send',
    attachImage: 'Attach image (or paste / drop)',
    removeImage: 'Remove image',
    tooManyImages: (limit: number) => `You can attach up to ${limit} image${limit === 1 ? '' : 's'} per message.`,
    imageReadError: 'Could not read the image. Check the file format or try attaching it again.',
    thinkingInProgress: 'Thinking…',
    answeringLive: 'Answering…',
    processDetails: 'Process details',
    thoughtDone: (sec: number) => (sec > 0 ? `Took ${sec}s` : 'Thought process'),
    steer: 'Steer',
    steerTitle: 'Add instructions after the current step',
    followUp: 'Queue',
    followUpTitle: 'Send a follow-up after this turn',
    queueSteerTag: 'Steer',
    queueFollowTag: 'Follow-up',
    clearQueue: 'Clear',
    stop: 'Stop',
    model: 'Model',
    thinking: 'Thinking',
    defaultLabel: 'Default',
    loadingModels: 'Loading models…',
    modelSwitchUnavailable: 'Update Safina to use this feature.',
    noModels: 'No models available',
    noMatchingModels: 'No matching models',
    searchModels: 'Search models…',
    thinkingOff: 'Off',
    thinkingOn: 'On',
    thinkingMinimal: 'Minimal',
    thinkingLow: 'Low',
    thinkingMedium: 'Medium',
    thinkingHigh: 'High',
    thinkingXHigh: 'Extra high',
    thinkingMax: 'Max',
    thinkingUltra: 'Ultra',
    thinkingSliderTitle: 'Reasoning Effort',
    thinkingDescOff: 'Disable explicit thinking',
    thinkingDescOn: 'Enable thinking',
    thinkingDescMinimal: 'Light quick pass for simple edits and Q&A',
    thinkingDescLow: 'Balanced reasoning speed and accuracy',
    thinkingDescMedium: 'Standard depth for everyday coding and refactors',
    thinkingDescHigh: 'Deep analysis for multi-file changes and tricky bugs',
    thinkingDescXHigh: 'Use extra-high reasoning effort',
    thinkingDescMax: 'Use the highest supported reasoning effort',
    thinkingDescUltra: 'Highest reasoning effort',
    // Phase C
    editMessage: 'Edit & resend',
    retryMessage: 'Retry',
    responseAborted: 'Generation stopped',
    saveAndSend: 'Send',
    forkFromHere: 'Fork from here',
    branchTree: 'Branches',
    branchTreeTitle: 'Chat branches',
    branchClone: 'Clone active branch',
    branchActiveBadge: 'Active',
    branchLeafBadge: 'Current',
    branchEmpty: 'No chat branches',
    branchForkedHint: 'Branch created. The original message is ready to edit.',
    changesLabel: 'Changes',
    diffTitle: 'Project changes',
    diffClean: 'Working tree is clean',
    diffNotGit: 'This working directory is not a Git repository',
    diffReviewWithAi: 'Ask AI to review',
    reviewDiffPrompt: (files: string) => `Please review the uncommitted changes in this project for bugs, edge cases, and performance issues.\n${files}`,
    diffUnavailable: 'Could not load file changes. Refresh to try again.',
    diffFileUnavailable: 'No preview is available for changes to this file.',
    diffRefresh: 'Refresh',
    exportHtml: 'Export as HTML',
    exportMarkdown: 'Export as Markdown',
    exportedOk: (p: string) => `Exported to ${p}`,
    slashHeader: 'Commands & Skills',
    bashHint: 'Run shell command directly (output added to next turn context)',
    desktopNotifyLabel: 'Completion notifications',
    confirmBtn: 'Confirm',
    cancelBtn: 'Cancel',
    submitBtn: 'Submit',
    extUiDefaultTitle: 'Extension Request',
    usageAvgSpeed: 'Avg speed',
    usageLiveSpeed: 'Live speed',
    jumpToLatest: 'Jump to latest',
    copy: 'Copy',
    copied: 'Copied',
    working: 'Safina is working…',
    startingTitle: 'Starting Safina',
    startingHint: 'Checking local chats…',
    toolRead: 'Read',
    toolEdit: 'Edit',
    toolWrite: 'Write',
    toolBash: 'Run',
    toolSearch: 'Search',
    toolGeneric: 'Call',
    toolInput: 'Input',
    toolOutput: 'Output',
    toolNoDetails: 'No details reported yet',
    toolErrors: (n: number) => `${n} failed`,
    summaryRead: (n: number) => `${n} file read${n === 1 ? '' : 's'}`,
    summarySearch: (n: number) => `Searched ${n} time${n === 1 ? '' : 's'}`,
    summaryEdit: (n: number) => `Edited ${n} file${n === 1 ? '' : 's'}`,
    summaryWrite: (n: number) => `${n} file write${n === 1 ? '' : 's'}`,
    summaryBash: (n: number) => `Ran ${n} command${n === 1 ? '' : 's'}`,
    summaryOther: (n: number) => `Ran ${n} tool${n === 1 ? '' : 's'}`,
    summaryRunning: (name: string) => `Running ${name}…`,
    turnDuration: (s: string) => `Took ${s}`,
    linesCount: (n: number) => `${n} line${n === 1 ? '' : 's'}`,
    usageTurnsSteps: (turns: number, steps: number) => `${turns} turn${turns === 1 ? '' : 's'} · ${steps} tool call${steps === 1 ? '' : 's'}`,
    usageTitle: 'Chat usage & context',
    usageContextWindow: 'Context window',
    usageCompactNow: 'Compact',
    usageInput: 'Input',
    usageOutput: 'Output',
    usageCacheRead: 'Cache hit',
    usageCacheHit: 'Cache hit',
    usageCacheWrite: 'Cache Write',
    usageThroughput: 'Speed',
    usageThisSession: 'This chat',
    usageAllSessions: 'Loaded chats',
    usageTotalTokens: 'Total usage',
    settingsTitle: 'Settings',
    appearance: 'Appearance',
    themeSystem: 'System',
    themeDark: 'Dark',
    themeLight: 'Light',
    language: 'Language',
    notDetected: 'Not detected',
    close: 'Close',
    justNow: 'now',
    minutesAgo: (m: number) => `${m}m`,
    hoursAgo: (h: number) => `${h}h`,
    yesterday: 'Yesterday',
    daysAgo: (d: number) => `${d}d`,
    dismiss: 'Dismiss',
    errOpenEditor: (e: string) => `Could not open the editor. Check the installation path. ${e}`,
    errOpenFolder: (e: string) => `Could not open the folder. ${e}`,
    errLoadSessions: (e: string) => `Could not load chats: ${e}`,
    errCreateSession: (e: string) => `Could not create chat: ${e}`,
    errCloseSession: (e: string) => `Could not close chat: ${e}`,
    errDeleteSession: (e: string) => `Could not delete chat: ${e}`,
    errRenameSession: (e: string) => `Could not rename chat: ${e}`,
    errPickFolder: (e: string) => `Could not open folder picker: ${e}`,
    errSwitchModel: (e: string) => `Could not switch models: ${e}`,
    errSwitchThinking: (e: string) => `Could not change thinking level: ${e}`,
    errCompact: (e: string) => `Could not compact context: ${e}`,
    errAbort: (e: string) => `Could not stop the turn: ${e}`,
    errTranscript: (e: string) => `Could not load transcript: ${e}`,
    errPrompt: (e: string) => `Prompt failed: ${e}`,
    errPiMissing: 'Safina could not start pi. Reinstall Safina, or set the PI_BIN environment variable.',
    errPiAuth: 'The model provider rejected the request. Check keys and permissions in Settings → Text models.',
    errPiNetwork: 'Could not reach the model provider. Check your connection and try again.',
  },
} as const;

export type Dict = (typeof MESSAGES)['zh'] | (typeof MESSAGES)['en'];

/** Translate only Safina's built-in status messages, preserving any provider details. */
export function localizeNotice(text: string, dict: Dict): string {
  if (dict !== MESSAGES.zh) return text;
  switch (text) {
    case 'Assistant response aborted': return dict.responseAborted;
    case 'Assistant response failed': return '生成回复失败';
    case 'Tool execution failed': return '工具执行失败';
    case 'Context compacted': return '已压缩上下文';
    case 'Compaction aborted': return '已停止压缩上下文';
    case 'Retry failed': return '重试失败';
  }
  if (/^Compacting context \([^)]+\)\.\.\.$/.test(text)) return dict.compacting;
  return text
    .replace(/^Compaction failed: /, '压缩上下文失败：')
    .replace(/^Retry failed: /, '重试失败：')
    .replace(/^Extension error(?: in (.+?))?: /, (_, name) => name ? '扩展出错（' + name + '）：' : '扩展出错：')
    .replace(/^Could not process pi event (\S+): /, '无法处理 pi 事件 $1：')
    .replace(/^Context compacted \((.+) -> (.+) tokens\)$/, '已压缩上下文（$1 → $2 个词元）')
    .replace(/^Context compacted \((.+) tokens before\)$/, '已压缩上下文（压缩前有 $1 个词元）')
    .replace(/^Showing latest (\d+) items \((.+) earlier entries omitted for speed\)$/, '仅显示最近 $1 条记录，已省略之前的 $2 条。')
    .replace(/^(Retrying|Summarization) \(attempt ([\d?]+\/[\d?]+)\)(?: in (\d+)s)?(?:: |$)/,
      (match, kind, count, delay) => {
        const prefix = kind === 'Summarization' ? '摘要生成失败，' : '';
        const action = delay ? delay + ' 秒后重试' : '正在重试';
        return prefix + action + '（' + count + '）' + (match.endsWith(': ') ? '：' : '');
      });
}

export function thinkingLabel(level: string | undefined, dict: Dict, model?: { thinkingToggle?: boolean }): string {
  if (!level) return dict.defaultLabel;
  if (model?.thinkingToggle && level !== 'off') return dict.thinkingOn;
  switch (level.toLowerCase()) {
    case 'off':
      return dict.thinkingOff;
    case 'minimal':
      return dict.thinkingMinimal;
    case 'low':
      return dict.thinkingLow;
    case 'medium':
      return dict.thinkingMedium;
    case 'high':
      return dict.thinkingHigh;
    case 'xhigh':
      return dict.thinkingXHigh;
    case 'max':
      return dict.thinkingMax;
    case 'ultra':
      return dict.thinkingUltra;
    default:
      return level;
  }
}

export function thinkingDescription(level: string | undefined, dict: Dict, model?: { thinkingToggle?: boolean }): string {
  if (model?.thinkingToggle && level && level !== 'off') return dict.thinkingDescOn;
  switch ((level ?? '').toLowerCase()) {
    case 'off':
      return dict.thinkingDescOff;
    case 'minimal':
      return dict.thinkingDescMinimal;
    case 'low':
      return dict.thinkingDescLow;
    case 'medium':
      return dict.thinkingDescMedium;
    case 'high':
      return dict.thinkingDescHigh;
    case 'xhigh':
      return dict.thinkingDescXHigh;
    case 'max':
      return dict.thinkingDescMax;
    case 'ultra':
      return dict.thinkingDescUltra;
    default:
      return dict.thinkingDescMedium;
  }
}

/** Friendly recovery copy for the pi/provider failures users can act on. */
export function piFailureText(message: string, dict: Dict): string | undefined {
  if (/Could not find (?:the pi CLI|a pi runtime)|PI_BIN (?:command was not found|does not point)|Failed to start pi/i.test(message)) {
    return dict.errPiMissing;
  }
  if (/\b(?:401|403)\b|invalid api key|incorrect api key|unauthorized|authentication (?:failed|error)|invalid_api_key/i.test(message)) {
    return dict.errPiAuth;
  }
  if (/(?:offline|network(?: error)?|fetch failed|ENOTFOUND|ECONNREFUSED|ECONNRESET|ETIMEDOUT|socket hang up)/i.test(message)) {
    return dict.errPiNetwork;
  }
  return undefined;
}
