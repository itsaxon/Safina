(() => {
  'use strict';

  /* Interface text in English, Japanese and Chinese. Titles set in dots, section names, model names,
   * work titles and prompts stay as they are. Each entry is [en, ja, zh]; {name} is filled from vars or
   * from the values passed to t(). Elements carry data-i18n="key" (inner HTML) and
   * data-i18n-attr="attr:key,attr:key". Anything drawn by script listens for the realmedia:lang event. */
  const D = {
    canvasFit: ['Fit image', '画像全体を表示', '显示全图'],
    canvasFill: ['Fill canvas', '画面いっぱいに表示', '铺满画布'],
    resetDraft: ['Reset', 'リセット', '重置'],
    estimate: ['Est.', '見積もり', '预计'],
    attachChat: ['Attach to chat', 'チャットに添付', '添加到对话'],
    // home
    index: ['Index', 'トップ', '首页'],
    live: ['Live', '公開中', '开放中'],
    soon: ['Soon', '準備中', '筹备中'],
    section: ['Section', 'セクション', '版块'],
    enter: ['Enter', '開く', '进入'],
    status: ['Status', '状態', '状态'],
    works: ['{count} works', '{count} 作品', '{count} 件作品'],
    worksUnit: ['works', '作品', '件作品'],
    worksGo: ['{count} works <i>→</i>', '{count} 作品を見る <i>→</i>', '查看 {count} 件作品 <i>→</i>'],
    promptDesc: ['Images with their full prompts. Copy one, paste it into your generator.',
      '画像と、それを作ったプロンプトのすべて。コピーして、お使いの生成ツールに貼り付けるだけ。',
      '每张图都附完整提示词。复制下来，粘贴到你的生图工具里。'],
    promptEmpty: ['No prompt has been entered for this work yet.', 'この作品のプロンプトはまだ入力されていません。', '这件作品还没有录入提示词。'],
    empty: ['Empty', '空き', '空'],
    otherDesc: ['Notes, experiments and everything else.', 'メモ、実験、そのほかいろいろ。', '笔记、实验，以及其他一切。'],
    inPrepGo: ['In preparation <i>→</i>', '準備中 <i>→</i>', '筹备中 <i>→</i>'],

    // prompt
    masonry: ['Masonry', 'メイソンリー', '瀑布流'],
    rows: ['Rows', '行', '横排'],
    layoutAria: ['{name} layout', 'レイアウト：{name}', '{name}布局'],
    small: ['Small', '小', '小'],
    medium: ['Medium', '中', '中'],
    large: ['Large', '大', '大'],
    sizeAria: ['{name} size', 'サイズ：{name}', '{name}尺寸'],
    category: ['Category', 'カテゴリー', '分类'],
    catAll: ['All', 'すべて', '全部'],
    catOther: ['Other', 'その他', '其他'],
    catPortrait: ['Portrait', 'ポートレート', '人像'],
    catAnime: ['Anime', 'アニメ', '动漫'],
    catPoster: ['Poster', 'ポスター', '海报'],
    catNsfw: ['NSFW', 'NSFW', 'NSFW'],
    catFeian: ['Outtakes', 'ボツ案', '废案'],
    ageTitle: ['Adults only', '成人向け', '仅限成年人'],
    ageText: ['This category contains sexually suggestive images. Please confirm you are 18 or older to continue.', 'このカテゴリーには性的な表現を含む画像があります。18歳以上の方のみご覧いただけます。', '此分类包含性感、成人向的图片，仅限年满 18 岁的用户查看。'],
    ageYes: ['I am 18 or older', '18歳以上です', '我已满 18 岁'],
    ageNo: ['Go back', '戻る', '返回'],
    catAria: ['{name}, {count} works', '{name}、{count} 作品', '{name}，{count} 件作品'],
    foot: ['© {year} {site} / All images AI-generated', '© {year} {site} / 画像はすべて AI 生成', '© {year} {site} / 所有图片均由 AI 生成'],
    follow: ['Follow {handle} on X ↗', 'X で {handle} をフォロー ↗', '在 X 上关注 {handle} ↗'],
    legal: ['Terms &amp; Privacy', '規約・プライバシー', '条款与隐私'],
    'tag.Portrait': ['Portrait', 'ポートレート', '人像'],
    'tag.AI Art': ['AI Art', 'AI アート', 'AI 艺术'],
    copy: ['Copy', 'コピー', '复制'],
    copied: ['Copied', 'コピー済み', '已复制'],
    copyPrompt: ['Copy prompt', 'プロンプトをコピー', '复制提示词'],
    showPrompt: ['Show prompt', 'プロンプトを表示', '显示提示词'],
    hidePrompt: ['Hide prompt', 'プロンプトを隠す', '收起提示词'],
    copyPromptOf: ['Copy prompt of {title}', '{title} のプロンプトをコピー', '复制 {title} 的提示词'],
    copyNeg: ['Copy negative prompt', 'ネガティブプロンプトをコピー', '复制反向提示词'],
    openWork: ['Open No.{no} {title}', 'No.{no} {title} を開く', '打开 No.{no} {title}'],
    negative: ['Negative', 'ネガティブ', '反向提示词'],
    copyLink: ['Copy link', 'リンクをコピー', '复制链接'],
    useIt: ['Generate with it →', 'このプロンプトで生成 →', '用它生成 →'],
    genNow: ['Generate now', '今すぐ生成', '现在生成'],
    keysLine: ['<kbd>←</kbd><kbd>→</kbd> BROWSE / <kbd>C</kbd> COPY / <kbd>ESC</kbd> CLOSE',
      '<kbd>←</kbd><kbd>→</kbd> 移動 // <kbd>C</kbd> コピー // <kbd>ESC</kbd> 閉じる',
      '<kbd>←</kbd><kbd>→</kbd> 切换 // <kbd>C</kbd> 复制 // <kbd>ESC</kbd> 关闭'],
    prev: ['Previous', '前へ', '上一张'],
    next: ['Next', '次へ', '下一张'],
    // renders of one prompt (works.js shots): counter, thumbnails and up/down switching
    shotLabel: ['Render {n} of {total}', 'レンダー {n} / {total}', '第 {n} 张 / 共 {total} 张'],
    shotPrev: ['Previous render', '前のレンダー', '上一张渲染'],
    shotNext: ['Next render', '次のレンダー', '下一张渲染'],
    shotView: ['View render {n}', 'レンダー {n} を表示', '查看第 {n} 张'],
    shotGroup: ['Renders', 'レンダー', '渲染'],
    backToTop: ['Back to top', 'トップへ戻る', '回到顶部'],
    close: ['Close', '閉じる', '关闭'],
    'meta.Date': ['Date', '日付', '日期'],
    'meta.Model': ['Model', 'モデル', '模型'],
    promptCopied: ['Prompt copied', 'プロンプトをコピーしました', '已复制提示词'],
    negCopied: ['Negative prompt copied', 'ネガティブプロンプトをコピーしました', '已复制反向提示词'],
    linkCopied: ['Link copied', 'リンクをコピーしました', '已复制链接'],
    copyFailed: ['Copy failed — select the text and copy it manually', 'コピーできませんでした。テキストを選択して手動でコピーしてください', '复制失败，请选中文字手动复制'],

    // generate
    back: ['Back', '戻る', '返回'],

    // generate workbench
    genNew: ['New', '新規', '新建'],
    genComposerAria: ['Prompt composer', 'プロンプト入力', '提示词输入'],
    genJobs: ['Jobs', '生成状況', '生成任务'],
    genSheet: ['Generated images', '生成画像', '生成结果'],
    genRefs: ['Refs', '参照', '引文'],
    genRefsAria: ['Site works', 'サイト作品', '站内作品'],
    genFill: ['Fill prompt', '入力欄へ', '填入提示词'],
    genLightbox: ['Lightbox', 'ライトボックス', '大图'],
    genStatusRun: ['Running', '実行', '运行'],
    genStatusQueue: ['Queued', '待機', '排队'],
    genCompose: ['Compose', '作成', '创作'],
    genShortcut: ['⌘/Ctrl + Enter', '⌘/Ctrl + Enter', '⌘/Ctrl + Enter'],
    genModel: ['Model', 'モデル', '模型'],
    genSize: ['Size', 'サイズ', '尺寸'],
    genPrompt: ['Prompt', 'プロンプト', '提示词'],
    genPromptPh: ['Describe the image you want to create...', '画像の内容を書いてください...', '描述你想创作的画面...'],
    genPaste: ['Paste', '貼り付け', '粘贴'],
    genFromWork: ['Browse gallery', '作品を見る', '浏览作品'],
    genNegative: ['Negative prompt', 'ネガティブプロンプト', '反向提示词'],
    genOptional: ['Optional', '任意', '可选'],
    genNegativePh: ['What to keep out', '避けたい要素', '不想出现的元素'],
    genAdvanced: ['Advanced', '詳細設定', '高级设置'],
    genAdvancedHint: ['This model has no extra options.', 'このモデルに追加設定はありません。', '当前模型没有额外可调项。'],
    genRatio: ['Aspect ratio', 'アスペクト比', '画面比例'],
    genTier: ['Resolution', '解像度', '分辨率'],
    genQuality: ['Quality', '品質', '画质'],
    genComplexity: ['Complexity', '複雑度', '复杂度'],
    genOutputFormat: ['Output format', '出力形式', '输出格式'],
    genBackground: ['Background', '背景', '背景'],
    genModeration: ['Moderation', 'モデレーション', '内容审核'],
    genInputFidelity: ['Input fidelity', '参照忠実度', '参考保真度'],
    genOptAuto: ['Auto', '自動', '自动'],
    genOptCustom: ['Custom', 'カスタム', '自定义'],
    genCustomSize: ['Custom size', 'カスタムサイズ', '自定义尺寸'],
    genWidth: ['Width', '幅', '宽'],
    genHeight: ['Height', '高さ', '高'],
    genOptDefault: ['Default', '既定', '默认'],
    genOptLow: ['Low', '低', '低'],
    genOptMedium: ['Medium', '中', '中'],
    genOptHigh: ['High', '高', '高'],
    genOptXhigh: ['Extra high', '特高', '极高'],
    genOptMax: ['Max', '最大', '最高'],
    genOptTransparent: ['Transparent', '透過', '透明'],
    genOptOpaque: ['Opaque', '不透明', '不透明'],
    genCount: ['Count', '枚数', '张数'],
    genCountRow: ['Count', '枚数', '生成张数'],
    genCountMinus: ['One fewer', '1枚減らす', '减少一张'],
    genCountPlus: ['One more', '1枚増やす', '增加一张'],
    genCostUnknown: ['Price unavailable', '料金未設定', '暂无报价'],
    genCostTotal: ['Estimated total', '合計見込み', '预计合计'],
    genOpenAiBalance: ['Used/Balance', '使用済/残高', '已用/余额'],
    genBalance: ['Balance', '残高', '余额'],
    genUsed: ['Used', '使用済', '已用'],
    genSubmit: ['Generate', '生成', '生成'],
    genRedraw: ['Redraw', '再生成', '重绘'],
    genToVideo: ['To video', '動画にする', '转视频'],
    genOptimize: ['AI Optimize', 'AI 最適化', 'AI 优化'],
    genHistory: ['History', '履歴', '历史记录'],
    genHistoryEmpty: ['No images yet', 'まだ画像がありません', '还没有图片'],
    genBatch: ['Generated batch', '生成結果', '本次生成'],
    genModelTitle: ['Model', 'モデル', '生成模型'],
    genModelSettings: ['Image model settings', '画像モデル設定', '图像模型设置'],
    genSettings: ['Generation settings', '生成設定', '生成设置'],
    genClear: ['Clear', 'クリア', '清空'],
    genTranslate: ['Translate', '翻訳', '翻译'],
    genInspire: ['Inspiration', 'インスピレーション', '灵感词'],
    genAddNegative: ['Add negative prompt', 'ネガティブプロンプトを追加', '添加负面提示词'],
    genNegativeUnsupported: ['This model does not support negative prompts.', 'このモデルはネガティブプロンプトに対応していません。', '当前模型不支持反向提示词。'],
    genElapsed: ['Elapsed', '所要時間', '耗时'],
    genEstCost: ['Est. cost', '見積もり', '预估费用'],
    genSubmitNow: ['Generate now', '今すぐ生成', '立即生成'],
    genAdvancedNote: ['More generation parameters', 'その他の生成設定', '更多生成参数'],
    genInpaint: ['Inpaint', '部分再描画', '局部重绘'],
    genUpscale: ['Upscale', '高解像度化', '超分高清'],
    genVariant: ['Variation', 'バリエーション', '变体'],
    genDownloadShort: ['Download', 'ダウンロード', '下载'],
    genExpand: ['Expand', '拡大', '扩展'],
    genAddRef: ['Use as reference', '参考画像に追加', '设为参考图'],
    genRefAdd: ['Reference', '参考画像', '参考图'],
    genRefHint: ['Drag or click to add reference images (up to {max})', 'ドラッグまたはクリックで参考画像を追加（最大 {max} 枚）', '点击或拖入参考图（最多 {max} 张）'],
    genRefRequiredHint: ['{max} reference image required', '参考画像が {max} 枚必要です', '需要 {max} 张参考图'],
    genRefClear: ['Clear', 'クリア', '清空'],
    genRefFull: ['Up to {max} reference images supported', '参考画像は最大 {max} 枚までです', '最多支持 {max} 张参考图'],
    genRefAdded: ['Added to references ({count}/{max})', '参考画像に追加しました（{count}/{max}）', '已添加到参考图（{count}/{max}）'],
    genRefInvalid: ['Unsupported image format or file too large', '非対応の形式またはサイズ超過です', '仅支持 PNG/JPG/WebP 且不超过 10MB'],
    zoomIn: ['Zoom in', '拡大', '放大'],
    zoomOut: ['Zoom out', '縮小', '缩小'],
    zoomFit: ['Fit view', '全体表示', '适应'],
    genInpaintSoon: ['Inpainting is coming soon.', '部分再描画は近日対応します。', '局部重绘将在后续版本提供。'],
    genUpscaleSoon: ['Upscaling is coming soon.', '高解像度化は近日対応します。', '超分高清将在后续版本提供。'],
    genTranslateSoon: ['Translation is coming soon.', '翻訳は近日対応します。', '翻译将在后续版本提供。'],
    genInspireSoon: ['Inspiration is coming soon.', 'インスピレーションは近日対応します。', '灵感词将在后续版本提供。'],
    genOptimizeSoon: ['Prompt optimization is coming soon.', 'プロンプト最適化は近日対応します。', '提示词优化将在后续版本提供。'],
    genToVideoSoon: ['Image-to-video is coming soon.', '画像から動画への変換は近日対応します。', '转视频将在后续版本提供。'],
    genCopyShort: ['Copy', 'コピー', '复制'],
    genFullscreen: ['View full size', '拡大表示', '查看大图'],
    genCancel: ['Cancel', 'キャンセル', '取消'],
    genDelete: ['Delete', '削除', '删除'],
    genDeleteConfirm: ['Remove this image from generation history? Originals saved on disk are kept.', 'ブラウザーの履歴からこの画像を削除しますか？保存済みの元画像は残ります。', '移除这张图片并保留本地原图？'],
    genSync: ['Save to gallery', 'ギャラリーに保存', '保存到图库'],
    genSyncing: ['Saving…', '保存中…', '保存中…'],
    genSynced: ['In gallery #{id}', 'ギャラリー #{id}', '已在图库 #{id}'],
    genSyncDone: ['Saved to gallery as #{id}.', '作品 {id} を保存しました。', '已保存到图库，编号 {id}。'],
    genSyncHint: ['Save the image and prompt locally', '画像とプロンプトを保存', '将图片和提示词保存在本机'],
    genSyncStale: ['Original expired — cannot sync', '元画像が期限切れのため同期できません', '原图已过期，无法同步'],
    genSyncFail: ['Sync failed', '同期に失敗しました', '同步失败'],
    genCopyImage: ['Copy image', '画像をコピー', '复制图片'],
    genCopyDone: ['Image copied to the clipboard.', '画像をクリップボードにコピーしました。', '已复制图片到剪贴板。'],
    genCopyFail: ['Could not copy the image.', '画像をコピーできませんでした。', '复制图片失败。'],
    genAutoSaveFailed: ['Could not add to the gallery. Open the image to retry.', '自動保存に失敗しました。画像を開いて再試行してください。', '未能自动入库，可打开图片重试。'],
    genOutput: ['Output', '出力', '出图'],
    genIdle: ['Idle', '待機', '空闲'],
    genIdleHint: ['Write a prompt, set the size, then generate.', 'プロンプトを書いてサイズを選び、生成してください。', '写好提示词、选好尺寸，然后生成。'],
    genStarting: ['Submitting', '送信中', '正在提交'],
    genQueued: ['Queued', '待機中', '排队中'],
    genRunning: ['Generating', '生成中', '生成中'],
    genCanceling: ['Canceling', 'キャンセル中', '正在取消'],
    genPartial: ['Some images were not generated. Retry the missing images?', '一部の画像が生成されませんでした。不足分を再試行しますか？', '部分图片未生成，可重试补齐。'],
    genRunningHint: ['Rendering takes a moment.', '生成には少し時間がかかります。', '生成需要一点时间。'],
    genProgress: ['Render progress', '生成の進行状況', '生成进度'],
    genDone: ['Done', '完了', '完成'],
    genFailed: ['Failed', '失敗', '失败'],
    genRetry: ['Retry', '再試行', '重试'],
    genImageAlt: ['Generated image', '生成された画像', '生成的图片'],
    genDownload: ['Download original', '元画像をダウンロード', '下载原图'],
    genCopyPrompt: ['Copy prompt', 'プロンプトをコピー', '复制提示词'],
    genAgain: ['Generate one more', 'もう1枚生成', '再生成一张'],
    genTime: ['Time', '所要時間', '用时'],
    genCost: ['Cost', 'コスト', '费用'],
    genStorageError: ['Generation history unavailable. Check storage space and permissions.', 'ブラウザーの保存容量と権限を確認してください。', '无法读写生成历史，请检查存储空间和权限。'],
    genStart: ['Start with a prompt', 'プロンプトから始めよう', '从一句描述开始创作'],
    genCreated: ['Created', '生成日時', '生成时间'],
    genPreviewOnly: ['Download preview', 'プレビューを保存', '下载预览图'],
    genUnavailable: ['Image unavailable', '画像がありません', '图片不可用'],
    errKeyMissing: ['Add an API key in Settings before generating images.',
      '設定で API キーを追加してください。',
      '请先在设置中配置图像模型的 API 密钥。'],
    errAuth: ['The key was rejected. Check it and try again.', 'キーが拒否されました。確認して再試行してください。', 'API 密钥无效，请检查后重试。'],
    errQuota: ['The account has no quota left.', 'アカウントの利用枠が残っていません。', '账户额度已用完。'],
    errBlocked: ['The model declined this prompt. Try rephrasing it.', 'モデルがこのプロンプトを拒否しました。表現を変えてお試しください。', '模型拒绝了这个提示词，换个说法试试。'],
    errTimeout: ['The provider timed out. Try again.', 'プロバイダーがタイムアウトしました。もう一度お試しください。', '提供商响应超时，请重试。'],
    errRate: ['Too many requests. Wait a moment, then try again.', 'リクエストが集中しています。少し待ってから再試行してください。', '请求太频繁，稍等片刻再试。'],
    errSpend: ['This session has reached its spend limit.', 'このセッションの利用上限に達しました。', '本次会话已达花费上限。'],
    errProvider: ['The provider returned an error. Try again.', 'プロバイダーでエラーが発生しました。もう一度お試しください。', '提供商返回错误，请重试。'],
    errBadRequest: ['The request was rejected. Check the settings and try again.', 'リクエストが拒否されました。設定を確認して再試行してください。', '请求被拒绝了，请检查设置后重试。'],

    // viewer reference + download labels
    ref: ['Reference', '参考画像', '参考图'],
    viewRef: ['View reference image', '参考画像を見る', '查看参考图'],
    download: ['Download', 'ダウンロード', '下载'],

    // generation failures; the server stores the English text, matched in failText()
    genFailedRefund: ['Generation failed. Points refunded.', '生成に失敗しました。ポイントは返還済みです。', '生成失败，点数已退回。'],
    failedShort: ['Failed. Points refunded.', '失敗しました。ポイントは返還済みです。', '失败，点数已退回。'],
    declined: ['The model declined this prompt. Points refunded.', 'モデルがこのプロンプトを拒否しました。ポイントは返還済みです。', '模型拒绝了这个提示词，点数已退回。'],
    overCap: ['This model is not available at this price right now. Points refunded. Try again later or pick another model.',
      'このモデルは現在この価格では利用できません。ポイントは返還済みです。時間をおくか、別のモデルをお試しください。',
      '这个模型目前无法按此价格使用，点数已退回。请稍后再试，或换一个模型。'],
    tempOff: ['Generation is temporarily unavailable. Points refunded.', '生成は一時的に利用できません。ポイントは返還済みです。', '生成暂时不可用，点数已退回。'],
    refundedSuffix: [' Points refunded.', ' ポイントは返還済みです。', ' 点数已退回。'],

    // server error codes (worker fail()); English keeps the server's own message
    'err.bad_email': ['', '正しいメールアドレスを入力してください。', '请输入有效的邮箱地址。'],
    'err.too_many_links': ['', 'ログインメールの送信回数が上限に達しました。1時間後にもう一度お試しください。', '登录邮件发送次数过多，请一小时后再试。'],
    'err.mail_failed': ['', 'メールを送信できませんでした。しばらくしてからもう一度お試しください。', '邮件发送失败，请稍后再试。'],
    'err.bad_token': ['', 'このログインリンクは無効、期限切れ、または使用済みです。', '这个登录链接无效、已过期或已被使用。'],
    'err.signed_out': ['', '先にログインしてください。', '请先登录。'],
    'err.empty_prompt': ['', '先にプロンプトを入力してください。', '请先写提示词。'],
    'err.long_prompt': ['', 'プロンプトは {n} 文字までです。', '提示词最多 {n} 个字符。'],
    'err.bad_spec': ['', 'このモデルはそのサイズに対応していません。', '这个模型不支持这个尺寸。'],
    'err.generation_off': ['', '生成機能はまだ準備できていません。', '生图功能尚未开通。'],
    'err.too_many_open': ['', '同時に生成できるのは {n} 枚までです。', '最多同时生成 {n} 张。'],
    'err.no_points': ['', 'ポイントが足りません。ポイントを購入してください。', '点数不足，请购买点数包。'],
    'err.payments_off': ['', '決済はまだ準備できていません。', '支付尚未开通。'],
    'err.stripe_error': ['', '決済サービスでエラーが発生しました。しばらくしてからもう一度お試しください。', '支付服务出错，请稍后再试。'],
    'err.offline': ['', '現在、生成ツールはオフラインです。', '生图服务暂时离线。'],

    // other
    inPrep: ['In preparation.', '準備中です。', '筹备中。'],
    comingSoon: ['Coming soon', '近日公開', '即将上线'],

    // the switch itself
    language: ['Language', '言語', '语言'],
  };

  const LANGS = ['en', 'ja', 'zh'];
  const HTML_LANG = { en: 'en', ja: 'ja', zh: 'zh-Hans' };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const saved = (() => { try { return JSON.parse(localStorage.getItem('realmedia.lang')); } catch (_) { return null; } })();
  const guess = (navigator.languages || [navigator.language || 'en']).map((l) => String(l).slice(0, 2).toLowerCase()).find((l) => LANGS.includes(l));
  let lang = LANGS.includes(saved) ? saved : guess || 'en';
  const vars = {};

  // {name} placeholders are escaped; the dictionary text itself may hold markup
  function t(key, v = {}) {
    const row = D[key];
    let s = row ? (row[LANGS.indexOf(lang)] || row[0]) : key;
    return s.replace(/\{(\w+)\}/g, (m, k) => (k in v ? esc(v[k]) : k in vars ? esc(vars[k]) : m));
  }
  // plain text for textContent, toasts and attributes
  const tx = (key, v) => {
    const el = document.createElement('i');
    el.innerHTML = t(key, v);
    return el.textContent;
  };
  const has = (key) => key in D;

  function apply(root = document) {
    document.documentElement.lang = HTML_LANG[lang];
    root.querySelectorAll('[data-i18n]').forEach((el) => {
      const html = t(el.dataset.i18n);
      if (el.innerHTML !== html) el.innerHTML = html;
    });
    root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
      el.dataset.i18nAttr.split(',').forEach((pair) => {
        const [attr, key] = pair.split(':');
        el.setAttribute(attr, tx(key));
      });
    });
  }

  // server errors arrive with a code; generation failures arrive as the stored English sentence
  function errText(code, msg) {
    if (lang === 'en' || !has(`err.${code}`)) return msg;
    return tx(`err.${code}`, { n: (String(msg).match(/\d+/) || [''])[0] });
  }
  const FAIL = {
    'Generation failed. Points refunded.': 'genFailedRefund',
    'Failed. Points refunded.': 'failedShort',
    'The model declined this prompt. Points refunded.': 'declined',
    'This model is not available at this price right now. Points refunded. Try again later or pick another model.': 'overCap',
    'Generation is temporarily unavailable. Points refunded.': 'tempOff',
  };
  function failText(msg) {
    if (!msg) return tx('failedShort');
    if (FAIL[msg]) return tx(FAIL[msg]);
    const tail = ' Points refunded.';
    return msg.endsWith(tail) ? msg.slice(0, -tail.length) + tx('refundedSuffix') : msg;
  }

  window.REAL_MEDIA_I18N = {
    LANGS,
    get lang() { return lang; },
    vars,
    t, tx, has, apply, errText, failText,
    // the English tagline and intro live in data.js
    setEn(key, text) { if (D[key] && text) D[key][0] = text; },
    set(next) {
      if (!LANGS.includes(next) || next === lang) return false;
      lang = next;
      try { localStorage.setItem('realmedia.lang', JSON.stringify(lang)); } catch (_) { /* private mode */ }
      apply();
      document.dispatchEvent(new CustomEvent('realmedia:lang', { detail: lang }));
      return true;
    },
  };
  document.documentElement.lang = HTML_LANG[lang];
})();
