# Abnahme vor dem Wechsel zu Unreal

Diese Liste führt durch alles, was der Browser-Prototyp zeigen soll. Allein genügt: Bots füllen alle Plätze.
Start: `bun install && bun run start`, dann http://localhost:3000.

## 1. Erster Eindruck (10 Minuten)
- [ ] **Harkonnen, Shock Trooper:** Die Lektionen oben links durchspielen. Fühlen sich Laufen, Jetpack und Schießen direkt an?
- [ ] Mit Q den Schild auf offenem Sand einschalten und warten. Kommt der Wurm, und ist das Auftauchen beeindruckend genug?
- [ ] **Fremen, Sandrider:** Mit Shift eine Düne hinabfahren. Macht das Gleiten Spaß?
- [ ] **Shai-Hulud:** Versteht man die Sonarsicht ohne Erklärung? Lässt sich ein Harvester finden und fressen?

## 2. Besondere Momente
- [ ] Als Commander F drücken, zum Ornithopter gehen, mit E einsteigen, fliegen und schießen.
- [ ] Als Saboteur einen Thumper setzen (F) und den Wurm zu einem Außenposten locken.
- [ ] Als Sandrider den aufgetauchten Wurm mit F greifen und mit A/D das Gleichgewicht halten.
- [ ] Als Harkonnen ins Sietch-Labyrinth eindringen und im Kern die Ladung legen (E halten).
- [ ] Einen wandernden Außenposten beobachten (nach etwa fünf Minuten).

## 3. Mit Freunden
- [ ] Privaten Raum erstellen, Link verschicken, zu zweit in verschiedenen Fraktionen spielen.
- [ ] Beim Erstellen eine kleine Runde wählen (5 bis 14 Teilnehmer). Ist sie auch zu fünft spannend?
- [ ] Seite mitten im Spiel neu laden: Man landet wieder auf dem eigenen Platz.
- [ ] Eine ganze Runde bis zur Chronik spielen. War sie zu lang, zu kurz, zu einseitig?

- [ ] Zu zweit im selben Team mit C, V, X und B Markierungen setzen. Sieht sie nur das eigene Team, und fallen sie auf?
- [ ] Am Ende das Formular ausfüllen und unter `/api/reports` nachsehen (braucht den Schlüssel `ADMIN_KEY`, siehe `docs/HOSTING.md`).

## 4. Was nur Menschen beurteilen können
Die Balance ist mit Bots eingestellt. Drei Fragen entscheiden, ob sich Unreal lohnt:
1. Will man nach einer Runde sofort noch eine spielen?
2. Ist jede der drei Seiten für sich reizvoll, auch wenn man verliert?
3. Hat der Wurm genug zu tun, und haben die anderen genug Angst vor ihm?

## Stellschrauben
Alle Werte stehen in `src/shared/config.ts`. Danach zeigt `bun run balance 80` das Kräfteverhältnis.

| Eindruck | Wert |
| :-- | :-- |
| Fremen gewinnen zu oft oder zu selten | `GOALS`, erster Wert je Spielerzahl (Außenposten): höher schwächt Fremen, sehr empfindlich |
| Harkonnen sammeln zu schnell | `ECON.harvestRate`, `GOALS`, zweiter Wert (Spice) |
| Wurm zu stark | `WORM.breachCd`, `WORM.digest` |
| Runden zu lang | `MATCH.duration`, `GOALS` |
| Laufen zu langsam | `MOVE` |

## Was erst Unreal bringt
Echte Animationen, Zerstörung, Physik, Gelände in voller Größe, Raumklang und Grafik auf Konsolenniveau. Regeln,
Zahlen, Karte und Bot-Verhalten lassen sich als Vorlage übernehmen; der Code selbst wird neu geschrieben.
