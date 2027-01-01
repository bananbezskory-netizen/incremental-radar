# Incremental Radar

Strona, która pilnuje gier z tagiem Incremental na Steamie i daje znać, gdy któraś zaczyna się wybijać.

Strona: https://bananbezskory-netizen.github.io/incremental-radar/

## Jak działa

GitHub uruchamia `.github/workflows/radar.yml` mniej więcej co 15 minut. Program czyta publiczne dane Steama (liczba graczy, nowe recenzje, rankingi, dema), ocenia gry, publikuje stronę i wysyła powiadomienia na telefon. Raz na godzinę przegląda wszystkie nowe gry, pomiędzy tym tylko nowości i gry już w ruchu.

| Sygnał | Kiedy |
| --- | --- |
| Wczesny | do 14 dni po premierze: 10 recenzji w 3 h, 30 w 24 h, 300 graczy albo czołówka sprzedaży |
| Wybija się | 20 recenzji w 3 h, 60 w 24 h albo 1500 graczy |
| Eksplozja | 300 recenzji w 24 h albo 5000 graczy |
| Starsza gra wraca | 3 razy więcej recenzji niż zwykle albo blisko 2 razy więcej graczy niż wczoraj o tej porze |
| Przed premierą | 300 graczy w demie albo czołówka list życzeń |

## Prywatność

Repozytorium jest publiczne. Dane telefonów i ustawienia leżą w gałęzi `stan` zaszyfrowane (AES-256-GCM). Klucz znają tylko sekret `RADAR_KLUCZ` i telefon właściciela. Tak samo zaszyfrowane są zgłoszenia (Issues), którymi telefon przesyła ustawienia. Program czyta tylko zgłoszenia właściciela i zaraz je zamyka.

## Sekrety

- `RADAR_KLUCZ`: wymagany do powiadomień, co najmniej 40 znaków (litery, cyfry, `-`, `_`)
- `GEMINI_API_KEY`: opcjonalny, streszczenia po polsku dla gier bez polskiego opisu

## Zmiany w programie

Program jest w gałęzi `dane` (to gałąź domyślna, z niej rusza harmonogram), a wyniki sprawdzeń w gałęzi `stan`. Kod jest w `src`, a GitHub uruchamia gotowy plik `program/radar.mjs`. Po zmianie: `npm install`, potem `npm run build`.
