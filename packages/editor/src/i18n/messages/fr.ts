import type en from './en';

const fr: typeof en = {
  common: {
    close: 'Fermer',
    cancel: 'Annuler',
    done: 'Terminé',
    clear: 'Effacer',
    copy: 'Copier',
    copied: 'Copié',
    you: 'Vous',
    none: 'Aucun',
    never: 'Jamais',
    or: 'ou',
  },
  plan: {
    title: 'Passez à Myelin Notes Pro',
    description:
      'Un achat unique : soutenez le développement et débloquez des fonctionnalités sympas !',
    haveLicense: 'J’ai une licence',
    features: {
      agents: {
        title: 'Agents IA via MCP',
        description:
          'L’app d’IA que vous utilisez déjà lit vos notes et, si vous l’autorisez, y écrit.',
      },
      code: {
        title: 'Exécutez les blocs de code',
        description:
          'Exécutez le code d’une page et voyez le résultat juste à côté.',
      },
      canvasImage: {
        title: 'Votre propre fond de canevas',
        description:
          'Utilisez n’importe quelle image comme fond sous vos notes.',
      },
      transcription: {
        title: 'Transcription plus précise',
        description:
          'Téléchargez des modèles plus grands, sur l’appareil, qui transcrivent plus fidèlement, surtout hors anglais.',
      },
      handwriting: {
        title: 'Recherchez dans votre écriture manuscrite',
        description:
          'Retrouvez avec la recherche du canevas les mots écrits à la main. L’encre est reconnue sur votre appareil.',
      },
      limits: {
        title: 'Des limites plus hautes',
        description:
          'Jusqu’à 8 types de drapeaux, des drapeaux illimités par note et 16 préréglages de stylo.',
      },
    },
    upgrade: 'Passer à Pro',
    purchaseFailed: 'L’achat n’a pas pu aboutir.',
  },
  tabBar: {
    library: 'Bibliothèque',
    home: 'Accueil',
    settings: 'Réglages',
  },
  updater: {
    action: 'Mettre à jour',
    installing: 'Mise à jour',
    available: (version: string) =>
      `La version ${version} est disponible. Installez-la et redémarrez.`,
    failed: 'Échec de la mise à jour',
    windowStillOpen:
      'Une autre fenêtre n’a pas fini d’enregistrer, la mise à jour n’a donc pas été installée. Vérifiez cette fenêtre, puis choisissez de nouveau Mettre à jour.',
    saveTimedOut:
      'L’enregistrement a pris trop de temps. Choisissez Mettre à jour pour réessayer.',
  },
  windowControls: {
    minimize: 'Réduire',
    maximize: 'Agrandir',
    restore: 'Restaurer',
  },
  colorPicker: {
    customColor: 'Couleur personnalisée',
    addColor: 'Ajouter la couleur',
  },
  sidebar: {
    searchPlaceholder: 'Rechercher dans votre bibliothèque...',
    explorer: 'Explorateur',
    tags: 'Étiquettes',
    collapse: 'Réduire la barre latérale',
    expand: 'Développer la barre latérale',
    close: 'Fermer la barre latérale',
    resize: 'Redimensionner la barre latérale',
    resizeTags: 'Redimensionner les étiquettes',
    graph: 'Ouvrir le graphe',
    christmas: {
      decorateTree: 'Décorer le sapin',
      lightHouse: 'Allumer la maison',
      daysUntil: (days: number) =>
        days === 1 ? 'Noël dans 1 jour' : `Noël dans ${days} jours`,
    },
  },
  commandPalette: {
    title: 'Palette de commandes',
    placeholder: 'Rechercher des commandes...',
    searchPlaceholder: 'Rechercher des notes...',
    loading: 'Chargement...',
    noCommandResults: 'Aucune commande correspondante',
    noNoteResults: 'Aucune note correspondante',
    noteResultDescription: 'Note canevas',
    footer: 'Flèches pour naviguer, Entrée pour exécuter',
    sections: {
      commands: 'Commandes',
      notes: 'Notes',
      recent: 'Notes récentes',
    },
    commands: {
      openNote: {
        label: 'Ouvrir une note',
        description: 'Aller à un canevas récent ou correspondant',
      },
      createNote: {
        label: 'Créer une note',
        description:
          'Démarrer un nouveau canevas à la racine de la bibliothèque',
      },
      openGraph: {
        label: 'Ouvrir le graphe',
        description:
          'Cartographier les liens explicites entre les notes canevas',
      },
      openFlags: {
        label: 'Ouvrir les drapeaux',
        description: 'Parcourir et nettoyer les drapeaux de vos notes',
      },
      importMarkdown: {
        label: 'Importer du Markdown',
        description: 'Créer un canevas à partir d’un fichier Markdown',
      },
      importMarkdownToCanvas: {
        label: 'Importer du Markdown',
        description: 'Ajouter un cadre de page Markdown à ce canevas',
      },
      switchView: {
        label: 'Changer la vue de la bibliothèque',
        description: 'Basculer la bibliothèque entre liste et grille',
      },
      refreshRepository: {
        label: 'Actualiser le dépôt',
        description:
          'Récupérer les dernières modifications distantes dans la bibliothèque',
      },
    },
    errors: {
      createNote: 'Impossible de créer la note',
      refreshRepository: 'Impossible d’actualiser le dépôt',
    },
  },
  library: {
    title: 'Bibliothèque numérique',
    emptyState: {
      title: 'Votre bibliothèque est vide',
      description:
        'Créez un canevas pour commencer à rassembler idées, notes et recherches.',
      cta: 'Nouveau canevas',
    },
    recentlyOpened: 'Ouverts récemment',
    searchPlaceholder: 'Rechercher dans le studio...',
    explorer: 'Explorateur',
    sortLabel: (label: string) => `Tri : ${label}`,
    sortModes: {
      'name-asc': 'Nom (A-Z)',
      'name-desc': 'Nom (Z-A)',
      modified: 'Modifiés récemment',
      created: 'Créés récemment',
    },
    viewModeLabel: (label: string) => `Vue : ${label}`,
    viewModes: {
      tree: 'Liste',
      grid: 'Grille',
    },
    fileTypes: {
      myelin: 'Canevas',
      mcanvas: 'Canevas',
    },
    createNew: {
      button: 'Nouveau',
      folder: 'Nouveau dossier',
      canvas: 'Nouveau canevas',
      import: 'Importer',
      untitledCanvas: 'Canevas sans titre',
      unnamedFolder: 'Dossier sans nom',
    },
    importPicker: {
      title: 'Importer',
      description:
        'Choisissez ce que vous voulez ajouter à votre bibliothèque.',
    },
    importSources: {
      files: {
        label: 'Fichiers',
        description: 'Markdown, PDF, images et vidéos depuis votre ordinateur.',
        title: 'Importer des fichiers',
        scanning: 'Lecture des fichiers...',
        empty: 'Aucun des fichiers sélectionnés ne peut être importé',
        selected: (count: number) =>
          `${count} fichier${count > 1 ? 's' : ''} sélectionné${count > 1 ? 's' : ''}`,
        nativeFile:
          'Les fichiers .goodnotes natifs ne sont pas encore pris en charge. Exportez un dossier Goodnotes en PDF, puis importez le ZIP.',
        summary: (count: number) =>
          `${count} fichier${count > 1 ? 's' : ''} importé${count > 1 ? 's' : ''}`,
      },
      jupyter_notebook: {
        label: 'Jupyter Notebook',
        description:
          'Un notebook .ipynb, avec ses cellules Markdown et de code. Format v4 ou ultérieur.',
        title: 'Importer des notebooks Jupyter',
        scanning: 'Lecture des notebooks...',
        empty: 'Aucun des fichiers sélectionnés n’est un notebook',
      },
      goodnotes_zip: {
        label: 'Importer depuis Goodnotes',
        description: 'Un dossier Goodnotes exporté en PDF.',
        title: 'Importer un ZIP Goodnotes',
        scanning: 'Lecture de l’archive...',
        empty: 'Aucun PDF trouvé dans ce ZIP',
        pdfs: (count: number) => `${count} PDF`,
        summary: (count: number) =>
          `${count} PDF importé${count > 1 ? 's' : ''}`,
      },
      onenote: {
        label: 'Importer depuis OneNote',
        description:
          'Un bloc-notes .onepkg ou une section .one exportés depuis OneNote.',
        title: 'Importer depuis OneNote',
        scanning: 'Lecture du bloc-notes...',
        empty: 'Aucune page trouvée dans ce bloc-notes',
        pages: (count: number) => `${count} page${count > 1 ? 's' : ''}`,
        sections: (count: number) => `${count} section${count > 1 ? 's' : ''}`,
        summary: (count: number) =>
          `${count} page${count > 1 ? 's' : ''} importée${count > 1 ? 's' : ''}`,
        skipped: (count: number) =>
          `${count} page${count > 1 ? 's' : ''} n’${count > 1 ? 'ont' : 'a'} pas pu être importée${count > 1 ? 's' : ''}`,
        skippedSections: (count: number) =>
          `${count} section${count > 1 ? 's' : ''} n’${count > 1 ? 'ont' : 'a'} pas pu être lue${count > 1 ? 's' : ''}`,
      },
      obsidian_vault: {
        label: 'Importer depuis Obsidian',
        description: 'Un dossier de coffre, avec ses notes et pièces jointes.',
        title: 'Importer un coffre Obsidian',
        scanning: 'Analyse du coffre...',
        empty: 'Aucun fichier pris en charge trouvé dans ce coffre',
      },
      workspace_json: {
        label: 'JSON d’espace de travail',
        description: 'Un dossier exporté depuis Myelin.',
        title: 'Importer un JSON d’espace de travail',
        scanning: 'Analyse du dossier...',
        empty: 'Aucune note JSON ni média trouvés dans ce dossier',
      },
    },
    importMarkdown: {
      unsupportedFile:
        'Choisissez un fichier Markdown (.md, .markdown ou .mdx).',
      failed: 'Échec de l’import Markdown',
    },
    importDialog: {
      notes: (count: number) => `${count} note${count > 1 ? 's' : ''}`,
      media: (count: number) =>
        `${count} fichier${count > 1 ? 's' : ''} multimédia`,
      skippedFiles: (count: number) =>
        `${count} fichier${count > 1 ? 's' : ''} non pris en charge ${count > 1 ? 'seront ignorés' : 'sera ignoré'}`,
      conflict: {
        label: 'Un dossier portant ce nom existe déjà',
        rename: 'Conserver les deux (renommer)',
        replace: 'Remplacer l’existant',
      },
      progress: {
        importing: (current: number, total: number) =>
          `Import de ${current} sur ${total}...`,
        preparing: "Préparation de l'importation...",
        cancelling: 'Annulation...',
      },
      summary: {
        title: 'Import terminé',
        cancelled: 'Import annulé',
        imported: (notes: number, media: number) =>
          `${notes} note${notes > 1 ? 's' : ''} et ${media} fichier${media > 1 ? 's' : ''} multimédia importés`,
        skipped: (count: number) =>
          `${count} fichier${count > 1 ? 's' : ''} non pris en charge ignoré${count > 1 ? 's' : ''}`,
      },
      buttons: {
        import: 'Importer',
        cancel: 'Annuler',
        done: 'Terminé',
      },
    },
    repositoryLoading: 'Chargement du dépôt...',
    refreshRepository: {
      label: 'Actualiser le dépôt',
      loading: 'Actualisation du dépôt...',
      failed: 'Échec de l’actualisation du dépôt',
    },
    semanticTags: {
      title: 'Étiquettes sémantiques',
      empty: 'Aucune étiquette pour l’instant',
      emptyHint: 'Créez-en une pour filtrer votre bibliothèque.',
      insights: 'Aperçu du studio',
      addTag: 'Nouvelle étiquette',
      addChild: (tag: string) => `Ajouter une étiquette sous #${tag}`,
      toggleChildren: (tag: string) =>
        `Afficher/masquer les étiquettes sous #${tag}`,
      placeholder: 'Nom de l’étiquette...',
      deleteTag: (tag: string) => `Supprimer #${tag}`,
      deleteUsedTitle: 'Supprimer une étiquette utilisée ?',
      deleteUsedDescription: (tag: string, count: number) =>
        `#${tag} est utilisée par ${count} ${count > 1 ? 'éléments' : 'élément'}. Sa suppression retirera aussi les étiquettes enfants correspondantes de ces éléments.`,
      deleteUsedAction: 'Supprimer l’étiquette',
      stats: {
        totalFiles: 'Fichiers au total',
        folders: 'Dossiers',
        uniqueTags: 'Étiquettes uniques',
      },
    },
    explorerTree: {
      preparingIndex:
        'Indexation des notes… D’autres résultats peuvent apparaître.',
      indexingUnavailable:
        'Impossible d’indexer les notes. La recherche dans le contenu réessaiera plus tard.',
      indexingNotes: (indexed: number, total: number) =>
        `Indexation des notes… ${indexed}/${total}. D’autres résultats peuvent apparaître.`,
      indexingFailed: (count: number) =>
        `${count} notes n’ont pas pu être indexées.`,
      repositorySetupRequired:
        'Configuration du dépôt requise. Terminez la configuration dans les Réglages pour voir les fichiers.',
      emptySearch: 'Aucun résultat',
      emptyFilter: 'Aucun élément ne correspond aux étiquettes sélectionnées',
      emptyDefault: 'Aucun fichier pour l’instant',
      selectedCount: (count: number) => `${count} éléments`,
    },
    templates: {
      title: 'Modèles',
      blankCanvas: 'Canevas vierge',
      fromTemplate: 'À partir d’un modèle',
      saveAsTemplate: 'Enregistrer comme modèle',
      newTemplate: 'Nouveau modèle',
      importTemplate: 'Importer un modèle',
      importFailed: 'Impossible d’importer le modèle.',
      emptyFolder:
        'Créez de nouveaux canevas à partir d’un modèle. Pour transformer un canevas en modèle, appuyez longuement ou faites un clic droit dessus et choisissez « Enregistrer comme modèle ».',
      exportTemplate: 'Exporter le modèle',
      savedAsTemplate: (name: string) => `« ${name} » enregistré comme modèle`,
      saveFailed: 'Impossible d’enregistrer le modèle.',
      exportFailed: 'Impossible d’exporter le modèle.',
      fieldsLabel: 'Champs du modèle',
      fieldHint:
        'Cliquez pour insérer au curseur. Rempli lors de la création d’un canevas à partir de ce modèle.',
      fieldCopied: (token: string) => `${token} copié`,
    },
    folderSettings: {
      menuItem: 'Réglages du dossier…',
      title: 'Réglages du dossier',
      defaultTemplate: 'Modèle par défaut',
      defaultTemplateHint:
        '« Nouveau canevas » dans ce dossier utilise le modèle par défaut.',
      noTemplate: 'Aucun',
      nameRule: 'Nom des nouveaux canevas',
      ruleNone: 'Aucun',
      ruleCustom: 'Personnalisé',
      ruleInherit: 'Hériter du dossier parent',
      pattern: 'Modèle de nom',
      insertToken: 'Insérer une variable',
      preview: 'Aperçu',
      save: 'Enregistrer',
      saveFailed: 'Impossible d’enregistrer les réglages du dossier.',
    },
    itemMenu: {
      moveTo: 'Déplacer vers…',
      moveHere: 'Déplacer ici',
      workspace: 'Espace de travail',
      back: 'Retour',
      loadError: 'Impossible de charger les dossiers.',
      moveError: 'Impossible de déplacer les éléments.',

      rename: 'Renommer',
      manageTags: 'Gérer les étiquettes',
      color: 'Couleur',
      versionHistory: 'Historique des versions',
      revealInFileManager: 'Afficher dans le gestionnaire de fichiers',
      remove: 'Supprimer',
    },
    renameReferencesDialog: {
      title: 'Mettre à jour les mentions liées ?',
      description: (mentionCount: number, noteCount: number) =>
        `${mentionCount} mention${mentionCount > 1 ? 's' : ''} liée${mentionCount > 1 ? 's' : ''} dans ${noteCount} autre${noteCount > 1 ? 's' : ''} note${noteCount > 1 ? 's' : ''} ${mentionCount > 1 ? 'seront réécrites' : 'sera réécrite'} pour correspondre au nouveau nom.`,
      always: 'Toujours mettre à jour sans demander',
      yes: 'Mettre à jour',
      no: 'Ignorer',
    },
    tagDialog: {
      title: 'Gérer les étiquettes',
      description: (name: string) => `Étiquettes de ${name}`,
      activeTags: 'Étiquettes actives',
      noTags: 'Aucune étiquette pour l’instant',
      available: 'Disponibles',
      createNew: 'Créer une étiquette',
      placeholder: 'Nom de l’étiquette...',
    },
  },
  flagsPage: {
    title: 'Drapeaux',
    searchPlaceholder: 'Rechercher drapeaux, notes, dossiers...',
    empty: 'Aucun drapeau pour le moment.',
    allTypes: 'Tous',
    noMatches: 'Aucun drapeau ne correspond.',
    loadFailed: 'Impossible de charger les drapeaux',
    selectAll: 'Tout sélectionner',
    selected: (count: number) =>
      `${count} ${count === 1 ? 'sélectionné' : 'sélectionnés'}`,
    changeType: 'Changer le type',
    delete: 'Supprimer',
    deleteTitle: (count: number) =>
      `Supprimer ${count} ${count === 1 ? 'drapeau' : 'drapeaux'} ?`,
    deleteDescription: 'Ils seront retirés de leurs notes.',
    editFailed: 'Impossible de mettre à jour les drapeaux',
    unreadNotes: (names: string) =>
      `Ces notes n’ont pas pu être lues, leurs drapeaux ne sont donc pas affichés : ${names}`,
  },
  graph: {
    title: 'Graphe',
    explicitLinks: 'Liens explicites',
    searchPlaceholder: 'Rechercher dans le graphe...',
    recenter: 'Recentrer',
    zoomIn: 'Zoom avant',
    zoomOut: 'Zoom arrière',
    tags: 'Étiquettes',
    openNote: 'Ouvrir la note',
    emptySelection: 'Sélectionnez une note pour examiner ses liens.',
    noCanvasNotes: 'Aucune note canevas pour l’instant.',
    noLinks: 'Ajoutez des liens explicites entre notes pour relier ce graphe.',
    loadFailed: 'Impossible de charger le graphe.',
    outgoing: 'Liens sortants',
    backlinks: 'Liens entrants',
    graphStats: (notes: number, links: number) =>
      `${notes} note${notes > 1 ? 's' : ''}, ${links} lien${links > 1 ? 's' : ''}`,
    linkCount: (incoming: number, outgoing: number) =>
      `${outgoing} sortant${outgoing > 1 ? 's' : ''}, ${incoming} entrant${incoming > 1 ? 's' : ''}`,
  },
  versionHistory: {
    title: 'Historique des versions',
    description: (name: string) => `Versions précédentes de ${name}`,
    empty: 'Aucune version pour l’instant',
    loadFailed: 'Impossible de charger l’historique des versions',
    restore: 'Restaurer',
    restoring: 'Restauration...',
    restored: 'Version restaurée',
    restoreFailed: 'Impossible de restaurer la version',
  },
  settings: {
    theme: {
      title: 'Thème',
      eyebrow: 'Apparence',
      options: {
        light: 'Clair',
        dark: 'Sombre',
        system: 'Système',
        christmas: 'Noël',
      },
    },
    canvasStyle: {
      title: 'Style du canevas',
      eyebrow: 'Surface',
      options: {
        grid: 'Grille',
        dots: 'Points',
        blank: 'Vide',
        lines: 'Lignes',
        image: 'Image',
      },
      backgroundColor: {
        label: 'Couleur d’arrière-plan',
        description:
          'Remplir le canevas derrière le motif avec la couleur du thème ou une couleur de votre choix.',
        options: {
          theme: 'Par défaut',
          custom: 'Personnalisée',
        },
        confirm: 'Appliquer',
      },
      sections: {
        pattern: 'Motif',
        colors: 'Couleurs',
      },
      patternColor: {
        label: 'Couleur du motif',
        description: 'Couleur de la grille, des points ou des lignes.',
      },
      image: {
        label: 'Image d’arrière-plan',
        description:
          'Répétée sur tout le canevas. Les grandes images sont réduites.',
        choose: 'Choisir une image',
        failed: 'Impossible de charger cette image',
      },
      perCanvas: {
        button: 'Style du canevas',
        followingDefault:
          'Suit le style par défaut des Réglages. Toute modification ici s’applique uniquement à ce canevas.',
        custom: 'Ce canevas a son propre style.',
        reset: 'Utiliser le style par défaut',
      },
    },
    language: {
      title: 'Langue',
      eyebrow: 'Interface',
    },
    input: {
      title: 'Saisie',
      eyebrow: 'Stylet et tactile',
      mode: {
        label: 'Mode de dessin',
        description:
          'Stylet : dessinez au stylet et déplacez-vous au doigt. Tactile : dessinez au doigt, et déplacez-vous ou zoomez à deux doigts.',
        options: {
          pen: 'Stylet',
          touch: 'Tactile',
        },
      },
      penBarrelButtonImmediate: {
        label: 'Passer immédiatement à la gomme',
        description:
          'Passe à la gomme dès que le bouton du stylet est pressé. Désactivé, le changement se fait lorsque le stylet est levé.',
      },
      toolbarSide: {
        label: 'Côté de la barre d’outils',
        description:
          'Le bord du canevas où se place la barre d’outils. Les gauchers préféreront peut-être la droite.',
        options: {
          left: 'Gauche',
          right: 'Droite',
        },
      },
    },
    pageFrameEditing: {
      title: 'Édition des cadres de page',
      eyebrow: 'Vue document',
      defaultPageLayout: {
        label: 'Mise en page par défaut',
        description:
          'Choisissez la disposition du contenu des nouveaux cadres de page.',
        options: {
          vertical: 'Pages',
          continuous: 'Continu',
        },
      },
      fitWholePage: {
        label: 'Ajuster la page entière lors de l’édition',
        description:
          'Dézoomer pour afficher toute la hauteur de la page en entrant en mode édition d’un cadre de page.',
      },
      hoverPreview: {
        label: 'Afficher un aperçu au survol des liens de notes',
        description:
          'Afficher une miniature et un titre au survol d’une note liée.',
      },
      requireModifier: {
        label: (key: string) => `Exiger ${key}+clic pour suivre les liens`,
        description: (key: string) =>
          `Désactivé, un simple clic suit les liens de notes et les hyperliens. Activé, maintenez ${key} pour suivre, afin qu’un simple clic place le curseur.`,
      },
      renameReferences: {
        label: 'Toujours mettre à jour les liens après avoir renommé une note',
        description:
          'Désactivé, Myelin Notes demande confirmation avant de modifier les mentions liées après le renommage d’une note.',
      },
    },
    repository: {
      title: 'Dépôt',
      eyebrow: 'Synchronisation',
      kinds: {
        local: {
          label: 'Local',
          description: 'Notes stockées uniquement sur cet appareil',
        },
        github: {
          label: 'GitHub',
          description: 'Synchroniser avec un dépôt GitHub privé',
        },
        googleDrive: {
          label: 'Google Drive',
          description: 'Synchroniser avec un dossier de votre Google Drive',
        },
      },
      auth: {
        title: 'Authentification du dépôt',
        descriptions: {
          awaitingRedirect: (provider: string) =>
            `Terminez la connexion à ${provider} dans votre navigateur`,
          connected: 'Connexion terminée',
          unavailable: 'Authentification indisponible',
          signIn: 'Connectez-vous pour relier ce dépôt',
        },
        errors: {
          readState: 'Impossible de lire l’état d’authentification.',
          signIn: 'Échec de la connexion.',
        },
        buttons: {
          signIn: 'Se connecter',
          signOut: 'Se déconnecter',
        },
        browserCallback: {
          title: (provider: string) => `Connecté à ${provider}`,
          message:
            'Vous pouvez fermer cet onglet et revenir dans Myelin Notes.',
        },
        notices: {
          credentialReset: (provider: string) =>
            `Votre connexion ${provider} a expiré et a été réinitialisée. Veuillez vous reconnecter.`,
        },
      },
      authStatus: {
        checking: 'Vérification',
        authorizing: 'Autorisation',
        connected: 'Connecté',
        disconnected: 'Non connecté',
      },
      sync: {
        title: 'Synchronisation du dépôt',
        queuedChanges: 'Modifications en attente',
        lastSync: 'Dernière synchronisation',
        remoteRepository: 'Dépôt distant',
        driveFolder: 'Dossier Drive',
        status: {
          setupRequired: {
            label: 'Configuration requise',
            description:
              'Connectez-vous et choisissez un dépôt pour activer la synchronisation.',
          },
          loading: {
            label: 'Chargement',
            description:
              'Chargement du dépôt en cache et vérification du distant.',
          },
          syncing: {
            label: 'Synchronisation',
            description: 'Échange des modifications avec le dépôt distant.',
          },
          pending: {
            label: 'En attente',
            description: (count: number, online: boolean) =>
              online
                ? `${count} modification${count > 1 ? 's' : ''} en attente d’envoi.`
                : `${count} modification${count > 1 ? 's' : ''} en attente localement jusqu’au rétablissement de la synchronisation distante.`,
          },
          issue: {
            label: 'Problème',
            onlineDescription:
              'Le dépôt est configuré, mais la dernière tentative de synchronisation a échoué.',
            offlineDescription:
              'La synchronisation distante est indisponible. Les données en cache restent disponibles localement.',
          },
          synced: {
            label: 'Synchronisé',
            upToDate: 'Le dépôt distant est à jour.',
            ready: 'Le dépôt est prêt à se synchroniser.',
          },
        },
      },
      fields: {
        owner: {
          select: 'Choisir un propriétaire',
          loading: 'Chargement du compte...',
          error: 'Impossible de charger le compte GitHub.',
          you: 'Vous',
          org: 'Org',
        },
        repo: {
          pickOwner: 'Choisissez un propriétaire',
          select: 'Choisir un dépôt',
          loading: 'Chargement des dépôts...',
          error: 'Impossible de charger les dépôts.',
          empty: 'Aucun dépôt',
        },
        branch: {
          pickRepo: 'Choisissez un dépôt',
          select: 'Choisir une branche',
          loading: 'Chargement des branches...',
          error: 'Impossible de charger les branches.',
          empty: 'Aucune branche',
        },
        folder: {
          label: 'Nom du dossier Drive',
          placeholder: 'Myelin',
          error: 'Impossible d’ouvrir le dossier Drive.',
        },
      },
    },
    dataExport: {
      title: 'Données',
      eyebrow: 'Espace de travail',
      export: {
        label: 'Exporter en coffre Obsidian',
        description:
          'Enregistrer tout votre espace de travail dans un dossier sous forme de coffre compatible Obsidian. Les notes deviennent du Markdown avec frontmatter ; les autres fichiers sont copiés et l’arborescence est conservée.',
        button: 'Exporter',
        defaultVaultName: 'Coffre Myelin Notes',
        loading: 'Export du coffre Obsidian...',
        progress: (current: number, total: number) =>
          `Export de ${current} sur ${total}...`,
        failed: 'Échec de l’export du coffre Obsidian',
        succeeded: (notes: number, media: number) =>
          `${notes} note${notes > 1 ? 's' : ''} et ${media} fichier${media > 1 ? 's' : ''} multimédia exportés.`,
        unreadable: (names: string) =>
          `Ces notes ne peuvent pas être ouvertes et ont été omises : ${names}`,
      },
      exportJson: {
        label: 'Exporter l’espace de travail en JSON',
        description:
          'Enregistrer tout votre espace de travail dans un dossier au format JSON. Chaque note devient un fichier JSON décrivant ses traits, son texte et ses médias intégrés (binaires en base64) ; les autres fichiers sont copiés et l’arborescence est conservée.',
        button: 'Exporter',
        defaultExportName: 'Export JSON Myelin Notes',
        loading: 'Export de l’espace de travail en JSON...',
        progress: (current: number, total: number) =>
          `Export de ${current} sur ${total}...`,
        failed: 'Échec de l’export JSON',
        succeeded: (notes: number, media: number) =>
          `${notes} note${notes > 1 ? 's' : ''} et ${media} fichier${media > 1 ? 's' : ''} multimédia exportés.`,
      },
    },
    transcription: {
      title: 'Transcription',
      eyebrow: 'Sur l’appareil',
      label: 'Modèle de reconnaissance vocale',
      description:
        'Transforme les enregistrements audio en texte consultable. Tout s’exécute sur cet appareil : l’audio ne le quitte jamais. Les modèles plus grands sont plus précis mais plus lents.',
      models: {
        base: {
          label: 'Base',
          description:
            'Rapide sur tout appareil. Convient à une voix claire mais fait plus d’erreurs.',
        },
        small: {
          label: 'Petit',
          description:
            'Plus précis que Base. Fonctionne bien sur la plupart des tablettes et ordinateurs.',
        },
        'large-v3-turbo': {
          label: 'Large v3 Turbo',
          description:
            'Le plus précis. Ordinateurs uniquement, idéal avec un GPU. La transcription en direct peut prendre du retard sur les machines anciennes.',
        },
      },
      size: (megabytes: number) => `${megabytes} MB`,
      download: 'Télécharger',
      included: 'Inclus',
      delete: 'Supprimer le modèle',
      downloadFailed: 'Échec du téléchargement du modèle',
    },
    privacy: {
      title: 'Confidentialité',
      eyebrow: 'Données d’utilisation',
      analytics: {
        label: 'Partager des statistiques d’utilisation anonymes',
        description:
          'Envoyer des statistiques produit anonymes et des rapports d’erreur pour aider à améliorer Myelin Notes. Désactivé, rien n’est envoyé.',
      },
      policy: {
        label: 'Politique de confidentialité',
        description:
          'Ce qui quitte votre appareil, qui le reçoit et combien de temps c’est conservé. Ouvre trymyelin.app dans votre navigateur.',
      },
    },
    mcp: {
      title: 'Model Context Protocol',
      eyebrow: 'Agents IA',
      enabled: {
        label: 'Activer le serveur MCP local',
        description:
          'Exposer cette instance de Myelin Notes aux agents IA locaux sur 127.0.0.1.',
      },
      port: {
        label: 'Port local',
        description:
          'Le serveur redémarre sur le nouveau port quand vous quittez le champ.',
      },
      installPrompt: {
        label: 'Instruction d’installation pour l’agent',
        description:
          'Copiez ceci dans votre agent pour le connecter à cette application en cours d’exécution.',
        prompt: (endpoint: string) =>
          `Installe le serveur MCP de Myelin Notes pour cette application de bureau en cours d’exécution. Utilise Streamable HTTP avec le point de terminaison ${endpoint}. Nomme le serveur myelin. Ce serveur est local à cet ordinateur : Myelin Notes doit donc rester ouvert avec MCP activé.`,
      },
      directWrites: {
        label: 'Autoriser les écritures MCP directes',
        description:
          'Permettre aux agents de créer des cadres de page et de remplacer leur Markdown.',
      },
      startFailed: (port: number) =>
        `Impossible de démarrer le serveur MCP sur le port ${port}`,
    },
    keybinds: {
      title: 'Raccourcis clavier',
      resetAll: 'Tout réinitialiser',
      pressKey: 'Appuyez sur une touche...',
      pressKeyOrButton: 'Appuyez sur une touche ou un bouton...',
      unbound: 'Non assigné',
      empty:
        'Aucun raccourci enregistré pour l’instant. Ils apparaissent dès que vous ouvrez un canevas.',
      categories: {
        app: 'Application',
        canvas: 'Canevas',
        editor: 'Éditeur',
      },
      actions: {
        'app:command-palette': {
          label: 'Palette de commandes',
          description:
            'Ouvrir les commandes de l’application et la navigation entre notes',
        },
        'canvas:undo': {
          label: 'Annuler',
          description: 'Revenir sur la dernière modification du canevas',
        },
        'canvas:redo': {
          label: 'Rétablir',
          description:
            'Réappliquer la dernière modification annulée du canevas',
        },
        'canvas:select-all': {
          label: 'Tout sélectionner',
          description: 'Sélectionner tout le contenu du canevas',
        },
        'canvas:find': {
          label: 'Rechercher dans le canevas',
          description:
            'Rechercher le texte et l’écriture manuscrite de ce canevas',
        },
        'canvas:pan': {
          label: 'Déplacer',
          description: 'Maintenir pour faire glisser le canevas',
        },
        'canvas:delete': {
          label: 'Supprimer',
          description: 'Supprimer les éléments sélectionnés',
        },
        'canvas:tool-select': {
          label: 'Outil Sélection',
          description: 'Sélectionner et déplacer des éléments',
        },
        'canvas:tool-pen': {
          label: 'Outil Stylo',
          description: 'Dessiner au stylo',
        },
        'canvas:tool-highlighter': {
          label: 'Outil Surligneur',
          description: 'Surligner avec une encre translucide',
        },
        'canvas:tool-eraser': {
          label: 'Outil Gomme',
          description: 'Effacer des traits',
        },
        'canvas:tool-text': {
          label: 'Outil Texte',
          description: 'Créer un nouveau bloc de texte',
        },
        'canvas:tool-flag': {
          label: 'Outil Drapeau',
          description: 'Placer un drapeau',
        },
        'canvas:tool-wheel': {
          label: 'Roue des outils',
          description: 'Ouvrir la roue des outils au curseur',
        },
        'canvas:flag-previous': {
          label: 'Drapeau précédent',
          description: 'Aller au drapeau précédent de ce canevas',
        },
        'canvas:flag-next': {
          label: 'Drapeau suivant',
          description: 'Aller au drapeau suivant de ce canevas',
        },
        'canvas:insert-frame': {
          label: 'Insérer un cadre de page',
          description: 'Placer un nouveau cadre de page sur le canevas',
        },
        'canvas:insert-embed': {
          label: 'Insérer un média',
          description: 'Insérer une image, un PDF ou un fichier',
        },
        'editor:bold': {
          label: 'Gras',
          description: 'Activer/désactiver le gras',
        },
        'editor:italic': {
          label: 'Italique',
          description: 'Activer/désactiver l’italique',
        },
        'editor:underline': {
          label: 'Souligné',
          description: 'Activer/désactiver le soulignement',
        },
        'editor:strikethrough': {
          label: 'Barré',
          description: 'Activer/désactiver le barré',
        },
        'editor:code': {
          label: 'Code',
          description: 'Activer/désactiver le code en ligne',
        },
      },
    },
    pro: {
      title: 'Myelin Notes Pro',
      eyebrow: 'Passer à Pro',
      active: 'Actif',
      thanks: {
        label: 'Pro est activé',
        description: 'Merci de soutenir Myelin. Bonne utilisation !',
      },
      key: {
        label: 'Clé de licence',
        description:
          'Collez la clé reçue par e-mail après l’achat. Une clé fonctionne sur 3 appareils maximum.',
        descriptionAndroid:
          'Vous avez déjà une clé de licence ? Saisissez-la ici.',
        action: 'Activer',
      },
      buy: {
        label: 'Acheter Pro',
        description: 'Un achat unique sur le site de Myelin.',
        descriptionIos:
          'Un achat unique qui débloque Pro sur vos appareils Apple.',
        descriptionAndroid: 'Un achat unique via Google Play.',
        action: 'Acheter Pro',
      },
      restore: {
        label: 'Restaurer les achats',
        description: 'Débloquez le Pro déjà acheté avec cet identifiant Apple.',
        action: 'Restaurer',
        none: 'Aucun achat App Store trouvé pour cet identifiant Apple.',
      },
      email: {
        label: 'Vous avez déjà Pro ?',
        description:
          'Saisissez l’adresse e-mail utilisée pour l’achat et nous vous enverrons un code.',
        codeSent: 'Saisissez le code à 8 chiffres reçu par e-mail.',
        codeLabel: 'Code',
        send: 'Envoyer le code',
        verify: 'Vérifier',
      },
      desktop: {
        label: 'Utilisez Pro sur votre ordinateur',
        description:
          'Saisissez votre adresse e-mail et nous vous enverrons une clé de licence pour Mac, Windows ou Linux. Elle fonctionne sur 1 ordinateur.',
        send: 'Envoyer la clé',
        sent: 'Consultez votre boîte de réception pour votre clé de licence.',
      },
      deactivate: {
        label: 'Cet appareil',
        description:
          'Retirez Pro de cet appareil pour libérer une place pour un autre.',
        action: 'Désactiver',
      },
      errors: {
        invalid: 'Cette clé ou ce code n’est pas valide.',
        limit:
          'Cette clé est déjà active sur tous les appareils autorisés. Désactivez-la d’abord sur l’un d’eux.',
        failed: 'Impossible de joindre le serveur de licences. Réessayez.',
      },
    },
    about: {
      title: 'À propos',
      eyebrow: 'Application',
      version: {
        label: 'Version',
        description: 'La version de Myelin Notes actuellement installée.',
      },
    },
  },
  canvas: {
    openNoteLinkFailed: 'Impossible d’ouvrir le lien vers la note',
    openBacklinkFailed: 'Impossible d’ouvrir le lien entrant',
    autocomplete: {
      suggestions: 'Suggestions de saisie semi-automatique',
      searching: 'Recherche...',
      noMatches: 'Aucun résultat.',
      loadFailed: 'Impossible de charger les suggestions.',
    },
    kind: 'Canevas',
    frame: {
      addBlankPage: 'Ajouter une page vierge',
      deletePage: 'Supprimer la page',
      displayNameLabel: 'Nom d’affichage du cadre de page',
      menu: 'Menu',
      openMenu: 'Ouvrir le menu du cadre',
      rename: 'Renommer',
      pages: 'Pages',
      continuous: 'Continu',
      columns: 'Colonnes',
      figureCaptionPlaceholder: 'Ajouter une légende',
      letterSize: 'Lettre',
      a4Size: 'A4',
      customSize: 'Personnalisé',
      customSizeHint:
        'Faites glisser les bords latéraux de la page pour régler sa largeur.',
      pageNumbers: 'Numéros de page',
      pageSetup: 'Mise en page',
      pageSize: 'Format',
      pageMargins: 'Marges',
      inchesUnit: 'po',
      export: 'Exporter',
    },
    export: {
      title: 'Exporter',
      exportCanvasPdf: 'Exporter le canevas en PDF',
      format: 'Format',
      includeAnnotations: 'Inclure les annotations',
      annotationsHint: 'Dessins et notes sur la page',
      exporting: 'Export…',
      tryAgain: 'Réessayer',
      exportedWithWarnings: 'Exporté avec des avertissements',
      complete: 'Export terminé',
    },
    search: {
      placeholder: 'Rechercher dans le canevas',
      noResults: 'Aucun résultat',
      next: 'Résultat suivant',
      previous: 'Résultat précédent',
    },
    widget: {
      title: 'Widget',
    },
    codeOutput: {
      title: 'Sortie du code',
      detach: 'Détacher du bloc de code',
      running: 'En cours',
      stop: 'Arrêter',
      stopped: 'Arrêté',
      failed: 'Échec',
      exitCode: (code: number | null) => `Code de sortie ${code}`,
      doneIn: (duration: string) => `Terminé en ${duration}`,
      empty: 'Aucune sortie',
      droppedLines: (count: number) => `… ${count} lignes précédentes masquées`,
    },
    textFormatting: {
      bold: 'Gras',
      italic: 'Italique',
      underline: 'Souligné',
      strikethrough: 'Barré',
      font: 'Police',
      color: 'Couleur',
      sans: 'Sans',
      serif: 'Serif',
      mono: 'Mono',
      custom: 'Personnalisée',
      lineSpacing: 'Interligne',
      lineSpacingCompact: 'Compact',
      lineSpacingNormal: 'Normal',
      lineSpacingRelaxed: 'Aéré',
      lineSpacingDouble: 'Double',
    },
    statusBar: {
      fps: (fps: number) => `${fps} fps`,
      fitContent: 'Ajuster le contenu à la vue',
      lockZoom: 'Verrouiller le zoom',
      unlockZoom: 'Déverrouiller le zoom',
    },
    slashInsert: {
      pageBreak: {
        title: 'Saut de page',
        subtitle: 'Commencer une nouvelle page',
      },
      heading1: {
        title: 'Titre 1',
        subtitle: 'Transformer ce bloc en titre principal',
      },
      heading2: {
        title: 'Titre 2',
        subtitle: 'Transformer ce bloc en titre de section',
      },
      heading3: {
        title: 'Titre 3',
        subtitle: 'Transformer ce bloc en petit titre',
      },
      quote: {
        title: 'Citation',
        subtitle: 'Transformer ce bloc en citation',
      },
      callout: {
        title: 'Encadré',
        subtitle: 'Insérer un encadré de note mis en évidence',
      },
      bulletList: {
        title: 'Liste à puces',
        subtitle: 'Transformer ce bloc en élément de liste à puces',
      },
      numberedList: {
        title: 'Liste numérotée',
        subtitle: 'Transformer ce bloc en élément de liste numérotée',
      },
      todo: {
        title: 'Tâche',
        subtitle: 'Transformer ce bloc en tâche à cocher',
      },
      paragraph: {
        title: 'Paragraphe',
        subtitle: 'Remettre ce bloc en texte simple',
      },
      table: {
        title: 'Tableau',
        subtitle:
          'Insérer un tableau avec une ligne d’en-tête et des lignes de corps',
      },
      codeBlock: {
        title: 'Bloc de code',
        subtitle: 'Insérer un bloc de code délimité',
      },
      mathBlock: {
        title: 'Bloc mathématique',
        subtitle: 'Insérer un bloc mathématique délimité',
      },
      diagram: {
        title: 'Diagramme',
        subtitle: 'Insérer un diagramme Mermaid',
      },
      bold: {
        title: 'Gras',
        subtitle: 'Insérer du markdown **gras**',
      },
      italic: {
        title: 'Italique',
        subtitle: 'Insérer du markdown *italique*',
      },
      link: {
        title: 'Lien',
        subtitle: 'Insérer du markdown [libellé](url)',
      },
      noteLink: {
        title: 'Lien de note',
        subtitle: 'Insérer un lien [[note]] vers une autre note',
      },
      inlineCode: {
        title: 'Code en ligne',
        subtitle: 'Insérer du markdown `code`',
      },
      embed: {
        title: 'Intégration',
        subtitle:
          'Insérer ![alt](url) : images, vidéos, YouTube, cartes de lien',
      },
      today: {
        title: 'Aujourd’hui',
        subtitle: 'Insérer la date du jour',
      },
      tomorrow: {
        title: 'Demain',
        subtitle: 'Insérer la date de demain',
      },
      yesterday: {
        title: 'Hier',
        subtitle: 'Insérer la date d’hier',
      },
      now: {
        title: 'Maintenant',
        subtitle: 'Insérer la date et l’heure actuelles',
      },
    },
    backlinks: {
      title: 'Liens entrants',
      linkedMentions: 'Mentions liées',
    },
    flags: {
      title: 'Drapeaux',
      untitled: 'Drapeau',
      pdfPage: (fileName: string, page: number) => `${fileName} · p. ${page}`,
      rename: 'Renommer',
      remove: 'Supprimer',
      previous: 'Drapeau précédent',
      next: 'Drapeau suivant',
      changeType: 'Changer le type de drapeau',
    },
    flagTypes: {
      todo: 'À faire',
      review: 'À revoir',
      newFlag: 'Nouveau drapeau',
      addType: 'Ajouter un type de drapeau',
      edit: 'Modifier le drapeau',
      remove: 'Supprimer le drapeau',
      name: 'Nom du drapeau',
      removeTitle: (name: string) => `Supprimer « ${name} » ?`,
      removeDescription: (count: number) =>
        count === 1
          ? '1 drapeau utilise ce type. Il sera aussi supprimé de vos notes.'
          : `${count} drapeaux utilisent ce type. Ils seront aussi supprimés de vos notes.`,
      removeConfirm: 'Supprimer',
      kept: 'Le type de drapeau n’a pas été supprimé',
      keptDescription: (names: string) =>
        `Ces notes n’ont pas pu être lues et l’utilisent peut-être encore : ${names}`,
    },
    toolbar: {
      clickForOptions: 'cliquez pour les options',
      customizeWheel: 'Outils et préréglages',
      insert: 'Insérer',
      ruler: 'Règle',
      canvasTools: 'Outils du canevas',
    },
    selectionToolbar: {
      anchor: 'Ancrer à la page',
      unanchor: 'Détacher de la page',
      makeSpace: 'Réserver de l’espace dans la page',

      label: 'Ordre de la sélection',
      copy: 'Copier',
      copied: 'Copié dans le presse-papiers',
      cut: 'Couper',
      moveHigher: 'Avancer',
      moveLower: 'Reculer',
      delete: 'Supprimer',
      lock: 'Verrouiller',
      unlock: 'Déverrouiller',
      crop: 'Rogner',
      applyCrop: 'Appliquer le rognage',
      openSource: 'Ouvrir le lien source',
      editPoints: 'Modifier les points',
      finishEditingPoints: 'Terminer la modification des points',
      fillShape: 'Remplir la forme',
      bold: 'Gras',
      italic: 'Italique',
    },
    pdfNavigator: {
      previousPage: 'Page précédente',
      nextPage: 'Page suivante',
      goToPage: 'Aller à la page',
      pageNumber: 'Numéro de page',
    },
    pdfQuote: {
      quote: 'Citer',
      sourceMissing: 'Le PDF cité n’est pas dans cette note.',
    },
    insert: {
      title: 'Insérer',
      soon: 'Bientôt',
      paste: {
        label: 'Coller',
        description: 'Coller depuis le presse-papiers',
      },
      frame: {
        label: 'Cadre de page',
        description: 'Une nouvelle page pour écrire',
      },
      embed: {
        label: 'Image ou PDF',
        description: 'Déposez des fichiers ou collez une URL',
      },
      photo: {
        label: 'Prendre une photo',
        description: 'Capturer et insérer une photo',
      },
      latex: {
        label: 'LaTeX',
        description: 'Un bloc mathématique pour écrire des équations',
      },
      audio: {
        label: 'Audio',
        description: 'Enregistrer ou importer un mémo vocal',
      },
    },
    camera: {
      requesting: 'Ouverture de la caméra...',
      unavailable: 'Caméra indisponible',
      takePhoto: 'Prendre une photo',
      cancel: 'Annuler',
      captureFailed: 'Impossible de capturer la photo',
    },
    audioPlayer: {
      requestingMic: 'Demande du microphone...',
      requestingMicAccess: 'Demande d’accès au microphone',
      micUnavailable: 'Microphone indisponible',
      tapToRecord: 'Touchez pour enregistrer',
      waitingForRecording: 'En attente d’un enregistrement',
      startRecording: 'Démarrer l’enregistrement',
      stopRecording: 'Arrêter l’enregistrement',
      processingRecording: 'Traitement de l’enregistrement...',
      tryRecordingAgain: 'Réessayer l’enregistrement',
      playAudio: 'Lire l’audio',
      pauseAudio: 'Mettre l’audio en pause',
      transcribe: 'Transcrire l’audio',
      transcribing: 'Transcription de l’audio...',
      transcribingOn: (peer: string) => `Transcription sur ${peer}...`,
      transcriptionUnavailable:
        'La transcription nécessite un appareil qui la prend en charge',
      playFrom: (time: string) => `Lire à partir de ${time}`,
      showTranscript: 'Afficher la transcription',
      hideTranscript: 'Masquer la transcription',
      noSpeechDetected: 'Aucune parole détectée',
      transcriptionFailed: 'Échec de la transcription',
    },
    toolShelf: {
      title: 'Outils et préréglages',
      empty: 'Roue désactivée : le clic droit ne l’ouvrira pas.',
      tools: 'Outils',
      presets: 'Préréglages',
    },
    toolPresets: {
      label: (tool: string, size: number) => `${tool} · ${size}px`,
      save: 'Enregistrer le stylo actuel comme préréglage',
      saveShort: 'Enregistrer comme préréglage',
      saveNeedsPen: 'Choisissez d’abord le stylo ou le surligneur.',
      saveFull: (max: number) =>
        `Les préréglages sont pleins : ${max} sur ${max}.`,
      wheelFull: (max: number) => `La roue est pleine : ${max} sur ${max}.`,
      updateToCurrent: 'Mettre à jour avec les réglages actuels',
      showInWheel: 'Afficher dans la roue',
      removeFromWheel: 'Retirer de la roue',
      toolbarLabel: 'Préréglages de stylo',
      delete: 'Supprimer le préréglage',
    },
    tools: {
      select: 'Sélection',
      pen: 'Stylo',
      highlighter: 'Surligneur',
      eraser: 'Gomme',
      text: 'Texte',
      flag: 'Drapeau',
    },
    toolOptions: {
      color: 'Couleur',
      stroke: 'Trait',
      size: 'Taille',
      font: 'Police',
      fontSize: 'Taille de police',
      mode: 'Mode',
      rectangle: 'Rectangle',
      lasso: 'Lasso',
      precise: 'Précis',
      fine: (value: number) => `Fin (${value})`,
      medium: (value: number) => `Moyen (${value})`,
      bold: (value: number) => `Épais (${value})`,
      pressure: 'Pression',
      growWhenScrubbing: 'Agrandir en frottant',
      stabilization: 'Stabilisation',
      lineStyle: 'Trait',
      solid: 'Plein',
      dashed: 'Pointillé',
      addCustomColor: 'Ajouter une couleur personnalisée',
      deleteColor: 'Supprimer la couleur',
      decreaseFontSize: 'Réduire la taille de police',
      increaseFontSize: 'Augmenter la taille de police',
      flagType: 'Drapeau',
    },
    embedComposer: {
      dropToEmbed: 'Déposez pour intégrer',
      title: 'Ajouter un média',
      subtitle: 'Collez, déposez ou choisissez une image ou un PDF.',
      readyToEmbed: 'Prêt à intégrer',
      embedPdf: 'Intégrer le PDF',
      embedImage: 'Intégrer l’image',
      urlPlaceholder: 'Collez une URL',
      fetch: 'Récupérer',
      browse: 'Cliquez pour parcourir',
      dropFiles: 'ou déposez des fichiers ici',
      pasteFromClipboard: 'coller depuis le presse-papiers',
      embedded: 'intégré',
      errors: {
        unsupportedUrl: 'Ce lien ne pointe pas vers une image ou un PDF.',
        fetchFailed: 'Impossible de récupérer ce lien.',
        embedFailed: 'Impossible d’intégrer ce fichier.',
        unsupportedType: 'Type de média non pris en charge',
        unsupportedDesc: (type: string) =>
          `${type} n’est pas pris en charge pour le moment`,
      },
    },
    peerSync: {
      title: 'Synchronisation entre pairs',
      host: 'Héberger avec iroh',
      joinPlaceholder: 'Code de partage',
      join: 'Rejoindre',
      waitingForPeer: 'En attente d’un pair...',
      shareCode: 'Partagez ce code avec un pair',
      connecting: 'Connexion...',
      connected: 'Connecté',
      sync: 'Synchroniser',
      localPeer: 'Pair local',
      writer: 'Rédacteur',
      writerActive: 'Rédacteur actif',
      standby: 'En veille',
      repository: 'Dépôt',
      lastRemoteSync: 'Dernière synchronisation distante',
      remotePeers: 'Pairs distants',
      noRemotePeers: 'Aucun pair distant',
      livePaused: 'Synchronisation en direct en pause',
      peerModes: {
        'owner-device': 'Appareil propriétaire',
      },
      repositoryStatus: {
        localOnly: 'Local uniquement',
        initializing: 'Initialisation',
        offline: 'Hors ligne',
        queued: (count: number) => `${count} en attente`,
        remoteSynced: 'Synchronisé à distance',
        idle: 'Inactif',
      },
      sessionPhase: {
        idle: 'Inactif',
        pulling: 'Réception',
        pushing: 'Envoi',
        closed: 'Fermé',
        live: (phase: string) => `En direct / ${phase}`,
      },
    },
  },
  dialogs: {
    closeSrOnly: 'Fermer',
  },
  whatsNew: {
    title: 'Nouveautés',
    dismiss: 'Compris',
    back: 'Retour',
    next: 'Suivant',
    pdfQuote: {
      title: 'Citez vos PDF',
      description:
        'Sélectionnez du texte dans un PDF et choisissez Citer, puis touchez une page pour l’y insérer avec un lien vers sa source.',
    },
    pdfAnchoring: {
      title: 'Ancrez vos notes aux pages d’un PDF',
      description:
        'Ce que vous écrivez sur une page de PDF est attaché à cette page. Si vous déplacez le PDF ou changez sa disposition, vos notes restent au même endroit de la page. Ancrer à la page fixe aussi les images et les formes.',
    },
    flags: {
      title: 'Placez des drapeaux sur le canevas',
      description:
        'Utilisez l’outil Drapeau (B) pour poser un drapeau, puis choisissez son type ou créez le vôtre. Passez de l’un à l’autre depuis la liste en haut du canevas ou avec [ et ], et ouvrez Drapeaux en haut à droite pour les voir dans toutes vos notes.',
    },
    canvasStyle: {
      title: 'Un style pour chaque canevas',
      description:
        'Choisissez une grille, des points, des lignes ou votre propre image, et réglez les couleurs. Style du canevas ne modifie que le canevas ouvert ; les Réglages définissent le style par défaut.',
    },
    ruler: {
      title: 'Tracez des lignes droites avec la règle',
      description:
        'Activez la Règle dans la barre d’outils, faites glisser sa poignée pour régler l’angle et dessinez le long de son bord.',
    },
    rotate: {
      title: 'Faites pivoter images, formes et dessins',
      description:
        'Sélectionnez-en un et faites glisser la poignée au-dessus. Maintenez Maj pour pivoter par pas de 15°.',
    },
  },
  onboarding: {
    skip: 'Passer la configuration',
    back: 'Retour',
    continue: 'Continuer',
    finish: 'Terminer',
    stepLabel: (current: number, total: number) =>
      `Étape ${current} sur ${total}`,
    welcome: {
      eyebrow: 'Bienvenue',
      title: 'Myelin Notes',
      description:
        'Configurez votre canevas infini pour l’écriture manuscrite et le texte en quelques étapes rapides.',
      language: 'Langue',
      start: 'Commencer',
    },
    input: {
      eyebrow: 'Stylet et tactile',
      title: 'Comment allez-vous dessiner ?',
      description:
        'Vous pouvez modifier ce que fait votre doigt sur le canevas ici ou plus tard dans les Réglages.',
    },
    privacy: {
      eyebrow: 'Confidentialité',
      title: 'Aidez à améliorer Myelin Notes',
      description:
        'Les statistiques sont désactivées par défaut. Activez-les pour aider à améliorer Myelin Notes.',
      collected:
        'Nous collectons les fonctionnalités que vous utilisez, la version de l’application et les rapports de plantage.',
      notCollected:
        'Nous ne collectons jamais vos notes, vos noms de fichiers ni votre écriture manuscrite. Sur Android, la reconnaissance d’écriture de Google envoie à Google des statistiques d’utilisation, jamais ce que vous écrivez.',
      policy: 'Lire la politique de confidentialité',
    },
    sync: {
      eyebrow: 'Synchronisation',
      title: 'Où voulez-vous enregistrer vos notes ?',
      description:
        'Les notes sont enregistrées sur cet appareil, mais vous pouvez connecter GitHub ou Google Drive pour les sauvegarder et les synchroniser entre vos appareils.',
      later: 'Vous pourrez configurer cela plus tard dans les Réglages.',
      incomplete:
        'Vous devez terminer la configuration de l’une des options de stockage. Vous pourrez modifier ce choix plus tard dans les Réglages.',
    },
    sample: {
      eyebrow: 'Canevas',
      title: 'Commencer avec un canevas d’exemple ?',
      description:
        'Nous allons créer un canevas avec quelques fonctionnalités à essayer.',
      start: 'Ouvrir le canevas',
      skip: 'Commencer à vide',
      canvasName: 'Premiers pas',
      defaultTemplateName: 'Titre et date',
      highlights: {
        frame:
          'Un cadre de page avec du code, des maths et un diagramme Mermaid',
        canvas: 'Du texte et du LaTeX placés sur le canevas à côté',
        syntax: 'Une liste des raccourcis Markdown',
        checklist: 'Une courte liste pour bien démarrer',
      },
    },
    // Content of the starter canvas. Syntax inside these strings
    // (`$E = mc^2$`, `![](…)`) is part of what the page demonstrates, so keep it
    // literal when translating.
    starter: {
      frameName: 'Les bases',
      title: 'Premiers pas',
      intro:
        'Ceci est un cadre de page, un document posé sur le canevas. Vous pouvez le déplacer, le redimensionner ou en ajouter d’autres à côté.',
      tipTitle: 'Appuyez sur / pour insérer',
      tipBody:
        'Tapez `/` dans un cadre de page pour insérer des titres, des tableaux, du code, des maths, des intégrations et des dates.',
      codeHeading: 'Blocs de code',
      codeBody:
        'Tapez trois accents graves suivis du nom d’un langage pour créer un bloc de code.',
      mathHeading: 'Maths',
      mathBody:
        'Les maths en ligne comme $E = mc^2$ restent dans la phrase, et `$$` place les maths sur leur propre ligne :',
      diagramHeading: 'Diagrammes Mermaid',
      diagramBody: 'Saisissez `/diagram` pour insérer un diagramme Mermaid.',
      diagramNodes: {
        idea: 'Idée',
        note: 'Note',
        canvas: 'Canevas',
      },
      syntaxHeading: 'Raccourcis Markdown',
      syntaxColumns: {
        type: 'Tapez ceci',
        get: 'Pour obtenir',
      },
      syntaxRows: {
        checklist: 'Une liste de tâches',
        callout: 'Un encadré, comme celui ci-dessus',
        math: 'Un bloc de maths',
      },
      linkTip:
        'Tapez deux crochets pour créer un lien vers une autre note, et l’autocomplétion remplira le nom.',
      mediaHeading: 'Images, PDF et vidéos',
      mediaBody:
        'Faites glisser un fichier sur le canevas, ou tapez / dans une page et choisissez Intégration, qui fonctionne aussi avec les liens YouTube.',
      checklistHeading: 'Essayez vous-même',
      checklistDone: 'Ouvrir le canevas de démarrage',
      checklistTodo1: 'Ajouter un cadre de page à vous',
      checklistTodo2: 'Y écrire quelque chose',
      canvas: {
        heading: 'Voici le canevas',
        body: 'Vous pouvez placer des blocs de texte et de LaTeX n’importe où, puis les déplacer, les redimensionner ou les aligner à côté d’une page.',
        latexCaption: 'Un bloc LaTeX sur le canevas :',
        toolbarHint:
          'Utilisez le bouton + en haut de la barre d’outils pour ajouter tout le reste.',
      },
    },
  },
  conversion: {
    title: 'Mettez à jour votre bibliothèque',
    description:
      'Vos notes sont enregistrées dans un ancien format et doivent être converties avant de pouvoir être ouvertes. Les originaux restent sur cet appareil. Mettez aussi à jour Myelin sur vos autres appareils : les anciennes versions ne peuvent pas ouvrir les notes converties.',
    convert: 'Convertir les notes',
    later: 'Pas maintenant',
    retry: 'Réessayer',
    cancel: 'Annuler',
    converting: 'Conversion de vos notes',
    keepOpen: 'Gardez Myelin ouvert jusqu’à la fin.',
    preparing: 'Préparation…',
    progress: (completed: number, total: number) =>
      `${completed} notes sur ${total}`,
    finishing: 'Enregistrement des notes converties…',
    doneTitle: 'Certaines notes demandent votre attention',
    doneDescription:
      'Votre bibliothèque est prête, à l’exception de ces notes. Une note qui n’a pas pu être convertie a été laissée telle quelle.',
    done: 'Continuer',
    needsConnection:
      'La conversion d’une bibliothèque synchronisée nécessite une connexion à GitHub ou Google Drive. Vos notes sont en sécurité. Vérifiez votre connexion et réessayez.',
    notConverted:
      'Cette note est dans un ancien format. Convertissez votre bibliothèque pour l’ouvrir.',
    cannotOpen: 'Impossible d’ouvrir cette note',
    skippedSummary: 'Certaines notes n’ont pas pu être synchronisées.',
    skipped:
      'Ces notes n’ont pas pu être synchronisées et ont été laissées telles quelles, ici et dans votre dépôt :',
    reasons: {
      missing: 'Son fichier est introuvable.',
      damaged: 'Son fichier est endommagé.',
      newer: 'Elle a été créée avec une version plus récente de Myelin.',
      'would-lose-content':
        'La convertir ferait perdre une partie de son contenu.',
      failed: 'Elle n’a pas pu être convertie.',
      crashed:
        'Myelin s’est fermé pendant sa conversion, peut-être parce qu’elle est trop volumineuse pour cet appareil.',
      version: 'L’une de ses versions enregistrées n’a pas pu être convertie.',
      'missing-media':
        'Des images ou des fichiers de cette note, ou de ses versions enregistrées, sont manquants ou endommagés.',
    },
  },
  unreadableNotes: {
    title: 'Aucun lien ni drapeau n’a été modifié',
    description: (names: string) =>
      `Ces notes sont illisibles : ${names}. Restaurez une version antérieure ou supprimez-les, puis réessayez.`,
  },
  shutdown: {
    title: 'Enregistrement des modifications…',
    description:
      'Synchronisation des modifications en attente vers votre dépôt avant de quitter.',
    progress: (count: number) =>
      `Synchronisation de ${count} modification${count > 1 ? 's' : ''}…`,
    forceQuit: 'Quitter quand même',
    forceQuitHint:
      'Les modifications non synchronisées restent en attente et seront réessayées au prochain lancement.',
    failedTitle: 'Impossible d’enregistrer vos modifications',
    failedDescription:
      'La fenêtre est restée ouverte, car l’enregistrement a échoué. Si vous quittez maintenant, les modifications non enregistrées seront perdues.',
    back: 'Revenir à l’application',
  },
};

export default fr;
