# Crosslisting Assist — iPad Edition

Progressiva web app (PWA) per usare Crosslisting Assist principalmente da iPad.

## Installazione
1. Aprire `https://martinaasabbioni-source.github.io/crosslisting-mobile/` in Safari su iPad.
2. Toccare **Condividi → Aggiungi alla schermata Home**.
3. Aprire Crosslisting dalla nuova icona e continuare a usare quella versione.
4. In **Impostazioni → Backup e migrazione PC → iPad**, importare il JSON esportato da Crosslisting PC 1.8.x.

## Funzioni
- Archivio in IndexedDB con foto conservate come Blob, per superare i limiti pratici di localStorage.
- Migrazione dei dati della precedente PWA (chiave `clMobileItems`).
- Importazione di backup PC Crosslisting 1.8.x (struttura `items/cfg/loc`) e backup mobile.
- Importazione tentata da URL Vinted tramite il Worker Cloudflare esistente; Vinted può bloccare richieste esterne e non espone sempre tutti i campi.
- Scheda articolo con titolo, marca, categoria, taglia, condizione, colori, materiale, prezzo, costo, imballo, peso, località, descrizione e fino a 24 foto.
- Archivio ricercabile, duplicazione, stato venduto, stato per piattaforma e URL delle inserzioni.
- Preparazione di testi e condivisione nativa iPadOS di testo + foto (se l'app destinataria accetta quel tipo di condivisione).
- Calcolo commissioni configurabili; Hennio preimpostato con 3,99 € fissi per ordine; Swappo preimpostato con 3% + 0,50 € secondo il profilo PC configurato.
- Creazione bozza eBay tramite backend esistente se endpoint e chiave app eBay sono configurati.

## Limiti iPadOS
- L'estensione Edge del PC non può essere installata in Safari su iPad; i menu dei marketplace non possono quindi essere compilati automaticamente all'interno delle loro app native.
- La pubblicazione negli account Vinted, Wallapop, Subito, Facebook, Hennio e Swappo resta manuale attraverso le rispettive app/siti. La PWA prepara i dati e può inviare foto/testo al foglio Condividi.
- La creazione bozze eBay usa il backend/API eBay esistenti e resta subordinata a credenziali valide.
- I dati restano sul dispositivo; iCloud/Safari non sincronizzano automaticamente l'archivio con il PC. Esportare backup regolari.
- Il Worker Vinted può essere bloccato da Vinted; in quel caso si inserisce l'articolo manualmente.

## Privacy
Le foto e gli articoli vengono salvati nell'archivio locale del browser (IndexedDB). Il backup JSON comprende le fotografie codificate e le impostazioni esportate. La chiave API eBay è salvata localmente in IndexedDB; trattare i backup come dati riservati.
