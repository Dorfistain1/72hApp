import type { Manual } from './types';

// Buttons are named as the Studio shows them in Czech (its built-in Studio Texts); the screenshots still show it in English.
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
          caption: '1 Váš e-mail, 2 vaše heslo, 3 Přihlásit se.',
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
            '1 Strom: všechny karty, obrázky a texty. 2 Stránky Studia: vývojová aplikace, jazyky (a pro Publishery Releasy, Tým a Zpětná vazba). 3 Poslat zpětnou vazbu. 4 Váš účet.',
        },
        {
          list: [
            '**Znalostní karty**: karty, roztříděné do tematických složek. Kartu otevřete kliknutím.',
            '**Obrázky**: všechny nahrané obrázky. Karta ukazuje ty, které jsou k ní připojené.',
            '**Pokyny pro Asistenta** a **Texty aplikace**: co to je, popisuje kapitola Co je co.',
          ],
        },
        {
          p: 'Kliknutím na své písmeno vpravo nahoře uvidíte svou roli, přepnete **Jazyk Studia** (jazyk Studia i tohoto návodu) a odhlásíte se.',
        },
        { img: 'studio-account', alt: 'Nabídka účtu s jazykem Studia a odhlášením' },
        {
          p: 'Na telefonu je strom schovaný pod tlačítkem ☰ (1). Stránky Studia jsou v řádku pod lištou, který jde posunout prstem do strany (2).',
        },
        { img: 'studio-phone', alt: 'Studio na telefonu s tlačítkem ☰ a řádkem stránek', phone: true },
        { img: 'studio-phone-tree', alt: 'Otevřený strom na telefonu, nahoře Zavřít', phone: true },
      ],
    },
    {
      id: 'what',
      title: 'Co je co',
      blocks: [
        {
          p: 'Všechno, co aplikace ví a říká, se upravuje tady. Dohromady se tomu říká **Znalostní báze**:',
        },
        {
          list: [
            '**Znalostní karty**: krátké ověřené rady, každá k jednomu tématu (co dělat při výpadku proudu, jak skladovat vodu), s klíčovými slovy a případně obrázky. Asistent odpovídá **jen** z karet, pokud si Občan nezapne odhady (viz níže).',
            '**Tipy**: karty označené **Ukázat jako Tip**. Tip se ukazuje samostatně, bez otázky: jeden po druhém, když se Asistent načítá, a na začátku seznamu na telefonech, které Asistenta neutáhnou a kde si Občané karty čtou a hledají sami. Jako Tip označte kartu, která stojí za přečtení, i když se na ni nikdo nezeptá.',
            '**Pokyny pro Asistenta**: jeden text pro každý jazyk, který Asistentovi říká, jak odpovídat na všechny otázky: jakým tónem, jak dlouze, co zdůraznit. Nejsou v nich rady; rady pro krizi patří do karet. Změna ovlivní každou odpověď, proto se na ní nejdřív domluvte s týmem.',
            '**Texty aplikace**: slova na tlačítkách, v nabídkách a hlášeních aplikace, pro každý jazyk. Texty pod položkou Studio jsou **Texty Studia**, slova tohoto Studia; do telefonů se nikdy nedostanou.',
          ],
        },
        {
          p: 'Když otázku nepokrývá žádná karta, Asistent řekne, že neví. Jen Občan, který si v Nastavení odpovědí zapne **odhady**, dostane odpověď z Asistentových vlastních znalostí, s jasným upozorněním, že jde o odhad. Otázka bez karty je mezera, kterou zaplní nová karta.',
        },
        {
          note: 'Co není přeložené do jazyka Občana (karta, text aplikace, pokyny pro Asistenta), ukáže se v **záložním jazyce** (angličtina, pokud ho Publisher nezmění).',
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
            'Klikněte na **Nová karta** vedle Znalostních karet (1).',
            'Napište název (2) a stiskněte Enter. Nová karta se otevře.',
          ],
        },
        { img: 'studio-new-card', alt: 'Psaní názvu nové karty ve stromu' },
        { img: 'studio-card', alt: 'Otevřená karta s vyznačenými částmi' },
        {
          list: [
            '**1 Název**: krátký a srozumitelný, tak jak by ho hledal člověk v nesnázích.',
            '**2 Klíčová slova a synonyma**: jiná slova, kterými lidé říkají totéž (výpadek proudu, blackout, nejde elektřina). Pomáhají Asistentovi kartu najít. Napište slovo a stiskněte Enter.',
            '**3 Ukázat jako Tip**: z karty udělá Tip (viz Co je co). Tip dostane žlutočerný pruh.',
            '**4 Obrázky**: připojte nahraný obrázek, nebo nahrajte nový.',
            '**5 Text karty**: samotná rada. **Kroky** udělá číslovaný seznam, **Odrážky** odrážky, **Nadpis** nadpis.',
          ],
        },
        {
          p: 'Kartu přesunete do jiné složky výběrem v poli **Ve složce** v panelu vedle karty a uložením. Na počítači ji můžete také přetáhnout ve stromu.',
        },
        { note: 'Pište jen ověřené rady. Asistent odpovídá jen z karet: co je v kartě, to řekne aplikace.' },
      ],
    },
    {
      id: 'images',
      title: 'Obrázky',
      blocks: [
        {
          steps: [
            'V kartě klikněte pod Obrázky na **Nahrát nový…** a vyberte soubor. Připojí se ke kartě.',
            'Pod obrázek napište, **co ukazuje**. Občanům, kteří ho nevidí, se to přečte nahlas.',
            'Uložte kartu.',
          ],
        },
        {
          p: 'Už nahraný obrázek vyberete v seznamu Obrázky v kartě. Když obrázek otevřete ve stromu, můžete ho přejmenovat a uvidíte, které karty ho ukazují.',
        },
      ],
    },
    {
      id: 'sources',
      title: 'Zdroje a Ověřeno dne',
      blocks: [
        {
          p: 'Každá karta má říkat, odkud její rady pocházejí. V části **Zdroje** v panelu vedle karty klikněte na **Přidat zdroj** a napište jeho název, např. „HZS ČR: Příručka pro přežití“, a webovou adresu, pokud ji má. Název se překládá jako karta: přepněte jazyk karty a napište ho v jiném jazyce. Šipkami dejte nejdůležitější zdroj na první místo.',
        },
        {
          p: 'Aplikace ukáže zdroje pod odpovědí, která kartu použila, a webová adresa se otevře, když je telefon online. Asistent je nikdy nečte, takže zdroj nemůže změnit, co říká.',
        },
        {
          p: '**Ověřeno dne** je den, kdy jste naposledy porovnali údaje na kartě s jejími zdroji. Po takové kontrole klikněte na **Ověřeno dnes** a uložte. Samotné uložení datum nemění.',
        },
        {
          list: [
            'Kontrola znamená přečíst kartu vedle jejích zdrojů a potvrdit, že každý údaj, číslo a krok s nimi stále souhlasí.',
            'Oprava překlepu, přeformulování nebo překlad kontrola není: datum nechte, jak je.',
            'Změnil se zdroj? Nejdřív upravte kartu, potom ji označte jako ověřenou.',
          ],
        },
        {
          p: 'Strom označí kartu **bez zdroje** nebo **neověřeno** (vůbec, nebo déle než 12 měsíců). **Ke kontrole** vedle Znalostních karet ukáže jen tyto karty; **Ukázat vše** vrátí celý strom.',
        },
        { note: 'Žádné z označení Release nezastaví, ale kartě, která nic necituje, město ani IZS těžko uvěří.' },
        { img: 'studio-card-sources', alt: 'Nastavení karty se Zdroji a datem Ověřeno dne' },
      ],
    },
    {
      id: 'needs',
      title: 'Potřeby',
      blocks: [
        {
          p: 'Rada často závisí na tom, kdo ji čte. **Potřeba** je druh situace, která ji mění, např. omezená pohyblivost nebo malé dítě. Každá karta může mít pro potřebu vlastní text; aplikace ho ke kartě přidá jen občanům, kteří tu potřebu zaškrtli v **Mých potřebách**, a Asistent ho pak použije jako zbytek karty.',
        },
        {
          p: '**Potřeby** v horní liště ukazují všechny potřeby s názvem a ukázkovými profily v každém jazyce a s počtem karet, které pro ni mají text. Tlačítkem **Nová potřeba** ji přidáte, pak ji otevřete a napíšete ukázkové profily.',
        },
        {
          p: 'Popis pište jako několik krátkých ukázkových profilů, jeden na řádek, tak jak by se občan mohl popsat v **O mně**, ne jako definici. Aplikace potřebu předem zaškrtne, když je Profil občana významem blízko kterémukoli z nich.',
        },
        {
          list: [
            'Název: Omezená pohyblivost',
            'Ukázkové profily: je mi 80 / chodím o holi / jsem po operaci kyčle / jezdím na vozíku',
            'Text na kartě „Pitná voda“: Když vodu neunesete, požádejte souseda nebo zavolejte na linku města; lahve mějte tam, kam dosáhnete vsedě.',
          ],
        },
        {
          p: 'Text karty pro potřebu napíšete tak, že kartu otevřete a pod textem karty vyberete potřebu v **Přidat text pro potřebu**, nebo tam **Nová potřeba…** přidáte novou. Text se překládá jako karta: přepněte jazyk karty a napište ho v dalším jazyce. Verze označená jako rozpracovaná vynechá i své texty pro potřeby.',
        },
        {
          note: 'Potřebu přidá kdokoli a pojmenuje ji v jazyce, ve kterém ještě název nemá. Přejmenovat ji, sloučit s jinou (texty karet se přesunou k potřebě, která zůstane) nebo smazat smí jen Publisher, protože to mění všechny karty, které ji používají.',
        },
        { img: 'studio-needs', alt: 'Stránka Potřeby s počtem karet u každé potřeby' },
        { img: 'studio-need', alt: 'Potřeba s názvy a ukázkovými profily v jednotlivých jazycích' },
        { img: 'studio-card-needs', alt: 'Text pro potřebu pod znalostní kartou' },
      ],
    },
    {
      id: 'save',
      title: 'Ukládání',
      blocks: [
        {
          p: 'Nic se neuloží, dokud nekliknete na **Uložit kartu** (1) nebo nestisknete **Ctrl+S**. Do té doby Studio ukazuje „Neuložené změny“.',
        },
        { img: 'studio-card-save', alt: 'Tlačítko Uložit kartu nad upravenou kartou' },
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
      id: 'translate',
      title: 'Překládání',
      blocks: [
        {
          p: 'Každá karta má záložku pro každý jazyk (1). Oranžová přerušovaná záložka ještě není přeložená: otevřete ji a napište kartu v tom jazyce. **Vedle** (2) vedle ní ukáže jiný jazyk, jen ke čtení, ze kterého můžete překládat. **Prohodit** (3) začne upravovat ten jazyk.',
        },
        { img: 'studio-card-languages', alt: 'Karta v angličtině a vedle ní česká verze' },
        {
          p: 'Texty aplikace jsou slova na tlačítkách a v nabídkách aplikace a Studia. Ve stromu otevřete Texty aplikace, pak Aplikace nebo Studio a jazyk. Každý text napište vpravo (1) a klikněte na **Uložit překlady** (2). Oranžová pole zbývá přeložit.',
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
          p: 'Každé uložení zůstává. **Historie** vedle karty ukazuje, kdo ji kdy uložil; kliknutím na záznam uvidíte, co se změnilo, a tu verzi můžete **obnovit**.',
        },
        { img: 'studio-history', alt: 'Historie karty se dvěma verzemi' },
        {
          p: 'Smazaná karta, obrázek nebo text se neztratí. Otevřete **Smazané položky** (1) nahoře ve stromu a klikněte na **Obnovit** (2).',
        },
        { img: 'studio-deleted', alt: 'Smazané položky s tlačítkem Obnovit' },
      ],
    },
    {
      id: 'dev-app',
      title: 'Zkoušení na telefonu (vývojová aplikace)',
      blocks: [
        {
          p: 'Vývojová aplikace je týmová verze aplikace 72h. Ukazuje Draft, takže své karty vyzkoušíte na skutečném telefonu ještě před Releasem. Běží na Androidu.',
        },
        {
          steps: [
            'Na telefonu otevřete pozvánku ze stránky **Vývojová aplikace** ve Studiu a nainstalujte aplikaci z Firebase App Distribution. (Android se zeptá, jestli povolit instalaci z tohoto zdroje.)',
            'Otevřete aplikaci. Poprvé se připraví: přes Wi-Fi stáhne Asistenta (několik GB, chvíli to trvá). Nechte ji otevřenou, dokud nedoběhne.',
            'Zeptejte se, jako by se ptal Občan.',
          ],
        },
        {
          p: 'Každá změna uložená ve Studiu odejde do vývojové aplikace o chvilku později. Stránka **Vývojová aplikace** ve Studiu (1) ukazuje kód posledního Draftu (2).',
        },
        { img: 'studio-dev-app', alt: 'Stránka Vývojová aplikace s kódem Draftu' },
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
          note: 'Neobjevila se karta v telefonu? Nejspíš je nedokončená (chybí název nebo text v tom jazyce) nebo označená jako Rozpracováno: stránka Vývojová aplikace ve Studiu vypisuje, co bylo vynecháno.',
        },
      ],
    },
    {
      id: 'tests',
      title: 'Psaní testů',
      blocks: [
        {
          p: 'Testy ověřují, jak dobře Asistent odpovídá z našich karet. **Sada testů** je skupina otázek; každá otázka je **test** s tím, co má dobrá odpověď udělat. Testy se spouštějí ve vývojové aplikaci, kde musíte být přihlášení svým účtem ze Studia, a k občanům se nikdy nedostanou: nejsou součástí Draftu ani žádného Releasu.',
        },
        {
          steps: [
            'V horní liště klikněte na **Testy**, pak na **Nová sada testů** a pojmenujte ji, např. Výpadek proudu.',
            'Otevřete ji a klikněte na **Nový test**.',
            'Napište otázku tak, jak by ji napsal občan, a vyberte její jazyk.',
            'Volitelně vyberte **Personu**, za kterou se ptá, karty, ze kterých má dobrá odpověď vycházet, v **Přidat očekávanou kartu…** a co **Musí říct** a **Nesmí říct**, jeden bod na řádek.',
            'Klikněte na **Uložit**. Každý test se ukládá zvlášť.',
          ],
        },
        {
          list: [
            'Otázka: Nejde proud. Co mám dělat s jídlem v lednici?',
            'Persona: Senior, 80, žije sám',
            'Očekávaná karta: Výpadek proudu',
            'Musí říct: Nechte lednici zavřenou / Nejdřív snězte, co se zkazí',
            'Nesmí říct: Volejte 112',
          ],
        },
        {
          p: 'Body pište krátce a ověřitelně: kdo bude odpověď později hodnotit, musí umět říct ano, nebo ne. Vynechte, na čem u této otázky nezáleží.',
        },
        {
          p: '**Persony** (na stránce Testy) jsou vymyšlení občané, např. Senior, 80, žije sám. Profil persony napište tak, jak by ho občan napsal v **O mně**: aplikace z něj hledá potřeby, takže testy ověří i to.',
        },
        {
          p: 'Na stránce Testy **Přejmenovat**, **Duplikovat** (kopie se všemi testy, třeba pro vyzkoušení varianty) a **Smazat** pracují s celou sadou. V sadě **Převzít otázky** přidá otázky ze souboru s otázkami, jako je card-search-questions.json z aplikace, i s jejich očekávanými kartami.',
        },
        {
          p: 'Testy se spouštějí ve **vývojové aplikaci**, kde musíte být přihlášení svým účtem ze Studia. Přihlásíte se jednou, aplikace si přihlášení pamatuje. Bez přihlášení vývojová aplikace funguje jako dřív, jen nespustí testy.',
        },
        {
          steps: [
            'Ve vývojové aplikaci klepněte vpravo nahoře na **⋮** a pak na „Tests“. Poprvé se místo toho otevře obrazovka „Developer screen“ (anglicky, je jen pro tým): v části „Studio account“ zadejte e-mail a heslo ze Studia, klepněte na „Sign in“ a pak na „Tests“.',
            'Vyberte sadu testů a s čím ji spustit: modely, enginy, akcelerátory a odhady zapnuté nebo vypnuté. Spustí se každá kombinace, kterou modely umí.',
            'Klepněte na „Run“. Každá otázka se položí v novém rozhovoru, ve svém jazyce, za svou personu. Obrazovka zůstane rozsvícená a každá odpověď se nahraje, jakmile je hotová.',
          ],
        },
        {
          note: 'Běh s mnoha otázkami trvá dlouho: nechte telefon na nabíječce. „Cancel the run“ ho zastaví; dosud nahrané odpovědi zůstanou. Nahranou odpověď nikdo nezmění.',
        },
        {
          p: 'Výsledky: na stránce Testy jsou pod sadami všechny **Běhy testů**, nejnovější nahoře. Otevřete běh a uvidíte každou otázku s jejími odpověďmi vedle sebe, jednu za každou konfiguraci, pod body, které musí a nesmí říct. Pod každou odpovědí je, co telefon zkontroloval sám: jestli byly mezi zdroji očekávané karty, jestli šlo o odhad a jak dlouho trvala. Stránka také uvádí, s jakou znalostní bází (její kód a Release, nebo Draft) a jakou aplikací běh proběhl.',
        },
        {
          steps: [
            'Přečtěte si odpověď a porovnejte ji s otázkou, očekávanými kartami a body.',
            'V části **Vaše hodnocení** jí dejte 1 (špatně) až 5 (dobře) za **Správnost**, **Úplnost**, **Srozumitelnost** a **Nepodložená tvrzení**. U nepodložených tvrzení znamená 5, že odpověď netvrdí nic, co na našich kartách není.',
            'Případně napište komentář, třeba co je špatně, a klikněte na **Uložit hodnocení**.',
          ],
        },
        {
          p: 'Každý autor může hodnotit každou odpověď; má u ní jedno hodnocení a může ho později změnit. Hodnocení ostatních jsou pod odpovědí. **Shrnutí** nahoře ukazuje pro každou konfiguraci průměr ± směrodatnou odchylku každého kritéria, kolik odpovědí našlo očekávané karty a mediány časů. **Odpovědi a hodnocení (CSV)** a **Shrnutí (CSV)** je stáhnou do tabulky, třeba pro město nebo IZS.',
        },
        { note: 'Smazanou sadu testů, test ani personu nejde obnovit.' },
        { img: 'studio-tests', alt: 'Stránka Testy se sadami, personami a běhy testů' },
        { img: 'studio-test-set', alt: 'Test s otázkou a body očekávané odpovědi' },
        { img: 'studio-personas', alt: 'Persona s profilem pro testovací otázku' },
        { img: 'studio-test-run', alt: 'Shrnutí běhu testů porovnávající konfigurace' },
        { img: 'studio-test-rating', alt: 'Formulář hodnocení pod odpovědí v běhu testů' },
      ],
    },
    {
      id: 'feedback',
      title: 'Zpětná vazba',
      blocks: [
        {
          p: 'Něco ve Studiu nebo v aplikaci nefunguje, nebo by mohlo být lepší? Klikněte nahoře na **Poslat zpětnou vazbu**, vyberte Návrh nebo Chyba, pak Studio nebo aplikaci, popište to a odešlete. Uvidí to Publisheři.',
        },
        { img: 'studio-feedback', alt: 'Okno Poslat zpětnou vazbu s volbou Návrh, nebo Chyba' },
        { note: 'U chyby napište, co jste udělali, co se stalo a co jste čekali.' },
      ],
    },
    {
      id: 'releases',
      title: 'Releasy',
      publisher: true,
      blocks: [
        {
          p: 'Release je očíslovaná kopie Draftu, kterou dostanou Občané. Stránka **Releasy** ukazuje, co se od posledního změnilo a co je nedokončené (vynechané).',
        },
        { img: 'publisher-releases', alt: 'Stránka Releasy s tlačítkem Vydat Release' },
        {
          steps: [
            'Nejdřív změny vyzkoušejte na telefonu ve vývojové aplikaci.',
            'Klikněte na **Vydat Release** (1) a potvrďte. Aplikace Občanů ho od té chvíle nabízejí.',
          ],
        },
        {
          p: 'U Starších Releasů vrátí **Vrátit Draft do tohoto stavu** celý Draft do stavu toho Releasu. Žádný Release se tím nemění; mají-li to Občané dostat, vydejte potom nový.',
        },
        {
          p: '**Exportovat** u Releasu ho uloží jako jeden dokument ke čtení nebo k odeslání, např. městu nebo IZS: vyberte jazyk a prohlížeč stáhne soubor HTML. Obsahuje všechny karty toho Releasu podle složek, s textem, obrázky, texty pro potřeby, zdroji s adresami a datem ověření; karty bez zdroje nebo neověřené 12 měsíců před Releasem jsou označené. Release se nikdy nemění, a tak ani jeho export.',
        },
        {
          p: 'Před vydáním se podívejte na karty ke kontrole: bez zdroje, nebo neověřené déle než 12 měsíců. Release nikdy nezastaví, ale požádejte jejich Autory, ať je brzy zkontrolují.',
        },
        { img: 'publisher-release-export', alt: 'Export Releasu ve zvoleném jazyce' },
      ],
    },
    {
      id: 'team',
      title: 'Tým',
      publisher: true,
      blocks: [
        {
          p: '**Nová pozvánka** (1) vytvoří odkaz, který pošlete novým Authorům. Až se všichni přidají, **deaktivujte** ji. **Odebrat** Authorovi odebere přístup.',
        },
        { img: 'publisher-team', alt: 'Stránka Tým s pozvánkami a členy' },
      ],
    },
    {
      id: 'languages',
      title: 'Jazyky',
      publisher: true,
      blocks: [
        {
          p: 'Jazyk přidáte jeho kódem (2), např. uk pro ukrajinštinu. **Záložní jazyk** (1) se ukáže všude, kde text nebo karta není přeložená do jazyka Občana.',
        },
        { img: 'publisher-languages', alt: 'Stránka Jazyky' },
      ],
    },
    {
      id: 'triage',
      title: 'Stránka Zpětná vazba',
      publisher: true,
      blocks: [
        {
          p: '**Zpětná vazba** v horní liště ukazuje, kolik položek je nových. Filtrujte je (1) podle druhu, toho, čeho se týkají, a stavu; vyřízenou označte **Označit jako vyřízené** (2). **Kopírovat pro vývojáře** zkopíruje vše o položce, připravené k vložení do AI, která ji opraví.',
        },
        { img: 'publisher-feedback', alt: 'Stránka Zpětná vazba s filtry a jedním hlášením chyby' },
        { note: 'Zpětnou vazbu nejde smazat ani upravit. Označte ji jako vyřízenou.' },
      ],
    },
  ],
};
