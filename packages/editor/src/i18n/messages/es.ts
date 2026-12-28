import type en from './en';

const es: typeof en = {
  common: {
    close: 'Cerrar',
    cancel: 'Cancelar',
    done: 'Listo',
    clear: 'Limpiar',
    copy: 'Copiar',
    copied: 'Copiado',
    you: 'Tú',
    none: 'Ninguno',
    never: 'Nunca',
    or: 'o',
  },
  plan: {
    title: 'Mejora a Myelin Notes Pro',
    description:
      'Un pago único: apoya el desarrollo y desbloquea funciones geniales.',
    haveLicense: 'Tengo una licencia',
    features: {
      agents: {
        title: 'Agentes de IA por MCP',
        description:
          'Deja que la app de IA que ya usas lea tus notas y, si lo permites, escriba en ellas.',
      },
      code: {
        title: 'Ejecuta bloques de código',
        description:
          'Ejecuta el código de una página y ve el resultado justo al lado.',
      },
      canvasImage: {
        title: 'Tu propio fondo de lienzo',
        description: 'Usa cualquier imagen como fondo detrás de tus notas.',
      },
      transcription: {
        title: 'Transcripción más precisa',
        description:
          'Descarga modelos más grandes, en el propio dispositivo, que transcriben con más precisión, sobre todo fuera del inglés.',
      },
      handwriting: {
        title: 'Busca en tu escritura a mano',
        description:
          'Encuentra con la búsqueda del lienzo las palabras que escribiste a mano. La tinta se reconoce en tu dispositivo.',
      },
      limits: {
        title: 'Límites más altos',
        description:
          'Hasta 8 tipos de bandera, banderas ilimitadas por nota y 16 ajustes de lápiz.',
      },
    },
    upgrade: 'Mejorar',
    purchaseFailed: 'No se pudo completar la compra.',
  },
  tabBar: {
    library: 'Biblioteca',
    home: 'Inicio',
    settings: 'Ajustes',
  },
  updater: {
    action: 'Actualizar',
    installing: 'Actualizando',
    available: (version: string) =>
      `La versión ${version} está disponible. Instálala y reinicia.`,
    failed: 'La actualización falló',
    windowStillOpen:
      'Otra ventana no terminó de guardar, así que no se instaló la actualización. Revisa esa ventana y vuelve a elegir Actualizar.',
    saveTimedOut:
      'El guardado tardó demasiado. Elige Actualizar para volver a intentarlo.',
  },
  windowControls: {
    minimize: 'Minimizar',
    maximize: 'Maximizar',
    restore: 'Restaurar',
  },
  colorPicker: {
    customColor: 'Color personalizado',
    addColor: 'Añadir color',
  },
  sidebar: {
    searchPlaceholder: 'Busca en tu biblioteca...',
    explorer: 'Explorador',
    tags: 'Etiquetas',
    collapse: 'Contraer barra lateral',
    expand: 'Expandir barra lateral',
    close: 'Cerrar barra lateral',
    resize: 'Cambiar tamaño de la barra lateral',
    resizeTags: 'Cambiar tamaño de las etiquetas',
    graph: 'Abrir grafo',
    christmas: {
      decorateTree: 'Decorar el árbol',
      lightHouse: 'Encender la casa',
      daysUntil: (days: number) =>
        days === 1
          ? 'Falta 1 día para Navidad'
          : `Faltan ${days} días para Navidad`,
    },
  },
  commandPalette: {
    title: 'Paleta de comandos',
    placeholder: 'Buscar comandos...',
    searchPlaceholder: 'Buscar notas...',
    loading: 'Cargando...',
    noCommandResults: 'No hay comandos coincidentes',
    noNoteResults: 'No hay notas coincidentes',
    noteResultDescription: 'Nota de lienzo',
    footer: 'Flechas para navegar, Enter para ejecutar',
    sections: {
      commands: 'Comandos',
      notes: 'Notas',
      recent: 'Notas recientes',
    },
    commands: {
      openNote: {
        label: 'Abrir nota',
        description: 'Ir a un lienzo reciente o coincidente',
      },
      createNote: {
        label: 'Crear nota',
        description: 'Crear un lienzo en la raíz de la biblioteca',
      },
      openGraph: {
        label: 'Abrir grafo',
        description: 'Mapear enlaces explícitos entre notas de lienzo',
      },
      openFlags: {
        label: 'Abrir banderas',
        description: 'Explorar y limpiar las banderas de tus notas',
      },
      importMarkdown: {
        label: 'Importar Markdown',
        description: 'Crear un lienzo desde un archivo Markdown',
      },
      importMarkdownToCanvas: {
        label: 'Importar Markdown',
        description: 'Agregar un marco de página Markdown a este lienzo',
      },
      switchView: {
        label: 'Cambiar vista de biblioteca',
        description: 'Alternar la biblioteca entre lista y cuadrícula',
      },
      refreshRepository: {
        label: 'Actualizar repositorio',
        description: 'Traer los últimos cambios remotos a la biblioteca',
      },
    },
    errors: {
      createNote: 'No se pudo crear la nota',
      refreshRepository: 'No se pudo actualizar el repositorio',
    },
  },
  library: {
    title: 'Biblioteca Digital',
    emptyState: {
      title: 'Tu biblioteca está vacía',
      description:
        'Crea un lienzo para empezar a recopilar ideas, notas e investigación.',
      cta: 'Nuevo lienzo',
    },
    recentlyOpened: 'Abiertos recientemente',
    searchPlaceholder: 'Buscar en el estudio...',
    explorer: 'Navegador',
    sortLabel: (label: string) => `Ordenar: ${label}`,
    sortModes: {
      'name-asc': 'Nombre (A-Z)',
      'name-desc': 'Nombre (Z-A)',
      modified: 'Modificado recientemente',
      created: 'Creado recientemente',
    },
    viewModeLabel: (label: string) => `Vista: ${label}`,
    viewModes: {
      tree: 'Lista',
      grid: 'Cuadrícula',
    },
    fileTypes: {
      myelin: 'Lienzo',
      mcanvas: 'Lienzo',
    },
    createNew: {
      button: 'Nuevo',
      folder: 'Nueva carpeta',
      canvas: 'Nuevo lienzo',
      import: 'Importar',
      untitledCanvas: 'Lienzo sin título',
      unnamedFolder: 'Carpeta sin nombre',
    },
    importPicker: {
      title: 'Importar',
      description: 'Elige qué quieres traer a tu biblioteca.',
    },
    importSources: {
      files: {
        label: 'Archivos',
        description: 'Markdown, PDF, imágenes y video desde tu computadora.',
        title: 'Importar archivos',
        scanning: 'Leyendo archivos...',
        empty: 'Ninguno de los archivos seleccionados se puede importar',
        selected: (count: number) =>
          `${count} archivo${count === 1 ? '' : 's'} seleccionado${count === 1 ? '' : 's'}`,
        nativeFile:
          'Los archivos .goodnotes nativos aún no son compatibles. Exporta una carpeta de Goodnotes como PDF y luego importa el ZIP.',
        summary: (count: number) =>
          `Se importaron ${count} archivo${count === 1 ? '' : 's'}`,
      },
      jupyter_notebook: {
        label: 'Jupyter Notebook',
        description:
          'Un cuaderno .ipynb, con sus celdas de Markdown y código. Formato v4 o posterior.',
        title: 'Importar cuadernos de Jupyter',
        scanning: 'Leyendo cuadernos...',
        empty: 'Ninguno de los archivos seleccionados es un cuaderno',
      },
      goodnotes_zip: {
        label: 'Importar desde Goodnotes',
        description: 'Una carpeta de Goodnotes exportada como PDF.',
        title: 'Importar ZIP de Goodnotes',
        scanning: 'Leyendo el archivo comprimido...',
        empty: 'No se encontraron PDF en este ZIP',
        pdfs: (count: number) => `${count} PDF`,
        summary: (count: number) => `Se importaron ${count} PDF`,
      },
      onenote: {
        label: 'Importar desde OneNote',
        description:
          'Un bloc .onepkg o una sección .one exportados desde OneNote.',
        title: 'Importar desde OneNote',
        scanning: 'Leyendo el bloc...',
        empty: 'No se encontraron páginas en este bloc',
        pages: (count: number) => `${count} página${count === 1 ? '' : 's'}`,
        sections: (count: number) =>
          `${count} sección${count === 1 ? '' : 'es'}`,
        summary: (count: number) =>
          `Se ${count === 1 ? 'importó' : 'importaron'} ${count} página${count === 1 ? '' : 's'}`,
        skipped: (count: number) =>
          `No se ${count === 1 ? 'pudo' : 'pudieron'} importar ${count} página${count === 1 ? '' : 's'}`,
        skippedSections: (count: number) =>
          `No se ${count === 1 ? 'pudo' : 'pudieron'} leer ${count} ${count === 1 ? 'sección' : 'secciones'}`,
      },
      obsidian_vault: {
        label: 'Importar desde Obsidian',
        description:
          'Una carpeta de bóveda, con sus notas y archivos adjuntos.',
        title: 'Importar bóveda de Obsidian',
        scanning: 'Escaneando la bóveda...',
        empty: 'No se encontraron archivos compatibles en esta bóveda',
      },
      workspace_json: {
        label: 'Espacio de trabajo JSON',
        description: 'Una carpeta exportada desde Myelin.',
        title: 'Importar espacio de trabajo JSON',
        scanning: 'Escaneando la carpeta...',
        empty: 'No se encontraron notas JSON ni multimedia en esta carpeta',
      },
    },
    importMarkdown: {
      unsupportedFile: 'Elige un archivo Markdown (.md, .markdown o .mdx).',
      failed: 'No se pudo importar el Markdown',
    },
    importDialog: {
      notes: (count: number) => `${count} nota${count === 1 ? '' : 's'}`,
      media: (count: number) =>
        `${count} archivo${count === 1 ? '' : 's'} multimedia`,
      skippedFiles: (count: number) =>
        `${count} archivo${count === 1 ? '' : 's'} no compatible${count === 1 ? '' : 's'} se omitirá${count === 1 ? '' : 'n'}`,
      conflict: {
        label: 'Ya existe una carpeta con este nombre',
        rename: 'Conservar ambos (renombrar)',
        replace: 'Reemplazar existente',
      },
      progress: {
        importing: (current: number, total: number) =>
          `Importando ${current} de ${total}...`,
        preparing: 'Preparando la importación...',
        cancelling: 'Cancelando...',
      },
      summary: {
        title: 'Importación completa',
        cancelled: 'Importación cancelada',
        imported: (notes: number, media: number) =>
          `Se importaron ${notes} nota${notes === 1 ? '' : 's'} y ${media} archivo${media === 1 ? '' : 's'} multimedia`,
        skipped: (count: number) =>
          `${count} archivo${count === 1 ? '' : 's'} no compatible${count === 1 ? '' : 's'} omitido${count === 1 ? '' : 's'}`,
      },
      buttons: {
        import: 'Importar',
        cancel: 'Cancelar',
        done: 'Listo',
      },
    },
    repositoryLoading: 'Cargando repositorio...',
    refreshRepository: {
      label: 'Actualizar repositorio',
      loading: 'Actualizando repositorio...',
      failed: 'No se pudo actualizar el repositorio',
    },
    semanticTags: {
      title: 'Etiquetas semánticas',
      empty: 'Aún no hay etiquetas',
      emptyHint: 'Crea una para filtrar tu biblioteca.',
      insights: 'Análisis del estudio',
      addTag: 'Nueva etiqueta',
      addChild: (tag: string) => `Añadir etiqueta dentro de #${tag}`,
      toggleChildren: (tag: string) =>
        `Mostrar u ocultar etiquetas dentro de #${tag}`,
      placeholder: 'Nombre de etiqueta...',
      deleteTag: (tag: string) => `Eliminar #${tag}`,
      deleteUsedTitle: '¿Eliminar etiqueta en uso?',
      deleteUsedDescription: (tag: string, count: number) =>
        `#${tag} se usa en ${count} ${count === 1 ? 'elemento' : 'elementos'}. Al eliminarla, también se quitarán las etiquetas secundarias coincidentes de esos elementos.`,
      deleteUsedAction: 'Eliminar etiqueta',
      stats: {
        totalFiles: 'Total de archivos',
        folders: 'Carpetas',
        uniqueTags: 'Etiquetas únicas',
      },
    },
    explorerTree: {
      preparingIndex: 'Indexando notas… Pueden aparecer más resultados.',
      indexingUnavailable:
        'No se pudieron indexar las notas. La búsqueda de contenido se reintentará más tarde.',
      indexingNotes: (indexed: number, total: number) =>
        `Indexando notas… ${indexed}/${total}. Pueden aparecer más resultados.`,
      indexingFailed: (count: number) =>
        `No se pudieron indexar ${count} notas.`,
      repositorySetupRequired:
        'Configura el repositorio en Ajustes para ver archivos.',
      emptySearch: 'No se encontraron resultados',
      emptyFilter: 'Ningún elemento coincide con las etiquetas',
      emptyDefault: 'Aún no hay archivos',
      selectedCount: (count: number) => `${count} elementos`,
    },
    templates: {
      title: 'Plantillas',
      blankCanvas: 'Lienzo en blanco',
      fromTemplate: 'Desde plantilla',
      saveAsTemplate: 'Guardar como plantilla',
      newTemplate: 'Nueva plantilla',
      importTemplate: 'Importar plantilla',
      importFailed: 'No se pudo importar la plantilla.',
      emptyFolder:
        'Crea lienzos nuevos a partir de una plantilla. Para convertir un lienzo en plantilla, mantenlo pulsado o haz clic derecho y elige «Guardar como plantilla».',
      exportTemplate: 'Exportar plantilla',
      savedAsTemplate: (name: string) => `“${name}” guardado como plantilla`,
      saveFailed: 'No se pudo guardar la plantilla.',
      exportFailed: 'No se pudo exportar la plantilla.',
      fieldsLabel: 'Campos de plantilla',
      fieldHint:
        'Haz clic para insertarlo en el cursor. Se completa al crear un lienzo a partir de esta plantilla.',
      fieldCopied: (token: string) => `Copiado ${token}`,
    },
    folderSettings: {
      menuItem: 'Ajustes de la carpeta…',
      title: 'Ajustes de la carpeta',
      defaultTemplate: 'Plantilla predeterminada',
      defaultTemplateHint:
        '«Nuevo lienzo» en esta carpeta usa la plantilla predeterminada.',
      noTemplate: 'Ninguna',
      nameRule: 'Nombre de los lienzos nuevos',
      ruleNone: 'Ninguna',
      ruleCustom: 'Personalizado',
      ruleInherit: 'Heredar de la carpeta superior',
      pattern: 'Patrón de nombre',
      insertToken: 'Insertar variable',
      preview: 'Vista previa',
      save: 'Guardar',
      saveFailed: 'No se pudieron guardar los ajustes de la carpeta.',
    },
    itemMenu: {
      moveTo: 'Mover a…',
      moveHere: 'Mover aquí',
      workspace: 'Espacio de trabajo',
      back: 'Atrás',
      loadError: 'No se pudieron cargar las carpetas.',
      moveError: 'No se pudieron mover los elementos.',

      rename: 'Renombrar',
      manageTags: 'Administrar etiquetas',
      color: 'Color',
      versionHistory: 'Historial de versiones',
      revealInFileManager: 'Mostrar en el explorador de archivos',
      remove: 'Eliminar',
    },
    renameReferencesDialog: {
      title: '¿Actualizar menciones enlazadas?',
      description: (mentionCount: number, noteCount: number) =>
        `Se reescribirán ${mentionCount} mención${mentionCount === 1 ? '' : 'es'} enlazada${mentionCount === 1 ? '' : 's'} en ${noteCount} otra${noteCount === 1 ? '' : 's'} nota${noteCount === 1 ? '' : 's'} para que coincidan con el nuevo nombre.`,
      always: 'Actualizar siempre sin preguntar',
      yes: 'Actualizar',
      no: 'Omitir',
    },
    tagDialog: {
      title: 'Administrar etiquetas',
      description: (name: string) => `Etiquetas en ${name}`,
      activeTags: 'Etiquetas activas',
      noTags: 'Aún no hay etiquetas',
      available: 'Disponibles',
      createNew: 'Crear nueva etiqueta',
      placeholder: 'Nombre de la etiqueta...',
    },
  },
  flagsPage: {
    title: 'Banderas',
    searchPlaceholder: 'Buscar banderas, notas, carpetas...',
    empty: 'Aún no hay banderas.',
    allTypes: 'Todas',
    noMatches: 'Ninguna bandera coincide.',
    loadFailed: 'No se pudieron cargar las banderas',
    selectAll: 'Seleccionar todo',
    selected: (count: number) =>
      `${count} ${count === 1 ? 'seleccionada' : 'seleccionadas'}`,
    changeType: 'Cambiar tipo',
    delete: 'Eliminar',
    deleteTitle: (count: number) =>
      `¿Eliminar ${count} ${count === 1 ? 'bandera' : 'banderas'}?`,
    deleteDescription: 'Se quitarán de sus notas.',
    editFailed: 'No se pudieron actualizar las banderas',
    unreadNotes: (names: string) =>
      `No se pudieron leer estas notas, así que sus banderas no se muestran: ${names}`,
  },
  graph: {
    title: 'Grafo',
    explicitLinks: 'Enlaces explícitos',
    searchPlaceholder: 'Buscar en el grafo...',
    recenter: 'Recentrar',
    zoomIn: 'Acercar',
    zoomOut: 'Alejar',
    tags: 'Etiquetas',
    openNote: 'Abrir nota',
    emptySelection: 'Selecciona una nota para inspeccionar sus enlaces.',
    noCanvasNotes: 'Aún no hay notas de lienzo.',
    noLinks: 'Agrega enlaces explícitos entre notas para conectar este grafo.',
    loadFailed: 'No se pudo cargar el grafo.',
    outgoing: 'Enlaces salientes',
    backlinks: 'Backlinks',
    graphStats: (notes: number, links: number) =>
      `${notes} nota${notes === 1 ? '' : 's'}, ${links} enlace${links === 1 ? '' : 's'}`,
    linkCount: (incoming: number, outgoing: number) =>
      `${outgoing} salientes, ${incoming} backlink${incoming === 1 ? '' : 's'}`,
  },
  versionHistory: {
    title: 'Historial de versiones',
    description: (name: string) => `Versiones anteriores de ${name}`,
    empty: 'Aún no hay versiones',
    loadFailed: 'No se pudo cargar el historial de versiones',
    restore: 'Restaurar',
    restoring: 'Restaurando...',
    restored: 'Versión restaurada',
    restoreFailed: 'No se pudo restaurar la versión',
  },
  settings: {
    theme: {
      title: 'Tema',
      eyebrow: 'Apariencia',
      options: {
        light: 'Claro',
        dark: 'Oscuro',
        system: 'Sistema',
        christmas: 'Navidad',
      },
    },
    canvasStyle: {
      title: 'Estilo del lienzo',
      eyebrow: 'Aspecto visual',
      options: {
        grid: 'Cuadrícula',
        dots: 'Puntos',
        blank: 'En blanco',
        lines: 'Líneas',
        image: 'Imagen',
      },
      backgroundColor: {
        label: 'Color de fondo',
        description:
          'Rellena el lienzo detrás del patrón con el color del tema o con uno que elijas.',
        options: {
          theme: 'Predeterminado',
          custom: 'Personalizado',
        },
        confirm: 'Aplicar',
      },
      sections: {
        pattern: 'Patrón',
        colors: 'Colores',
      },
      patternColor: {
        label: 'Color del patrón',
        description: 'Color de la cuadrícula, los puntos o las líneas.',
      },
      image: {
        label: 'Imagen de fondo',
        description:
          'Se repite por todo el lienzo. Las imágenes grandes se reducen.',
        choose: 'Elegir imagen',
        failed: 'No se pudo cargar la imagen',
      },
      perCanvas: {
        button: 'Estilo del lienzo',
        followingDefault:
          'Sigue el estilo predeterminado de Ajustes. Los cambios aquí solo afectan a este lienzo.',
        custom: 'Este lienzo tiene su propio estilo.',
        reset: 'Usar predeterminado',
      },
    },
    language: {
      title: 'Idioma',
      eyebrow: 'Interfaz',
    },
    input: {
      title: 'Entrada',
      eyebrow: 'Lápiz y toque',
      mode: {
        label: 'Entrada de dibujo',
        description:
          'Lápiz: dibuja con un lápiz óptico y desplázate con el dedo. Toque: dibuja con el dedo, y desplázate o haz zoom con dos dedos.',
        options: {
          pen: 'Lápiz',
          touch: 'Toque',
        },
      },
      penBarrelButtonImmediate: {
        label: 'Cambiar al borrador inmediatamente',
        description:
          'Cambia al borrador al pulsar el botón del lápiz. Si está desactivado, aplica el cambio cuando se levanta el lápiz.',
      },
      toolbarSide: {
        label: 'Lado de la barra de herramientas',
        description:
          'En qué borde del lienzo se coloca la barra de herramientas. Quienes escriben con la izquierda quizá prefieran la derecha.',
        options: {
          left: 'Izquierda',
          right: 'Derecha',
        },
      },
    },
    pageFrameEditing: {
      title: 'Edición de marcos de página',
      eyebrow: 'Vista de documento',
      defaultPageLayout: {
        label: 'Diseño de página predeterminado',
        description:
          'Elige cómo se organiza el contenido de los nuevos marcos de página.',
        options: {
          vertical: 'Páginas',
          continuous: 'Continuo',
        },
      },
      fitWholePage: {
        label: 'Ajustar página completa al editar',
        description:
          'Alejar la vista para mostrar toda la altura de la página al entrar en la edición del marco.',
      },
      hoverPreview: {
        label: 'Mostrar vistas previas para enlaces de nota',
        description:
          'Muestra una miniatura y el título al pasar el cursor sobre una nota enlazada.',
      },
      requireModifier: {
        label: (key: string) => `Requerir ${key}-clic para abrir enlaces`,
        description: (key: string) =>
          `Cuando está desactivado, un clic simple abre enlaces de nota e hipervínculos. Cuando está activado, mantén ${key} para abrir; el clic normal coloca el cursor.`,
      },
      renameReferences: {
        label: 'Actualizar siempre los enlaces al renombrar notas',
        description:
          'Cuando está desactivado, Myelin Notes pregunta antes de cambiar menciones enlazadas después de renombrar una nota.',
      },
    },
    repository: {
      title: 'Repositorio',
      eyebrow: 'Sincronización',
      kinds: {
        local: {
          label: 'Local',
          description: 'Notas almacenadas solo en este dispositivo',
        },
        github: {
          label: 'GitHub',
          description: 'Sincronizar con un repositorio privado de GitHub',
        },
        googleDrive: {
          label: 'Google Drive',
          description: 'Sincronizar con una carpeta de tu Google Drive',
        },
      },
      auth: {
        title: 'Autenticación del repositorio',
        descriptions: {
          awaitingRedirect: (provider: string) =>
            `Completa el inicio de sesión con ${provider} en tu navegador`,
          connected: 'El inicio de sesión se completó',
          unavailable: 'La autenticación no está disponible',
          signIn: 'Inicia sesión para conectar este repositorio',
        },
        errors: {
          readState: 'No se pudo leer el estado de autenticación.',
          signIn: 'Error al iniciar sesión.',
        },
        buttons: {
          signIn: 'Iniciar sesión',
          signOut: 'Cerrar sesión',
        },
        browserCallback: {
          title: (provider: string) => `Sesión iniciada en ${provider}`,
          message: 'Puedes cerrar esta pestaña y volver a Myelin Notes.',
        },
        notices: {
          credentialReset: (provider: string) =>
            `Tu sesión de ${provider} expiró y se restableció. Vuelve a conectar.`,
        },
      },
      authStatus: {
        checking: 'Comprobando',
        authorizing: 'Autorizando',
        connected: 'Conectado',
        disconnected: 'Desconectado',
      },
      sync: {
        title: 'Sincronización del repositorio',
        queuedChanges: 'Cambios en cola',
        lastSync: 'Última sincronización',
        remoteRepository: 'Repositorio remoto',
        driveFolder: 'Carpeta de Drive',
        status: {
          setupRequired: {
            label: 'Configuración requerida',
            description:
              'Inicia sesión y elige un repositorio para habilitar la sincronización.',
          },
          loading: {
            label: 'Cargando',
            description:
              'Cargando repositorio en caché y verificando el remoto.',
          },
          syncing: {
            label: 'Sincronizando',
            description: 'Intercambiando cambios con el repositorio remoto.',
          },
          pending: {
            label: 'Pendiente',
            description: (count: number, online: boolean) =>
              online
                ? `${count} cambio${count === 1 ? '' : 's'} en cola para subir.`
                : `${count} cambio${count === 1 ? '' : 's'} en cola local hasta recuperar la conexión remota.`,
          },
          issue: {
            label: 'Error',
            onlineDescription:
              'El repositorio está configurado, pero falló el último intento de sincronización.',
            offlineDescription:
              'Sincronización remota no disponible. Los datos en caché siguen disponibles localmente.',
          },
          synced: {
            label: 'Sincronizado',
            upToDate: 'El repositorio remoto está al día.',
            ready: 'El repositorio está listo para sincronizar.',
          },
        },
      },
      fields: {
        owner: {
          select: 'Seleccionar propietario',
          loading: 'Cargando cuenta...',
          error: 'Error al cargar la cuenta de GitHub.',
          you: 'Tú',
          org: 'Org',
        },
        repo: {
          pickOwner: 'Elige propietario',
          select: 'Seleccionar repositorio',
          loading: 'Cargando repositorios...',
          error: 'Error al cargar los repositorios.',
          empty: 'No hay repositorios',
        },
        branch: {
          pickRepo: 'Elige repositorio',
          select: 'Seleccionar rama',
          loading: 'Cargando ramas...',
          error: 'Error al cargar las ramas.',
          empty: 'No hay ramas',
        },
        folder: {
          label: 'Nombre de la carpeta de Drive',
          placeholder: 'Myelin',
          error: 'Error al abrir la carpeta de Drive.',
        },
      },
    },
    dataExport: {
      title: 'Datos',
      eyebrow: 'Espacio de trabajo',
      export: {
        label: 'Exportar como bóveda de Obsidian',
        description:
          'Guarda todo tu espacio de trabajo en una carpeta como una bóveda compatible con Obsidian. Las notas se convierten en Markdown con frontmatter; los demás archivos se copian y se conserva la estructura de carpetas.',
        button: 'Exportar',
        defaultVaultName: 'Bóveda de Myelin Notes',
        loading: 'Exportando bóveda de Obsidian...',
        progress: (current: number, total: number) =>
          `Exportando ${current} de ${total}...`,
        failed: 'No se pudo exportar la bóveda de Obsidian',
        succeeded: (notes: number, media: number) =>
          `Se exportaron ${notes} nota${notes === 1 ? '' : 's'} y ${media} archivo${media === 1 ? '' : 's'} multimedia.`,
        unreadable: (names: string) =>
          `Estas notas no se pueden abrir y se omitieron: ${names}`,
      },
      exportJson: {
        label: 'Exportar espacio de trabajo como JSON',
        description:
          'Guarda todo tu espacio de trabajo en una carpeta como JSON. Cada nota se convierte en un archivo JSON que codifica sus trazos, texto y multimedia incrustada (binarios en base64); los demás archivos se copian y se conserva la estructura de carpetas.',
        button: 'Exportar',
        defaultExportName: 'Exportación JSON de Myelin Notes',
        loading: 'Exportando espacio de trabajo como JSON...',
        progress: (current: number, total: number) =>
          `Exportando ${current} de ${total}...`,
        failed: 'No se pudo exportar como JSON',
        succeeded: (notes: number, media: number) =>
          `Se exportaron ${notes} nota${notes === 1 ? '' : 's'} y ${media} archivo${media === 1 ? '' : 's'} multimedia.`,
      },
    },
    transcription: {
      title: 'Transcripción',
      eyebrow: 'En el dispositivo',
      label: 'Modelo de voz a texto',
      description:
        'Convierte las grabaciones de audio en texto con búsqueda. Funciona por completo en este dispositivo, así que el audio nunca sale de él. Los modelos más grandes son más precisos pero más lentos.',
      models: {
        base: {
          label: 'Base',
          description:
            'Rápido en cualquier dispositivo. Sirve para voz clara pero comete más errores.',
        },
        small: {
          label: 'Pequeño',
          description:
            'Más preciso que Base. Funciona bien en la mayoría de tabletas y ordenadores.',
        },
        'large-v3-turbo': {
          label: 'Large v3 Turbo',
          description:
            'El más preciso. Solo para ordenadores y mejor con GPU. La transcripción en vivo puede retrasarse en equipos antiguos.',
        },
      },
      size: (megabytes: number) => `${megabytes} MB`,
      download: 'Descargar',
      included: 'Incluido',
      delete: 'Eliminar modelo',
      downloadFailed: 'Error al descargar el modelo',
    },
    privacy: {
      title: 'Privacidad',
      eyebrow: 'Datos de uso',
      analytics: {
        label: 'Compartir análisis de uso anónimos',
        description:
          'Envía análisis de producto e informes de errores anónimos para ayudar a mejorar Myelin Notes. Cuando está desactivado, no se envía nada.',
      },
      policy: {
        label: 'Política de privacidad',
        description:
          'Qué sale de tu dispositivo, quién lo recibe y cuánto tiempo se conserva. Abre trymyelin.app en tu navegador.',
      },
    },
    mcp: {
      title: 'Model Context Protocol',
      eyebrow: 'Agentes de IA',
      enabled: {
        label: 'Habilitar servidor MCP local',
        description:
          'Expone esta app de Myelin Notes en ejecución a agentes de IA locales en 127.0.0.1.',
      },
      port: {
        label: 'Puerto local',
        description:
          'El servidor se reinicia en el nuevo puerto al salir del campo.',
      },
      installPrompt: {
        label: 'Prompt de instalación para el agente',
        description:
          'Cópialo en tu agente para conectarlo a esta app en ejecución.',
        prompt: (endpoint: string) =>
          `Instala el servidor MCP de Myelin Notes para esta app de escritorio en ejecución. Usa Streamable HTTP con el endpoint ${endpoint}. Nombra el servidor myelin. Este servidor es local en este equipo, así que Myelin Notes debe permanecer abierto con MCP habilitado.`,
      },
      directWrites: {
        label: 'Permitir escrituras MCP directas',
        description:
          'Permite que los agentes creen marcos de página y reemplacen Markdown de marcos de página.',
      },
      startFailed: (port: number) =>
        `No se pudo iniciar el servidor MCP en el puerto ${port}`,
    },
    keybinds: {
      title: 'Atajos de teclado',
      resetAll: 'Restablecer todo',
      pressKey: 'Pulsa una tecla...',
      pressKeyOrButton: 'Pulsa una tecla o botón...',
      unbound: 'Sin asignar',
      empty:
        'Aún no hay atajos registrados. Aparecerán cuando abras un lienzo.',
      categories: {
        app: 'Aplicación',
        canvas: 'Lienzo',
        editor: 'Editor',
      },
      actions: {
        'app:command-palette': {
          label: 'Paleta de comandos',
          description: 'Abrir comandos de la app y navegación de notas',
        },
        'canvas:undo': {
          label: 'Deshacer',
          description: 'Revertir el último cambio del lienzo',
        },
        'canvas:redo': {
          label: 'Rehacer',
          description: 'Reaplicar el último cambio revertido del lienzo',
        },
        'canvas:select-all': {
          label: 'Seleccionar todo',
          description: 'Seleccionar todo en el lienzo',
        },
        'canvas:find': {
          label: 'Buscar en el lienzo',
          description: 'Buscar texto y escritura a mano en este lienzo',
        },
        'canvas:pan': {
          label: 'Desplazar',
          description: 'Mantén pulsado para arrastrar el lienzo',
        },
        'canvas:delete': {
          label: 'Eliminar',
          description: 'Quitar los elementos seleccionados',
        },
        'canvas:tool-select': {
          label: 'Herramienta de selección',
          description: 'Seleccionar y mover elementos',
        },
        'canvas:tool-pen': {
          label: 'Herramienta de pluma',
          description: 'Dibujar con la pluma',
        },
        'canvas:tool-highlighter': {
          label: 'Herramienta de resaltador',
          description: 'Resaltar con tinta traslúcida',
        },
        'canvas:tool-eraser': {
          label: 'Herramienta de borrador',
          description: 'Borrar trazos',
        },
        'canvas:tool-text': {
          label: 'Herramienta de texto',
          description: 'Crear un nuevo nodo de texto',
        },
        'canvas:tool-flag': {
          label: 'Herramienta de bandera',
          description: 'Colocar una bandera',
        },
        'canvas:tool-wheel': {
          label: 'Rueda de herramientas',
          description: 'Abrir la rueda de herramientas en el cursor',
        },
        'canvas:flag-previous': {
          label: 'Bandera anterior',
          description: 'Ir a la bandera anterior de este lienzo',
        },
        'canvas:flag-next': {
          label: 'Bandera siguiente',
          description: 'Ir a la siguiente bandera de este lienzo',
        },
        'canvas:insert-frame': {
          label: 'Insertar marco de página',
          description: 'Colocar un nuevo marco de página en el lienzo',
        },
        'canvas:insert-embed': {
          label: 'Insertar medios',
          description: 'Insertar una imagen, PDF o archivo',
        },
        'editor:bold': {
          label: 'Negrita',
          description: 'Alternar formato negrita',
        },
        'editor:italic': {
          label: 'Cursiva',
          description: 'Alternar formato cursiva',
        },
        'editor:underline': {
          label: 'Subrayado',
          description: 'Alternar subrayado',
        },
        'editor:strikethrough': {
          label: 'Tachado',
          description: 'Alternar tachado',
        },
        'editor:code': {
          label: 'Código',
          description: 'Alternar código en línea',
        },
      },
    },
    pro: {
      title: 'Myelin Notes Pro',
      eyebrow: 'Mejorar',
      active: 'Activo',
      thanks: {
        label: 'Pro está activo',
        description: 'Gracias por apoyar a Myelin. ¡Que lo disfrutes!',
      },
      key: {
        label: 'Clave de licencia',
        description:
          'Pega la clave del correo de tu compra. Una clave sirve en hasta 3 dispositivos.',
        descriptionAndroid:
          '¿Ya tienes una clave de licencia? Introdúcela aquí.',
        action: 'Activar',
      },
      buy: {
        label: 'Comprar Pro',
        description: 'Un pago único en el sitio web de Myelin.',
        descriptionIos:
          'Un pago único que desbloquea Pro en tus dispositivos Apple.',
        descriptionAndroid: 'Una compra única a través de Google Play.',
        action: 'Comprar Pro',
      },
      restore: {
        label: 'Restaurar compras',
        description: 'Desbloquea el Pro que ya compraste con este Apple ID.',
        action: 'Restaurar',
        none: 'No se encontró ninguna compra en la App Store para este Apple ID.',
      },
      email: {
        label: '¿Ya tienes Pro?',
        description:
          'Escribe el correo con el que lo compraste y te enviaremos un código.',
        codeSent: 'Escribe el código de 8 dígitos que te enviamos.',
        codeLabel: 'Código',
        send: 'Enviar código',
        verify: 'Verificar',
      },
      desktop: {
        label: 'Usa Pro en tu ordenador',
        description:
          'Escribe tu correo y te enviaremos una clave de licencia para Mac, Windows o Linux. Sirve en 1 ordenador.',
        send: 'Enviar clave',
        sent: 'Revisa tu bandeja de entrada para ver tu clave de licencia.',
      },
      deactivate: {
        label: 'Este dispositivo',
        description:
          'Quita Pro de este dispositivo para liberar un lugar para otro.',
        action: 'Desactivar',
      },
      errors: {
        invalid: 'Esa clave o código no es válido.',
        limit:
          'Esta clave ya está activa en todos los dispositivos que permite. Desactívala primero en uno de ellos.',
        failed:
          'No se pudo conectar con el servidor de licencias. Inténtalo de nuevo.',
      },
    },
    about: {
      title: 'Acerca de',
      eyebrow: 'Aplicación',
      version: {
        label: 'Versión',
        description: 'La versión de Myelin Notes instalada actualmente.',
      },
    },
  },
  canvas: {
    openNoteLinkFailed: 'No se pudo abrir el enlace a la nota',
    openBacklinkFailed: 'No se pudo abrir el backlink',
    autocomplete: {
      suggestions: 'Sugerencias de autocompletado',
      searching: 'Buscando...',
      noMatches: 'Sin coincidencias.',
      loadFailed: 'No se pudieron cargar las sugerencias.',
    },
    kind: 'Lienzo',
    frame: {
      addBlankPage: 'Añadir página en blanco',
      deletePage: 'Eliminar página',
      displayNameLabel: 'Nombre del marco de página',
      menu: 'Menú',
      openMenu: 'Abrir menú del marco',
      rename: 'Cambiar nombre',
      pages: 'Páginas',
      continuous: 'Continuo',
      columns: 'Columnas',
      figureCaptionPlaceholder: 'Añadir una leyenda',
      letterSize: 'Carta',
      a4Size: 'A4',
      customSize: 'Personalizado',
      customSizeHint:
        'Arrastra los bordes laterales de la página para ajustar su ancho.',
      pageNumbers: 'Números de página',
      pageSetup: 'Configurar página',
      pageSize: 'Tamaño',
      pageMargins: 'Márgenes',
      inchesUnit: 'in',
      export: 'Exportar',
    },
    export: {
      title: 'Exportar',
      exportCanvasPdf: 'Exportar lienzo como PDF',
      format: 'Formato',
      includeAnnotations: 'Incluir anotaciones',
      annotationsHint: 'Dibujos y notas en la página',
      exporting: 'Exportando…',
      tryAgain: 'Reintentar',
      exportedWithWarnings: 'Exportado con advertencias',
      complete: 'Exportación completa',
    },
    search: {
      placeholder: 'Buscar en el lienzo',
      noResults: 'Sin resultados',
      next: 'Coincidencia siguiente',
      previous: 'Coincidencia anterior',
    },
    widget: {
      title: 'Widget',
    },
    codeOutput: {
      title: 'Salida del código',
      detach: 'Separar del bloque de código',
      running: 'Ejecutando',
      stop: 'Detener',
      stopped: 'Detenido',
      failed: 'Error',
      exitCode: (code: number | null) => `Código de salida ${code}`,
      doneIn: (duration: string) => `Listo en ${duration}`,
      empty: 'Sin salida',
      droppedLines: (count: number) => `… ${count} líneas anteriores omitidas`,
    },
    textFormatting: {
      bold: 'Negrita',
      italic: 'Cursiva',
      underline: 'Subrayado',
      strikethrough: 'Tachado',
      font: 'Fuente',
      color: 'Color',
      sans: 'Sans',
      serif: 'Serif',
      mono: 'Mono',
      custom: 'Personalizada',
      lineSpacing: 'Interlineado',
      lineSpacingCompact: 'Compacto',
      lineSpacingNormal: 'Normal',
      lineSpacingRelaxed: 'Amplio',
      lineSpacingDouble: 'Doble',
    },
    statusBar: {
      fps: (fps: number) => `${fps} fps`,
      fitContent: 'Ajustar el contenido a la vista',
      lockZoom: 'Bloquear zoom',
      unlockZoom: 'Desbloquear zoom',
    },
    slashInsert: {
      pageBreak: {
        title: 'Salto de página',
        subtitle: 'Empieza una página nueva',
      },
      heading1: {
        title: 'Encabezado 1',
        subtitle: 'Convierte este bloque en un encabezado de nivel superior',
      },
      heading2: {
        title: 'Encabezado 2',
        subtitle: 'Convierte este bloque en un encabezado de sección',
      },
      heading3: {
        title: 'Encabezado 3',
        subtitle: 'Convierte este bloque en un encabezado pequeño',
      },
      quote: {
        title: 'Cita',
        subtitle: 'Convierte este bloque en una cita',
      },
      callout: {
        title: 'Aviso',
        subtitle: 'Inserta un aviso de nota resaltado',
      },
      bulletList: {
        title: 'Lista con viñetas',
        subtitle: 'Convierte este bloque en un elemento de lista con viñetas',
      },
      numberedList: {
        title: 'Lista numerada',
        subtitle: 'Convierte este bloque en un elemento de lista numerada',
      },
      todo: {
        title: 'Tarea',
        subtitle: 'Convierte este bloque en una tarea con casilla',
      },
      paragraph: {
        title: 'Párrafo',
        subtitle: 'Restablece este bloque a texto normal',
      },
      table: {
        title: 'Tabla',
        subtitle: 'Inserta una tabla con filas de encabezado y cuerpo',
      },
      codeBlock: {
        title: 'Bloque de código',
        subtitle: 'Inserta un bloque de código delimitado',
      },
      mathBlock: {
        title: 'Bloque matemático',
        subtitle: 'Inserta un bloque matemático delimitado',
      },
      diagram: {
        title: 'Diagrama',
        subtitle: 'Inserta un diagrama Mermaid',
      },
      bold: {
        title: 'Negrita',
        subtitle: 'Inserta marcado **negrita**',
      },
      italic: {
        title: 'Cursiva',
        subtitle: 'Inserta marcado *cursiva*',
      },
      link: {
        title: 'Enlace',
        subtitle: 'Inserta marcado [etiqueta](url)',
      },
      noteLink: {
        title: 'Enlace a nota',
        subtitle: 'Inserta un enlace [[nota]] a otra nota',
      },
      inlineCode: {
        title: 'Código en línea',
        subtitle: 'Inserta marcado `código`',
      },
      embed: {
        title: 'Insertar contenido',
        subtitle:
          'Inserta ![alt](url): imágenes, vídeos, YouTube, tarjetas de enlace',
      },
      today: {
        title: 'Hoy',
        subtitle: 'Inserta la fecha de hoy',
      },
      tomorrow: {
        title: 'Mañana',
        subtitle: 'Inserta la fecha de mañana',
      },
      yesterday: {
        title: 'Ayer',
        subtitle: 'Inserta la fecha de ayer',
      },
      now: {
        title: 'Ahora',
        subtitle: 'Inserta la fecha y hora actuales',
      },
    },
    backlinks: {
      title: 'Backlinks',
      linkedMentions: 'Menciones enlazadas',
    },
    flags: {
      title: 'Banderas',
      untitled: 'Bandera',
      pdfPage: (fileName: string, page: number) => `${fileName} · p. ${page}`,
      rename: 'Renombrar',
      remove: 'Eliminar',
      previous: 'Bandera anterior',
      next: 'Bandera siguiente',
      changeType: 'Cambiar tipo de bandera',
    },
    flagTypes: {
      todo: 'Pendiente',
      review: 'Revisar',
      newFlag: 'Nueva bandera',
      addType: 'Añadir tipo de bandera',
      edit: 'Editar bandera',
      remove: 'Eliminar bandera',
      name: 'Nombre de la bandera',
      removeTitle: (name: string) => `¿Eliminar «${name}»?`,
      removeDescription: (count: number) =>
        count === 1
          ? '1 bandera usa este tipo. También se eliminará de tus notas.'
          : `${count} banderas usan este tipo. También se eliminarán de tus notas.`,
      removeConfirm: 'Eliminar',
      kept: 'No se eliminó el tipo de bandera',
      keptDescription: (names: string) =>
        `No se pudieron leer estas notas y puede que aún lo usen: ${names}`,
    },
    toolbar: {
      clickForOptions: 'clic para opciones',
      customizeWheel: 'Herramientas y ajustes',
      insert: 'Insertar',
      ruler: 'Regla',
      canvasTools: 'Herramientas del lienzo',
    },
    selectionToolbar: {
      anchor: 'Anclar a la página',
      unanchor: 'Desanclar de la página',
      makeSpace: 'Dejar espacio en la página',

      label: 'Orden de selección',
      copy: 'Copiar',
      copied: 'Copiado al portapapeles',
      cut: 'Cortar',
      moveHigher: 'Mover hacia delante',
      moveLower: 'Mover hacia atrás',
      delete: 'Eliminar',
      lock: 'Bloquear',
      unlock: 'Desbloquear',
      crop: 'Recortar',
      applyCrop: 'Aplicar recorte',
      openSource: 'Abrir enlace de origen',
      editPoints: 'Editar puntos',
      finishEditingPoints: 'Terminar de editar puntos',
      fillShape: 'Rellenar forma',
      bold: 'Negrita',
      italic: 'Cursiva',
    },
    pdfNavigator: {
      previousPage: 'Página anterior',
      nextPage: 'Página siguiente',
      goToPage: 'Ir a la página',
      pageNumber: 'Número de página',
    },
    pdfQuote: {
      quote: 'Citar',
      sourceMissing: 'El PDF citado no está en esta nota.',
    },
    insert: {
      title: 'Insertar',
      soon: 'Pronto',
      paste: {
        label: 'Pegar',
        description: 'Pegar desde el portapapeles',
      },
      frame: {
        label: 'Marco de página',
        description: 'Una nueva página para escribir',
      },
      embed: {
        label: 'Imagen o PDF',
        description: 'Arrastra archivos o pega una URL',
      },
      photo: {
        label: 'Tomar foto',
        description: 'Captura e inserta una foto',
      },
      latex: {
        label: 'LaTeX',
        description: 'Un bloque para escribir ecuaciones',
      },
      audio: {
        label: 'Audio',
        description: 'Graba o importa una nota de voz',
      },
    },
    camera: {
      requesting: 'Abriendo la cámara...',
      unavailable: 'Cámara no disponible',
      takePhoto: 'Tomar foto',
      cancel: 'Cancelar',
      captureFailed: 'No se pudo capturar la foto',
    },
    audioPlayer: {
      requestingMic: 'Solicitando micrófono...',
      requestingMicAccess: 'Solicitando acceso al micrófono',
      micUnavailable: 'Micrófono no disponible',
      tapToRecord: 'Toca para grabar',
      waitingForRecording: 'Esperando grabación',
      startRecording: 'Iniciar grabación',
      stopRecording: 'Detener grabación',
      processingRecording: 'Procesando grabación...',
      tryRecordingAgain: 'Intentar grabar de nuevo',
      playAudio: 'Reproducir audio',
      pauseAudio: 'Pausar audio',
      transcribe: 'Transcribir audio',
      transcribing: 'Transcribiendo audio...',
      transcribingOn: (peer: string) => `Transcribiendo en ${peer}...`,
      transcriptionUnavailable:
        'La transcripción requiere un dispositivo compatible',
      playFrom: (time: string) => `Reproducir desde ${time}`,
      showTranscript: 'Mostrar transcripción',
      hideTranscript: 'Ocultar transcripción',
      noSpeechDetected: 'No se detectó voz',
      transcriptionFailed: 'No se pudo transcribir',
    },
    toolShelf: {
      title: 'Herramientas y ajustes',
      empty: 'Rueda desactivada; el clic derecho no la abrirá.',
      tools: 'Herramientas',
      presets: 'Ajustes',
    },
    toolPresets: {
      label: (tool: string, size: number) => `${tool} · ${size} px`,
      save: 'Guardar el lápiz actual',
      saveShort: 'Guardar ajuste',
      saveNeedsPen: 'Elige primero el lápiz o el marcador.',
      saveFull: (max: number) => `Ajustes al límite: ${max} de ${max}.`,
      wheelFull: (max: number) => `Rueda al límite: ${max} de ${max}.`,
      updateToCurrent: 'Actualizar al actual',
      showInWheel: 'Mostrar en la rueda',
      removeFromWheel: 'Quitar de la rueda',
      toolbarLabel: 'Ajustes de lápiz',
      delete: 'Eliminar ajuste',
    },
    tools: {
      select: 'Seleccionar',
      pen: 'Pluma',
      highlighter: 'Resaltador',
      eraser: 'Borrador',
      text: 'Texto',
      flag: 'Bandera',
    },
    toolOptions: {
      color: 'Color',
      stroke: 'Trazo',
      size: 'Tamaño',
      font: 'Fuente',
      fontSize: 'Tamaño de fuente',
      mode: 'Modo',
      rectangle: 'Rectángulo',
      lasso: 'Lazo',
      precise: 'Preciso',
      fine: (value: number) => `Fino (${value})`,
      medium: (value: number) => `Medio (${value})`,
      bold: (value: number) => `Grueso (${value})`,
      pressure: 'Presión',
      growWhenScrubbing: 'Agrandar al frotar',
      stabilization: 'Estabilización',
      lineStyle: 'Línea',
      solid: 'Continua',
      dashed: 'Discontinua',
      addCustomColor: 'Añadir color personalizado',
      deleteColor: 'Eliminar color',
      decreaseFontSize: 'Reducir tamaño de fuente',
      increaseFontSize: 'Aumentar tamaño de fuente',
      flagType: 'Bandera',
    },
    embedComposer: {
      dropToEmbed: 'Soltar para insertar',
      title: 'Añadir multimedia',
      subtitle: 'Pega, suelta o elige una imagen o un PDF.',
      readyToEmbed: 'Listo para insertar',
      embedPdf: 'Insertar PDF',
      embedImage: 'Insertar imagen',
      urlPlaceholder: 'Pega una URL',
      fetch: 'Obtener',
      browse: 'Haz clic para buscar',
      dropFiles: 'o suelta archivos aquí',
      pasteFromClipboard: 'pegar desde el portapapeles',
      embedded: 'insertado',
      errors: {
        unsupportedUrl: 'El enlace no es una imagen ni un PDF.',
        fetchFailed: 'Error al obtener el contenido del enlace.',
        embedFailed: 'No se pudo insertar ese archivo.',
        unsupportedType: '',
        unsupportedDesc: () => {
          throw new Error('not yet implemented language');
        },
      },
    },
    peerSync: {
      title: 'Sincronización P2P',
      host: 'Alojar con iroh',
      joinPlaceholder: 'Código de acceso',
      join: 'Unirse',
      waitingForPeer: 'Esperando conexión...',
      shareCode: 'Comparte este código con un colaborador',
      connecting: 'Conectando...',
      connected: 'Conectado',
      sync: 'Sincronización',
      localPeer: 'Nodo local',
      writer: 'Editor',
      writerActive: 'Editor activo',
      standby: 'En espera',
      repository: 'Repositorio',
      lastRemoteSync: 'Última sincronización remota',
      remotePeers: 'Nodos remotos',
      noRemotePeers: 'No hay nodos remotos',
      livePaused: 'Sincronización en vivo pausada',
      peerModes: {
        'owner-device': 'Dispositivo propietario',
      },
      repositoryStatus: {
        localOnly: 'Solo local',
        initializing: 'Inicializando',
        offline: 'Desconectado',
        queued: (count: number) => `${count} en cola`,
        remoteSynced: 'Sincronizado',
        idle: 'Inactivo',
      },
      sessionPhase: {
        idle: 'Inactivo',
        pulling: 'Descargando (Pulling)',
        pushing: 'Subiendo (Pushing)',
        closed: 'Cerrado',
        live: (phase: string) => `En vivo / ${phase}`,
      },
    },
  },
  dialogs: {
    closeSrOnly: 'Cerrar',
  },
  whatsNew: {
    title: 'Novedades',
    dismiss: 'Entendido',
    back: 'Atrás',
    next: 'Siguiente',
    pdfQuote: {
      title: 'Cita texto de tus PDF',
      description:
        'Selecciona texto en un PDF y elige Citar; luego toca una página para insertarlo con un enlace a su origen.',
    },
    pdfAnchoring: {
      title: 'Ancla notas a las páginas de un PDF',
      description:
        'Lo que escribes en una página de un PDF queda unido a esa página. Si mueves el PDF o cambias su disposición, tus notas siguen en el mismo lugar de la página. Anclar a la página fija imágenes y formas de la misma manera.',
    },
    flags: {
      title: 'Marca lugares en tu lienzo',
      description:
        'Usa la herramienta Bandera (B) para poner una bandera, y elige su tipo o crea el tuyo. Salta entre banderas desde la lista en la parte superior del lienzo o con [ y ], y abre Banderas arriba a la derecha para verlas en todas tus notas.',
    },
    canvasStyle: {
      title: 'Un estilo para cada lienzo',
      description:
        'Elige cuadrícula, puntos, líneas o tu propia imagen, y ajusta los colores. Estilo del lienzo cambia solo el lienzo actual; en Ajustes defines el predeterminado.',
    },
    ruler: {
      title: 'Traza líneas rectas con la regla',
      description:
        'Activa la Regla en la barra de herramientas, arrastra su control para fijar el ángulo y dibuja a lo largo de su borde.',
    },
    rotate: {
      title: 'Gira imágenes, formas y dibujos',
      description:
        'Selecciona uno y arrastra el control que aparece encima. Mantén Mayús para girar en pasos de 15°.',
    },
  },
  onboarding: {
    skip: 'Omitir configuración',
    back: 'Atrás',
    continue: 'Continuar',
    finish: 'Finalizar',
    stepLabel: (current: number, total: number) =>
      `Paso ${current} de ${total}`,
    welcome: {
      eyebrow: 'Bienvenido',
      title: 'Myelin Notes',
      description:
        'Configura tu lienzo infinito para escritura a mano y texto en unos pocos pasos.',
      language: 'Idioma',
      start: 'Empezar',
    },
    input: {
      eyebrow: 'Lápiz y toque',
      title: '¿Cómo vas a dibujar?',
      description:
        'Puedes cambiar lo que hace tu dedo en el lienzo aquí o más tarde en Ajustes.',
    },
    privacy: {
      eyebrow: 'Privacidad',
      title: 'Ayuda a mejorar Myelin Notes',
      description:
        'Las analíticas están desactivadas por defecto. Actívalas para ayudar a mejorar Myelin Notes.',
      collected:
        'Recopilamos qué funciones usas, la versión de la app e informes de errores.',
      notCollected:
        'Nunca recopilamos tus notas, los nombres de archivo ni tu escritura a mano. En Android, el reconocedor de escritura de Google envía a Google métricas de uso, nunca lo que escribes.',
      policy: 'Leer la política de privacidad',
    },
    sync: {
      eyebrow: 'Sincronización',
      title: '¿Dónde quieres guardar tus notas?',
      description:
        'Tus notas se guardan en este dispositivo, pero puedes conectar GitHub o Google Drive para hacer una copia de seguridad y sincronizarlas entre dispositivos.',
      later: 'Puedes configurarlo más tarde en Ajustes.',
      incomplete:
        'Debes completar la configuración de una de las opciones de almacenamiento. Puedes cambiarlo más tarde en Ajustes.',
    },
    sample: {
      eyebrow: 'Lienzo',
      title: '¿Empezar con un lienzo de ejemplo?',
      description:
        'Crearemos un lienzo con algunas funciones para que las pruebes.',
      start: 'Abrir el lienzo',
      skip: 'Empezar en blanco',
      canvasName: 'Primeros pasos',
      defaultTemplateName: 'Título y fecha',
      highlights: {
        frame: 'Una página con código, fórmulas y un diagrama de Mermaid',
        canvas: 'Texto y LaTeX colocados en el lienzo junto a la página',
        syntax: 'Una lista de atajos de Markdown',
        checklist: 'Una lista breve para que empieces',
      },
    },
    starter: {
      frameName: 'Lo básico',
      title: 'Primeros pasos',
      intro:
        'Esto es un marco de página, un documento que está en el lienzo. Puedes moverlo, cambiar su tamaño o añadir más al lado.',
      tipTitle: 'Pulsa / para insertar',
      tipBody:
        'Escribe `/` en un marco de página para insertar encabezados, tablas, código, fórmulas, incrustaciones y fechas.',
      codeHeading: 'Bloques de código',
      codeBody:
        'Escribe tres comillas invertidas y el nombre de un lenguaje para empezar un bloque de código.',
      mathHeading: 'Fórmulas',
      mathBody:
        'Las fórmulas en línea como $E = mc^2$ se quedan en la frase, y `$$` pone la fórmula en su propia línea:',
      diagramHeading: 'Diagramas de Mermaid',
      diagramBody: 'Escribe `/diagram` para insertar un diagrama Mermaid.',
      diagramNodes: {
        idea: 'Idea',
        note: 'Nota',
        canvas: 'Lienzo',
      },
      syntaxHeading: 'Atajos de Markdown',
      syntaxColumns: {
        type: 'Escribe esto',
        get: 'Para obtener',
      },
      syntaxRows: {
        checklist: 'Una lista de tareas',
        callout: 'Un aviso, como el de arriba',
        math: 'Un bloque de fórmulas',
      },
      linkTip:
        'Escribe dos corchetes para enlazar a otra nota, y el autocompletado rellenará el nombre.',
      mediaHeading: 'Imágenes, PDF y vídeo',
      mediaBody:
        'Arrastra un archivo al lienzo, o escribe / en una página y elige Incrustar, que también funciona con enlaces de YouTube.',
      checklistHeading: 'Pruébalo tú mismo',
      checklistDone: 'Abrir el lienzo de inicio',
      checklistTodo1: 'Añadir tu propio marco de página',
      checklistTodo2: 'Escribir algo en él',
      canvas: {
        heading: 'Este es el lienzo',
        body: 'Puedes colocar cuadros de texto y bloques de LaTeX en cualquier parte, y luego moverlos, cambiar su tamaño o alinearlos junto a una página.',
        latexCaption: 'Un bloque de LaTeX en el lienzo:',
        toolbarHint:
          'Usa el botón + en la parte superior de la barra de herramientas para añadir cualquier otra cosa.',
      },
    },
  },
  conversion: {
    title: 'Actualiza tu biblioteca',
    description:
      'Tus notas están guardadas en un formato anterior y hay que convertirlas para poder abrirlas. Los originales se conservan en este dispositivo. Actualiza también Myelin en tus otros dispositivos: las versiones anteriores no pueden abrir notas convertidas.',
    convert: 'Convertir notas',
    later: 'Ahora no',
    retry: 'Reintentar',
    cancel: 'Cancelar',
    converting: 'Convirtiendo tus notas',
    keepOpen: 'Mantén Myelin abierto hasta que termine.',
    preparing: 'Preparando…',
    progress: (completed: number, total: number) =>
      `${completed} de ${total} notas`,
    finishing: 'Guardando las notas convertidas…',
    doneTitle: 'Algunas notas necesitan atención',
    doneDescription:
      'Tu biblioteca está lista, salvo estas notas. Las notas que no se pudieron convertir se dejaron tal como estaban.',
    done: 'Continuar',
    needsConnection:
      'Para convertir una biblioteca sincronizada se necesita conexión con GitHub o Google Drive. Tus notas están a salvo. Comprueba la conexión y vuelve a intentarlo.',
    notConverted:
      'Esta nota está en un formato anterior. Convierte tu biblioteca para abrirla.',
    cannotOpen: 'No se puede abrir esta nota',
    skippedSummary: 'Algunas notas no se pudieron sincronizar.',
    skipped:
      'Estas notas no se pudieron sincronizar y se dejaron como están, aquí y en tu repositorio:',
    reasons: {
      missing: 'Falta su archivo.',
      damaged: 'Su archivo está dañado.',
      newer: 'Se creó con una versión más reciente de Myelin.',
      'would-lose-content': 'Al convertirla se perdería parte de su contenido.',
      failed: 'No se pudo convertir.',
      crashed:
        'Myelin se cerró al convertirla, quizá porque es demasiado grande para este dispositivo.',
      version: 'Una de sus versiones guardadas no se pudo convertir.',
      'missing-media':
        'Faltan o están dañados algunas imágenes o archivos de la nota o de sus versiones guardadas.',
    },
  },
  unreadableNotes: {
    title: 'No se cambió ningún enlace ni bandera',
    description: (names: string) =>
      `No se pueden leer estas notas: ${names}. Restaura una versión anterior o elimínalas y vuelve a intentarlo.`,
  },
  shutdown: {
    title: 'Guardando cambios…',
    description:
      'Sincronizando cambios pendientes con tu repositorio antes de salir.',
    progress: (count: number) =>
      `Sincronizando ${count} cambio${count === 1 ? '' : 's'}…`,
    forceQuit: 'Salir de todas formas',
    forceQuitHint:
      'Los cambios sin sincronizar quedan en cola y se reintentarán al iniciar.',
    failedTitle: 'No se pudieron guardar los cambios',
    failedDescription:
      'La ventana sigue abierta porque no se pudo guardar. Si sales ahora, perderás los cambios sin guardar.',
    back: 'Volver a la app',
  },
};

export default es;
