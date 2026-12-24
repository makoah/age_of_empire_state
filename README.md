# Deltavorsten

Online strategiespel voor 2 tot 8 spelers, gewoon in de browser. Bouw een nederzetting op de terp, verzamel voedsel, hout, klei en zout, ga van de Riettijd naar de Zouttijd en versla de rest. De charme van een LAN-avond uit de late jaren 90, met de look & feel van nu.

Een eigen spel: naam, volken, modellen, kaarten, geluid en muziek zijn voor dit project gemaakt. Alles wordt in code opgebouwd, er zitten geen externe beelden of opnames in.

## Spelen

1. Vul je naam in en kies **Nieuw spel met vrienden**.
2. Stuur de link uit de lobby rond. Wie erop klikt, doet mee. Vul lege plekken aan met computerspelers.
3. De gastheer start en houdt het tabblad open. Wie wegvalt, wordt na negen tellen door de computer vervangen en kan via dezelfde link terugkomen.

Winnen kan door alle anderen te verslaan, of door in de Zouttijd een Zeebaken vijf minuten brandend te houden. Elke paar minuten wisselt het tij: bij vloed waad je veel langzamer over de zandplaten, maar vangen fuiken vis. F1 toont de bediening.

## Techniek

- `src/sim` is de simulatie: deterministisch, tien stappen per seconde, los van beeld en netwerk. Iedere speler rekent hetzelfde spel uit, dus alleen opdrachten gaan over de lijn. Gebruik hier geen `Math.sin`, `Math.random`, `Math.hypot` of `Math.pow`; die kunnen per browser verschillen.
- `src/net` verbindt spelers: eerst rechtstreeks (WebRTC via PeerJS), anders via het doorgeefluik `api/relay.js` (WebSocket op Vercel). Verbindingen worden ruim binnen de limiet van vijf minuten ververst. Elke vijf seconden vergelijken spelers een controlegetal; bij verschil haalt een gast de stand opnieuw op.
- `src/render` tekent met three.js, `src/ui` bevat balk, lobby en stijl.

```bash
npm install
npm run dev        # lokaal spelen, inclusief doorgeefluik
npm test           # simulatie, kaarten en computerspeler
npm run build && npm run preview
node tools/online.mjs http://localhost:4173/      # twee echte browsers, wegvallen en terugkomen
node tools/bediening.mjs http://localhost:4173/   # muis, toetsen en aanraking
```
