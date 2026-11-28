import type { SiteCopy } from './index';
import { formatPrice } from './prices';

/**
 * Simplified Chinese site copy. Terminology follows the app's own catalog
 * (`@myelin/editor/i18n/messages/zh-Hans`): 画布, 笔记, 页面框, 资料库.
 */
const zhHans: SiteCopy = {
  meta: {
    title: 'Myelin Notes：手写、输入与 PDF 合一的本地优先笔记应用',
    description:
      'Myelin Notes 是一款原生、本地优先的笔记应用，支持 Mac、Windows 与 Linux，iPhone、iPad 与 Android 版本正在内测：在同一块画布上，手写、文字、PDF、图片与音频共处于一则笔记中，全部保存在你自己的设备上。个人使用完全免费。',
  },

  topbar: {
    nav: '站点',
    download: '下载',
    language: '语言',
    beta: '测试版',
    betaNote: 'Myelin Notes 目前处于测试阶段，价格方案可能会调整。',
  },

  sceneLabels: {
    ink: 'PDF',
    'audio-search': '音频与搜索',
    sync: '同步与协作',
    'local-first': '本地优先',
    import: '导入',
    download: '下载',
  },
  faqKicker: '常见问题',

  hero: {
    eyebrow: 'Myelin Notes · 本地优先的笔记应用',
    headline: '手写、打字与 PDF，都在同一则笔记',
    headlineMark: '都在同一则笔记',
    subheadline:
      'Myelin Notes 是一款原生、本地优先的笔记应用：在同一块画布上，笔迹、富文本、PDF、图片与音频共处一处。你的笔记留在自己的设备上，同时仍可与他人实时协作编辑，无需任何服务器。',
    trustLine: '个人使用免费 · 无需账号 · 你的笔记永不被付费墙锁住',
    ctaPrimary: '下载',
    ctaSecondary: '在浏览器中试用',
  },

  tryIt: {
    title: '在浏览器中试用 Myelin Notes',
    description:
      '一块 Myelin 画布，可直接在浏览器中绘画、书写和打字，内容保存在此浏览器中。下载应用即可使用全部功能。',
    badge: '网页版功能有限',
    limited:
      '这是功能有限的网页预览版。应用还提供笔记库、搜索、录音、PDF 导出和同步。',
  },

  ink: {
    pdfHeading: '直接在 PDF 上书写批注',
    pdfBody:
      '把 PDF 拖到画布上，用与其他内容相同的笔迹批注：圈出公式、高亮某一行、在页边随手涂写。完成后，可以把带批注的 PDF 导出。',
  },

  audioSearch: {
    heading: '录下来，转成文字。在画布上找得到',
    audioBody:
      '在画布上录下课堂或会议。内置的 Whisper base 模型在本地设备上完成转写，让你无需上传音频就能查找转写内容。Pro 提供更准确的模型。',
    searchBody:
      '在资料库中搜索笔记标题、标签、已保存文字和音频转写内容；也可以在打开的画布中查找。',
  },

  importing: {
    heading: '把旧笔记一起带过来',
    body: '从其他应用导入你的笔记',
    sources: [
      {
        id: 'goodnotes',
        label: '从 Goodnotes 导入',
        detail: '把 Goodnotes 的内容导出为 PDF 压缩包后导入。',
      },
      {
        id: 'onenote',
        label: '从 OneNote 导入',
        detail: '从 .onepkg 笔记本或 .one 分区导入 OneNote 的内容。',
      },
      {
        id: 'obsidian',
        label: '从 Obsidian 导入',
        detail: '直接从 vault 文件夹导入 Obsidian 的内容。',
      },
      {
        id: 'notion',
        label: '从 Notion 导入',
        detail: '把 Notion 的内容导出为 Markdown 与 CSV 后导入。',
      },
    ],
  },

  localFirst: {
    heading: '一切都留在你自己的电脑上',
    lede: '你的笔记就是自己硬盘上的普通文件，Myelin 可以离线使用。',
    bullets: [
      '你的笔记是硬盘上的普通文件，采用开放、无冲突的格式（Yjs）。任何内容都不会被锁定。',
      '除同步外，所有功能都能离线使用，也无需账号。',
      '使用 Pro，即可自带 AI：模型通过本地 MCP 服务器接入，而不是我们替你选定的某个云服务。',
      '可从 Obsidian 或 GoodNotes 导入，导出为 PDF、图片或 JSON，并在 GitHub 上阅读每一行源码。',
    ],
  },

  sync: {
    heading: '在你的设备之间直接同步',
    kicker:
      '实时编辑通常意味着由服务器保管你的笔记。Myelin 选择让设备之间直接连接。',
    tiers: [
      {
        badge: '现已支持',
        live: true,
        title: '实时同步',
        body: '打开同一则笔记的两台设备会自动找到彼此，随后通过两端之间直连的加密 QUIC 连接（iroh）同步编辑。',
      },
      {
        badge: '现已支持',
        live: true,
        title: 'GitHub 或 Google Drive 同步',
        body: '在每台设备上登录 GitHub 或 Google Drive，并选择同一个仓库或文件夹，工作区就会在设备之间同步。',
      },
      {
        badge: '即将推出',
        title: '邀请协作',
        body: '无需交出整个仓库，就能邀请他人加入单则笔记，并以所有者、编辑者和查看者的角色决定对方可以做什么。',
      },
    ],
  },

  download: {
    body: '提供简体中文、英文、西班牙文、法文与土耳其文版本。',
    cta: '下载 Myelin Notes',
    platforms: [
      {
        key: 'mac',
        name: 'macOS',
        label: '下载 macOS 版',
        sub: 'macOS 10.15 及以上',
      },
      {
        key: 'windows',
        name: 'Windows',
        label: '下载 Windows 版',
        sub: 'Windows 10 及以上',
      },
      {
        key: 'linux',
        name: 'Linux',
        label: '下载 Linux 版',
        sub: 'AppImage',
      },
      {
        key: 'ios',
        name: 'iOS',
        label: '下载 iOS 版',
        sub: 'iPhone 与 iPad',
      },
      {
        key: 'android',
        name: 'Android',
        label: '下载 Android 版',
        sub: '手机与平板',
      },
    ],
    comingSoon: '内测中',
    mobileBadge:
      'iPhone、iPad 与 Android 版本正在内测：同样的笔记，而不是功能缩水的阅读器',
    waitlist: {
      note: '移动版上线时收到邮件通知。',
      emailLabel: '邮箱',
      submit: '通知我',
      sending: '正在添加…',
      joined: '你已加入名单。移动版上线时我们会发邮件通知你。',
      failed: '添加失败，请重试。',
    },
    faqTitle: '常见问题',
    faqMarkdown: `# 常见问题

## 真的免费吗？

是的。免费版供个人使用，没有时间限制，几乎包含所有功能。Myelin Notes Pro 为一次性购买，价格 ${formatPrice('zh-hans', 'pro')}，学生 ${formatPrice('zh-hans', 'student')}，增加通过 MCP 连接的 AI 智能体、代码运行、手写识别和更高的上限。你的笔记永不被付费墙锁住。

## 我的笔记保存在哪里？

保存在本地，就是你设备上的文件。开启同步后，你自己的 GitHub 仓库或 Google Drive 文件夹里也会有一份副本。

## 需要注册账号吗？

不需要。Myelin Notes 完全没有账号系统：下载、打开，笔记就在你的硬盘上。只有在开启同步时才需要登录 GitHub 或 Google，而那是你在他们那里的账号，不是与我们之间的。

## 如何在设备之间同步笔记？

打开设置，选择 GitHub 或 Google Drive 并登录。使用 GitHub 时，选择一个仓库和分支；使用 Google Drive 时，选择一个文件夹名称。然后在其他设备上做同样的操作，选择同一个仓库或文件夹。笔记直接在应用与 GitHub 或 Google 之间传输，从不经过 Myelin 的服务器。

## 它是开源的吗？

并不完全是。源码是公开的，任何人都可以阅读，核实这个应用如何处理笔记；个人使用及其他非商业用途均免费。它采用 PolyForm Strict 1.0.0 许可，也就是说你不能再分发它，也不能发布修改版本，商业用途需要另行取得许可。

## 可以和别人协作吗？

目前只能通过共享整个工作区来实现。两台设备同步同一个工作区并打开同一篇笔记时，双方可以同时编辑，并实时看到对方的修改。不需要 Myelin 账号。这适合你自己的多台设备，或是你愿意与之共享整个工作区的人。与他人共享单个笔记本并设置权限的功能将在 v1.0 中实现。

## 可以从别的应用导入吗？

可以。Myelin 支持导入 Obsidian vault、OneNote 的 .onepkg 笔记本或 .one 分区、导出为 PDF 的 Goodnotes 文件夹，以及零散的 Markdown、PDF、Jupyter Notebook、图片与视频，还有从 Myelin 自身导出的工作区文件夹。Notion 的内容可以通过它自己的 Markdown 与 CSV 导出导入，由文件导入器读取；能保留页面层级的专用 Notion 导入器已列入计划。

## 离线能用吗？

完全可以。编辑、全文与语义搜索、手写识别、音频转写、PDF 批注以及导出，全部在你自己的设备上运行，因此断网后应用的表现完全一致。只有 GitHub 同步、Google Drive 同步和实时同步需要网络，而且都是可选的。

## iPhone、iPad 和 Android 上如何？

正在内测。目前 Myelin Notes 已在 Mac、Windows 与 Linux 上公开发布。移动版正在内测中，并且是原生应用而不是功能缩水的阅读器：笔记、画布和同步都与桌面版一致，iPad 上支持 Apple Pencil，Android 上支持 S Pen 或主动式触控笔。
`,
  },

  features: {
    meta: {
      title: '功能 | Myelin Notes',
      description:
        'Myelin Notes 的全部功能：手写时自动规整的形状、直尺与笔预设，PDF 引用与锚定笔迹，支持 Mermaid 图表的页面，通过本地 MCP 连接的 AI 智能体，以及更多。',
    },
    eyebrow: '功能',
    headline: 'Myelin Notes 能做的一切',
    subheadline:
      '首页展示的是全貌，这里讲的是细节：无需服务器的实时同步、笔记始终固定在页面上的 PDF、纸张做不到的笔工具，以及 Pro 提供的 AI 智能体和可直接运行的代码。',
    jumpNav: '章节',
    sections: {
      handwriting: {
        label: '手写',
        heading: '像真笔一样书写，还有纸上做不到的技巧',
        lede: '用触控笔、手指或鼠标书写。想要笔直的地方，Myelin 帮你拉直；你的字迹，仍然是你的字迹。',
        details: [
          '支持压感的笔，防抖强度可调，线条更稳',
          '防误触，以及决定手指用途的“手写笔”或“触摸”模式',
          '按下笔侧按钮切换到橡皮擦，可立即切换，也可在抬笔后切换',
          '整笔擦除的橡皮擦，或只擦触碰部分的精细橡皮擦',
          '矩形或套索选择，然后移动、复制、锁定或调整层级',
          '自定义颜色保存一次即可反复使用，文字可选用你喜欢的字体',
          'Pro 可搜索你手写的文字，笔迹在设备上识别（暂不支持 Linux）',
        ],
      },
      pdfs: {
        label: 'PDF',
        heading: '不只是阅读，更能在 PDF 里工作',
        lede: '在与其他笔记同一张画布上批注、引用和重新排列 PDF，完成后导出结果。',
        details: [
          '完成后导出带批注的 PDF',
          '用页面导航跳转到任意一页',
          'PDF 可按“页面”排列，也可按“分栏”并排显示',
          '为 PDF 页面插上旗标，方便回看',
          '用画布搜索查找 PDF 中的文字',
        ],
      },
      pages: {
        label: '页面',
        heading: '页面不只是用来放文字',
        lede: '页面框是画布上的富文本文档。输入 / 插入任何内容，或者直接用 Markdown 书写。',
        details: [
          '用 Markdown 快捷输入标题、列表、引用和格式',
          '待办清单、提示框和表格',
          '公式块，以及代码块（Pro 可运行）',
          '[[笔记链接]] 支持悬停预览，重命名笔记时自动更新',
          '嵌入图片、视频、YouTube 和链接卡片',
          '“页面”“分栏”或“连续”布局',
        ],
      },
      code: {
        label: '代码',
        heading: '笔记旁边就是你的 Notebook。',
        lede: '在页面里直接运行代码块，结果显示在画布上，从文本到表格和图表。也能把 Jupyter Notebook 一起带进来。',
        details: [
          'Python、JavaScript、TypeScript、Ruby、Bash、Go、Rust、C 和 C++',
          '在你的电脑上运行，使用你已安装的工具链',
          'pandas DataFrame 显示为表格，matplotlib 图形显示为图片',
          '导入 .ipynb Notebook，保留其中的 Markdown 和代码单元格',
        ],
      },
      canvas: {
        label: '画布',
        heading: '一张无限画布，也不会让你迷路',
        lede: '页面、PDF、图片、音频和笔迹可以放在任何位置，按一个键就能回到任意地点。',
        details: [
          '图片可以裁剪、旋转、锁定，并锚定到页面',
          '用摄像头拍照，直接放到画布上',
          '画布上任意位置都能放 LaTeX 公式块',
          '浅色或深色主题，也可跟随系统',
          '在设置中重新绑定快捷键',
        ],
      },
      sync: {
        label: '实时同步',
        heading: '一起书写，没有服务器保管你的笔记',
        lede: '在两台设备上打开同一则笔记，它们会直接相连。你在一台上写下的内容，会在另一台上同步出现。',
        details: [
          '打开同一则笔记的设备会自动找到彼此',
          '编辑内容通过端到端加密的 QUIC 连接（iroh）传输',
          '两台设备需要通过 GitHub 或 Google Drive 同步同一个工作区',
          '无需 Myelin 账号',
        ],
      },
      agents: {
        label: 'AI 智能体',
        heading: '用你自己的 AI，在你自己的电脑上',
        lede: 'Myelin 没有内置聊天机器人，而是运行一个本地 MCP 服务器，让你已经在用的 AI 应用读取你的笔记，并在你允许时写入。',
        details: [
          '服务器只监听 127.0.0.1，端口由你选择',
          '从设置中复制安装提示，即可连接你的智能体',
          '智能体可以读取笔记、链接、页面、PDF、图片、手写内容和画布截图',
          '在设置中开启“允许直接 MCP 写入”之前，写入始终关闭',
          '开启写入后，智能体可以创建笔记、页面、LaTeX 和笔迹，并编辑标签',
        ],
      },
      connect: {
        label: '查找与关联',
        heading: '你写下的一切，都找得到',
        lede: '音频、搜索和链接把笔记串在一起，上个月的想法也只需敲几下键盘。',
      },
      more: {
        label: '更多',
        heading: '你的文件，你的同步，你的语言',
        lede: '基础能力，一览无余。',
        details: [
          '笔记是你磁盘上的普通文件，采用开放格式（Yjs）',
          '完全离线可用，无需账号',
          '通过你自己的 GitHub 仓库或 Google Drive 文件夹在设备间同步',
          '从 Goodnotes、OneNote、Obsidian、Notion、Jupyter、Markdown 和 PDF 导入',
          '导出为 PDF、Markdown、Obsidian 仓库或工作区 JSON',
          '支持英语、西班牙语、法语、土耳其语和简体中文',
        ],
      },
    },
    clips: {
      shapes: {
        title: '形状自动规整',
        body: '随手画出矩形、椭圆、三角形或直线，然后让笔停住不动，它就会变成规整的形状。',
        alt: '用笔随手画出的形状在笔停住后变成规整的形状',
      },
      toolWheel: {
        title: '工具轮盘与笔预设',
        body: '右键单击，就在书写的位置打开工具和已保存笔的轮盘，不必再去工具栏。',
        alt: '工具轮盘在光标处打开，从中选取一支已保存的笔',
      },
      ruler: {
        title: '直尺',
        body: '打开直尺，拖动旋钮调到任意角度，沿着边缘画出笔直的线。',
        alt: '直尺转到 30 度，沿边缘画出的抖动笔画变得笔直',
      },
      lasso: {
        title: '写完再整理',
        body: '用套索圈住一段手写内容，拖到合适的位置，或拖动角点调整大小。选中单个手绘，用上方的手柄即可旋转。',
        alt: '用套索圈住手写内容，拖到标题下方并从角上缩小，再把箭头转向它',
      },
      pdfQuote: {
        title: '引用 PDF 内容',
        body: '在 PDF 中选中文字，选择“引用”，再点一下页面即可放入，并附带指回原处的链接。',
        alt: '在 PDF 中选中的一句话被引用到笔记里，成为链接回 PDF 的引用块',
      },
      pdfAnchor: {
        title: '笔记留在页面上',
        body: '写在 PDF 某一页上的内容会附着在那一页。移动 PDF 或更改版式时，笔记仍留在页面上原来的位置。用“锚定到页面”也可以这样固定图片和形状。',
        alt: '圈出并批注 PDF 第 2 页的公式，然后在它前面插入一页空白页，笔迹随所在页面下移',
      },
      slash: {
        title: '用 / 插入任何内容',
        body: '在页面中输入 /，即可插入标题、表格、提示框、公式和代码。mermaid 代码块会绘制成图表，“嵌入”可把链接变成视频或链接卡片。',
        alt: '通过 / 菜单插入代码块，其中的 mermaid 流程图渲染为图表，随后通过“嵌入”把 YouTube 链接变成视频卡片',
      },
      imageAnchor: {
        title: '图片随文字移动',
        body: '把图片锚定到页面，文字会为它让出位置。在上方输入文字时，图片会随之下移。',
        alt: '页面中的照片被锚定，文字为它让出位置，在上方输入时照片随之下移',
      },
      jupyter: {
        title: '导入 Jupyter Notebook',
        body: '导入 .ipynb 后，其中的 Markdown 和代码单元格会变成一个页面。运行单元格即可重新得到表格或图表，再用笔在旁边写下笔记。',
        alt: 'Jupyter Notebook 被导入为页面，pandas 单元格运行出表格，matplotlib 单元格运行出折线图，笔写下“launch week”并画箭头指向峰值',
      },
      canvasStyle: {
        title: '每个画布都有自己的样式',
        body: '选择网格、点阵、横线，或使用 Pro 设置你自己的图片，并设置颜色。每个画布可以单独设置，默认样式在设置中调整。',
        alt: '画布样式面板把背景改为横线，并选择暖色的纸张颜色',
      },
      flags: {
        title: '插上旗标，随时回看',
        body: '用旗标工具（B）插上旗标，选择“待办”“待复查”等类型，或自建类型。在画布上的旗标之间跳转，或打开“旗标”页面，在所有笔记中按类型筛选。',
        alt: '为一个标题插上待办旗标、为一页 PDF 插上待复查旗标，旗标列表跳转到 PDF，然后旗标页面筛选出所有笔记中的待复查旗标',
      },
      liveCollab: {
        title: '实时同步',
        body: '你画下的笔迹会一笔一笔出现在另一块屏幕上，输入的文字也会逐字出现，双向同步。',
        alt: '在 Mac 上写下的笔迹随书写同步出现在 Ada 的电脑上，随后 Ada 输入的待办事项逐字出现在 Mac 上',
      },
      agents: {
        title: '你的 AI 应用，与 Myelin 对话',
        body: '画面中的聊天窗口代表你使用的任意 AI 应用，它不属于 Myelin。它通过你电脑上的 MCP 读取你的手写笔记，并在画布上添加一页打字整理的摘要。',
        alt: '一个独立的 AI 应用通过 MCP 读取 Myelin 中的手写笔记，并在旁边添加一页打字摘要',
      },
      handwritingSearch: {
        title: '手写识别',
        body: '使用 Pro，Myelin 会在你的设备上识别手写内容，画布查找和资料库搜索都能找到你手写的文字。',
        alt: '在查找中输入“entropy”，会跳到每段提到它的手写笔记并将其选中',
      },
      templates: {
        title: '模板与命名规则',
        body: '为文件夹设置默认模板和类似 {date} - 的命名规则。在其中新建的画布会自动命名，模板里的 {title} 和 {date} 也会自动填好。',
        alt: '在文件夹设置中，为 Lectures 文件夹选择 Lecture notes 模板和 {date} - 命名规则；新画布自动以今天的日期命名，页面填入标题和日期',
      },
    },
    notes: [
      {
        title: '录音',
        body: '直接在画布上录下课堂或会议，或导入语音备忘录。',
      },
      {
        title: '本地转写',
        body: '内置的 Whisper 模型在你的电脑上完成转写。点按任意一行的时间戳，即可从那里开始播放。',
      },
      {
        title: '搜索',
        body: '按标题、标签、已保存的文字或转写内容搜索资料库，也能在打开的画布中查找任意字词。',
      },
      {
        title: '链接与反向链接',
        body: '用 [[双中括号]] 链接笔记，查看所有反向链接，悬停在链接上即可预览笔记。',
      },
      {
        title: '关系图谱',
        body: '查看笔记之间如何相互链接，并从图谱中打开任意一篇。',
      },
      {
        title: '多级标签',
        body: '为笔记添加标签，把标签嵌套在其他标签之下，并按任意标签筛选资料库。',
      },
      {
        title: '命令面板',
        body: '不离开键盘，就能打开笔记、新建笔记或打开关系图谱。',
      },
      {
        title: '版本历史',
        body: '每篇笔记都保留之前的版本，任何一个版本都能一键还原。',
      },
    ],
    closing: {
      heading: '亲自试试吧',
      body: '个人使用完全免费，无需账号。下载应用，或先在浏览器中试用画布。',
    },
  },

  pricing: {
    meta: {
      title: '价格 | Myelin Notes',
      description: `Myelin Notes 个人使用免费。Myelin Notes Pro 为一次性购买，价格 ${formatPrice('zh-hans', 'pro')}，学生 ${formatPrice('zh-hans', 'student')}，提供通过 MCP 连接的 AI 智能体、代码运行、手写识别和更高的上限。`,
    },
    eyebrow: '价格',
    headline: '免费使用，需要更多时再升级 Pro',
    subheadline:
      '免费版几乎包含所有功能。Pro 为一次性购买，解锁其余功能，同时支持 Myelin 的开发。',
    free: {
      name: '免费版',
      price: formatPrice('zh-hans', 'free'),
      tagline: '供个人使用，没有时间限制。',
      includesLabel: '包含',
      includes: [
        '手写、PDF、页面与无限画布',
        '录音及设备端转写',
        'GitHub、Google Drive 与实时同步',
        '导入、导出、搜索与链接',
        '最多 2 种旗标类型',
        '每条笔记最多 25 个旗标',
        '最多 6 个自定义笔预设',
      ],
      cta: '下载',
    },
    pro: {
      name: 'Pro',
      price: formatPrice('zh-hans', 'pro'),
      priceNote: '一次性购买',
      tagline: '一次付费，无需订阅。',
      includesLabel: '包含免费版全部功能，另加',
      includes: [
        '通过本地 MCP 服务器连接 AI 智能体',
        '在页面中运行代码块',
        '最多 8 种旗标类型',
        '每条笔记的旗标数量不限',
        '最多 16 个自定义笔预设',
        '使用你自己的图片作为画布背景',
        '更准确的转写模型',
        '手写识别，搜索能找到你写下的内容',
        '支持 Myelin 的开发',
      ],
      cta: '购买 Pro',
      licenseNote:
        '许可证密钥会通过邮件发送给你，可在任意平台的最多 3 台设备上解锁 Pro。',
      checkoutFailed: '无法打开结账页面，请重试。',
    },
    student: {
      name: '学生版',
      tagline: '包含 Pro 全部功能，面向拥有学校邮箱的学生。',
      price: formatPrice('zh-hans', 'student'),
      note: '输入你的学校邮箱，我们会把学生价购买链接发送给你。',
      emailLabel: '学校邮箱',
      submit: '发送链接',
      sending: '正在发送…',
      sent: '请查看收件箱，学生价购买链接已发送。',
      notAcademic:
        '我们无法识别该学校邮箱。如果你的学校不在列表中，请联系支持。',
      failed: '链接发送失败，请重试。',
      linkExpired: '此学生链接已过期，请在下方重新申请。',
    },
    waitlist: {
      note: 'Pro 上线时，我们只会给你发一封邮件。',
      emailLabel: '邮箱',
      submit: '通知我',
      sending: '正在添加…',
      joined: '你已加入名单。Pro 上线时我们会发邮件通知你。',
      failed: '添加失败，请重试。',
    },
    betaNote: '部分 Pro 功能尚未推出。已推出的功能在 Myelin 测试期间免费使用。',
    faqTitle: '价格常见问题',
    faqs: [
      {
        question: '如何解锁 Pro？',
        answer:
          '在本网站购买 Pro 后，我们会把许可证密钥发到你的邮箱，在“设置 → Myelin Notes Pro”中输入即可。在 iPhone、iPad 和 Android 上则改为输入购买时用的邮箱。',
      },
      {
        question: '可以在几台设备上使用？',
        answer:
          '一个密钥可以在任意平台的最多 3 台设备上使用。想换到新设备的话，先在旧设备上停用就行。',
      },
      {
        question: '如果在 App Store 或 Google Play 购买 Pro 呢？',
        answer:
          '这样购买会在你的手机或平板上解锁 Pro，还附带一个可用于你另选的一个平台的许可证密钥。在手机或平板的“设置 → Myelin Notes Pro”中输入邮箱就能领取。',
      },
      {
        question: '学生价如何申请？',
        answer: `在上方输入学校邮箱，如果你的学校已收录，我们会发给你以 ${formatPrice('zh-hans', 'student')} 购买 Pro 的链接。链接 24 小时后失效。`,
      },
      {
        question: '这是订阅吗？',
        answer: '不是。Pro 为一次性购买。',
      },
      {
        question: '如果一直使用免费版，我的笔记会怎样？',
        answer:
          '不会怎样。你的笔记是磁盘上的普通文件，免费版可以打开全部笔记。',
      },
    ],
  },

  linkLabels: {
    features: '功能',
    pricing: '价格',
    privacy: '隐私政策',
    support: '支持',
  },

  footer: {
    nav: '页脚',
    tagline: '手写、打字与 PDF，都在同一则笔记。',
    platforms: 'Mac · Windows · Linux · iPhone、iPad 与 Android 内测中',
  },

  shots: {
    hero: '同一画布上的 PDF 和键入的页面框：笔圈出一个公式，画一支箭头指向笔记，笔记里输入一行文字，并手写下“key result!”',
    audio: '画布上的一段音频，经过录制、转写，然后通过搜索“entropy”找到',
  },

  canvas: {
    addCustomColor: '添加自定义颜色（十六进制，例如 #3b82f6）',
  },
};

export default zhHans;
