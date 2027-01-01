import type en from './en';

const zhHans: typeof en = {
  common: {
    close: '关闭',
    cancel: '取消',
    done: '完成',
    clear: '清除',
    copy: '复制',
    copied: '已复制',
    you: '你',
    none: '无',
    never: '从不',
    or: '或',
  },
  plan: {
    title: '升级到 Myelin Notes Pro',
    description: '一次性购买，支持开发并解锁一些超酷的功能！',
    haveLicense: '我有许可证',
    features: {
      agents: {
        title: '通过 MCP 使用 AI 代理',
        description: '让你已在使用的 AI 应用读取你的笔记，并在你允许时写入。',
      },
      code: {
        title: '运行代码块',
        description: '运行页面中的代码，并在旁边查看输出。',
      },
      canvasImage: {
        title: '自定义画布背景',
        description: '将任意图片用作笔记背后的背景。',
      },
      transcription: {
        title: '更准确的转写',
        description: '下载更大的本地模型，转写更准确，尤其是英语以外的语言。',
      },
      handwriting: {
        title: '搜索手写内容',
        description: '用画布搜索找到你手写的文字。笔迹在你的设备上识别。',
      },
      limits: {
        title: '更高的上限',
        description:
          '最多 8 种旗标类型、每篇笔记不限旗标数量，以及 16 个笔预设。',
      },
    },
    upgrade: '升级',
    purchaseFailed: '无法完成购买。',
  },
  tabBar: {
    library: '资料库',
    home: '主页',
    settings: '设置',
  },
  updater: {
    action: '更新',
    installing: '更新中',
    available: (version: string) => `版本 ${version} 已发布，安装后将重启。`,
    failed: '更新失败',
    windowStillOpen:
      '另一个窗口尚未完成保存，因此未安装更新。请检查该窗口，然后再次选择“更新”。',
    saveTimedOut: '保存耗时过长。请选择“更新”重试。',
  },
  windowControls: {
    minimize: '最小化',
    maximize: '最大化',
    restore: '还原',
  },
  colorPicker: {
    customColor: '自定义颜色',
    addColor: '添加颜色',
  },
  sidebar: {
    searchPlaceholder: '搜索你的资料库…',
    explorer: '资源管理器',
    tags: '标签',
    collapse: '收起侧边栏',
    expand: '展开侧边栏',
    close: '关闭侧边栏',
    resize: '调整侧边栏大小',
    resizeTags: '调整标签区大小',
    graph: '打开关系图谱',
    christmas: {
      decorateTree: '装饰圣诞树',
      lightHouse: '点亮房子',
      daysUntil: (days: number) => `距离圣诞节还有 ${days} 天`,
    },
  },
  commandPalette: {
    title: '命令面板',
    placeholder: '搜索命令…',
    searchPlaceholder: '搜索笔记…',
    loading: '正在加载…',
    noCommandResults: '没有匹配的命令',
    noNoteResults: '没有匹配的笔记',
    noteResultDescription: '画布笔记',
    footer: '使用方向键导航，按 Enter 执行',
    sections: {
      commands: '命令',
      notes: '笔记',
      recent: '最近笔记',
    },
    commands: {
      openNote: {
        label: '打开笔记',
        description: '跳转到最近或匹配的画布',
      },
      createNote: {
        label: '新建笔记',
        description: '在资料库根目录创建新画布',
      },
      openGraph: {
        label: '打开关系图谱',
        description: '呈现画布笔记之间的显式链接',
      },
      openFlags: {
        label: '打开旗标',
        description: '浏览并清理笔记中的旗标',
      },
      importMarkdown: {
        label: '导入 Markdown',
        description: '从 Markdown 文件创建画布',
      },
      importMarkdownToCanvas: {
        label: '导入 Markdown',
        description: '向当前画布添加 Markdown 页面框',
      },
      switchView: {
        label: '切换资料库视图',
        description: '在资料库的列表视图与网格视图之间切换',
      },
      refreshRepository: {
        label: '刷新仓库',
        description: '将最新的远程更改拉取到资料库',
      },
    },
    errors: {
      createNote: '无法创建笔记',
      refreshRepository: '无法刷新仓库',
    },
  },
  library: {
    title: '数字资料库',
    emptyState: {
      title: '你的资料库还是空的',
      description: '创建画布，开始收集想法、笔记与研究资料。',
      cta: '新建画布',
    },
    recentlyOpened: '最近打开',
    searchPlaceholder: '搜索工作室…',
    explorer: '资源管理器',
    sortLabel: (label: string) => `排序：${label}`,
    sortModes: {
      'name-asc': '名称（A-Z）',
      'name-desc': '名称（Z-A）',
      modified: '最近修改',
      created: '最近创建',
    },
    viewModeLabel: (label: string) => `视图：${label}`,
    viewModes: {
      tree: '列表',
      grid: '网格',
    },
    fileTypes: {
      myelin: '画布',
      mcanvas: '画布',
    },
    createNew: {
      button: '新建',
      folder: '新建文件夹',
      canvas: '新建画布',
      import: '导入',
      untitledCanvas: '未命名画布',
      unnamedFolder: '未命名文件夹',
    },
    importPicker: {
      title: '导入',
      description: '选择要导入到库中的内容。',
    },
    importSources: {
      files: {
        label: '文件',
        description: '来自电脑的 Markdown、PDF、图片和视频。',
        title: '导入文件',
        scanning: '正在读取文件…',
        empty: '所选文件均无法导入',
        selected: (count: number) => `已选择 ${count} 个文件`,
        nativeFile:
          '暂不支持原生 .goodnotes 文件。请先在 Goodnotes 中将文件夹导出为 PDF，再导入该 ZIP。',
        summary: (count: number) => `已导入 ${count} 个文件`,
      },
      jupyter_notebook: {
        label: 'Jupyter Notebook',
        description:
          '包含 Markdown 和代码单元的 .ipynb 笔记本。需为 v4 或更高格式。',
        title: '导入 Jupyter 笔记本',
        scanning: '正在读取笔记本...',
        empty: '所选文件中没有笔记本',
      },
      goodnotes_zip: {
        label: '从 Goodnotes 导入',
        description: '以 PDF 形式导出的 Goodnotes 文件夹。',
        title: '导入 Goodnotes ZIP',
        scanning: '正在读取压缩包…',
        empty: '此 ZIP 中未找到 PDF',
        pdfs: (count: number) => `${count} 个 PDF`,
        summary: (count: number) => `已导入 ${count} 个 PDF`,
      },
      onenote: {
        label: '从 OneNote 导入',
        description: '从 OneNote 导出的 .onepkg 笔记本或 .one 分区。',
        title: '导入 OneNote',
        scanning: '正在读取笔记本…',
        empty: '此笔记本中未找到页面',
        pages: (count: number) => `${count} 个页面`,
        sections: (count: number) => `${count} 个分区`,
        summary: (count: number) => `已导入 ${count} 个页面`,
        skipped: (count: number) => `有 ${count} 个页面无法导入`,
        skippedSections: (count: number) => `有 ${count} 个分区无法读取`,
      },
      obsidian_vault: {
        label: '从 Obsidian 导入',
        description: '仓库文件夹，包含其笔记和附件。',
        title: '导入 Obsidian 仓库',
        scanning: '正在扫描仓库…',
        empty: '此仓库中未找到受支持的文件',
      },
      workspace_json: {
        label: '工作区 JSON',
        description: '从 Myelin 导出的文件夹。',
        title: '导入工作区 JSON',
        scanning: '正在扫描文件夹…',
        empty: '此文件夹中未找到 JSON 笔记或媒体文件',
      },
    },
    importMarkdown: {
      unsupportedFile: '请选择 Markdown 文件（.md、.markdown 或 .mdx）',
      failed: 'Markdown 导入失败',
    },
    importDialog: {
      notes: (count: number) => `${count} 个笔记`,
      media: (count: number) => `${count} 个媒体文件`,
      skippedFiles: (count: number) => `将跳过 ${count} 个不受支持的文件`,
      conflict: {
        label: '已存在同名文件夹',
        rename: '两者都保留（重命名）',
        replace: '替换现有文件夹',
      },
      progress: {
        importing: (current: number, total: number) =>
          `正在导入 ${current}/${total}…`,
        preparing: '正在准备导入…',
        cancelling: '正在取消…',
      },
      summary: {
        title: '导入完成',
        cancelled: '导入已取消',
        imported: (notes: number, media: number) =>
          `已导入 ${notes} 个笔记和 ${media} 个媒体文件`,
        skipped: (count: number) => `已跳过 ${count} 个不受支持的文件`,
      },
      buttons: {
        import: '导入',
        cancel: '取消',
        done: '完成',
      },
    },
    repositoryLoading: '正在加载仓库…',
    refreshRepository: {
      label: '刷新仓库',
      loading: '正在刷新仓库…',
      failed: '仓库刷新失败',
    },
    semanticTags: {
      title: '语义标签',
      empty: '还没有标签',
      emptyHint: '创建一个标签以筛选你的资料库。',
      insights: '工作室洞察',
      addTag: '新建标签',
      addChild: (tag: string) => `在 #${tag} 下添加标签`,
      toggleChildren: (tag: string) => `展开或收起 #${tag} 下的标签`,
      placeholder: '标签名称…',
      deleteTag: (tag: string) => `删除 #${tag}`,
      deleteUsedTitle: '删除正在使用的标签？',
      deleteUsedDescription: (tag: string, count: number) =>
        `#${tag} 正用于 ${count} 个项目。删除它也会从这些项目中移除匹配的子标签。`,
      deleteUsedAction: '删除标签',
      stats: {
        totalFiles: '文件总数',
        folders: '文件夹',
        uniqueTags: '标签数',
      },
    },
    explorerTree: {
      preparingIndex: '正在索引笔记… 可能还会出现更多结果。',
      indexingUnavailable: '无法索引笔记。稍后将重试已保存内容搜索。',
      indexingNotes: (indexed: number, total: number) =>
        `正在索引笔记… ${indexed}/${total}。可能还会出现更多结果。`,
      indexingFailed: (count: number) => `${count} 篇笔记无法索引。`,
      repositorySetupRequired: '请先在设置中完成仓库配置，才能查看文件',
      emptySearch: '未找到结果',
      emptyFilter: '没有符合所选标签的项目',
      emptyDefault: '还没有文件',
      selectedCount: (count: number) => `${count} 个项目`,
    },
    templates: {
      title: '模板',
      blankCanvas: '空白画布',
      fromTemplate: '从模板',
      saveAsTemplate: '存为模板',
      newTemplate: '新建模板',
      importTemplate: '导入模板',
      importFailed: '无法导入模板。',
      emptyFolder:
        '从模板创建新画布。要将画布设为模板，请长按或右键点击它，然后选择“存为模板”。',
      exportTemplate: '导出模板',
      savedAsTemplate: (name: string) => `已将“${name}”存为模板`,
      saveFailed: '无法保存模板。',
      exportFailed: '无法导出模板。',
      fieldsLabel: '模板字段',
      fieldHint: '点击在光标处插入。从此模板创建画布时会自动填写。',
      fieldCopied: (token: string) => `已复制 ${token}`,
    },
    folderSettings: {
      menuItem: '文件夹设置…',
      title: '文件夹设置',
      defaultTemplate: '默认模板',
      defaultTemplateHint: '在此文件夹中直接新建画布将使用默认模板。',
      noTemplate: '无',
      nameRule: '新画布名称',
      ruleNone: '无',
      ruleCustom: '自定义',
      ruleInherit: '继承上级文件夹',
      pattern: '名称模式',
      insertToken: '插入变量',
      preview: '预览',
      save: '保存',
      saveFailed: '无法保存文件夹设置。',
    },
    itemMenu: {
      moveTo: '移动到…',
      moveHere: '移动到此处',
      workspace: '工作区',
      back: '返回',
      loadError: '无法加载文件夹。',
      moveError: '无法移动项目。',

      rename: '重命名',
      manageTags: '管理标签',
      color: '颜色',
      versionHistory: '版本历史',
      revealInFileManager: '在文件管理器中显示',
      remove: '移除',
    },
    renameReferencesDialog: {
      title: '更新链接提及？',
      description: (mentionCount: number, noteCount: number) =>
        `将改写 ${noteCount} 篇其他笔记中的 ${mentionCount} 处链接提及，使其与新名称一致。`,
      always: '始终更新，不再询问',
      yes: '更新',
      no: '跳过',
    },
    tagDialog: {
      title: '管理标签',
      description: (name: string) => `${name} 的标签`,
      activeTags: '已添加的标签',
      noTags: '还没有标签',
      available: '可添加',
      createNew: '创建新标签',
      placeholder: '标签名称…',
    },
  },
  flagsPage: {
    title: '旗标',
    searchPlaceholder: '搜索旗标、笔记、文件夹...',
    empty: '还没有旗标。',
    allTypes: '全部',
    noMatches: '没有匹配的旗标。',
    loadFailed: '无法加载旗标',
    selectAll: '全选',
    selected: (count: number) => `已选择 ${count} 个`,
    changeType: '更改类型',
    delete: '删除',
    deleteTitle: (count: number) => `删除 ${count} 个旗标？`,
    deleteDescription: '它们将从所在笔记中移除。',
    editFailed: '无法更新旗标',
    unreadNotes: (names: string) =>
      `以下笔记无法读取，因此未显示其中的旗标：${names}`,
  },
  graph: {
    title: '关系图谱',
    explicitLinks: '显式链接',
    searchPlaceholder: '搜索关系图谱…',
    recenter: '重新居中',
    zoomIn: '放大',
    zoomOut: '缩小',
    tags: '标签',
    openNote: '打开笔记',
    emptySelection: '选择一篇笔记以查看其链接。',
    noCanvasNotes: '还没有画布笔记。',
    noLinks: '添加显式笔记链接以连接此关系图谱。',
    loadFailed: '无法加载关系图谱。',
    outgoing: '传出链接',
    backlinks: '反向链接',
    graphStats: (notes: number, links: number) =>
      `${notes} 篇笔记，${links} 条链接`,
    linkCount: (incoming: number, outgoing: number) =>
      `${outgoing} 条传出，${incoming} 条反向链接`,
  },
  versionHistory: {
    title: '版本历史',
    description: (name: string) => `${name} 的历史版本`,
    empty: '还没有版本',
    loadFailed: '无法加载版本历史',
    restore: '恢复',
    restoring: '正在恢复…',
    restored: '版本已恢复',
    restoreFailed: '无法恢复版本',
  },
  settings: {
    theme: {
      title: '主题',
      eyebrow: '外观',
      options: {
        light: '浅色',
        dark: '深色',
        system: '跟随系统',
        christmas: '圣诞',
      },
    },
    canvasStyle: {
      title: '画布样式',
      eyebrow: '视觉外观',
      options: {
        grid: '网格',
        dots: '点阵',
        blank: '空白',
        lines: '横线',
        image: '图片',
      },
      backgroundColor: {
        label: '背景颜色',
        description: '用主题颜色或自定义颜色填充图案背后的画布。',
        options: {
          theme: '默认',
          custom: '自定义',
        },
        confirm: '应用',
      },
      sections: {
        pattern: '图案',
        colors: '颜色',
      },
      patternColor: {
        label: '图案颜色',
        description: '网格、点阵或横线的颜色。',
      },
      image: {
        label: '背景图片',
        description: '在画布上平铺。较大的图片会被缩小。',
        choose: '选择图片',
        failed: '无法加载该图片',
      },
      perCanvas: {
        button: '画布样式',
        followingDefault:
          '正在使用设置中的默认样式。此处的更改仅应用于此画布。',
        custom: '此画布使用自己的样式。',
        reset: '使用默认',
      },
    },
    language: {
      title: '语言',
      eyebrow: '界面语言',
    },
    input: {
      title: '输入',
      eyebrow: '手写笔与触摸',
      mode: {
        label: '绘图输入',
        description:
          '手写笔：用手写笔绘图，用手指平移。触摸：用手指绘图，用双指平移或缩放。',
        options: {
          pen: '手写笔',
          touch: '触摸',
        },
      },
      penBarrelButtonImmediate: {
        label: '立即切换到橡皮擦',
        description:
          '按下手写笔按钮后立即切换到橡皮擦。关闭后，抬起手写笔时才应用切换。',
      },
      toolbarSide: {
        label: '工具栏位置',
        description: '工具栏位于画布的哪一侧。左手书写者可能更喜欢右侧。',
        options: {
          left: '左侧',
          right: '右侧',
        },
      },
    },
    pageFrameEditing: {
      title: '页面框编辑',
      eyebrow: '文档视图',
      defaultPageLayout: {
        label: '默认页面布局',
        description: '选择新页面框的内容排列方式。',
        options: {
          vertical: '页面',
          continuous: '连续',
        },
      },
      fitWholePage: {
        label: '编辑时适配整页',
        description: '进入页面框编辑模式时缩小视图，显示完整页面高度。',
      },
      hoverPreview: {
        label: '显示笔记链接的悬停预览',
        description: '将光标悬停在笔记链接上时，显示缩略图和标题。',
      },
      requireModifier: {
        label: (key: string) => `需要 ${key}+单击 才能打开链接`,
        description: (key: string) =>
          `关闭时，单击即可打开笔记链接和超链接；开启后，需按住 ${key} 才能打开，普通单击则用于定位光标。`,
      },
      renameReferences: {
        label: '重命名笔记后始终更新链接',
        description:
          '关闭时，笔记重命名后 Myelin Notes 会先询问是否更改链接提及。',
      },
    },
    repository: {
      title: '仓库',
      eyebrow: '数据同步',
      kinds: {
        local: {
          label: '本地',
          description: '笔记仅存储在此设备上',
        },
        github: {
          label: 'GitHub',
          description: '同步到私有 GitHub 仓库',
        },
        googleDrive: {
          label: 'Google 云端硬盘',
          description: '同步到你的 Google 云端硬盘中的文件夹',
        },
      },
      auth: {
        title: '仓库身份验证',
        descriptions: {
          awaitingRedirect: (provider: string) =>
            `请在浏览器中完成 ${provider} 登录`,
          connected: '登录已完成',
          unavailable: '身份验证不可用',
          signIn: '登录以连接此仓库',
        },
        errors: {
          readState: '无法读取身份验证状态',
          signIn: '登录失败',
        },
        buttons: {
          signIn: '登录',
          signOut: '退出登录',
        },
        browserCallback: {
          title: (provider: string) => `已登录 ${provider}`,
          message: '你可以关闭此标签页并返回 Myelin Notes。',
        },
        notices: {
          credentialReset: (provider: string) =>
            `你的 ${provider} 登录凭据已过期并被重置，请重新连接。`,
        },
      },
      authStatus: {
        checking: '检查中',
        authorizing: '授权中',
        connected: '已连接',
        disconnected: '未连接',
      },
      sync: {
        title: '仓库同步',
        queuedChanges: '排队中的更改',
        lastSync: '上次同步',
        remoteRepository: '远程仓库',
        driveFolder: '云端硬盘文件夹',
        status: {
          setupRequired: {
            label: '需要设置',
            description: '登录并选择一个仓库以启用同步',
          },
          loading: {
            label: '加载中',
            description: '正在加载缓存的仓库并检查远程状态',
          },
          syncing: {
            label: '同步中',
            description: '正在与远程仓库交换更改',
          },
          pending: {
            label: '待处理',
            description: (count: number, online: boolean) =>
              online
                ? `${count} 项更改正在排队上传`
                : `${count} 项更改已在本地排队，将在远程同步恢复后上传`,
          },
          issue: {
            label: '异常',
            onlineDescription: '仓库已配置，但上次同步尝试失败',
            offlineDescription: '远程同步不可用，本地仍可访问缓存数据',
          },
          synced: {
            label: '已同步',
            upToDate: '远程仓库已是最新',
            ready: '仓库已就绪，可以同步',
          },
        },
      },
      fields: {
        owner: {
          select: '选择所有者',
          loading: '正在加载账户…',
          error: '无法加载 GitHub 账户',
          you: '你',
          org: '组织',
        },
        repo: {
          pickOwner: '选择所有者',
          select: '选择仓库',
          loading: '正在加载仓库…',
          error: '无法加载仓库',
          empty: '没有仓库',
        },
        branch: {
          pickRepo: '选择仓库',
          select: '选择分支',
          loading: '正在加载分支…',
          error: '无法加载分支',
          empty: '没有分支',
        },
        folder: {
          label: '云端硬盘文件夹名称',
          placeholder: 'Myelin',
          error: '无法打开云端硬盘文件夹。',
        },
      },
    },
    dataExport: {
      title: '数据',
      eyebrow: '工作区',
      export: {
        label: '导出为 Obsidian 仓库',
        description:
          '将整个工作区保存到文件夹中，作为兼容 Obsidian 的仓库。笔记会转换为带 frontmatter 的 Markdown；其他文件会被复制，并保留文件夹结构。',
        button: '导出',
        defaultVaultName: 'Myelin Notes 仓库',
        loading: '正在导出 Obsidian 仓库…',
        progress: (current: number, total: number) =>
          `正在导出 ${current} / ${total}…`,
        failed: 'Obsidian 仓库导出失败',
        succeeded: (notes: number, media: number) =>
          `已导出 ${notes} 个笔记和 ${media} 个媒体文件`,
        unreadable: (names: string) => `以下笔记无法打开，未导出：${names}`,
      },
      exportJson: {
        label: '将工作区导出为 JSON',
        description:
          '将整个工作区保存到文件夹中，格式为 JSON。每个笔记会编码为一个 JSON 文件，包含其笔迹、文本和嵌入的媒体（二进制以 base64 编码）；其他文件会被复制，并保留文件夹结构。',
        button: '导出',
        defaultExportName: 'Myelin Notes JSON 导出',
        loading: '正在将工作区导出为 JSON…',
        progress: (current: number, total: number) =>
          `正在导出 ${current} / ${total}…`,
        failed: 'JSON 导出失败',
        succeeded: (notes: number, media: number) =>
          `已导出 ${notes} 个笔记和 ${media} 个媒体文件`,
      },
    },
    transcription: {
      title: '转写',
      eyebrow: '设备端',
      label: '语音转文字模型',
      description:
        '将录音转为可搜索的文字。完全在本设备上运行，音频不会离开设备。模型越大越准确，但速度越慢。',
      models: {
        base: {
          label: '基础',
          description: '在任何设备上都很快。适合清晰的语音，但错误较多。',
        },
        small: {
          label: '小型',
          description: '比基础模型更准确。在大多数平板和电脑上运行良好。',
        },
        'large-v3-turbo': {
          label: 'Large v3 Turbo',
          description:
            '准确度最高。仅限电脑，配合 GPU 效果最佳。在较旧的电脑上实时转写可能会延迟。',
        },
      },
      size: (megabytes: number) => `${megabytes} MB`,
      download: '下载',
      included: '内置',
      delete: '删除模型',
      downloadFailed: '模型下载失败',
    },
    privacy: {
      title: '隐私',
      eyebrow: '使用数据',
      analytics: {
        label: '共享匿名使用数据',
        description:
          '发送匿名的产品使用数据和错误报告，帮助改进 Myelin Notes。关闭后将不会发送任何内容。',
      },
      policy: {
        label: '隐私政策',
        description:
          '哪些数据会离开你的设备、由谁接收、保留多久。在浏览器中打开 trymyelin.app。',
      },
    },
    mcp: {
      title: 'Model Context Protocol',
      eyebrow: 'AI 代理',
      enabled: {
        label: '启用本地 MCP 服务器',
        description:
          '将正在运行的 Myelin Notes 应用开放给 127.0.0.1 上的本地 AI 代理。',
      },
      port: {
        label: '本地端口',
        description: '离开输入框后，服务器将在新端口上重启。',
      },
      installPrompt: {
        label: '代理安装提示词',
        description: '复制到你的代理中，即可将其连接到正在运行的此应用。',
        prompt: (endpoint: string) =>
          `为正在运行的 Myelin Notes 桌面应用安装 MCP 服务器。使用 Streamable HTTP，端点为 ${endpoint}。将服务器命名为 myelin。此服务器只在本机可用，因此 Myelin Notes 必须保持打开并启用 MCP。`,
      },
      directWrites: {
        label: '允许直接 MCP 写入',
        description: '允许代理创建页面框并替换页面框的 Markdown。',
      },
      startFailed: (port: number) => `无法在端口 ${port} 上启动 MCP 服务器`,
    },
    keybinds: {
      title: '快捷键',
      resetAll: '全部重置',
      pressKey: '按下按键…',
      pressKeyOrButton: '按下按键或鼠标按钮…',
      unbound: '未绑定',
      empty: '还没有注册快捷键，打开画布后即可查看',
      categories: {
        app: '应用',
        canvas: '画布',
        editor: '编辑器',
      },
      actions: {
        'app:command-palette': {
          label: '命令面板',
          description: '打开应用命令和笔记导航',
        },
        'canvas:undo': {
          label: '撤销',
          description: '撤销上一次画布更改',
        },
        'canvas:redo': {
          label: '重做',
          description: '重新应用上一次撤销的画布更改',
        },
        'canvas:select-all': {
          label: '全选',
          description: '选中画布上的全部内容',
        },
        'canvas:find': {
          label: '在画布中查找',
          description: '搜索此画布上的文字和手写内容',
        },
        'canvas:pan': {
          label: '平移',
          description: '按住以拖动画布',
        },
        'canvas:delete': {
          label: '删除',
          description: '移除所选元素',
        },
        'canvas:tool-select': {
          label: '选择工具',
          description: '选择并移动元素',
        },
        'canvas:tool-pen': {
          label: '钢笔工具',
          description: '使用钢笔绘制',
        },
        'canvas:tool-highlighter': {
          label: '荧光笔工具',
          description: '使用半透明墨水高亮',
        },
        'canvas:tool-eraser': {
          label: '橡皮擦工具',
          description: '擦除笔画',
        },
        'canvas:tool-text': {
          label: '文本工具',
          description: '创建新的文本节点',
        },
        'canvas:tool-flag': {
          label: '旗标工具',
          description: '放置旗标',
        },
        'canvas:tool-wheel': {
          label: '工具轮盘',
          description: '在光标处打开工具轮盘',
        },
        'canvas:flag-previous': {
          label: '上一个旗标',
          description: '跳到此画布中的上一个旗标',
        },
        'canvas:flag-next': {
          label: '下一个旗标',
          description: '跳到此画布中的下一个旗标',
        },
        'canvas:insert-frame': {
          label: '插入页面框',
          description: '在画布上放置新的页面框',
        },
        'canvas:insert-embed': {
          label: '插入媒体',
          description: '插入图片、PDF 或文件',
        },
        'editor:bold': {
          label: '粗体',
          description: '切换粗体格式',
        },
        'editor:italic': {
          label: '斜体',
          description: '切换斜体格式',
        },
        'editor:underline': {
          label: '下划线',
          description: '切换下划线格式',
        },
        'editor:strikethrough': {
          label: '删除线',
          description: '切换删除线格式',
        },
        'editor:code': {
          label: '代码',
          description: '切换行内代码格式',
        },
      },
    },
    pro: {
      title: 'Myelin Notes Pro',
      eyebrow: '升级',
      active: '已激活',
      thanks: {
        label: 'Pro 已激活',
        description: '感谢你支持 Myelin，祝使用愉快！',
      },
      key: {
        label: '许可证密钥',
        description: '粘贴购买邮件中的密钥。一个密钥最多可用于 3 台设备。',
        descriptionAndroid: '已有许可证密钥？请在此输入。',
        action: '激活',
      },
      buy: {
        label: '购买 Pro',
        description: '在 Myelin 网站一次性购买。',
        descriptionIos: '一次性购买，在你的 Apple 设备上解锁 Pro。',
        descriptionAndroid: '通过 Google Play 一次性购买。',
        action: '购买 Pro',
      },
      restore: {
        label: '恢复购买',
        description: '解锁你已用此 Apple ID 购买的 Pro。',
        action: '恢复',
        none: '未找到此 Apple ID 的 App Store 购买记录。',
      },
      email: {
        label: '已经拥有 Pro？',
        description: '输入购买时使用的邮箱地址，我们会给你发送验证码。',
        codeSent: '输入我们通过邮件发送的 8 位验证码。',
        codeLabel: '验证码',
        send: '发送验证码',
        verify: '验证',
      },
      desktop: {
        label: '在电脑上使用 Pro',
        description:
          '输入你的邮箱，我们会发送适用于 Mac、Windows 或 Linux 的许可证密钥。可用于 1 台电脑。',
        send: '发送密钥',
        sent: '请查看收件箱中的许可证密钥。',
      },
      deactivate: {
        label: '此设备',
        description: '从此设备移除 Pro，为其他设备腾出名额。',
        action: '停用',
      },
      errors: {
        invalid: '该密钥或验证码无效。',
        limit: '此密钥已在允许的所有设备上激活。请先在其中一台上停用。',
        failed: '无法连接许可证服务器，请重试。',
      },
    },
    about: {
      title: '关于',
      eyebrow: '应用程序',
      version: {
        label: '版本',
        description: '当前安装的 Myelin Notes 版本。',
      },
    },
  },
  canvas: {
    openNoteLinkFailed: '无法打开笔记链接',
    openBacklinkFailed: '无法打开反向链接',
    autocomplete: {
      suggestions: '自动补全建议',
      searching: '正在搜索...',
      noMatches: '无匹配项。',
      loadFailed: '无法加载建议。',
    },
    kind: '画布',
    frame: {
      addBlankPage: '添加空白页',
      deletePage: '删除页面',
      displayNameLabel: '页面框显示名称',
      menu: '菜单',
      openMenu: '打开页面框菜单',
      rename: '重命名',
      pages: '页面',
      continuous: '连续',
      columns: '分栏',
      figureCaptionPlaceholder: '添加图注',
      letterSize: 'Letter',
      a4Size: 'A4',
      customSize: '自定义',
      customSizeHint: '拖动页面左右边缘来调整宽度。',
      pageNumbers: '页码',
      pageSetup: '页面设置',
      pageSize: '尺寸',
      pageMargins: '页边距',
      inchesUnit: '英寸',
      export: '导出',
    },
    export: {
      title: '导出',
      exportCanvasPdf: '将画布导出为 PDF',
      format: '格式',
      includeAnnotations: '包含批注',
      annotationsHint: '页面上的绘图和笔记',
      exporting: '正在导出…',
      tryAgain: '重试',
      exportedWithWarnings: '导出完成，但有警告',
      complete: '导出完成',
    },
    search: {
      placeholder: '在画布中查找',
      noResults: '无结果',
      next: '下一个匹配',
      previous: '上一个匹配',
    },
    widget: {
      title: '小组件',
    },
    codeOutput: {
      title: '代码输出',
      detach: '与代码块分离',
      running: '运行中',
      stop: '停止',
      stopped: '已停止',
      failed: '失败',
      exitCode: (code: number | null) => `退出码 ${code}`,
      doneIn: (duration: string) => `完成，用时 ${duration}`,
      empty: '无输出',
      droppedLines: (count: number) => `… 已省略前 ${count} 行`,
    },
    textFormatting: {
      bold: '粗体',
      italic: '斜体',
      underline: '下划线',
      strikethrough: '删除线',
      font: '字体',
      color: '颜色',
      sans: '无衬线',
      serif: '衬线',
      mono: '等宽',
      custom: '自定义',
      lineSpacing: '行距',
      lineSpacingCompact: '紧凑',
      lineSpacingNormal: '正常',
      lineSpacingRelaxed: '宽松',
      lineSpacingDouble: '双倍',
    },
    statusBar: {
      fps: (fps: number) => `${fps} fps`,
      fitContent: '使内容适应视图',
      lockZoom: '锁定缩放',
      unlockZoom: '解锁缩放',
    },
    slashInsert: {
      pageBreak: {
        title: '分页符',
        subtitle: '开始新的一页',
      },
      heading1: {
        title: '一级标题',
        subtitle: '将此块转换为顶级标题',
      },
      heading2: {
        title: '二级标题',
        subtitle: '将此块转换为章节标题',
      },
      heading3: {
        title: '三级标题',
        subtitle: '将此块转换为小标题',
      },
      quote: {
        title: '引用',
        subtitle: '将此块转换为引用块',
      },
      callout: {
        title: '提示框',
        subtitle: '插入高亮的笔记提示框',
      },
      bulletList: {
        title: '项目符号列表',
        subtitle: '将此块转换为项目符号列表项',
      },
      numberedList: {
        title: '编号列表',
        subtitle: '将此块转换为编号列表项',
      },
      todo: {
        title: '待办事项',
        subtitle: '将此块转换为可勾选的待办事项',
      },
      paragraph: {
        title: '段落',
        subtitle: '将此块重置为纯正文文本',
      },
      table: {
        title: '表格',
        subtitle: '插入包含表头和正文行的表格',
      },
      codeBlock: {
        title: '代码块',
        subtitle: '插入围栏代码块',
      },
      mathBlock: {
        title: '公式块',
        subtitle: '插入围栏公式块',
      },
      diagram: {
        title: '图表',
        subtitle: '插入 Mermaid 图表',
      },
      bold: {
        title: '粗体',
        subtitle: '插入 **粗体** Markdown',
      },
      italic: {
        title: '斜体',
        subtitle: '插入 *斜体* Markdown',
      },
      link: {
        title: '链接',
        subtitle: '插入 [标签](url) Markdown',
      },
      noteLink: {
        title: '笔记链接',
        subtitle: '插入指向其他笔记的 [[笔记]] 链接',
      },
      inlineCode: {
        title: '行内代码',
        subtitle: '插入 `代码` Markdown',
      },
      embed: {
        title: '嵌入',
        subtitle: '插入 ![alt](url) — 图片、视频、YouTube、链接卡片',
      },
      today: {
        title: '今天',
        subtitle: '插入今天的日期',
      },
      tomorrow: {
        title: '明天',
        subtitle: '插入明天的日期',
      },
      yesterday: {
        title: '昨天',
        subtitle: '插入昨天的日期',
      },
      now: {
        title: '现在',
        subtitle: '插入当前日期和时间',
      },
    },
    backlinks: {
      title: '反向链接',
      linkedMentions: '链接提及',
    },
    flags: {
      title: '旗标',
      untitled: '旗标',
      pdfPage: (fileName: string, page: number) =>
        `${fileName} · 第 ${page} 页`,
      rename: '重命名',
      remove: '删除',
      previous: '上一个旗标',
      next: '下一个旗标',
      changeType: '更改旗标类型',
    },
    flagTypes: {
      todo: '待办',
      review: '待复查',
      newFlag: '新建旗标',
      addType: '添加旗标类型',
      edit: '编辑旗标',
      remove: '删除旗标',
      name: '旗标名称',
      removeTitle: (name: string) => `删除“${name}”？`,
      removeDescription: (count: number) =>
        `有 ${count} 个旗标使用此类型，它们也会从笔记中删除。`,
      removeConfirm: '删除',
      kept: '未删除该旗标类型',
      keptDescription: (names: string) =>
        `以下笔记无法读取，可能仍在使用该类型：${names}`,
    },
    toolbar: {
      clickForOptions: '点击查看选项',
      customizeWheel: '工具与预设',
      insert: '插入',
      ruler: '直尺',
      canvasTools: '画布工具',
    },
    selectionToolbar: {
      anchor: '锚定到页面',
      unanchor: '取消页面锚定',
      makeSpace: '在页面中留出空间',

      label: '选区层级',
      copy: '复制',
      copied: '已复制到剪贴板',
      cut: '剪切',
      moveHigher: '前移一层',
      moveLower: '后移一层',
      delete: '删除',
      lock: '锁定',
      unlock: '解锁',
      crop: '裁剪',
      applyCrop: '应用裁剪',
      openSource: '打开来源链接',
      editPoints: '编辑节点',
      finishEditingPoints: '完成节点编辑',
      fillShape: '填充形状',
      bold: '粗体',
      italic: '斜体',
    },
    pdfNavigator: {
      previousPage: '上一页',
      nextPage: '下一页',
      goToPage: '跳转到页面',
      pageNumber: '页码',
    },
    pdfQuote: {
      quote: '引用',
      sourceMissing: '引用的 PDF 不在此笔记中。',
    },
    insert: {
      title: '插入',
      soon: '即将推出',
      paste: {
        label: '粘贴',
        description: '从剪贴板粘贴',
      },
      frame: {
        label: '页面框',
        description: '可书写的新页面',
      },
      embed: {
        label: '图片或 PDF',
        description: '拖入文件或粘贴链接',
      },
      photo: {
        label: '拍照',
        description: '拍摄并插入照片',
      },
      latex: {
        label: 'LaTeX',
        description: '可书写公式的数学块',
      },
      audio: {
        label: '音频',
        description: '录制或导入语音备忘',
      },
    },
    camera: {
      requesting: '正在打开相机…',
      unavailable: '相机不可用',
      takePhoto: '拍照',
      cancel: '取消',
      captureFailed: '无法拍摄照片',
    },
    audioPlayer: {
      requestingMic: '正在请求麦克风…',
      requestingMicAccess: '正在请求麦克风权限',
      micUnavailable: '麦克风不可用',
      tapToRecord: '点按录音',
      waitingForRecording: '正在等待录音',
      startRecording: '开始录音',
      stopRecording: '停止录音',
      processingRecording: '正在处理录音…',
      tryRecordingAgain: '重新尝试录音',
      playAudio: '播放音频',
      pauseAudio: '暂停音频',
      transcribe: '转录音频',
      transcribing: '正在转录音频…',
      transcribingOn: (peer: string) => `正在 ${peer} 上转录…`,
      transcriptionUnavailable: '转录需要支持转录的设备',
      playFrom: (time: string) => `从 ${time} 播放`,
      showTranscript: '显示转录文本',
      hideTranscript: '隐藏转录文本',
      noSpeechDetected: '未检测到语音',
      transcriptionFailed: '转录失败',
    },
    toolShelf: {
      title: '工具与预设',
      empty: '轮盘已停用，右键点击将不会打开',
      tools: '工具',
      presets: '预设',
    },
    toolPresets: {
      label: (tool: string, size: number) => `${tool} · ${size}px`,
      save: '将当前笔存为预设',
      saveShort: '存为预设',
      saveNeedsPen: '请先选择钢笔或荧光笔',
      saveFull: (max: number) => `预设已满 - ${max} / ${max}`,
      wheelFull: (max: number) => `轮盘已满 - ${max} / ${max}`,
      updateToCurrent: '更新为当前设置',
      showInWheel: '显示在轮盘',
      removeFromWheel: '从轮盘移除',
      toolbarLabel: '笔预设',
      delete: '删除预设',
    },
    tools: {
      select: '选择',
      pen: '钢笔',
      highlighter: '荧光笔',
      eraser: '橡皮擦',
      text: '文本',
      flag: '旗标',
    },
    toolOptions: {
      color: '颜色',
      stroke: '笔触',
      size: '大小',
      font: '字体',
      fontSize: '字号',
      mode: '模式',
      rectangle: '矩形',
      lasso: '套索',
      precise: '精细',
      fine: (value: number) => `细（${value}）`,
      medium: (value: number) => `中（${value}）`,
      bold: (value: number) => `粗（${value}）`,
      pressure: '压感',
      growWhenScrubbing: '快速擦除时变大',
      stabilization: '防抖',
      lineStyle: '线条',
      solid: '实线',
      dashed: '虚线',
      addCustomColor: '添加自定义颜色',
      deleteColor: '删除颜色',
      decreaseFontSize: '减小字号',
      increaseFontSize: '增大字号',
      flagType: '旗标',
    },
    embedComposer: {
      dropToEmbed: '拖放以嵌入',
      title: '添加媒体',
      subtitle: '粘贴、拖放或选择图片或 PDF',
      readyToEmbed: '准备嵌入',
      embedPdf: '嵌入 PDF',
      embedImage: '嵌入图片',
      urlPlaceholder: '粘贴链接',
      fetch: '获取',
      browse: '点击浏览',
      dropFiles: '或将文件拖放到这里',
      pasteFromClipboard: '从剪贴板粘贴',
      embedded: '已嵌入',
      errors: {
        unsupportedUrl: '该链接指向的不是图片或 PDF',
        fetchFailed: '无法获取该链接',
        embedFailed: '无法嵌入该文件',
        unsupportedType: '不支持的媒体类型',
        unsupportedDesc: (type: string) => `暂不支持 ${type}`,
      },
    },
    peerSync: {
      title: '协作同步',
      host: '使用 iroh 托管',
      joinPlaceholder: '输入共享代码',
      join: '加入',
      waitingForPeer: '等待对等方…',
      shareCode: '将此代码分享给协作方',
      connecting: '连接中…',
      connected: '已连接',
      sync: '同步',
      localPeer: '本地节点',
      writer: '编辑者',
      writerActive: '编辑者活跃',
      standby: '待命',
      repository: '仓库',
      lastRemoteSync: '上次远程同步',
      remotePeers: '远程节点',
      noRemotePeers: '没有远程节点',
      livePaused: '实时同步已暂停',
      peerModes: {
        'owner-device': '所有者设备',
      },
      repositoryStatus: {
        localOnly: '仅本地',
        initializing: '初始化中',
        offline: '离线',
        queued: (count: number) => `${count} 项排队中`,
        remoteSynced: '远程已同步',
        idle: '空闲',
      },
      sessionPhase: {
        idle: '空闲',
        pulling: '正在拉取',
        pushing: '正在推送',
        closed: '已关闭',
        live: (phase: string) => `实时 / ${phase}`,
      },
    },
  },
  dialogs: {
    closeSrOnly: '关闭',
  },
  whatsNew: {
    title: '更新内容',
    dismiss: '知道了',
    back: '上一步',
    next: '下一步',
    pdfQuote: {
      title: '引用 PDF 内容',
      description:
        '在 PDF 中选中文字并选择“引用”，再点按页面即可插入，并附带指向原文的链接。',
    },
    pdfAnchoring: {
      title: '将笔记锚定到 PDF 页面',
      description:
        '写在 PDF 某一页上的内容会附着在那一页。移动 PDF 或更改版式时，笔记仍留在页面上原来的位置。用“锚定到页面”也可以这样固定图片和形状。',
    },
    flags: {
      title: '在画布上插上旗标',
      description:
        '使用旗标工具（B）插上旗标，并选择类型或自建类型。在画布顶部的列表中或按 [ 和 ] 在旗标之间跳转，打开右上角的“旗标”即可查看所有笔记中的旗标。',
    },
    canvasStyle: {
      title: '为每个画布设置样式',
      description:
        '选择网格、点、线条或自定义图片，并设置颜色。“画布样式”只更改当前画布，默认样式在设置中修改。',
    },
    ruler: {
      title: '用直尺画直线',
      description: '在工具栏中打开“直尺”，拖动旋钮调整角度，然后沿边缘绘制。',
    },
    rotate: {
      title: '旋转图片、形状和手绘',
      description:
        '选中后拖动上方的手柄即可旋转。按住 Shift 可按 15° 步进旋转。',
    },
  },
  onboarding: {
    skip: '跳过设置',
    back: '上一步',
    continue: '继续',
    finish: '完成',
    stepLabel: (current: number, total: number) =>
      `第 ${current} 步，共 ${total} 步`,
    welcome: {
      eyebrow: '欢迎',
      title: 'Myelin Notes',
      description:
        '只需几个简单步骤，即可设置好你的无限画布，用来手写和输入文字。',
      language: '语言',
      start: '开始使用',
    },
    input: {
      eyebrow: '手写笔与触摸',
      title: '你打算怎么绘图？',
      description: '你可以在这里或稍后在设置中更改手指在画布上的作用。',
    },
    privacy: {
      eyebrow: '隐私',
      title: '帮助改进 Myelin Notes',
      description: '分析功能默认关闭。打开它可以帮助改进 Myelin Notes。',
      collected: '我们会收集你使用了哪些功能、应用版本以及崩溃报告。',
      notCollected:
        '我们绝不会收集你的笔记、文件名或手写内容。在 Android 上，Google 的手写识别会向 Google 发送使用统计数据，但绝不会发送你书写的内容。',
      policy: '阅读隐私政策',
    },
    sync: {
      eyebrow: '同步',
      title: '你想把笔记保存在哪里？',
      description:
        '笔记保存在本设备上，你也可以连接 GitHub 或 Google 云端硬盘来备份笔记，并在多台设备之间同步。',
      later: '也可以稍后在设置中配置。',
      incomplete: '你需要完成其中一种存储方式的设置。之后可以在设置中更改。',
    },
    sample: {
      eyebrow: '画布',
      title: '要从示例画布开始吗？',
      description: '我们会创建一块画布，里面有一些功能供你试用。',
      start: '打开画布',
      skip: '从空白开始',
      canvasName: '入门',
      defaultTemplateName: '标题和日期',
      highlights: {
        frame: '一个页面框，里面有代码、公式和 Mermaid 图',
        canvas: '放在画布上、页面旁边的文本和 LaTeX 块',
        syntax: '一份 Markdown 快捷方式列表',
        checklist: '一份简短的清单，帮你快速上手',
      },
    },
    starter: {
      frameName: '基础功能',
      title: '入门',
      intro:
        '这是一个页面框，一份放在画布上的文档。你可以移动它、调整大小，或在旁边添加更多页面框。',
      tipTitle: '按 / 插入内容',
      tipBody:
        '在页面框中输入 `/` 即可插入标题、表格、代码、公式、嵌入内容和日期。',
      codeHeading: '代码块',
      codeBody: '输入三个反引号和语言名，即可创建代码块。',
      mathHeading: '数学公式',
      mathBody:
        '像 $E = mc^2$ 这样的行内公式会留在句子中，而 `$$` 会让公式独占一行：',
      diagramHeading: 'Mermaid 图表',
      diagramBody: '输入 `/diagram` 即可插入 Mermaid 图表。',
      diagramNodes: {
        idea: '想法',
        note: '笔记',
        canvas: '画布',
      },
      syntaxHeading: 'Markdown 快捷方式',
      syntaxColumns: {
        type: '输入',
        get: '得到',
      },
      syntaxRows: {
        checklist: '待办清单',
        callout: '提示框，就像上面那个',
        math: '公式块',
      },
      linkTip: '输入两个方括号即可链接到其他笔记，自动补全会帮你填写名称。',
      mediaHeading: '图片、PDF 和视频',
      mediaBody:
        '把文件拖到画布上，或者在页面中输入 / 并选择「嵌入」，YouTube 链接也可以这样嵌入。',
      checklistHeading: '动手试试',
      checklistDone: '打开入门画布',
      checklistTodo1: '自己添加一个页面框',
      checklistTodo2: '在里面写点内容',
      canvas: {
        heading: '这就是画布',
        body: '你可以把文本框和 LaTeX 块放在画布上任意位置，然后移动、缩放，或把它们排列在页面旁边。',
        latexCaption: '画布上的一个 LaTeX 块：',
        toolbarHint: '其他内容都可以通过工具栏顶部的 + 按钮添加。',
      },
    },
  },
  conversion: {
    title: '更新你的资料库',
    description:
      '你的笔记使用旧格式保存，需要先转换才能打开。原始笔记会保留在此设备上。同时请更新其他设备上的 Myelin：旧版本无法打开转换后的笔记。',
    convert: '转换笔记',
    later: '暂不',
    retry: '重试',
    cancel: '取消',
    converting: '正在转换笔记',
    keepOpen: '请在完成前保持 Myelin 打开。',
    preparing: '正在准备…',
    progress: (completed: number, total: number) =>
      `第 ${completed} 个，共 ${total} 个笔记`,
    finishing: '正在保存转换后的笔记…',
    doneTitle: '部分笔记需要留意',
    doneDescription: '除以下笔记外，资料库已就绪。无法转换的笔记保持原样。',
    done: '继续',
    needsConnection:
      '转换已同步的资料库需要连接 GitHub 或 Google Drive。你的笔记是安全的。请检查网络连接后重试。',
    notConverted: '此笔记使用旧格式。请转换资料库后再打开。',
    cannotOpen: '无法打开此笔记',
    skippedSummary: '部分笔记无法同步。',
    skipped: '以下笔记无法同步，在此设备和你的仓库中均保持原样：',
    reasons: {
      missing: '文件缺失。',
      damaged: '文件已损坏。',
      newer: '由更新版本的 Myelin 创建。',
      'would-lose-content': '转换会丢失部分内容。',
      failed: '无法转换。',
      crashed: '转换此笔记时 Myelin 意外关闭，可能是因为它对本设备来说过大。',
      version: '其某个历史版本无法转换。',
      'missing-media': '此笔记或其历史版本中的部分图片或文件缺失或损坏。',
    },
  },
  unreadableNotes: {
    title: '未更改任何链接或旗标',
    description: (names: string) =>
      `以下笔记无法读取：${names}。请恢复其早期版本或将其删除，然后重试。`,
  },
  shutdown: {
    title: '正在保存更改…',
    description: '退出前正在将待同步的更改推送到仓库。',
    progress: (count: number) => `正在同步 ${count} 项更改…`,
    forceQuit: '仍要退出',
    forceQuitHint: '未同步的更改会保留在队列中，下次启动时重试。',
    failedTitle: '无法保存你的更改',
    failedDescription:
      '保存失败，因此窗口保持打开。现在退出将丢失未保存的更改。',
    back: '返回应用',
  },
};

export default zhHans;
