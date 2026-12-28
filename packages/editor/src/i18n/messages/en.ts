const en = {
  common: {
    close: 'Close',
    cancel: 'Cancel',
    done: 'Done',
    clear: 'Clear',
    copy: 'Copy',
    copied: 'Copied',
    you: 'You',
    none: 'None',
    never: 'Never',
    or: 'or',
  },
  plan: {
    title: 'Upgrade to Myelin Notes Pro',
    description:
      'A one-time purchase, support the development and unlock some cool features!',
    haveLicense: 'I have a license',
    features: {
      agents: {
        title: 'AI agents over MCP',
        description:
          'Let the AI app you already use read your notes and, when you allow it, write to them.',
      },
      code: {
        title: 'Run code blocks',
        description:
          'Run the code in a page and see its output right beside it.',
      },
      canvasImage: {
        title: 'Your own canvas background',
        description: 'Use any image as the background behind your notes.',
      },
      transcription: {
        title: 'More accurate transcription',
        description:
          'Download larger on-device models that transcribe more accurately, especially outside English.',
      },
      handwriting: {
        title: 'Search your handwriting',
        description:
          'Find words you wrote by hand with canvas search. Ink is recognized on your device.',
      },
      limits: {
        title: 'Higher limits',
        description:
          'Up to 8 flag types, unlimited flags per note, and 16 pen presets.',
      },
    },
    upgrade: 'Upgrade',
    purchaseFailed: 'The purchase could not be completed.',
  },
  tabBar: {
    library: 'Library',
    home: 'Home',
    settings: 'Settings',
  },
  updater: {
    action: 'Update',
    installing: 'Updating',
    available: (version: string) =>
      `Version ${version} is available. Install it and restart.`,
    failed: 'Update failed',
    windowStillOpen:
      'Another window didn’t finish saving, so the update was not installed. Check that window, then choose Update again.',
    saveTimedOut: 'Saving took too long. Choose Update to try again.',
  },
  windowControls: {
    minimize: 'Minimize',
    maximize: 'Maximize',
    restore: 'Restore',
  },
  colorPicker: {
    customColor: 'Custom color',
    addColor: 'Add color',
  },
  sidebar: {
    searchPlaceholder: 'Search your library...',
    explorer: 'Explorer',
    tags: 'Tags',
    collapse: 'Collapse sidebar',
    expand: 'Expand sidebar',
    close: 'Close sidebar',
    resize: 'Resize sidebar',
    resizeTags: 'Resize tags',
    graph: 'Open graph',
    christmas: {
      decorateTree: 'Decorate the tree',
      lightHouse: 'Light up the house',
      daysUntil: (days: number) =>
        days === 1 ? '1 day until Christmas' : `${days} days until Christmas`,
    },
  },
  commandPalette: {
    title: 'Command Palette',
    placeholder: 'Search commands...',
    searchPlaceholder: 'Search notes...',
    loading: 'Loading...',
    noCommandResults: 'No matching commands',
    noNoteResults: 'No matching notes',
    noteResultDescription: 'Canvas note',
    footer: 'Arrow keys to navigate, Enter to run',
    sections: {
      commands: 'Commands',
      notes: 'Notes',
      recent: 'Recent notes',
    },
    commands: {
      openNote: {
        label: 'Open note',
        description: 'Jump to a recent or matching canvas',
      },
      createNote: {
        label: 'Create note',
        description: 'Start a new canvas in the library root',
      },
      openGraph: {
        label: 'Open graph',
        description: 'Map explicit links between canvas notes',
      },
      openFlags: {
        label: 'Open flags',
        description: 'Browse and clean up flags across your notes',
      },
      importMarkdown: {
        label: 'Import Markdown',
        description: 'Create a canvas from a Markdown file',
      },
      importMarkdownToCanvas: {
        label: 'Import Markdown',
        description: 'Add a Markdown page frame to this canvas',
      },
      switchView: {
        label: 'Switch library view',
        description: 'Toggle the library between list and grid',
      },
      refreshRepository: {
        label: 'Refresh repository',
        description: 'Pull the latest remote changes into the library',
      },
    },
    errors: {
      createNote: 'Could not create note',
      refreshRepository: 'Could not refresh repository',
    },
  },
  library: {
    title: 'Digital Library',
    emptyState: {
      title: 'Your library is empty',
      description:
        'Create a canvas to start collecting ideas, notes, and research.',
      cta: 'New Canvas',
    },
    recentlyOpened: 'Recently Opened',
    searchPlaceholder: 'Search studio...',
    explorer: 'Explorer',
    sortLabel: (label: string) => `Sort: ${label}`,
    sortModes: {
      'name-asc': 'Name (A-Z)',
      'name-desc': 'Name (Z-A)',
      modified: 'Recently modified',
      created: 'Recently created',
    },
    viewModeLabel: (label: string) => `View: ${label}`,
    viewModes: {
      tree: 'List',
      grid: 'Grid',
    },
    fileTypes: {
      myelin: 'Canvas',
      mcanvas: 'Canvas',
    },
    createNew: {
      button: 'New',
      folder: 'New Folder',
      canvas: 'New Canvas',
      import: 'Import',
      untitledCanvas: 'Untitled Canvas',
      unnamedFolder: 'Unnamed Folder',
    },
    importPicker: {
      title: 'Import',
      description: 'Choose what you want to bring into your library.',
    },
    importSources: {
      files: {
        label: 'Files',
        description: 'Markdown, PDFs, images, and video from your computer.',
        title: 'Import Files',
        scanning: 'Reading files...',
        empty: 'None of the selected files can be imported',
        selected: (count: number) =>
          `${count} file${count === 1 ? '' : 's'} selected`,
        nativeFile:
          'Native .goodnotes files are not supported yet. Export a Goodnotes folder as PDFs, then import the ZIP.',
        summary: (count: number) =>
          `Imported ${count} file${count === 1 ? '' : 's'}`,
      },
      jupyter_notebook: {
        label: 'Jupyter Notebook',
        description:
          'A .ipynb notebook, with its Markdown and code cells. Format v4 or newer.',
        title: 'Import Jupyter Notebooks',
        scanning: 'Reading notebooks...',
        empty: 'None of the selected files are notebooks',
      },
      goodnotes_zip: {
        label: 'Import from Goodnotes',
        description: 'A Goodnotes folder exported as PDFs.',
        title: 'Import Goodnotes ZIP',
        scanning: 'Reading archive...',
        empty: 'No PDFs found in this ZIP',
        pdfs: (count: number) => `${count} PDF${count === 1 ? '' : 's'}`,
        summary: (count: number) =>
          `Imported ${count} PDF${count === 1 ? '' : 's'}`,
      },
      onenote: {
        label: 'Import from OneNote',
        description:
          'A .onepkg notebook or .one section exported from OneNote.',
        title: 'Import OneNote',
        scanning: 'Reading notebook...',
        empty: 'No pages found in this notebook',
        pages: (count: number) => `${count} page${count === 1 ? '' : 's'}`,
        sections: (count: number) =>
          `${count} section${count === 1 ? '' : 's'}`,
        summary: (count: number) =>
          `Imported ${count} page${count === 1 ? '' : 's'}`,
        skipped: (count: number) =>
          `${count} page${count === 1 ? '' : 's'} could not be imported`,
        skippedSections: (count: number) =>
          `${count} section${count === 1 ? '' : 's'} could not be read`,
      },
      obsidian_vault: {
        label: 'Import from Obsidian',
        description: 'A vault folder, with its notes and attachments.',
        title: 'Import Obsidian Vault',
        scanning: 'Scanning vault...',
        empty: 'No supported files found in this vault',
      },
      workspace_json: {
        label: 'Workspace JSON',
        description: 'A folder exported from Myelin.',
        title: 'Import Workspace JSON',
        scanning: 'Scanning folder...',
        empty: 'No JSON notes or media found in this folder',
      },
    },
    importMarkdown: {
      unsupportedFile: 'Choose a Markdown file (.md, .markdown, or .mdx).',
      failed: 'Markdown import failed',
    },
    importDialog: {
      notes: (count: number) => `${count} note${count === 1 ? '' : 's'}`,
      media: (count: number) => `${count} media file${count === 1 ? '' : 's'}`,
      skippedFiles: (count: number) =>
        `${count} unsupported file${count === 1 ? '' : 's'} will be skipped`,
      conflict: {
        label: 'A folder with this name already exists',
        rename: 'Keep both (rename)',
        replace: 'Replace existing',
      },
      progress: {
        importing: (current: number, total: number) =>
          `Importing ${current} of ${total}...`,
        preparing: 'Preparing import...',
        cancelling: 'Cancelling...',
      },
      summary: {
        title: 'Import complete',
        cancelled: 'Import cancelled',
        imported: (notes: number, media: number) =>
          `Imported ${notes} note${notes === 1 ? '' : 's'} and ${media} media file${media === 1 ? '' : 's'}`,
        skipped: (count: number) =>
          `${count} unsupported file${count === 1 ? '' : 's'} skipped`,
      },
      buttons: {
        import: 'Import',
        cancel: 'Cancel',
        done: 'Done',
      },
    },
    repositoryLoading: 'Loading repository...',
    refreshRepository: {
      label: 'Refresh repository',
      loading: 'Refreshing repository...',
      failed: 'Repository refresh failed',
    },
    semanticTags: {
      title: 'Semantic Tags',
      empty: 'No tags yet',
      emptyHint: 'Create one to filter your library.',
      insights: 'Studio Insights',
      addTag: 'New tag',
      addChild: (tag: string) => `Add tag under #${tag}`,
      toggleChildren: (tag: string) => `Toggle tags under #${tag}`,
      placeholder: 'Tag name...',
      deleteTag: (tag: string) => `Delete #${tag}`,
      deleteUsedTitle: 'Delete used tag?',
      deleteUsedDescription: (tag: string, count: number) =>
        `#${tag} is used by ${count} ${count === 1 ? 'item' : 'items'}. Deleting it will also remove matching child tags from those items.`,
      deleteUsedAction: 'Delete tag',
      stats: {
        totalFiles: 'Total Files',
        folders: 'Folders',
        uniqueTags: 'Unique Tags',
      },
    },
    explorerTree: {
      preparingIndex: 'Indexing notes… More results may appear.',
      indexingUnavailable:
        'Could not index notes. Saved content search will retry later.',
      indexingNotes: (indexed: number, total: number) =>
        `Indexing notes… ${indexed}/${total}. More results may appear.`,
      indexingFailed: (count: number) => `${count} notes could not be indexed.`,
      repositorySetupRequired:
        'Repository setup required. Finish setup in Settings to view files.',
      emptySearch: 'No results found',
      emptyFilter: 'No items match the selected tags',
      emptyDefault: 'No files yet',
      selectedCount: (count: number) => `${count} items`,
    },
    templates: {
      title: 'Templates',
      blankCanvas: 'Blank canvas',
      fromTemplate: 'From template',
      saveAsTemplate: 'Save as template',
      newTemplate: 'New template',
      importTemplate: 'Import template',
      importFailed: 'Could not import the template.',
      emptyFolder:
        'Start new canvases from a template. To turn a canvas into one, long-press or right-click it and choose “Save as template”.',
      exportTemplate: 'Export template',
      savedAsTemplate: (name: string) => `Saved “${name}” as a template`,
      saveFailed: 'Could not save the template.',
      exportFailed: 'Could not export the template.',
      fieldsLabel: 'Template fields',
      fieldHint:
        'Click to insert at the cursor. Filled in when a canvas is created from this template.',
      fieldCopied: (token: string) => `Copied ${token}`,
    },
    folderSettings: {
      menuItem: 'Folder settings…',
      title: 'Folder settings',
      defaultTemplate: 'Default template',
      defaultTemplateHint:
        'Plain “New canvas” in this folder uses the default template.',
      noTemplate: 'None',
      nameRule: 'New canvas name',
      ruleNone: 'None',
      ruleCustom: 'Custom',
      ruleInherit: 'Inherit from parent',
      pattern: 'Name pattern',
      insertToken: 'Insert token',
      preview: 'Preview',
      save: 'Save',
      saveFailed: 'Could not save folder settings.',
    },
    itemMenu: {
      moveTo: 'Move to…',
      moveHere: 'Move here',
      workspace: 'Workspace',
      back: 'Back',
      loadError: 'Unable to load folders.',
      moveError: 'Unable to move items.',

      rename: 'Rename',
      manageTags: 'Manage Tags',
      color: 'Color',
      versionHistory: 'Version History',
      revealInFileManager: 'Reveal in File Manager',
      remove: 'Remove',
    },
    renameReferencesDialog: {
      title: 'Update linked mentions?',
      description: (mentionCount: number, noteCount: number) =>
        `${mentionCount} linked mention${mentionCount === 1 ? '' : 's'} in ${noteCount} other note${noteCount === 1 ? '' : 's'} will be rewritten to match the new name.`,
      always: 'Always update without asking',
      yes: 'Update',
      no: 'Skip',
    },
    tagDialog: {
      title: 'Manage Tags',
      description: (name: string) => `Tags on ${name}`,
      activeTags: 'Active Tags',
      noTags: 'No tags yet',
      available: 'Available',
      createNew: 'Create new tag',
      placeholder: 'Tag name...',
    },
  },
  flagsPage: {
    title: 'Flags',
    searchPlaceholder: 'Search flags, notes, folders...',
    empty: 'No flags yet.',
    allTypes: 'All',
    noMatches: 'No flags match.',
    loadFailed: 'Could not load flags',
    selectAll: 'Select all',
    selected: (count: number) => `${count} selected`,
    changeType: 'Change type',
    delete: 'Delete',
    deleteTitle: (count: number) =>
      `Delete ${count} ${count === 1 ? 'flag' : 'flags'}?`,
    deleteDescription: 'They will be removed from their notes.',
    editFailed: 'Could not update flags',
    unreadNotes: (names: string) =>
      `These notes couldn’t be read, so their flags aren’t shown: ${names}`,
  },
  graph: {
    title: 'Graph',
    explicitLinks: 'Explicit links',
    searchPlaceholder: 'Search graph...',
    recenter: 'Recenter',
    zoomIn: 'Zoom in',
    zoomOut: 'Zoom out',
    tags: 'Tags',
    openNote: 'Open note',
    emptySelection: 'Select a note to inspect its links.',
    noCanvasNotes: 'No canvas notes yet.',
    noLinks: 'Add explicit note links to connect this graph.',
    loadFailed: 'Could not load graph.',
    outgoing: 'Outgoing links',
    backlinks: 'Backlinks',
    graphStats: (notes: number, links: number) =>
      `${notes} note${notes === 1 ? '' : 's'}, ${links} link${links === 1 ? '' : 's'}`,
    linkCount: (incoming: number, outgoing: number) =>
      `${outgoing} outgoing, ${incoming} backlink${incoming === 1 ? '' : 's'}`,
  },
  versionHistory: {
    title: 'Version History',
    description: (name: string) => `Previous versions of ${name}`,
    empty: 'No versions yet',
    loadFailed: 'Could not load version history',
    restore: 'Restore',
    restoring: 'Restoring...',
    restored: 'Version restored',
    restoreFailed: 'Could not restore version',
  },
  settings: {
    theme: {
      title: 'Theme',
      eyebrow: 'Appearance',
      options: {
        light: 'Light',
        dark: 'Dark',
        system: 'System',
        christmas: 'Christmas',
      },
    },
    canvasStyle: {
      title: 'Canvas Style',
      eyebrow: 'Surface Layer',
      options: {
        grid: 'Grid',
        dots: 'Dots',
        blank: 'Blank',
        lines: 'Lines',
        image: 'Image',
      },
      backgroundColor: {
        label: 'Background color',
        description:
          'Fill the canvas behind the pattern with the theme color or one you pick.',
        options: {
          theme: 'Default',
          custom: 'Custom',
        },
        confirm: 'Apply',
      },
      sections: {
        pattern: 'Pattern',
        colors: 'Colors',
      },
      patternColor: {
        label: 'Pattern color',
        description: 'Color of the grid, dots, or lines.',
      },
      image: {
        label: 'Background image',
        description: 'Tiled across the canvas. Large images are scaled down.',
        choose: 'Choose image',
        failed: 'Could not load that image',
      },
      perCanvas: {
        button: 'Canvas style',
        followingDefault:
          'Following the default from Settings. Any change here applies to this canvas only.',
        custom: 'This canvas has its own style.',
        reset: 'Use default',
      },
    },
    language: {
      title: 'Language',
      eyebrow: 'Interface',
    },
    input: {
      title: 'Input',
      eyebrow: 'Pen & Touch',
      mode: {
        label: 'Drawing input',
        description:
          'Pen: draw with a stylus and pan with your finger. Touch: draw with your finger, and pan or zoom with two fingers.',
        options: {
          pen: 'Pen',
          touch: 'Touch',
        },
      },
      penBarrelButtonImmediate: {
        label: 'Switch to eraser immediately',
        description:
          'Switch to the eraser as soon as the pen button is pressed. When off, apply the switch after the pen lifts.',
      },
      toolbarSide: {
        label: 'Toolbar side',
        description:
          'Which edge of the canvas the tools toolbar sits on. Left-handed writers may prefer the right.',
        options: {
          left: 'Left',
          right: 'Right',
        },
      },
    },
    pageFrameEditing: {
      title: 'Page Frame Editing',
      eyebrow: 'Document View',
      defaultPageLayout: {
        label: 'Default page layout',
        description: 'Choose how new page frames arrange content.',
        options: {
          vertical: 'Pages',
          continuous: 'Continuous',
        },
      },
      fitWholePage: {
        label: 'Fit whole page when editing',
        description:
          'Zoom out to show the full page height when entering page-frame edit mode.',
      },
      hoverPreview: {
        label: 'Show hover previews for note links',
        description:
          'Reveal a thumbnail and title when you hover a linked note.',
      },
      requireModifier: {
        label: (key: string) => `Require ${key}-click to follow links`,
        description: (key: string) =>
          `When off, a plain click follows note links and hyperlinks. When on, hold ${key} to follow, so single clicks place the cursor.`,
      },
      renameReferences: {
        label: 'Always update links after renaming notes',
        description:
          'When off, Myelin Notes asks before changing linked mentions after a note is renamed.',
      },
    },
    repository: {
      title: 'Repository',
      eyebrow: 'Sync',
      kinds: {
        local: {
          label: 'Local',
          description: 'Notes stored on this device only',
        },
        github: {
          label: 'GitHub',
          description: 'Sync to a private GitHub repository',
        },
        googleDrive: {
          label: 'Google Drive',
          description: 'Sync to a folder in your Google Drive',
        },
      },
      auth: {
        title: 'Repository Authentication',
        descriptions: {
          awaitingRedirect: (provider: string) =>
            `Finish signing in with ${provider} in your browser`,
          connected: 'Sign-in is complete',
          unavailable: 'Authentication is unavailable',
          signIn: 'Sign in to connect this repository',
        },
        errors: {
          readState: 'Failed to read authentication state.',
          signIn: 'Failed to sign in.',
        },
        buttons: {
          signIn: 'Sign in',
          signOut: 'Sign out',
        },
        browserCallback: {
          title: (provider: string) => `Signed in to ${provider}`,
          message: 'You can close this tab and return to Myelin Notes.',
        },
        notices: {
          credentialReset: (provider: string) =>
            `Your ${provider} sign-in expired and was reset. Please reconnect.`,
        },
      },
      authStatus: {
        checking: 'Checking',
        authorizing: 'Authorizing',
        connected: 'Connected',
        disconnected: 'Not connected',
      },
      sync: {
        title: 'Repository Sync',
        queuedChanges: 'Queued changes',
        lastSync: 'Last sync',
        remoteRepository: 'Remote Repository',
        driveFolder: 'Drive Folder',
        status: {
          setupRequired: {
            label: 'Setup required',
            description: 'Sign in and choose a repository to enable sync.',
          },
          loading: {
            label: 'Loading',
            description:
              'Loading the cached repository and checking the remote.',
          },
          syncing: {
            label: 'Syncing',
            description: 'Exchanging changes with the remote repository.',
          },
          pending: {
            label: 'Pending',
            description: (count: number, online: boolean) =>
              online
                ? `${count} change${count === 1 ? '' : 's'} queued for upload.`
                : `${count} change${count === 1 ? '' : 's'} queued locally until remote sync recovers.`,
          },
          issue: {
            label: 'Issue',
            onlineDescription:
              'The repository is configured, but the last sync attempt failed.',
            offlineDescription:
              'Remote sync is unavailable. Cached data remains available locally.',
          },
          synced: {
            label: 'Synced',
            upToDate: 'Remote repository is up to date.',
            ready: 'Repository is ready to sync.',
          },
        },
      },
      fields: {
        owner: {
          select: 'Select owner',
          loading: 'Loading account...',
          error: 'Failed to load GitHub account.',
          you: 'You',
          org: 'Org',
        },
        repo: {
          pickOwner: 'Pick owner',
          select: 'Select repository',
          loading: 'Loading repositories...',
          error: 'Failed to load repositories.',
          empty: 'No repositories',
        },
        branch: {
          pickRepo: 'Pick repo',
          select: 'Select branch',
          loading: 'Loading branches...',
          error: 'Failed to load branches.',
          empty: 'No branches',
        },
        folder: {
          label: 'Drive folder name',
          placeholder: 'Myelin',
          error: 'Failed to open the Drive folder.',
        },
      },
    },
    dataExport: {
      title: 'Data',
      eyebrow: 'Workspace',
      export: {
        label: 'Export as Obsidian Vault',
        description:
          'Save your whole workspace to a folder as an Obsidian-compatible vault. Notes become Markdown with frontmatter; other files are copied and the folder structure is preserved.',
        button: 'Export',
        defaultVaultName: 'Myelin Notes Vault',
        loading: 'Exporting Obsidian vault...',
        progress: (current: number, total: number) =>
          `Exporting ${current} of ${total}...`,
        failed: 'Obsidian vault export failed',
        succeeded: (notes: number, media: number) =>
          `Exported ${notes} note${notes === 1 ? '' : 's'} and ${media} media file${media === 1 ? '' : 's'}.`,
        unreadable: (names: string) =>
          `These notes can’t be opened and were left out: ${names}`,
      },
      exportJson: {
        label: 'Export Workspace as JSON',
        description:
          'Save your whole workspace to a folder as JSON. Each note becomes a JSON file encoding its strokes, text, and embedded media (binaries as base64); other files are copied and the folder structure is preserved.',
        button: 'Export',
        defaultExportName: 'Myelin Notes JSON Export',
        loading: 'Exporting workspace as JSON...',
        progress: (current: number, total: number) =>
          `Exporting ${current} of ${total}...`,
        failed: 'JSON export failed',
        succeeded: (notes: number, media: number) =>
          `Exported ${notes} note${notes === 1 ? '' : 's'} and ${media} media file${media === 1 ? '' : 's'}.`,
      },
    },
    transcription: {
      title: 'Transcription',
      eyebrow: 'On-device',
      label: 'Speech-to-text model',
      description:
        'Turns audio recordings into searchable text. Runs entirely on this device, so audio never leaves it. Larger models are more accurate but slower.',
      models: {
        base: {
          label: 'Base',
          description:
            'Fast on any device. Fine for clear speech but makes more mistakes.',
        },
        small: {
          label: 'Small',
          description:
            'More accurate than Base. Runs well on most tablets and computers.',
        },
        'large-v3-turbo': {
          label: 'Large v3 Turbo',
          description:
            'The most accurate. Computers only, and best with a GPU. Live transcripts may fall behind on older machines.',
        },
      },
      size: (megabytes: number) => `${megabytes} MB`,
      download: 'Download',
      included: 'Included',
      delete: 'Delete model',
      downloadFailed: 'Model download failed',
    },
    privacy: {
      title: 'Privacy',
      eyebrow: 'Usage Data',
      analytics: {
        label: 'Share anonymous usage analytics',
        description:
          'Send anonymous product analytics and error reports to help improve Myelin Notes. When off, nothing is sent.',
      },
      policy: {
        label: 'Privacy policy',
        description:
          'What leaves your device, who receives it, and how long it is kept. Opens trymyelin.app in your browser.',
      },
    },
    mcp: {
      title: 'Model Context Protocol',
      eyebrow: 'AI Agents',
      enabled: {
        label: 'Enable local MCP server',
        description:
          'Expose this running Myelin Notes app to local AI agents on 127.0.0.1.',
      },
      port: {
        label: 'Local port',
        description:
          'The server restarts on the new port when you leave the field.',
      },
      installPrompt: {
        label: 'Agent install prompt',
        description:
          'Copy this into your agent to connect it to this running app.',
        prompt: (endpoint: string) =>
          `Install the Myelin Notes MCP server for this running desktop app. Use Streamable HTTP with the endpoint ${endpoint}. Name the server myelin. This server is local to this computer, so Myelin Notes must stay open with MCP enabled.`,
      },
      directWrites: {
        label: 'Allow direct MCP writes',
        description:
          'Permit agents to create page frames and replace page-frame Markdown.',
      },
      startFailed: (port: number) =>
        `Couldn't start the MCP server on port ${port}`,
    },
    keybinds: {
      title: 'Keybinds',
      resetAll: 'Reset all',
      pressKey: 'Press a key...',
      pressKeyOrButton: 'Press a key or button...',
      unbound: 'Unbound',
      empty:
        'No keybindings registered yet. They appear once you open a canvas.',
      categories: {
        app: 'App',
        canvas: 'Canvas',
        editor: 'Editor',
      },
      actions: {
        'app:command-palette': {
          label: 'Command Palette',
          description: 'Open app commands and note navigation',
        },
        'canvas:undo': {
          label: 'Undo',
          description: 'Revert the last canvas change',
        },
        'canvas:redo': {
          label: 'Redo',
          description: 'Reapply the last reverted canvas change',
        },
        'canvas:select-all': {
          label: 'Select All',
          description: 'Select everything on the canvas',
        },
        'canvas:find': {
          label: 'Find in Canvas',
          description: 'Search text and handwriting on this canvas',
        },
        'canvas:pan': {
          label: 'Pan',
          description: 'Hold to drag the canvas',
        },
        'canvas:delete': {
          label: 'Delete',
          description: 'Remove selected elements',
        },
        'canvas:tool-select': {
          label: 'Select Tool',
          description: 'Select and move elements',
        },
        'canvas:tool-pen': {
          label: 'Pen Tool',
          description: 'Draw with the pen',
        },
        'canvas:tool-highlighter': {
          label: 'Highlighter Tool',
          description: 'Highlight with translucent ink',
        },
        'canvas:tool-eraser': {
          label: 'Eraser Tool',
          description: 'Erase strokes',
        },
        'canvas:tool-text': {
          label: 'Text Tool',
          description: 'Create a new text node',
        },
        'canvas:tool-flag': {
          label: 'Flag Tool',
          description: 'Place a flag',
        },
        'canvas:tool-wheel': {
          label: 'Tool Wheel',
          description: 'Open the tool wheel at the cursor',
        },
        'canvas:flag-previous': {
          label: 'Previous Flag',
          description: 'Jump to the previous flag in this canvas',
        },
        'canvas:flag-next': {
          label: 'Next Flag',
          description: 'Jump to the next flag in this canvas',
        },
        'canvas:insert-frame': {
          label: 'Insert Page Frame',
          description: 'Place a new page frame on the canvas',
        },
        'canvas:insert-embed': {
          label: 'Insert Media',
          description: 'Insert an image, PDF, or file',
        },
        'editor:bold': {
          label: 'Bold',
          description: 'Toggle bold formatting',
        },
        'editor:italic': {
          label: 'Italic',
          description: 'Toggle italic formatting',
        },
        'editor:underline': {
          label: 'Underline',
          description: 'Toggle underline formatting',
        },
        'editor:strikethrough': {
          label: 'Strikethrough',
          description: 'Toggle strikethrough formatting',
        },
        'editor:code': {
          label: 'Code',
          description: 'Toggle inline code formatting',
        },
      },
    },
    pro: {
      title: 'Myelin Notes Pro',
      eyebrow: 'Upgrade',
      active: 'Active',
      thanks: {
        label: 'Pro is active',
        description: 'Thanks for supporting Myelin. Enjoy!',
      },
      key: {
        label: 'License key',
        description:
          'Paste the key from your purchase email. One key works on up to 3 devices.',
        descriptionAndroid: 'Already have a license key? Enter it here.',
        action: 'Activate',
      },
      buy: {
        label: 'Buy Pro',
        description: 'A one-time purchase from the Myelin website.',
        descriptionIos:
          'A one-time purchase that unlocks Pro on your Apple devices.',
        descriptionAndroid: 'A one-time purchase through Google Play.',
        action: 'Buy Pro',
      },
      restore: {
        label: 'Restore purchases',
        description: 'Unlock Pro you already bought with this Apple ID.',
        action: 'Restore',
        none: 'No App Store purchase was found for this Apple ID.',
      },
      email: {
        label: 'Already have Pro?',
        description:
          'Enter the email address you bought it with and we will send you a code.',
        codeSent: 'Enter the 8-digit code we emailed you.',
        codeLabel: 'Code',
        send: 'Send code',
        verify: 'Verify',
      },
      desktop: {
        label: 'Use Pro on your computer',
        description:
          'Enter your email and we will send you a license key for Mac, Windows, or Linux. It works on 1 computer.',
        send: 'Send key',
        sent: 'Check your inbox for your license key.',
      },
      deactivate: {
        label: 'This device',
        description:
          'Remove Pro from this device to free a slot for another one.',
        action: 'Deactivate',
      },
      errors: {
        invalid: 'That key or code is not valid.',
        limit:
          'This key is already active on as many devices as it allows. Deactivate it on one of them first.',
        failed: 'Could not reach the license server. Please try again.',
      },
    },
    about: {
      title: 'About',
      eyebrow: 'Application',
      version: {
        label: 'Version',
        description: 'The version of Myelin Notes currently installed.',
      },
    },
  },
  canvas: {
    openNoteLinkFailed: 'Failed to open note link',
    openBacklinkFailed: 'Failed to open backlink',
    autocomplete: {
      suggestions: 'Autocomplete suggestions',
      searching: 'Searching...',
      noMatches: 'No matches.',
      loadFailed: 'Could not load suggestions.',
    },
    kind: 'Canvas',
    frame: {
      addBlankPage: 'Add blank page',
      deletePage: 'Delete page',
      displayNameLabel: 'Page frame display name',
      menu: 'Menu',
      openMenu: 'Open frame menu',
      rename: 'Rename',
      pages: 'Pages',
      continuous: 'Continuous',
      columns: 'Columns',
      figureCaptionPlaceholder: 'Add a caption',
      letterSize: 'Letter',
      a4Size: 'A4',
      customSize: 'Custom',
      customSizeHint: "Drag the page's side edges to set its width.",
      pageNumbers: 'Page numbers',
      pageSetup: 'Page setup',
      pageSize: 'Size',
      pageMargins: 'Margins',
      inchesUnit: 'in',
      export: 'Export',
    },
    export: {
      title: 'Export',
      exportCanvasPdf: 'Export canvas as PDF',
      format: 'Format',
      includeAnnotations: 'Include annotations',
      annotationsHint: 'Drawings and notes on the page',
      exporting: 'Exporting…',
      tryAgain: 'Try again',
      exportedWithWarnings: 'Exported with warnings',
      complete: 'Export complete',
    },
    search: {
      placeholder: 'Find in canvas',
      noResults: 'No results',
      next: 'Next match',
      previous: 'Previous match',
    },
    widget: {
      title: 'Widget',
    },
    codeOutput: {
      title: 'Code output',
      detach: 'Detach from code block',
      running: 'Running',
      stop: 'Stop',
      stopped: 'Stopped',
      failed: 'Failed',
      exitCode: (code: number | null) => `Exit ${code}`,
      doneIn: (duration: string) => `Done in ${duration}`,
      empty: 'No output',
      droppedLines: (count: number) => `… ${count} earlier lines dropped`,
    },
    textFormatting: {
      bold: 'Bold',
      italic: 'Italic',
      underline: 'Underline',
      strikethrough: 'Strikethrough',
      font: 'Font',
      color: 'Color',
      sans: 'Sans',
      serif: 'Serif',
      mono: 'Mono',
      custom: 'Custom',
      lineSpacing: 'Line spacing',
      lineSpacingCompact: 'Compact',
      lineSpacingNormal: 'Normal',
      lineSpacingRelaxed: 'Relaxed',
      lineSpacingDouble: 'Double',
    },
    statusBar: {
      fps: (fps: number) => `${fps} fps`,
      fitContent: 'Fit content in viewport',
      lockZoom: 'Lock zoom',
      unlockZoom: 'Unlock zoom',
    },
    slashInsert: {
      pageBreak: {
        title: 'Page break',
        subtitle: 'Start a new page',
      },
      heading1: {
        title: 'Heading 1',
        subtitle: 'Turn this block into a top-level heading',
      },
      heading2: {
        title: 'Heading 2',
        subtitle: 'Turn this block into a section heading',
      },
      heading3: {
        title: 'Heading 3',
        subtitle: 'Turn this block into a small heading',
      },
      quote: {
        title: 'Quote',
        subtitle: 'Turn this block into a blockquote',
      },
      callout: {
        title: 'Callout',
        subtitle: 'Insert a highlighted note callout',
      },
      bulletList: {
        title: 'Bullet list',
        subtitle: 'Turn this block into a bulleted list item',
      },
      numberedList: {
        title: 'Numbered list',
        subtitle: 'Turn this block into a numbered list item',
      },
      todo: {
        title: 'To-do',
        subtitle: 'Turn this block into a checkable to-do item',
      },
      paragraph: {
        title: 'Paragraph',
        subtitle: 'Reset this block back to plain body text',
      },
      table: {
        title: 'Table',
        subtitle: 'Insert a table with header and body rows',
      },
      codeBlock: {
        title: 'Code block',
        subtitle: 'Insert a fenced code block',
      },
      mathBlock: {
        title: 'Math block',
        subtitle: 'Insert a fenced math block',
      },
      diagram: {
        title: 'Diagram',
        subtitle: 'Insert a Mermaid diagram',
      },
      bold: {
        title: 'Bold',
        subtitle: 'Insert **bold** markdown',
      },
      italic: {
        title: 'Italic',
        subtitle: 'Insert *italic* markdown',
      },
      link: {
        title: 'Link',
        subtitle: 'Insert [label](url) markdown',
      },
      noteLink: {
        title: 'Note link',
        subtitle: 'Insert [[note]] link to another note',
      },
      inlineCode: {
        title: 'Inline code',
        subtitle: 'Insert `code` markdown',
      },
      embed: {
        title: 'Embed',
        subtitle: 'Insert ![alt](url) — images, videos, YouTube, link cards',
      },
      today: {
        title: 'Today',
        subtitle: "Insert today's date",
      },
      tomorrow: {
        title: 'Tomorrow',
        subtitle: "Insert tomorrow's date",
      },
      yesterday: {
        title: 'Yesterday',
        subtitle: "Insert yesterday's date",
      },
      now: {
        title: 'Now',
        subtitle: 'Insert the current date and time',
      },
    },
    backlinks: {
      title: 'Backlinks',
      linkedMentions: 'Linked mentions',
    },
    flags: {
      title: 'Flags',
      untitled: 'Flag',
      pdfPage: (fileName: string, page: number) => `${fileName} · p.${page}`,
      rename: 'Rename',
      remove: 'Remove',
      previous: 'Previous flag',
      next: 'Next flag',
      changeType: 'Change flag type',
    },
    flagTypes: {
      todo: 'To-do',
      review: 'Review',
      newFlag: 'New flag',
      addType: 'Add flag type',
      edit: 'Edit flag',
      remove: 'Delete flag',
      name: 'Flag name',
      removeTitle: (name: string) => `Delete “${name}”?`,
      removeDescription: (count: number) =>
        count === 1
          ? '1 flag uses this type. It will be deleted from your notes too.'
          : `${count} flags use this type. They will be deleted from your notes too.`,
      removeConfirm: 'Delete',
      kept: 'The flag type was not deleted',
      keptDescription: (names: string) =>
        `These notes couldn’t be read and may still use it: ${names}`,
    },
    toolbar: {
      clickForOptions: 'click for options',
      customizeWheel: 'Tools & presets',
      insert: 'Insert',
      ruler: 'Ruler',
      canvasTools: 'Canvas tools',
    },
    selectionToolbar: {
      anchor: 'Anchor to page',
      unanchor: 'Unanchor from page',
      makeSpace: 'Make space in page',

      label: 'Selection order',
      copy: 'Copy',
      copied: 'Copied to clipboard',
      cut: 'Cut',
      moveHigher: 'Move forward',
      moveLower: 'Move backward',
      delete: 'Delete',
      lock: 'Lock',
      unlock: 'Unlock',
      crop: 'Crop',
      applyCrop: 'Apply crop',
      openSource: 'Open source link',
      editPoints: 'Edit points',
      finishEditingPoints: 'Finish editing points',
      fillShape: 'Fill shape',
      bold: 'Bold',
      italic: 'Italic',
    },
    pdfNavigator: {
      previousPage: 'Previous page',
      nextPage: 'Next page',
      goToPage: 'Go to page',
      pageNumber: 'Page number',
    },
    pdfQuote: {
      quote: 'Quote',
      sourceMissing: 'The quoted PDF isn’t in this note.',
    },
    insert: {
      title: 'Insert',
      soon: 'Soon',
      paste: {
        label: 'Paste',
        description: 'Paste from the clipboard',
      },
      frame: {
        label: 'Page frame',
        description: 'A new page to write in',
      },
      embed: {
        label: 'Image or PDF',
        description: 'Drop in files or paste a URL',
      },
      photo: {
        label: 'Take photo',
        description: 'Capture and insert a photo',
      },
      latex: {
        label: 'LaTeX',
        description: 'A math block you can write equations in',
      },
      audio: {
        label: 'Audio',
        description: 'Record or import a voice memo',
      },
    },
    camera: {
      requesting: 'Opening camera...',
      unavailable: 'Camera unavailable',
      takePhoto: 'Take photo',
      cancel: 'Cancel',
      captureFailed: 'Could not capture photo',
    },
    audioPlayer: {
      requestingMic: 'Requesting microphone...',
      requestingMicAccess: 'Requesting microphone access',
      micUnavailable: 'Microphone unavailable',
      tapToRecord: 'Tap to record',
      waitingForRecording: 'Waiting for recording',
      startRecording: 'Start recording',
      stopRecording: 'Stop recording',
      processingRecording: 'Processing recording...',
      tryRecordingAgain: 'Try recording again',
      playAudio: 'Play audio',
      pauseAudio: 'Pause audio',
      transcribe: 'Transcribe audio',
      transcribing: 'Transcribing audio...',
      transcribingOn: (peer: string) => `Transcribing on ${peer}...`,
      transcriptionUnavailable:
        'Transcription requires a device that supports it',
      playFrom: (time: string) => `Play from ${time}`,
      showTranscript: 'Show transcript',
      hideTranscript: 'Hide transcript',
      noSpeechDetected: 'No speech detected',
      transcriptionFailed: 'Transcription failed',
    },
    toolShelf: {
      title: 'Tools & presets',
      empty: 'Wheel disabled - right-click will not open it.',
      tools: 'Tools',
      presets: 'Presets',
    },
    toolPresets: {
      label: (tool: string, size: number) => `${tool} · ${size}px`,
      save: 'Save current pen as preset',
      saveShort: 'Save as preset',
      saveNeedsPen: 'Pick the pen or highlighter first.',
      saveFull: (max: number) => `Presets are full - ${max} of ${max}.`,
      wheelFull: (max: number) => `Wheel is full - ${max} of ${max}.`,
      updateToCurrent: 'Update to current',
      showInWheel: 'Show in wheel',
      removeFromWheel: 'Remove from wheel',
      toolbarLabel: 'Pen presets',
      delete: 'Delete preset',
    },
    tools: {
      select: 'Select',
      pen: 'Pen',
      highlighter: 'Highlighter',
      eraser: 'Eraser',
      text: 'Text',
      flag: 'Flag',
    },
    toolOptions: {
      color: 'Color',
      stroke: 'Stroke',
      size: 'Size',
      font: 'Font',
      fontSize: 'Font Size',
      mode: 'Mode',
      rectangle: 'Rectangle',
      lasso: 'Lasso',
      precise: 'Precise',
      fine: (value: number) => `Fine (${value})`,
      medium: (value: number) => `Medium (${value})`,
      bold: (value: number) => `Bold (${value})`,
      pressure: 'Pressure',
      growWhenScrubbing: 'Grow when scrubbing',
      stabilization: 'Stabilization',
      lineStyle: 'Line',
      solid: 'Solid',
      dashed: 'Dashed',
      addCustomColor: 'Add custom color',
      deleteColor: 'Delete color',
      decreaseFontSize: 'Decrease font size',
      increaseFontSize: 'Increase font size',
      flagType: 'Flag',
    },
    embedComposer: {
      dropToEmbed: 'Drop to embed',
      title: 'Add media',
      subtitle: 'Paste, drop, or pick an image or PDF.',
      readyToEmbed: 'Ready to embed',
      embedPdf: 'Embed PDF',
      embedImage: 'Embed image',
      urlPlaceholder: 'Paste a URL',
      fetch: 'Fetch',
      browse: 'Click to browse',
      dropFiles: 'or drop files here',
      pasteFromClipboard: 'paste from clipboard',
      embedded: 'embedded',
      errors: {
        unsupportedUrl: 'That link does not point to an image or PDF.',
        fetchFailed: "Couldn't fetch that link.",
        embedFailed: "Couldn't embed that file.",
        unsupportedType: 'Unsupported media type',
        unsupportedDesc: (type: string) => `${type} is not currently supported`,
      },
    },
    peerSync: {
      title: 'Peer Sync',
      host: 'Host with iroh',
      joinPlaceholder: 'Share code',
      join: 'Join',
      waitingForPeer: 'Waiting for peer...',
      shareCode: 'Share this code with a peer',
      connecting: 'Connecting...',
      connected: 'Connected',
      sync: 'Sync',
      localPeer: 'Local peer',
      writer: 'Writer',
      writerActive: 'Writer active',
      standby: 'Standby',
      repository: 'Repository',
      lastRemoteSync: 'Last remote sync',
      remotePeers: 'Remote peers',
      noRemotePeers: 'No remote peers',
      livePaused: 'Live sync paused',
      peerModes: {
        'owner-device': 'Owner device',
      },
      repositoryStatus: {
        localOnly: 'Local only',
        initializing: 'Initializing',
        offline: 'Offline',
        queued: (count: number) => `${count} queued`,
        remoteSynced: 'Remote synced',
        idle: 'Idle',
      },
      sessionPhase: {
        idle: 'Idle',
        pulling: 'Pulling',
        pushing: 'Pushing',
        closed: 'Closed',
        live: (phase: string) => `Live / ${phase}`,
      },
    },
  },
  dialogs: {
    closeSrOnly: 'Close',
  },
  whatsNew: {
    title: "What's new",
    dismiss: 'Got it',
    back: 'Back',
    next: 'Next',
    pdfQuote: {
      title: 'Quote from PDFs',
      description:
        'Select text in a PDF and choose Quote, then tap a page to drop it in with a link back to where it came from.',
    },
    pdfAnchoring: {
      title: 'Anchor notes to PDF pages',
      description:
        'What you write on a PDF page is attached to that page. Move the PDF or change its layout, and your notes stay in the same spot on the page. Anchor to page pins images and shapes the same way.',
    },
    flags: {
      title: 'Flag spots on your canvas',
      description:
        'Use the Flag tool (B) to drop a flag, and pick its type or make your own. Jump between flags from the list at the top of the canvas or with [ and ], and open Flags at the top right to see them across all your notes.',
    },
    canvasStyle: {
      title: 'Give each canvas its own style',
      description:
        'Pick a grid, dots, lines or your own image, and set the colors. Canvas style changes only the canvas you are on; Settings sets the default.',
    },
    ruler: {
      title: 'Draw straight lines with the ruler',
      description:
        'Turn on the Ruler in the toolbar, drag its knob to set the angle, and draw along its edge.',
    },
    rotate: {
      title: 'Rotate images, shapes and drawings',
      description:
        'Select one and drag the handle above it. Hold Shift to snap in 15° steps.',
    },
  },
  onboarding: {
    skip: 'Skip setup',
    back: 'Back',
    continue: 'Continue',
    finish: 'Finish',
    stepLabel: (current: number, total: number) =>
      `Step ${current} of ${total}`,
    welcome: {
      eyebrow: 'Welcome',
      title: 'Myelin Notes',
      description:
        'Set up your infinite canvas for handwriting and text in a few quick steps.',
      language: 'Language',
      start: 'Get started',
    },
    input: {
      eyebrow: 'Pen & Touch',
      title: 'How will you draw?',
      description:
        'You can change what your finger does on the canvas here or later in Settings.',
    },
    privacy: {
      eyebrow: 'Privacy',
      title: 'Help improve Myelin Notes',
      description:
        'Analytics are off by default. Turn them on to help improve Myelin Notes.',
      collected:
        'We collect which features you use, the app version, and crash reports.',
      notCollected:
        'We never collect your notes, file names, or handwriting. On Android, Google’s handwriting recognizer sends Google usage metrics, never your writing.',
      policy: 'Read the privacy policy',
    },
    sync: {
      eyebrow: 'Sync',
      title: 'Where do you want to save your notes?',
      description:
        'Notes are saved on this device, but you can connect GitHub or Google Drive to back them up and sync them across devices.',
      later: 'You can set this up later in Settings.',
      incomplete:
        'You must complete the setup of one of the storage options. You can change this later in Settings.',
    },
    sample: {
      eyebrow: 'Canvas',
      title: 'Start with a sample canvas?',
      description:
        "We'll make a canvas with a few features for you to try out.",
      start: 'Open the canvas',
      skip: 'Start empty',
      canvasName: 'Getting started',
      defaultTemplateName: 'Title and date',
      highlights: {
        frame: 'A page frame with code, math, and a Mermaid diagram',
        canvas: 'Text and LaTeX placed on the canvas next to it',
        syntax: 'A list of Markdown shortcuts',
        checklist: 'A short checklist to get you started',
      },
    },
    // Content of the starter canvas. Syntax inside these strings
    // (`$E = mc^2$`, `![](…)`) is part of what the page demonstrates, so keep it
    // literal when translating.
    starter: {
      frameName: 'The basics',
      title: 'Getting started',
      intro:
        'This is a page frame, a document that sits on the canvas. You can move it, resize it, or add more next to it.',
      tipTitle: 'Press / to insert',
      tipBody:
        'Type `/` in a page frame to insert headings, tables, code, math, embeds, and dates.',
      codeHeading: 'Code blocks',
      codeBody:
        'Type three backticks and a language name to start a code block.',
      mathHeading: 'Math',
      mathBody:
        'Inline math like $E = mc^2$ stays in the sentence, and `$$` puts math on its own line:',
      diagramHeading: 'Mermaid diagrams',
      diagramBody: 'Type `/diagram` to insert a Mermaid diagram.',
      diagramNodes: {
        idea: 'Idea',
        note: 'Note',
        canvas: 'Canvas',
      },
      syntaxHeading: 'Markdown shortcuts',
      syntaxColumns: {
        type: 'Type this',
        get: 'To get',
      },
      syntaxRows: {
        checklist: 'A checklist',
        callout: 'A callout, like the one above',
        math: 'A block of math',
      },
      linkTip:
        'Type two square brackets to link to another note, and autocomplete will fill in the name.',
      mediaHeading: 'Images, PDFs and video',
      mediaBody:
        'Drag a file onto the canvas, or type / in a page and choose Embed, which also works for YouTube links.',
      checklistHeading: 'Try it yourself',
      checklistDone: 'Open the starter canvas',
      checklistTodo1: 'Add a page frame of your own',
      checklistTodo2: 'Write something in it',
      canvas: {
        heading: 'This is the canvas',
        body: 'You can put text boxes and LaTeX blocks anywhere on it, then move them, resize them, or line them up next to a page.',
        latexCaption: 'A LaTeX block on the canvas:',
        toolbarHint:
          'Use the + button at the top of the toolbar to add anything else.',
      },
    },
  },
  conversion: {
    title: 'Update your library',
    description:
      'Your notes are stored in an older format and need to be converted before you can open them. The originals stay on this device. Update Myelin on your other devices too: older versions can’t open converted notes.',
    convert: 'Convert notes',
    later: 'Not now',
    retry: 'Try again',
    cancel: 'Cancel',
    converting: 'Converting your notes',
    keepOpen: 'Please keep Myelin open until this finishes.',
    preparing: 'Preparing…',
    progress: (completed: number, total: number) =>
      `${completed} of ${total} notes`,
    finishing: 'Saving the converted notes…',
    doneTitle: 'Some notes need attention',
    doneDescription:
      'Your library is ready, apart from these notes. A note that could not be converted was left exactly as it was.',
    done: 'Continue',
    needsConnection:
      'Converting a synced library needs a connection to GitHub or Google Drive. Your notes are safe. Check your connection and try again.',
    notConverted:
      'This note is in an older format. Convert your library to open it.',
    cannotOpen: 'This note can’t be opened',
    skippedSummary: 'Some notes could not be synced.',
    skipped:
      'These notes could not be synced and were left as they are, here and in your repository:',
    reasons: {
      missing: 'Its file is missing.',
      damaged: 'Its file is damaged.',
      newer: 'It was made with a newer version of Myelin.',
      'would-lose-content': 'Converting it would lose some of its content.',
      failed: 'It could not be converted.',
      crashed:
        'Myelin closed while converting it, possibly because it is too large for this device.',
      version: 'One of its stored versions could not be converted.',
      'missing-media':
        'Some pictures or files in it, or in its stored versions, are missing or damaged.',
    },
  },
  unreadableNotes: {
    title: 'No links or flags were changed',
    description: (names: string) =>
      `These notes can’t be read: ${names}. Restore an earlier version of them or delete them, then try again.`,
  },
  shutdown: {
    title: 'Saving changes…',
    description: 'Syncing pending changes to your repository before quitting.',
    progress: (count: number) =>
      `Syncing ${count} change${count === 1 ? '' : 's'}…`,
    forceQuit: 'Quit anyway',
    forceQuitHint: 'Unsynced changes stay queued and will retry next launch.',
    failedTitle: 'Couldn’t save your changes',
    failedDescription:
      'The window stayed open because saving failed. Quitting now loses the unsaved changes.',
    back: 'Back to app',
  },
};

export default en;
