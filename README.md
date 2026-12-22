# Pöse – online

Det svenska kortspelet Pöse för 3–6 spelare. Spela med vänner via en rumskod,
fyll tomma platser med bottar, eller spela mot bottar utan internet.

Allt körs på Cloudflare: själva spelet (mappen `public/`) och en liten server per rum
(en *Durable Object*) som blandar, delar ut och håller koll på alla drag.
Gratisplanen räcker gott för ett kompisgäng.

---

## Lägg upp spelet (första gången)

Du behöver ett gratis konto på **cloudflare.com** och en dator (Windows, Mac eller Linux).

1. **Installera Node.js** (LTS-versionen) från nodejs.org.
2. **Packa upp** den här mappen någonstans på datorn.
3. **Öppna en terminal i mappen**
   - Mac: högerklicka på mappen i Finder → *Nytt terminalfönster vid mapp*.
   - Windows: öppna mappen, skriv `cmd` i adressfältet och tryck Enter.
4. **Installera verktygen** (tar en minut):
   ```
   npm install
   ```
5. **Logga in på Cloudflare** – ett webbläsarfönster öppnas där du godkänner:
   ```
   npx wrangler login
   ```
6. **Lägg upp spelet:**
   ```
   npx wrangler deploy
   ```
   Första gången får du välja ett namn för din `workers.dev`-adress.
   När det är klart skrivs adressen ut, till exempel
   `https://pose.dittnamn.workers.dev`.

Öppna adressen i mobilen, skriv ditt namn och tryck **Skapa rum**.
Dela länken eller koden med dina vänner.

**Tips:** i Safari kan du trycka *Dela → Lägg till på hemskärmen*, så ser det ut som en app.

### Uppdatera senare
Byt ut filerna och kör `npx wrangler deploy` igen. Pågående partier avbryts när en ny version läggs upp.

### Utan terminal (via GitHub)
1. Skapa ett konto på github.com och ett nytt repository. Ladda upp alla filer i mappen
   (utom `node_modules`).
2. I Cloudflare: gå till **Workers & Pages → Create application**, tryck **Get started** vid
   **Import a repository**, koppla ditt GitHub-konto, välj repositoryt och tryck
   **Save and Deploy**. Cloudflare bygger och lägger upp spelet och gör det igen varje gång
   du ändrar något på GitHub.

---

## Testa på datorn innan

```
npm install
npm run dev
```
Öppna http://localhost:8787 i flera webbläsarfönster för att spela mot dig själv.

Automatiska tester:
```
npm test          # 40 hela partier genom rummet + en bottturnering
npm run botar     # jämför nya och gamla bottar (tar några minuter)
```

---

## Hur det är byggt

| Fil | Vad den gör |
|---|---|
| `public/index.html`, `public/app.js` | Appen: startsida, lobby, bordet, animationer, dra-och-släpp |
| `public/shared/engine.js` | Alla regler (fas 1, gränsen och skiten, fas 2) |
| `public/shared/bots.js` | Bottarna |
| `public/shared/roomcore.js` | Ett rum: lobby, platser, bottar, återanslutning |
| `src/worker.js` | Delar ut rumskoder och kopplar ihop telefonerna med rätt rum |
| `src/room.js` | Ett rum på servern (Durable Object) |
| `wrangler.jsonc` | Inställningar för Cloudflare |

Reglerna och bottarna körs på servern. Varje telefon får bara se sina egna kort, och
servern avgör vem som hann först vid spä och sista kortet.

Spelet mot bottar utan internet kör exakt samma kod direkt i telefonen.

### Bottarna
- **Svår** (standard, `public/shared/bot4.js`): byggd efter dokumentet "Strategi för Pöse".
  Fas 1 med potpoäng, en värdeformel för varje kort, regler för spä och chansa och jakt på
  trumfkortet. Fas 2 med regler (utspel, trumfbalans, duell) plus simulering: 50 omgångar per
  beslut, och simuleringen får bara ändra regelns drag om skillnaden är tydlig (8 av 50).
  Botten minns allt som har legat öppet (`S.known` i motorn), men aldrig andras dolda kort.
  Den spär efter ungefär 1 sekund när 1–2 kort är kvar i högen.
- **Lätt**: förra versionens svåra bott (`v3` i `bots.js`).

Bottarna tar minst 2 sekunder per drag. Värden kan växla nivå per bott i lobbyn.
Kontrollfallen ur strategidokumentet: `node test/bot4cases.js`. Turnering: `npm run botar`.

### Om någon tappar anslutningen
Partiet väntar i 15 sekunder (så att en kort nätverksblinkning inte förstör partiet).
Kommer personen inte tillbaka avslutas partiet och den personen blir Pöse. Samma sak gäller
den som lämnar rummet mitt i ett parti. Tiden ändras med `DROP_MS` i
`public/shared/roomcore.js` (sätt 0 för att avsluta direkt).
Vem som helst vid bordet kan också avsluta partiet för alla via **Meny**.

### Kostnad
Cloudflares gratisplan räcker för ett kompisgäng. Spelet sparar inget och kräver inga konton.
