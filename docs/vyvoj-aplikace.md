# Jak se 72h Asistent vyvíjel: krok za krokem

Tento dokument popisuje vývoj aplikace 72h Asistent od prvního nápadu po dnešní stav. Vychází z historie commitů, GitHub Issues (#1–#46), ADR v `docs/adr/` a kódu. Pojmy (Knowledge Card, Draft, Release, Studio, Author, Publisher…) jsou definované v [`../CONTEXT.md`](../CONTEXT.md).

Na konci každé sekce je patička **„Témata z předmětu“**. Odkazuje na témata přednášek informačního a znalostního managementu, která se v daném kroku uplatnila:

| # | Téma přednášky |
|---|---|
| P1 | Disciplína znalostního managementu, motivace a základní pojmy |
| P2 | Data – informace – znalosti. Druhy znalostí |
| P3 | Konverze znalostí, SECI. Způsoby sdílení explicitních znalostí |
| P4 | Způsoby sdílení tacitních znalostí |
| P5 | Řízení práce se znalostmi, trh znalostí, modely řízení, governance |
| P6 | Řízení práce se znalostmi: audit a kodifikace, role lidí, měření a hodnocení znalostí |
| P7 | Znalostní strategie |
| P8 | Nástroje pro práci se znalostmi |
| P9 | Informační management – základy |
| P10 | Informační architektura. Strukturování informací, označování obsahu, navigační schémata |
| P11 | Informační architektura pro znalostní a informační systémy |
| P12 | Shrnutí – postup, jak zavést KM v organizaci |

## Časová osa v kostce

| Období | Krok | Issues |
|---|---|---|
| před 1. 10. 2026 | Nápad a plán (`plan.md`) | – |
| 1. 10. | Specifikace, slovník, ADR-0001 až 0003 | #1 |
| 1. 10. | Fork Google AI Edge Gallery a jeho ořezání | #2, #3 |
| 2. 10. | Kontrakt znalostní báze a jádro aplikace | #4 |
| 2. 10. | Odpovídání z karet, Guesses, zkracování | #5, #8 |
| 2.–6. 10. | Vyhledávání karet podle významu (embeddingy) | #20, #21 |
| 6.–8. 10. | Buildy `dev`/`prod`, engine se Skills pro Gemma-4 | #6, #7 |
| 6.–8. 10. | Studio: přístup, editace s historií, konflikty | #13, #14, #15 |
| 8.–9. 10. | App Texts a překlady | #9, #19 |
| 8. 10. | Preparation, Tiers, Tips, krizové minimum | #10, #11, #12 |
| 8.–9. 10. | Obrázky, Sync Draftu, Releases | #16, #17, #18 |
| 9.–10. 10. | Citizen Profile, Accelerator, Work in progress | #22, #23, #24 |
| 10. 10. | Doladění, Feedback, manuál, předávací příručka | #25–#30 |
| 11. 10. | Specifikace #32: dohledatelnost, Needs, autotesty | #32 |
| 11. 10. | Sources, Verified on, export Release | #33–#36 |
| 11. 10. | Personalizace: profil a Needs | #37, #38, #39 |
| 11.–13. 10. | Test Sets, Test Runs, Ratings | #40, #41, #42 |
| 3.–19. 11. | Finální doladění, plnění karty z AI JSON, licence | #43 |
| otevřené | Kontroly na emulátoru, export karet, chyba v Needs | #31, #44, #45, #46 |

---

## Krok 0: Nápad a plán

Výchozí bod je krátký [`plan.md`](../plan.md): AI asistent pro blackout podle iniciativy „72 hodin“. Musí běžet úplně offline, protože v krizi nebude internet. Obsah (rady pro krizové situace) budou psát spolužáci, kteří nejsou z IT. Potřebují proto jednoduchý editor podobný Google Docs, s manuálem a se sdílenou verzí obsahu pro celý tým. Aplikace má sama poznat, jaký model telefon utáhne, a má umět vzít v úvahu informace o uživateli.

Už tady se objevují dvě role: kdo znalosti vytváří (autoři rad) a kdo je v krizi spotřebovává (občan).

> **Témata z předmětu:** P1 (motivace: proč se znalost o přežití krize musí dostat k lidem včas), P7 (znalostní strategie: rozhodnutí kodifikovat rady předem a doručit je offline místo „zeptej se experta“), P12 (první krok zavedení KM: pojmenovat problém a cílovou skupinu).

## Krok 1: Specifikace, slovník a první rozhodnutí (#1, ADR-0001 až 0003)

1. 10. 2026 vznikla rodičovská specifikace #1 („72h Asistent: offline crisis Assistant app and Studio“) a k ní [`CONTEXT.md`](../CONTEXT.md). Ten definuje závazný slovník: *Citizen*, *Crisis*, *Assistant*, *Knowledge Card*, *Knowledge Base*, *Draft*, *Release*, *Sync*, *Author*, *Publisher*… U každého pojmu je i seznam slov, kterým se vyhnout (např. „Skill“ místo „Knowledge Card“).

Současně vznikly tři ADR (Architecture Decision Records):

- **ADR-0001**: fork Google AI Edge Gallery místo psaní aplikace od nuly. Hlas, obrázky a video jsou trvale mimo rozsah.
- **ADR-0002**: Knowledge Base žije ve Firestore a edituje se ve Studiu, bez vlastního backendu. Přístup hlídají jen bezpečnostní pravidla.
- **ADR-0003**: i texty samotné aplikace (tlačítka, hlášky) jsou součástí Knowledge Base. Nový jazyk tak přidá tým bez vývojáře.

> **Témata z předmětu:** P1 (ustálení základních pojmů: slovník je sám o sobě znalostní artefakt), P10 (označování obsahu: řízený slovník s preferovanými a zakázanými termíny), P3 (kodifikace architektonických rozhodnutí do ADR = sdílení explicitní znalosti), P5 (governance: kdo smí co měnit, rozhodnuto hned na začátku).

## Krok 2: Fork a ořezání (#2, #3)

Do repozitáře se převzal Android kód Google AI Edge Gallery i s historií pod remotem `upstream`. Aplikace dostala vlastní identitu „72h Asistent“ a nové application id. Zachovaly se `LICENSE-APACHE-2.0` a `NOTICE` (commit `23ede7e`).

Pak se odstranilo vše nepotřebné (`d6afe07`): Prompt Lab, Ask Image, Ask Audio, Agent Chat, Mobile Actions, Tiny Garden, přihlášení přes HuggingFace i Firebase analytika. Aplikace se otevírá rovnou do jednoho textového chatu. Seznam modelů je zabalený přímo v aplikaci a modely se stahují bez účtu.

> **Témata z předmětu:** P8 (výběr nástroje: znovupoužití existující platformy pro běh modelu na zařízení), P4 (převzetí know-how Google týmu „zabaleného“ v kódu místo jeho znovuobjevování).

## Krok 3: Kontrakt znalostní báze a jádro aplikace (#4)

Vznikl jeden verzovaný JSON **snapshot** ([`contract/snapshot.md`](../contract/snapshot.md)). Popisuje celou Knowledge Base: karty s verzemi pro každý jazyk, manifest obrázků, instrukce pro asistenta, App Texts, jazyky, Fallback Language a hash. Ke kontraktu patří platné i záměrně rozbité testovací fixtures.

Vzniklo i jádro aplikace v čistém Kotlinu bez závislostí na Androidu (`a23cec8`). Načítá a validuje snapshot a vybírá jazyk v pořadí: jazyk občana, pak Fallback Language, pak jakákoli verze. V APK je přibalený ukázkový snapshot se 3–5 kartami.

> **Témata z předmětu:** P10 (strukturování informací: jednotný datový model karty, jazykových verzí a metadat), P11 (IA pro znalostní systém: kontrakt odděluje obsah od aplikace, která ho zobrazuje), P9 (základy IM: verzování, validace a integrita přes hash).

## Krok 4: Odpovídání z karet, Guesses a zkracování (#5, #8)

Asistent poprvé odpovídal z karet (`15409e5`). Nejdřív se karty hledaly podle klíčových slov (BM25 přes titulky, klíčová slova a těla karet). Pod odpovědí se zobrazují zdrojové karty a jejich obrázky. Odpověď, kterou žádná karta nepodkládá, je **Guess** v červeném varovném rámečku.

Testy na Samsungu A55 ukázaly, že malé modely si u otázek mimo karty (pečení chleba, oprava duše kola) vymýšlejí. Proto jsou Guesses ve výchozím stavu vypnuté (`41d769c`). Asistent místo nich přizná, že informaci nemá. Přibylo nastavení „zkracovat odpovědi“ (`99ba0e3`) a navazující otázky („a co dál?“) pokračují z karet předchozí odpovědi (`fb5b818`).

Série oprav ukazuje slabinu klíčových slov: „bez“ nacházelo kartu o blackoutu, „dál“ první pomoc, „make“ zase blackout (`d3edc24`, `d53815e`, `34c9522`).

> **Témata z předmětu:** P2 (rozlišení dat, informace a znalosti: odpověď je znalost jen tehdy, když stojí na ověřené kartě, jinak je to Guess), P6 (hodnocení kvality znalosti: odpovědi měřené na reálném telefonu), P3 (explicitní znalost z karty se kombinuje do odpovědi na míru, tedy kombinace v modelu SECI).

## Krok 5: Vyhledávání podle významu (#20, #21, ADR-0004)

Místo nekonečného přidávání stop slov tým rozhodl hledat karty podle významu (ADR-0004, `97b2320`). Nejdřív proběhl pokus (#20): upgrade LiteRT-LM na 0.17 a Kotlinu na 2.4, model Granite Embedding 311M na A55 a srovnání s BM25 na pevné sadě otázek (`b7fb589`, `44447f7`).

Pokus dopadl dobře, takže engine se přestavěl (#21, `491c6d0`). Každá karta i otázka se na telefonu převede na vektor. Karta je relevantní, když je jí otázka blíž než sadě „off-topic“ kotev (počasí, filmy, small talk). Tak to vyšlo správně u 41 ze 42 otázek. Krátké otázky („Omdlel“, „Nejde proud“) se jako záloha porovnávají s klíčovými slovy karet (`b3d64eb`). Vyhledávání podle klíčových slov se úplně odstranilo.

> **Témata z předmětu:** P10 (označování obsahu: klíčová slova karet mění roli z jediného přístupu na doplněk sémantiky), P11 (vyhledávání jako součást IA znalostního systému), P6 (měření: rozhodnutí podložené experimentem, ne názorem), P3 (zkušenost z testů zapsaná jako ADR = externalizace).

## Krok 6: Buildy `dev`/`prod` a engine se Skills (#6, #7)

Aplikace se rozdělila na dvě varianty (`33daa34`):

- **`dev`** pro tým: skrytá vývojářská obrazovka a čtení aktuálního Draftu.
- **`prod`** pro občany: přijme jen schválený Release. Draft odmítne (`fe30c33`).

Přibyl druhý odpovídací engine pro Gemma-4 (#7, `bf9d81e`), který převádí karty na Skills modelu. Oba enginy existují vedle sebe, aby šly porovnat. Ruční kontroly na telefonu se zapisují do [`manual-checks.md`](manual-checks.md).

> **Témata z předmětu:** P5 (governance: oddělení pracovního a schváleného obsahu technicky, ne jen dohodou), P6 (role lidí: tým vidí Draft, občan jen Release), P8 (srovnání dvou nástrojů nad stejnou znalostní bází).

## Krok 7: Studio, sdílený editor znalostí (#13, #14, #15)

Studio je webový nástroj (React + Firestore), ve kterém autoři píšou znalostní bázi:

- **#13 přístup** (`8d5025b`, `51c166c`, `beea2f5`): registrace jen přes zvací odkaz, role Author a Publisher, panel týmu. Všechno hlídají Firestore rules.
- **#14 editace s historií** (`7398c7b`, `0340ce1`): strom znalostní báze, editor karet a textů, historie každé položky a návrat ke starší verzi.
- **#15 konflikty a přítomnost** (`00ac3cd`): optimistické ukládání s porovnáním rozdílů při konfliktu a zobrazení, kdo právě kterou položku upravuje. Živé souběžné psaní jako v Google Docs a větve byly vědomě zamítnuty (ADR-0002).

> **Témata z předmětu:** P8 (nástroj pro práci se znalostmi: vlastní „CMS“ pro netechnické autory), P5 (governance a modely řízení: role, pozvánky, pravidla zápisu), P4 (presence a konflikty podporují spolupráci a sdílení i tacitní znalosti mezi autory), P9 (správa životního cyklu informace: historie a rollback).

## Krok 8: App Texts a překlady (#9, #19)

Všechny texty aplikace se načítají ze znalostní báze (#9, `9794040`). Ve Studiu je lze překládat po jazycích (#19, `e601908`), včetně exportu a importu souboru (`0346691`). Překládá se bez technických klíčů (`38832fd`).

Strom Studia se změnil na průzkumník souborů s obrázky ve složkách podle karet (`d68a16d`). Vznikly **Studio Texts**, tedy texty samotného Studia. Potvrzovací dialogy jsou ale vždy ve vestavěné angličtině a texty viditelné jen Publisherům smí měnit jen Publisher (`5c8c42e`). Autor tak nemůže formulací zmást ostatní.

> **Témata z předmětu:** P10 (navigační schéma: strom jako průzkumník, složky podle karet), P11 (vícejazyčná IA s Fallback Language), P5 (governance obsahu, který ovlivňuje chování nástroje), P9 (lokalizace jako správa informací, ne kódu).

## Krok 9: Preparation, Tiers, Tips a krizové minimum (#10, #11, #12)

- **#10 Preparation** (`81a29bb`): jednorázová příprava, dokud je internet. Podle RAM se vybere **Tier**: asistent se Skills, asistent s vyhledáváním karet, nebo jen Tipy bez modelu. Chat se otevře s nejlepším staženým modelem (`760c2ba`).
- **#11 Tips** (`55ba2be`): karty označené jako Tip se zobrazují při načítání modelu. Na slabých telefonech fungují jako čtečka bez AI.
- **#12 krizové minimum** (`ab72bd2`): tísňová čísla, poslední konverzace, uvolnění modelu při nečinnosti a režim slabé baterie.

> **Témata z předmětu:** P9 (informační potřeby uživatele v různých podmínkách), P10 (navigace: Tips reader jako záložní přístup ke znalostem), P7 (strategie: znalost musí být dostupná i bez AI), P2 (tatáž explicitní znalost ve více formách: odpověď i samostatný Tip).

## Krok 10: Obrázky, Sync a Releases (#16, #17, #18)

- **#16** (`a2e4766`): obrázky jdou přes Cloudflare Worker do R2. Worker ověří přihlášení do Studia, protože bezplatný Firebase Spark nemá Cloud Storage.
- **#17** (`b87c72e`): `dev` aplikace stáhne celý Draft včetně obrázků. Při používání se nic nečte z cloudu.
- **#18** (`2fd0fbc`): Publisher „vyřízne“ číslovaný **Release**. Občanova aplikace se před aktualizací zeptá a APK vždy obsahuje poslední Release.

> **Témata z předmětu:** P5 (governance: schvalovací krok Publisherem před distribucí znalostí), P3 (sdílení explicitních znalostí: kontrolovaná distribuce zmrazeného snapshotu), P9 (verzování a správa vydání informací), P11 (oddělení pracovní a publikované vrstvy znalostního systému).

## Krok 11: Citizen Profile, Accelerator a Work in progress (#22, #23, #24)

- **#22 Citizen Profile** (`02b38c5`): občan popíše svou situaci („O mně“). Asistent pak vybírá a řadí kroky z karty, ale nikdy nepřidává vlastní rady.
- **#23 Accelerator** (`e1e878b`): přepínač CPU/GPU v nastavení odpovědí. Na některých telefonech GPU generuje nesmysly. Starý dialog nastavení modelu zmizel (`2a39ab1`).
- **#24 Work in progress** (`af9524a`): autor označí rozepsanou jazykovou verzi karty. Ta se ukládá do historie, ale do Draftu ani Release se nedostane.

> **Témata z předmětu:** P2 (kontext uživatele mění, jak se znalost aplikuje), P6 (kodifikace: rozepsaná znalost se odliší od hotové), P5 (řízení kvality obsahu před zveřejněním).

## Krok 12: Doladění, Feedback, manuál a předání (#25–#30)

- **#25, #27** (`24025ab`, `fd7a7b1`): zjednodušený horní panel chatu, nová ikona a jasná značka staženého modelu.
- **#28** (`2df8fc4`, `c66cfed`): redesign Studia s ukotvenými panely a podporou mobilu.
- **#29 Feedback** (`aa64766`): autoři posílají ze Studia návrhy a hlášení chyb. Publisher je třídí a uzavírá.
- **#30 týmový manuál** (`4d0b9a8`, `352cbb4`): stránka Nápověda ve Studiu, česky i anglicky, se screenshoty generovanými skriptem. Vysvětluje karty, Tipy, instrukce asistenta a App Texts (`144d7ec`).
- **#26 předávací příručka** (`c65f780`, `4ca1d15`): [`hand-over.md`](hand-over.md) říká, jak systém převezme státní správa, i mimo Firebase a Cloudflare.

> **Témata z předmětu:** P4 (sdílení tacitních znalostí: Feedback kanál a manuál převádějí zkušenosti autorů a vývojářů do sdílené podoby), P3 (externalizace: manuál a příručka), P6 (role lidí: Publisher jako „správce znalostí“ třídí zpětnou vazbu), P12 (postup zavedení KM: předání nové organizaci s návodem, kdo co provozuje).

## Krok 13: Specifikace #32, dohledatelná znalostní báze

Zadání předmětu („AI asistent pro připravenost občanů na krizové situace“) chtělo věci, které aplikace splňovala jen částečně. #32 (`e71b442`) je doplnil třemi směry: dohledatelnost zdrojů, kontext občana a experimenty. Vznikly ADR-0005 (Needs) a ADR-0006 (testy) a nové pojmy ve slovníku.

- **#33** (`e2e7ded`): snapshot ve formátu 2 přidal pole Sources, Verified on a Needs.
- **#34** (`fa3522e`): Sources a Verified on se editují ve Studiu. Karty neověřené déle než 12 měsíců Studio označí a nabídne filtr „K ověření“.
- **#35** (`2d9948d`): aplikace ukazuje Sources pod odpovědí i ve čtečce Tipů.
- **#36** (`9d2532f`): Release se exportuje jako čitelný dokument.

> **Témata z předmětu:** P6 (audit znalostí: kdy a podle čeho byla karta naposledy ověřena; filtr „K ověření“ je průběžný znalostní audit), P10 (metadata a označování obsahu: zdroje a datum ověření), P2 (důvěryhodnost: informace se stává znalostí, až když je dohledatelný její původ), P3 (export Release = sdílení explicitní znalosti mimo systém).

## Krok 14: Personalizace, profil a Needs (#37, #38, #39, ADR-0005)

- **#37** (`95bd803`, `3e31cf2`): profil ovlivňuje i formulaci. Asistent dá kroky karty tak, jak jsou napsané, a pak zopakuje ten nejdůležitější pro daného člověka.
- **#38** (`aa42475`): autoři ve Studiu vytvářejí **Needs** (omezená pohyblivost, malé děti, zhoršený zrak…) a ke každé kartě píšou text pro danou potřebu. Přejmenovat, sloučit nebo smazat Need smí jen Publisher.
- **#39** (`9310b0d`): aplikace porovná profil s popisem Needs pomocí embeddingů a předvyplní seznam „Moje potřeby“. Občan ho potvrdí. Potvrzené Needs pak přidávají do odpovědí texty, které napsali autoři. Aplikace nikdy sama neodškrtne potřebu, kterou občan potvrdil.

> **Témata z předmětu:** P2 (druhy znalostí: obecná rada vs. znalost pro specifickou situaci), P10 (označování obsahu: Needs jako řízená taxonomie situací), P4 (tacitní znalost občana o sobě samém se převádí na explicitní volbu), P5 (governance: mazání a slučování taxonomie jen pro Publishery).

## Krok 15: Autotesty a hodnocení odpovědí (#40, #41, #42, ADR-0006)

- **#40** (`f811ef9`): ve Studiu vznikají **Test Sets**, **Test Cases** (otázka, očekávané karty, co odpověď musí a nesmí říct) a **Personas** (vymyšlené profily, např. „Senior, 80, žije sám“).
- **#41** (`25251b0`): autor se přihlásí do `dev` aplikace a spustí **Test Run** v jedné nebo více konfiguracích (model, engine, Accelerator, Guesses). Každá odpověď se hned zapíše do Firestore s hashem znalostní báze, verzí aplikace, telefonem a časem. `dev` aplikace umí i simulovat slabý telefon (`6386953`).
- **#42** (`ff4446c`): ve Studiu se výsledky hodnotí (**Rating** 1–5 za správnost, úplnost, srozumitelnost a nepodložená tvrzení) a exportují do CSV.

> **Témata z předmětu:** P6 (měření a hodnocení znalostí: systematické hodnocení kvality odpovědí vůči přesnému stavu znalostní báze), P5 (modely řízení: zpětná vazba z měření řídí úpravy karet), P8 (nástroj pro evaluaci jako součást KM systému), P4 (Ratings a komentáře zachycují expertní úsudek hodnotitelů, např. IZS).

## Krok 16: Finální doladění, AI JSON a licence (#43, listopad)

- **#43** (`c3f0dca`): jeden průchod celým výsledkem #32, aby působil jako jeden produkt. Zahrnuje design, aktualizovaný manuál s novými screenshoty (Sources, Needs, export Release) a revizi přístupnosti ([`accessibility-review-43.md`](accessibility-review-43.md)).
- **Plnění karty z AI JSON** (`740f211`): v editoru karty je sekce „Vyplnit pomocí AI (JSON)“. Autor zkopíruje instrukce pro AI, vloží vrácený JSON a karta se vyplní ke kontrole: složka, Tip, titulky, těla, klíčová slova, texty Needs a Sources. Nic se neuloží, dokud to autor nepotvrdí.
- **Licence** (`7dfd1ee`, `2fa4463`): vlastní změny jsou pod CC BY-NC-SA (`LICENSE`). Kód Google zůstává pod Apache-2.0 (`LICENSE-APACHE-2.0`, `NOTICE`).

> **Témata z předmětu:** P3 (konverze znalostí: AI pomáhá externalizovat a kombinovat znalost do struktury karty, člověk ji ověří), P10 (struktura karty jako šablona pro strojově připravený obsah), P5 (governance: lidská kontrola před uložením, licenční podmínky sdílení), P12 (uzavření cyklu zavedení: konsolidace, dokumentace, pravidla dalšího sdílení).

## Krok 17: Co je otevřené

- **#31**: kontroly slabého telefonu (jen Tipy) a `prod` aplikace na emulátoru.
- **#44**: párování Needs zaškrtává potřebu i u nesouvisejících krátkých profilů („Jsem učitelka.“ → omezená pohyblivost). Práh je potřeba doladit pomocí Personas v Test Runs.
- **#45**: export karet mimo systém.
- **#46**: screenshoty Android manuálu na zařízení přes ADB.
- **#1**: rodičovská specifikace zůstává otevřená jako zastřešení.

> **Témata z předmětu:** P6 (měření odhalilo chybu v párování: hodnocení znalostí je průběžný proces), P12 (zavedení KM nekončí nasazením, pokračuje údržbou a předáním).

---

## Shrnutí: jak projekt pokrývá témata předmětu

| Téma | Kde v projektu |
|---|---|
| P1 Pojmy, motivace | Krok 0–1: `plan.md`, `CONTEXT.md` |
| P2 Data–informace–znalosti | Kroky 4, 9, 11, 13, 14: Guess vs. odpověď z karty, Sources, Needs |
| P3 SECI, sdílení explicitních | Kroky 1, 4, 5, 10, 12, 13, 16: ADR, Releases, export, manuál, AI JSON |
| P4 Sdílení tacitních | Kroky 2, 7, 12, 14, 15: presence, Feedback, Ratings, profil |
| P5 Řízení, governance | Kroky 1, 6, 7, 8, 10, 11, 14, 15, 16: role, Draft/Release, pravidla |
| P6 Audit, kodifikace, role, měření | Kroky 4, 5, 6, 11, 12, 13, 15, 17: Verified on, Test Runs, Ratings |
| P7 Znalostní strategie | Kroky 0, 9: offline-first, Tips bez AI |
| P8 Nástroje | Kroky 2, 6, 7, 15: Edge Gallery, Studio, testovací nástroj |
| P9 IM základy | Kroky 3, 7, 8, 9, 10: verzování, historie, lokalizace |
| P10 IA: struktura, označování, navigace | Kroky 1, 3, 5, 8, 9, 13, 14, 16: slovník, snapshot, strom, metadata, Needs |
| P11 IA pro znalostní systémy | Kroky 3, 5, 8, 10: kontrakt, vyhledávání, vícejazyčnost, vrstvy Draft/Release |
| P12 Zavedení KM v organizaci | Kroky 0, 12, 16, 17: plán, předávací příručka, údržba |
