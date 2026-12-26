# Arrakis Reborn · návrh vzhledu a ovládání

**Začal bych bitvou.** Hráč potřebuje během vteřiny zjistit, co má vybrané, co udělá další kliknutí a co právě brzdí výrobu. Obraz pouště, erby a barevnost rodů bych zachoval. Pravý panel patří základně, dolní okraj vybraným jednotkám a střed obrazovky bojišti.

Výchozím bodem je verze `23b0b99`. V repozitáři ani v otevřených úkolech na GitHubu jsem nenašel další specifikaci. Navrhuji tedy jako první cíl desktopový prohlížeč, myš a klávesnici. Návrh zachovává pravidla misí, ceny, odemykání techniky i uložený postup. Dotykové ovládání a gamepad by vyžadovaly samostatný návrh.

## Dvě situace při 1280 × 720

Jde o statické makety se záběry ze současné hry. Ukazují návrh rozhraní. Úpravy terénu, modelů a chování ovládacích prvků jsou popsané níže.

### První sklizeň

![První mise s postupem od větrné pasti k prvnímu nákladu](hud-1.jpg)

V první misi se dnes zobrazuje „Postavte radar“, přestože mise má technickou úroveň 1 a radar vyžaduje 2. Místo šumu bych ukázal radu mentata, kterou lze zavřít. Hráč začne s 950 kredity. Za 300 postaví větrnou past a za 450 rafinérii. Těžař vyjede automaticky. Ukazatel cíle se pohne po připsání kreditů za vyložené koření.

Kroky musí reagovat na skutečný stav. Po objednání se rada změní na zbývající čas, potom na „Umístěte větrnou past“. Když další stavbu blokuje hotová budova, zobrazit ji trvale i na kartě Jednotky. Při plném skladu nabídnout silo, pokud je dostupné. Zobrazení rad nikdy neodkrývá neprozkoumaný terén.

### Bitva o Arrakis

[Původní stav v Chromiu](hud-9-puvodni.jpg) po výběru armády, uložení skupiny 1 a stisku Q. Pokyn překrývá 64 px lišty skupin a karty staveb ořezávají ceny.

![Devátá mise s odděleným rozkazem, skupinami a výrobou](hud-9.jpg)

- **Nahoře** zůstává cíl, kredity, rezerva energie, rychlost, pauza a menu. Údaj +175 znamená výrobu 315 a odběr 140. Rozpis ukázat po najetí nebo zaostření. V této misi hráč začíná s 3 800 kredity při kapacitě 2 000. Vysvětlit, že další koření se připíše až po uvolnění místa.
- **Vpravo** je radar ve stejném poměru stran jako mapa, pod ním výroba. Pevná minimální výška řádku zachová názvy a ceny. Při nedostatku místa se posouvá pouze seznam. Zápatí ukáže pořadí staveb, u jednotek samostatné fronty kasáren a obou typů továren. Superzbraň má vlastní řádek, který zmenší prostor seznamu.
- **Dole vlevo** je složení výběru, platné rozkazy a nad nimi skupiny. Přejetí myší přes kartu výroby nesmí skrýt rozkazy. Devět skupin se ve zúženém okně zobrazí jako čísla s počty.
- **Vlevo nahoře** je právě aktivní pokyn včetně způsobu zrušení. Hlášení pod ním slučovat podle události a u hlášení se souřadnicemi zachovat skok na místo.

## Pořadí práce

### 1 · Opravit překážky v současné hře

| Zjištění | Změna a kontrola |
|---|---|
| V nápovědě Esc zrušil rozkaz pod oknem, P přepnul pauzu a okno zůstalo otevřené. | Nápověda převezme fokus a pozastaví simulaci. Esc zavře jen ji a obnoví předchozí stav pauzy i fokus. Stejně oddělit výsledky mise od ovládání bitvy. |
| E rozloží MCV, ale také okamžitě odpálí Devastator. Nápověda uvádí jen MCV. | E ponechat pro rozložení. Autodestrukci dát vlastní potvrzovanou akci. Odchod na mapu potvrdit, protože se ukládá postup kampaní, ne rozehraná bitva. |
| Pravý klik na zem na minimapě vynucuje útok v pohybu, na bojišti znamená přesun. | Sdílet rozhodnutí pro obě plochy. Pravý klik přesune, Q a levý klik zadají útok v pohybu. Samotný levý klik na radar dál posouvá kameru. |
| Při 820 × 720 začíná titulek výběru rodu 422 px nad oknem. Při 920 × 720 zbývá mapě kampaně výška 85 px. | Na úzké obrazovce zarovnat výběr odshora. Mapě zachovat proporce a umožnit posun celé stránky s briefingem. Při 1024 × 768 zobrazit celý číselný cíl i za pauzy. |

První změna může samostatně opravit nápovědu, nedostupný radar, výšku výrobních karet a překryv skupin. Výchozí místa jsou [obsluha vstupů](../src/main.ts), [okna a kampaň](../src/ui/screens.ts), [herní panel](../src/ui/hud.ts), [styly](../src/style.css) a [minimapa](../src/render/renderer3d.ts).

### 2 · Sjednotit rozkazy a zavést nové rozložení

- Tlačítka, zkratky a nápověda budou číst názvy, dostupnost a přiřazení z jedné definice akcí. Vstupy zpracovat podle aktivního okna a jediného režimu bojiště. Esc postupně zavře okno, zruší zaměřování, zruší výběr a teprve bez výběru otevře menu. Každý stisk udělá jediný krok.
- Zachovat výběr tažením, dvojklik na typ, Shift pro úpravu výběru a řetězení pohybu, formaci tažením pravého tlačítka, F2, tečku, H a skupiny 1–9. Přidat přiřazení skupiny myší pro prohlížeče, které si rezervují Ctrl + číslo. Tab mění výrobu pouze při ovládání bojiště. V menu a panelech slouží k pohybu mezi prvky.
- Kurzor, zvýraznění cíle a provedení rozkazu musí používat stejná pravidla viditelnosti a výběru. Dnes kreslení schová nepřátelskou jednotku v mlze, ale kurzor a přímý útok ji mohou prozradit. Testovat přesun na stejnou souřadnici před odhalením i po něm.
- Přiblížení kolečkem drží bod pod kurzorem. Při posunu a otáčení znovu spočítat polohu náhledu i bez pohybu myši. Sjednotit projekci pro vykreslení a kliknutí na vyvýšený terén. Při ztrátě fokusu vyčistit stisknuté klávesy i roztažený výběr.
- Z [pravidel stavby](../src/engine/simulation.ts) vracet také důvod zamítnutí a problémová políčka. Označit konkrétní překážku a napsat třeba „V cestě stojí jednotka“. U platného místa zachovat náhled betonu a počáteční odolnosti. Při změně kreditů nebo postupu výroby aktualizovat hodnoty na kartách bez ztráty fokusu.

### 3 · Dát poušti a rodům vlastní charakter

1. **Terén.** V [textuře skály](../src/render/terrainCanvas.ts) dnes každé políčko opakuje stejný přechod. Vést vrstvy horniny přes více polí, zvýraznit erodované okraje a nechat pravidelné spáry betonu. Stavební mřížku ukazovat při umisťování. Koření odlišit měděným odstínem i zrnitostí.
2. **Jednotky.** V [modelech](../src/render/models3d.ts) rozlišit tanky profilem věže a délkou hlavně, těžaře nákladovým prostorem a pěchotu postojem. Na vzdáleném pohledu přidat jednoduché značky typů. Výběr, nepřítele a cílový bod odlišit i tvarem. Zachovat stíny a zpětný ráz, prach dávkovat tak, aby nezakrýval cíl.
3. **Kampaň.** Ponechat duny a erby. Na volbě rodu ukázat hlavní taktickou výhodu a možnost pokračovat v další misi. Podrobnosti rozbalit. Na mapě zvýraznit příští sektor a cíl, volbu odemčení přesunout do nabídky kampaně. Sjednotit kreslený portrét Ordos s ostatními. Napříč hrou používat stejné ikony a české názvy.

### 4 · Nastavení, výkon a ověření

Přidat uložené přemapování akcí, měřítko rozhraní, rychlost kamery, posun u okrajů a vypnutí otřesů a blikání. Pro menu a panely navrhuji běžný text s kontrastem alespoň 4,5 ku 1, viditelný fokus a hlavní tlačítka vysoká alespoň 36 CSS px. Jako vodítko slouží [WCAG 2.2](https://www.w3.org/TR/WCAG22/#contrast-minimum) a [Xbox Accessibility Guideline 107](https://learn.microsoft.com/en-us/xbox/accessibility/xbox-accessibility-guidelines/107).

Před přidáním efektů změřit devátou misi na cílovém počítači. Porovnat čas snímků při otáčení kamery, kreslení formace a stavbě. Prověřit zejména obnovu textury mlhy každý snímek a opakované vytváření geometrie značek. Pro slabší grafiku nabídnout nižší rozlišení stínů a méně částic.

**Podmínky pro přijetí první verze**

- Nový hráč bez otevření nápovědy postaví past, umístí rafinérii a pozná, kdy se započítal první náklad. Ověřit s hráčem.
- V 9. misi při 1280 × 720, 1366 × 768 a 1920 × 1080 zůstanou ceny, skupiny, aktivní příkaz i fronta dostupné také při zvětšení panelů na 125 %. Zopakovat s připravenou superzbraní.
- Automaticky ověřit nápovědu v běžící i pozastavené hře, pravý klik na obou mapách, zrušení stavby bez ztráty hotové budovy a shodu náhledu s umístěním po otočení kamery. Ověřit také české rozložení kláves a návrat do hry po přepnutí okna.
- Srovnat výchozí a upravenou hru ve stejném scénáři v Chromiu a Firefoxu. Kontrola původní verze proběhla v Chromiu se softwarovým vykreslováním, takže z ní nelze odvodit výkon na fyzické grafické kartě.
