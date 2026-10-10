import type { Manual } from './types';

// Screenshots show the Studio in English; the names of its buttons are given in English here too, so they match.
export const cs: Manual = {
  title: 'Jak používat Studio a aplikaci',
  intro:
    'Ve Studiu náš tým píše všechno, co aplikace 72h říká lidem v krizi. Co tu uložíte, je Draft (rozpracovaná verze): tým ho hned vidí ve vývojové aplikaci na svých telefonech. Občané dostanou vždy jen Release, zmrazenou kopii Draftu, kterou schválí Publisher.',
  contents: 'Obsah',
  forPublishers: 'Jen pro Publishery',
  sections: [
    {
      id: 'sign-in',
      title: 'Přihlášení',
      blocks: [
        {
          p: 'Do týmu se přidáte přes **pozvánku** (odkaz) od Publishera. Otevřete ji, vyplňte jméno, e-mail a heslo a jste Author. Potom se na adrese Studia přihlašujete stejným e-mailem a heslem.',
        },
        {
          img: 'studio-signin',
          alt: 'Přihlašovací stránka s poli pro e-mail a heslo',
          caption: '1 Váš e-mail, 2 vaše heslo, 3 Sign in.',
        },
        { note: 'Zapomněli jste heslo, nebo pozvánka hlásí, že není aktivní? Napište Publisherovi.' },
      ],
    },
    {
      id: 'around',
      title: 'Jak se ve Studiu vyznat',
      blocks: [
        {
          img: 'studio-overview',
          alt: 'Studio po přihlášení: vlevo strom, nahoře tmavomodrá lišta',
          caption:
            '1 Strom: všechny karty, obrázky a texty. 2 Stránky Studia: vývojová aplikace, jazyky (a pro Publishery Releases, Team a Feedback). 3 Send feedback (zpětná vazba). 4 Váš účet.',
        },
        {
          list: [
            '**Knowledge Cards**: samotné rady, roztříděné do tematických složek. Kartu otevřete kliknutím.',
            '**Images**: všechny nahrané obrázky. Karta ukazuje ty, které jsou k ní připojené.',
            '**Assistant Instructions**: jak má Asistent v aplikaci odpovídat. Měňte je jen po dohodě s týmem.',
            '**App Texts**: všechna slova na tlačítkách a v nabídkách aplikace (App) a tohoto Studia (Studio), pro každý jazyk.',
          ],
        },
        {
          p: 'Kliknutím na své písmeno vpravo nahoře uvidíte svou roli, přepnete **jazyk Studia** (Studio language, jazyk Studia i tohoto návodu) a odhlásíte se.',
        },
        { img: 'studio-account', alt: 'Nabídka účtu s jazykem Studia a odhlášením' },
        {
          p: 'Na telefonu je strom schovaný pod tlačítkem ☰ (1). Stránky Studia jsou v řádku pod lištou, který jde posunout prstem do strany (2).',
        },
        { img: 'studio-phone', alt: 'Studio na telefonu s tlačítkem ☰ a řádkem stránek', phone: true },
        { img: 'studio-phone-tree', alt: 'Otevřený strom na telefonu, nahoře Close', phone: true },
      ],
    },
    {
      id: 'what',
      title: 'Co je co',
      blocks: [
        {
          p: 'Všechno, co aplikace ví a říká, se upravuje tady. Dohromady se tomu říká **Knowledge Base** (znalostní báze):',
        },
        {
          list: [
            '**Knowledge Cards** (karty): krátké ověřené rady, každá k jednomu tématu (co dělat při výpadku proudu, jak skladovat vodu), s klíčovými slovy a případně obrázky. Asistent odpovídá **jen** z karet: co není v žádné kartě, to aplikace neví.',
            '**Tipy**: karty označené **Show as a Tip**. Tip se ukazuje samostatně, bez otázky: jeden po druhém, když se Asistent načítá, a na začátku seznamu na telefonech, které Asistenta neutáhnou a kde si Občané karty čtou a hledají sami. Jako Tip označte kartu, která stojí za přečtení, i když se na ni nikdo nezeptá.',
            '**Assistant Instructions** (pokyny pro Asistenta): jeden text pro každý jazyk, který Asistentovi říká, jak odpovídat na všechny otázky: jakým tónem, jak dlouze, co zdůraznit. Nejsou v nich rady; rady pro krizi patří do karet. Změna ovlivní každou odpověď, proto se na ní nejdřív domluvte s týmem.',
            '**App Texts**: slova na tlačítkách, v nabídkách a hlášeních aplikace, pro každý jazyk. Ty pod Studio jsou slova tohoto Studia a do telefonů se nikdy nedostanou.',
          ],
        },
        {
          p: 'Když otázku nepokrývá žádná karta, Asistent řekne, že neví. Jen Občan, který si v Nastavení odpovědí zapne **odhady**, dostane odpověď z Asistentových vlastních znalostí, s jasným upozorněním, že jde o odhad. Otázka bez karty je mezera, kterou zaplní nová karta.',
        },
        {
          p: 'Co uložíte, je **Draft**: tým ho vidí ve vývojové aplikaci. Občané dostanou jen **Release**, očíslovanou zmrazenou kopii Draftu, kterou schválí Publisher. Karta nebo jazyk, který je nedokončený nebo označený jako **Rozpracováno**, v obou chybí, dokud není hotový.',
        },
        {
          note: 'Karta, která není přeložená do jazyka Občana, se ukáže v **Fallback Language** (záložním jazyce; angličtina, pokud ho Publisher nezmění).',
        },
      ],
    },
    {
      id: 'write',
      title: 'Psaní karty',
      blocks: [
        {
          steps: [
            'Otevřete složku, kam karta patří (nebo kteroukoli kartu v ní).',
            'Klikněte na **New card** vedle Knowledge Cards (1).',
            'Napište název (2) a stiskněte Enter. Nová karta se otevře.',
          ],
        },
        { img: 'studio-new-card', alt: 'Psaní názvu nové karty ve stromu' },
        { img: 'studio-card', alt: 'Otevřená karta s vyznačenými částmi' },
        {
          list: [
            '**1 Název**: krátký a srozumitelný, tak jak by ho hledal člověk v nesnázích.',
            '**2 Keywords and synonyms**: jiná slova, kterými lidé říkají totéž (výpadek proudu, blackout, nejde elektřina). Pomáhají Asistentovi kartu najít. Napište slovo a stiskněte Enter.',
            '**3 Show as a Tip**: Tip se ukazuje samostatně, např. když se Asistent načítá nebo na telefonech, které ho neutáhnou. Tip dostane žlutočerný pruh.',
            '**4 Images**: připojte nahraný obrázek, nebo nahrajte nový.',
            '**5 Text karty**: samotná rada. **Steps** udělá číslovaný seznam, **Bullets** odrážky, **Heading** nadpis.',
          ],
        },
        {
          p: 'Kartu přesunete do jiné složky výběrem v poli **In** nad názvem a uložením. Na počítači ji můžete také přetáhnout ve stromu.',
        },
        { note: 'Pište jen ověřené rady. Asistent odpovídá jen z karet: co je v kartě, to řekne aplikace.' },
      ],
    },
    {
      id: 'save',
      title: 'Ukládání',
      blocks: [
        {
          p: 'Nic se neuloží, dokud nekliknete na **Save card** (1) nebo nestisknete **Ctrl+S**. Do té doby Studio ukazuje „Unsaved changes“.',
        },
        { img: 'studio-card-save', alt: 'Tlačítko Save card pod upravenou kartou' },
        {
          list: [
            'Má-li stejnou kartu otevřenou někdo jiný, Studio to napíše nad ni. Domluvte se, kdo ji upravuje.',
            'Uložil-li kartu někdo jiný potom, co jste ji otevřeli, vaše uložení se zastaví a Studio ukáže obě verze. Ponechte svou, jeho, nebo je ručně spojte.',
            'Karta bez názvu v nějakém jazyce je v tom jazyce nedokončená: aplikace ji v tom jazyce nedostane, dokud ho nemá.',
            'Píšete jazyk karty ještě? Před uložením zapněte **Rozpracováno**. Uloží se a zůstane v historii jako obvykle, ale aplikace ani Release ten jazyk nedostanou, dokud to nevypnete a znovu neuložíte.',
          ],
        },
      ],
    },
    {
      id: 'images',
      title: 'Obrázky',
      blocks: [
        {
          steps: [
            'V kartě klikněte pod Images na **Upload new…** a vyberte soubor. Připojí se ke kartě.',
            'Pod obrázek napište, **co ukazuje**. Občanům, kteří ho nevidí, se to přečte nahlas.',
            'Uložte kartu.',
          ],
        },
        {
          p: 'Už nahraný obrázek vyberete v seznamu Images v kartě. Když obrázek otevřete ve stromu, můžete ho přejmenovat a uvidíte, které karty ho ukazují.',
        },
      ],
    },
    {
      id: 'translate',
      title: 'Překládání',
      blocks: [
        {
          p: 'Každá karta má záložku pro každý jazyk (1). Oranžová přerušovaná záložka ještě není přeložená: otevřete ji a napište kartu v tom jazyce. **Beside it** (2) vedle ní ukáže jiný jazyk, jen ke čtení, ze kterého můžete překládat.',
        },
        { img: 'studio-card-languages', alt: 'Karta v angličtině a vedle ní česká verze' },
        {
          p: 'App Texts jsou slova na tlačítkách a v nabídkách aplikace a Studia. Ve stromu otevřete App Texts, pak App nebo Studio a jazyk. Každý text napište vpravo (1) a klikněte na **Save translations** (2). Oranžová pole zbývá přeložit.',
        },
        { img: 'studio-translate', alt: 'Překlad textů Studia do češtiny ve dvou sloupcích' },
        {
          note: 'Hodně textů najednou? Texty **exportujte** jako soubor, nechte je přeložit (zvládne to i LLM: ponechte vše před každou dvojtečkou a každé slovo ve složených závorkách), soubor **importujte**, zkontrolujte a uložte.',
        },
      ],
    },
    {
      id: 'history',
      title: 'Historie a vracení změn',
      blocks: [
        {
          p: 'Každé uložení zůstává. **History** vedle karty ukazuje, kdo ji kdy uložil; kliknutím na záznam uvidíte, co se změnilo, a tu verzi můžete **obnovit** (Restore).',
        },
        { img: 'studio-history', alt: 'Historie karty se dvěma verzemi' },
        {
          p: 'Smazaná karta, obrázek nebo text se neztratí. Otevřete **Deleted items** (1) nahoře ve stromu a klikněte na **Restore** (2).',
        },
        { img: 'studio-deleted', alt: 'Smazané položky s tlačítkem Restore' },
      ],
    },
    {
      id: 'dev-app',
      title: 'Zkoušení na telefonu (vývojová aplikace)',
      blocks: [
        {
          p: 'Vývojová aplikace (dev app) je týmová verze aplikace 72h. Ukazuje Draft, takže své karty vyzkoušíte na skutečném telefonu ještě před Releasem. Běží na Androidu.',
        },
        {
          steps: [
            'Na telefonu otevřete pozvánku ze stránky **Dev app** ve Studiu a nainstalujte aplikaci z Firebase App Distribution. (Android se zeptá, jestli povolit instalaci z tohoto zdroje.)',
            'Otevřete aplikaci. Poprvé se připraví: přes Wi-Fi stáhne Asistenta (několik GB, chvíli to trvá). Nechte ji otevřenou, dokud nedoběhne.',
            'Zeptejte se, jako by se ptal Občan.',
          ],
        },
        {
          p: 'Každá změna uložená ve Studiu odejde do vývojové aplikace o chvilku později. Stránka **Dev app** ve Studiu (1) ukazuje kód posledního Draftu (2).',
        },
        { img: 'studio-dev-app', alt: 'Stránka Dev app s kódem Draftu' },
        {
          steps: [
            'V aplikaci klepněte vpravo nahoře na **⋮** (1) a pak na **Sync the Draft** (2).',
            'Telefon ukáže kód Draftu, který má (1). Klepněte na **Sync** (2). Po dokončení se kód shoduje s kódem ve Studiu.',
          ],
        },
        { img: 'app-menu', alt: 'Nabídka ⋮ v aplikaci se Sync the Draft', phone: true },
        { img: 'app-sync', alt: 'Okno Sync the Draft s kódem Draftu', phone: true },
        {
          p: 'Ve stejné nabídce ⋮ je **jazyk** aplikace, **Nastavení odpovědí** (odhady, krátké odpovědi, grafický čip) a **O mně** (pár slov o situaci Občana, zůstává jen v telefonu).',
        },
        { img: 'app-settings', alt: 'Nastavení odpovědí v aplikaci', phone: true },
        {
          note: 'Neobjevila se karta v telefonu? Nejspíš je nedokončená (chybí název nebo text v tom jazyce) nebo označená jako Rozpracováno: stránka Dev app ve Studiu vypisuje, co bylo vynecháno.',
        },
      ],
    },
    {
      id: 'feedback',
      title: 'Zpětná vazba',
      blocks: [
        {
          p: 'Něco ve Studiu nebo v aplikaci nefunguje, nebo by mohlo být lepší? Klikněte nahoře na **Send feedback**, vyberte návrh (suggestion) nebo chybu (bug), pak Studio nebo aplikaci, popište to a odešlete. Uvidí to Publisheři.',
        },
        { img: 'studio-feedback', alt: 'Okno Send feedback s volbou návrh, nebo chyba' },
        { note: 'U chyby napište, co jste udělali, co se stalo a co jste čekali.' },
      ],
    },
    {
      id: 'releases',
      title: 'Releasy',
      publisher: true,
      blocks: [
        {
          p: 'Release je očíslovaná kopie Draftu, kterou dostanou Občané. **Releases** ukazuje, co se od posledního změnilo a co je nedokončené (vynechané).',
        },
        { img: 'publisher-releases', alt: 'Stránka Releases s tlačítkem Cut Release' },
        {
          steps: [
            'Nejdřív změny vyzkoušejte na telefonu ve vývojové aplikaci.',
            'Klikněte na **Cut Release** (1) a potvrďte. Aplikace Občanů ho od té chvíle nabízejí.',
          ],
        },
        {
          p: 'U starších Releasů vrátí **Roll the Draft back to this** celý Draft do stavu toho Releasu. Žádný Release se tím nemění; mají-li to Občané dostat, vydejte potom nový.',
        },
      ],
    },
    {
      id: 'team',
      title: 'Tým',
      publisher: true,
      blocks: [
        {
          p: '**New invite link** (1) vytvoří odkaz, který pošlete novým Authorům. Až se všichni přidají, deaktivujte ho (Deactivate). **Remove** Authorovi odebere přístup.',
        },
        { img: 'publisher-team', alt: 'Stránka Team s pozvánkami a členy' },
      ],
    },
    {
      id: 'languages',
      title: 'Jazyky',
      publisher: true,
      blocks: [
        {
          p: 'Jazyk přidáte jeho kódem (2), např. uk pro ukrajinštinu. **Fallback Language** (záložní jazyk, 1) se ukáže všude, kde text nebo karta není přeložená do jazyka Občana.',
        },
        { img: 'publisher-languages', alt: 'Stránka Languages' },
      ],
    },
    {
      id: 'triage',
      title: 'Stránka Feedback',
      publisher: true,
      blocks: [
        {
          p: '**Feedback** v horní liště ukazuje, kolik položek je nových. Filtrujte je (1) podle druhu, toho, čeho se týkají, a stavu; vyřízenou označte **Mark done** (2).',
        },
        { img: 'publisher-feedback', alt: 'Stránka Feedback s filtry a jedním hlášením chyby' },
        { note: 'Zpětnou vazbu nejde smazat ani upravit. Označte ji jako vyřízenou.' },
      ],
    },
  ],
};
