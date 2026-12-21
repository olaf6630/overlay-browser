# Terminology

The terms the UI uses for the app's entities, in every supported language. The texts in `locales/*.json` use these terms, and nothing else, for these entities.

## Criteria

- Each entity the user deals with has one term, and each term names one entity.
- The terms are consistent as a whole, across the UI and in every language.
- Where an entity is the same as in common software (browsers above all), its usual term is used, as found in the translations of that software; a different term only where the entity differs significantly from the common one.
- When the meaning is clear without a term that could be misread, the term is left out: "Open in new tab" on a link, "Address to add" for a new entry.

## Terms

| Entity | Definition | en | it | fr | de | es | pt | ru | zh-Hans | pl |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Tab | An element of the tab bar that shows a page when chosen. | tab | scheda | onglet | Tab | pestaña | aba | вкладка | 标签页 | karta |
| Bookmark | An entry of a list: name, address and icon, opened in a tab of its own. The same as a bookmark of a browser: imported from browsers into the lists, exported from the lists to browsers. Also in the names of the browsers' bookmark folders. | bookmark | segnalibro | marque-page | Lesezeichen | marcador | favorito | закладка | 书签 | zakładka |
| Address | The URL of a page: what is typed in the address field, saved in a list, copied, opened. | address | indirizzo | adresse | Adresse | dirección | endereço | адрес | 地址 | adres |
| Page | What is loaded in a tab, at an address. | page | pagina | page | Seite | página | página | страница | 页面 | strona |
| Site | A website, as the origin of its pages: who asks to download a file or to open another application, whose cookies are deleted, what an address outside the tab's own leads to. Only in this meaning. | site | sito | site | Website | sitio | site | сайт | 网站 | witryna |
| Application | Any program on the computer: above all the one the overlay is shown over, which the lists belong to; also what a link or a downloaded file can start. Not Overlay Browser itself, which is called by its name. Games are applications: "game" only as an example, or in presenting the app. | application | applicazione | application | Anwendung | aplicación | aplicativo | приложение | 应用程序 | aplikacja |
| Overlay Browser | The app itself, and its window shown over the other applications: called by its name. "Window" only where the window as such matters (its opacity, what is behind it). | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser | Overlay Browser |
| Browser | A web browser other than Overlay Browser: the default browser of the system, the browsers whose bookmarks are imported. | browser | browser | navigateur | Browser | navegador | navegador | браузер | 浏览器 | przeglądarka |
| Keyboard shortcut | The keys that show and hide Overlay Browser. Just shortcut where the context is the keyboard (the Settings). "Combination" only for its form: a function key or a combination with Ctrl, Alt… | keyboard shortcut | scorciatoia da tastiera | raccourci clavier | Tastenkombination | atajo de teclado | atalho de teclado | сочетание клавиш | 快捷键 | skrót klawiszowy |
| Bookmarks page | The fixed tab with all the lists and their bookmarks, the import and export of bookmarks, the version and About; the code calls it Home (`HOME`, `':home'`). | Bookmarks | Segnalibri | Marque-pages | Lesezeichen | Marcadores | Favoritos | Закладки | 书签 | Zakładki |
| List in use | The list whose bookmarks are in the tab bar: the application's list, or the list chosen by hand. Marked with a badge on the Bookmarks page. | in use | in uso | utilisée | in Verwendung | en uso | em uso | используется | 使用中 | używana |
| Application's list | The list of the application the overlay is shown over, the General list when none is detected: the one in use unless a list is chosen by hand. | application's list | lista dell'applicazione | liste de l'application | Liste der Anwendung | lista de la aplicación | lista do aplicativo | список приложения | 应用程序的列表 | lista aplikacji |
| General list | The list used when no application is detected: always there, it cannot be removed. | General | Generale | Générale | Allgemein | General | Geral | Общий | 通用 | Ogólna |
| List chosen by hand | A list made the one in use with "Use": it stays in use with any application, even after a restart, until "Back to" the application's list. The code calls it pinned (`pinnedList`). | chosen by hand | scelta a mano | choisie manuellement | manuell gewählt | elegida manualmente | escolhida manualmente | выбран вручную | 手动选择 | wybrana ręcznie |
| Ready-made list | A list shipped with the app for a given application, offered on the Bookmarks page when that application has no list (the predefined lists of the code, disabled for now). | ready-made list | lista già pronta | liste toute prête | vorgefertigte Liste | lista predefinida | lista predefinida | готовый список | 预设列表 | gotowa lista |
| Default | What applies when the user has not chosen otherwise: the default browser of the system, the default shortcut. Only in this meaning. | default | predefinito | par défaut | Standard | predeterminado | padrão | по умолчанию | 默认 | domyślny |
| Fixed tabs | The tabs always there, which belong to no list: Bookmarks, Browse, History, Settings. Not to be confused with the pinned tabs of browsers. | fixed tabs | schede fisse | onglets fixes | feste Tabs | pestañas fijas | abas fixas | постоянные вкладки | 固定标签页 | stałe karty |
| Browse tab | The fixed tab for any address or search, one for all the lists. | Browse | Naviga | Naviguer | Surfen | Navegar | Navegar | Обзор | 浏览 | Przeglądaj |
| Settings | The fixed tab with the options of Overlay Browser. | Settings | Impostazioni | Paramètres | Einstellungen | Ajustes | Configurações | Настройки | 设置 | Ustawienia |
| Address bar | The bar below the tabs, with the address field and the buttons of the page (back, forward, reload, add to bookmarks, more). | address bar | barra dell'indirizzo | barre d'adresse | Adressleiste | barra de direcciones | barra de endereço | адресная строка | 地址栏 | pasek adresu |
| Browsing | Using the web in general: what the diagnostic log never records. Only in this meaning. | browsing | navigazione | navigation | Surfverhalten | navegación | navegação | просмотр страниц | 浏览 | przeglądanie |
| History | The pages visited in the tabs, kept on the computer for the chosen number of days (Settings, History section); also the fixed tab that shows them, by site. | history | cronologia | historique | Verlauf | historial | histórico | история | 历史记录 | historia |
| Download | A file downloaded from a site, after the confirmation: the Downloads button and its panel, the download history page and its Settings section. The download history is not the History (the pages visited). | download | download | téléchargement | Download | descarga | download | загрузка | 下载 | pobrane |
| Window position | A place and size of Overlay Browser's window saved by the user, from the menu of the zoom button; "Maximize" and "Restore" are the system's words for the button itself (not "zoom": that is the page zoom). | position | posizione | position | Position | posición | posição | положение | 位置 | pozycja |
| Screen names | The screens in the window positions, named by where they are compared with the primary one: "Primary", then a direction ("Right", "Top left"…) and a number from the second one in the same direction. | Primary, Right, Top left | Principale, A destra, In alto a sinistra | Principal, À droite, En haut à gauche | Hauptbildschirm, Rechts, Oben links | Principal, A la derecha, Arriba a la izquierda | Principal, À direita, Acima à esquerda | Основной, Справа, Сверху слева | 主屏幕、右侧、左上方 | Główny, Prawy, Lewy górny |
| Start page | The page a tab starts from, and goes back to with its button: the bookmark's address for a bookmark's tab, the page chosen in the Settings (if any) for the Browse tab. Named after its tab only where the tab is not in sight (the Settings). | start page | pagina iniziale | page d'accueil | Startseite | página de inicio | página inicial | начальная страница | 起始页 | strona startowa |
| Start at login | Overlay Browser starting by itself when the user logs in to the computer (the welcome panel, the Settings). The system's own settings are named as the system names them (Windows Settings → Apps → Startup, System Settings → General → Login Items). | at login | all'accesso | à l'ouverture de session | bei der Anmeldung | al iniciar sesión | ao entrar no computador | при входе в систему | 登录时 | przy logowaniu |

## Actions

| Action | Where | en | it | fr | de | es | pt | ru | zh-Hans | pl |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Add a page to the bookmarks: it becomes a new bookmark of the current list, in a tab of its own | Navigation bar of the Browse tab and of a bookmark's tab, its confirmation | Add to bookmarks | Aggiungi ai segnalibri | Ajouter aux marque-pages | Als Lesezeichen hinzufügen | Añadir a marcadores | Adicionar aos favoritos | Добавить в закладки | 添加到书签 | Dodaj do zakładek |
| Add a bookmark to another list: a copy of it, with its name and icon, at the end of that list; the bookmark stays in its own | Tab menu ("Add to another list…", its dialog: "already in the list"); in the rows of the other lists on the Bookmarks page "Add to the list in use", with a confirmation | Add to another list…, Add to the list in use | Aggiungi a un'altra lista…, Aggiungi alla lista in uso | Ajouter à une autre liste…, Ajouter à la liste utilisée | Zu einer anderen Liste hinzufügen…, Zur Liste in Verwendung hinzufügen | Añadir a otra lista…, Añadir a la lista en uso | Adicionar a outra lista…, Adicionar à lista em uso | Добавить в другой список…, Добавить в используемый список | 添加到其他列表…、添加到使用中的列表 | Dodaj do innej listy…, Dodaj do używanej listy |
| Remove a bookmark: take it out of its list, closing its tab | Tab menu, × of the tab, its confirmation; in its row on the Bookmarks page just Remove (it: Rimuovi, fr: Supprimer, de: Entfernen, es: Quitar, pt: Remover, ru: Удалить, zh-Hans: 移除, pl: Usuń) | Remove bookmark | Rimuovi segnalibro | Supprimer le marque-page | Lesezeichen entfernen | Quitar marcador | Remover favorito | Удалить закладку | 移除书签 | Usuń zakładkę |
| Free memory: unload the page of a tab, which loads again from its last address when the tab is opened | Tab menu, Memory in the Settings, the setting that does it on its own after a time | Free memory | Libera memoria | Libérer la mémoire | Speicher freigeben | Liberar memoria | Liberar memória | Освободить память | 释放内存 | Zwolnij pamięć |
| Reload: load the page of a tab again; also what the page does when its tab is opened after its memory was freed ("reloads from the last address visited") | Navigation bar, tab menu, the texts about memory | Reload | Ricarica | Actualiser | Neu laden | Recargar | Recarregar | Обновить | 重新加载 | Odśwież |
| Show and hide Overlay Browser | Tray menu, the shortcut and its setting, About, the detailed log's description | Show, Hide | Mostra, Nascondi | Afficher, Masquer | Anzeigen, Ausblenden | Mostrar, Ocultar | Mostrar, Ocultar | Показать, Скрыть | 显示、隐藏 | Pokaż, Ukryj |
| Close a window or a notice: About, the update strip, a dialog | Only there | Close | Chiudi | Fermer | Schließen | Cerrar | Fechar | Закрыть | 关闭 | Zamknij |

## Verbs

| Verb | Meaning | en | it | fr | de | es | pt | ru | zh-Hans | pl |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Remove | Take something out of where it is: a bookmark out of its list, a list out of the lists. | Remove | Rimuovi | Supprimer | Entfernen | Quitar | Remover | Удалить | 移除 | Usuń |
| Delete | Erase data, for good: the cookies, the content of the log, pages of the history. | Delete | Elimina | Supprimer | Löschen | Eliminar | Excluir | Удалить | 删除 | Usuń |
| Clear | Take the content away, the container stays: the log, the history, a field. | Clear | Svuota | Vider | Leeren | Vaciar | Limpar | Очистить | 清空 | Wyczyść |

Not used: in Italian "cancella" for erasing (Elimina instead); "Annulla" (en: Cancel, fr: Annuler) is only for giving up an operation. In French and Russian Remove and Delete are the same verb ("Supprimer", "Удалить"), as in the browsers in those languages.

## Language notes

- French: "vous", as the French browsers; "marque-page" for a bookmark, as Firefox, the same term as "segnalibro" in Italian, though Chrome and Edge say "favori".
- German: "du", as the texts already did; "Lesezeichen" for the Bookmarks page too, now that "Startseite" is only the start page; "Tastenkombination" for the keyboard shortcut, the usual German term (Windows, browsers); "Surfen" is the Browse tab, so browsing is "Surfverhalten".
- Spanish: "tú", as the texts already did; "marcador", "pestaña" and "Quitar" for removing, as Chrome; "lista predefinida" stays, since default is "predeterminado"; "página de inicio" for the start page, which alternated with "página inicial".
- Portuguese (Brazil): "você"; "favorito" and "aba", as Firefox ("guia" is Chrome's); "lista predefinida" stays, since default is "padrão"; "Limpar" for clearing, the log too.
- Russian: "вы"; "закладка", "вкладка", "сочетание клавиш", as the browsers; plural counts written as "закладок: {count}", since the texts have only the forms one and other. The Browse tab is "Обзор", kept over "Навигация", which suggests maps (a game's map is one of the pages the app shows).
- Simplified Chinese: "书签" for a bookmark and the Bookmarks page, "标签页", "地址栏" and "快捷键", as Chrome and Firefox; "移除" for removing, "删除" for deleting and "清空" for clearing; "通用" for the General list; "起始页" for the start page; "浏览" for the Browse tab and browsing. Counts are written with "个" ("1 个书签", "{count} 个书签").
- Polish: informal "ty" (neutral phrasing where possible); "zakładka", "karta", "pasek adresu" and "skrót klawiszowy", as Chrome and Firefox in Polish; "Usuń" for both removing and deleting, and "Wyczyść" for clearing. Since the texts only have the forms `one` and `other`, plural counts use neutral apposition/labels (e.g. `"Zakładki: {count}"`, `"Strony: {count}"`, `"dni: {count}"`).

## Icons

| Icon | For |
| --- | --- |
| Star, filled | The Bookmarks page |
| Star, outlined | Add to bookmarks |

## Terms not used

Terms not used for an entity, or not used in one of their meanings.

| Term | Why | Instead |
| --- | --- | --- |
| site (it: sito), for an entry of a list or an address | A site is many pages, a bookmark or an address is one. | Bookmark for an entry of a list; address for a URL; nothing when the context is enough ("Address to add"). |
| link (it: link) | Another name for an address. | Nothing when the context is enough (in the context menu of a link: "Open in new tab", "Copy address"), otherwise address. |
| free browsing (it: navigazione libera) | A second name for the Browse tab. | Browse tab, or what it does ("Open any address or search"). |
| navigation bar (it: barra di navigazione) | Another name for the address bar. | Address bar. |
| key combination (it: combinazione di tasti), for the shortcut | Another name for the keyboard shortcut. | Keyboard shortcut, or shortcut. |
| overlay, for Overlay Browser | A technical term, not known to everyone. | Overlay Browser. |
| browser, for Overlay Browser | Used for the other browsers. | Overlay Browser. |
| app, program (it: app, programma) | Other names for an application; "app" was also used for Overlay Browser itself. | Application; Overlay Browser for itself. |
| game (it: gioco), as the name of the entity | The lists belong to any application, not only games. | Application; game only as an example. |
| predefined (it: predefinita), for a list shipped with the app | In Italian the same word as default. | Ready-made list. |
| pin (it: fissa), for adding a page to the bookmarks | In browsers pinning a tab keeps it at the start of the tab bar, another thing. | Add to bookmarks. |
| home (it: Home), for the Bookmarks page | Translated as start page in several languages (Startseite, Inicio, Accueil, Início), the same as the start page of the Browse tab and of a bookmark's tab. | Bookmarks. |
| close (it: chiudi), for freeing memory or hiding the overlay | In browsers closing a tab takes it away, here the tab and its bookmark stay; the overlay is hidden, not closed: the app keeps running. | Free memory; hide. |
