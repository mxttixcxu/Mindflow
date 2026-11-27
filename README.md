<div align="center">
  <img src="./public/mindflow-banner.svg" alt="MindFlow — Second Brain OS" width="100%" />

  <br />
  <br />

  <p>
    <strong>Il tuo sistema operativo per lo studio potenziato dall'AI</strong><br />
    Organizza attività, esami, progetti, sessioni di focus, flashcard, simulazioni d'esame e suoni ambientali in un unico spazio minimale.
  </p>

  <p>
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&logo=react&logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
    <img src="https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite 6" />
    <img src="https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?style=flat-square&logo=tailwindcss&logoColor=white" alt="Tailwind CSS 4" />
    <img src="https://img.shields.io/badge/Express-5-000000?style=flat-square&logo=express&logoColor=white" alt="Express 5" />
    <img src="https://img.shields.io/badge/Gemini_API-AI-8B5CF6?style=flat-square&logo=googlegemini&logoColor=white" alt="Gemini API" />
  </p>
</div>

---

## Panoramica

**MindFlow** è una web app pensata per studenti universitari e autodidatti che unisce pianificazione quotidiana, metodologie di apprendimento basate su evidenze scientifiche (**Pomodoro**, **Feynman**, **Active Recall**, **Blurting**, **Retrospective Revision**) e strumenti di intelligenza artificiale tramite **Google Gemini**.

Tutti i dati dell'utente (attività, esami, progetti, cronologia delle sessioni, chat e statistiche) vengono salvati localmente nel browser con supporto completo a **export/import in formato `.sql`**, mentre il backend Express (`server.ts`) gestisce in sicurezza tutte le chiamate all'API Gemini senza esporre la chiave API al client.

---

## Funzionalità Principali

- **Brainstorming AI** — Scrivi i tuoi pensieri in linguaggio naturale (appunti sparsi, date d'esame, scadenze di progetti): l'AI li estrae e li trasforma automaticamente in attività, esami e progetti modificabili in anteprima prima di aggiungerli al piano.
- **Attività & Focus Giornaliero** — Gestione giornaliera e giorni futuri con drag-and-drop, priorità, ricerca rapida, recupero automatico delle attività scadute, avvio diretto di una sessione di studio da qualsiasi task e pulizia rapida delle completate.
- **Progetti & Esami (Grafo della Conoscenza)** — Monitoraggio di esami imminenti e cronologia voti (con supporto **CFU**, punteggi personalizzati e **30 e Lode**), stima della forza della memoria (*Memory Strength*), progetti con sotto-attività, note e diagrammi **Mermaid** generati automaticamente.
- **Calendario Integrato** — Vista mensile unificata con esami, scadenze di progetto e attività giornaliere.
- **Modalità Focus & Sessioni Guidate**
  - **Barra Focus Overlay (`Ctrl/Cmd + Shift + F`)**: nasconde la sidebar per ridurre le distrazioni, mostra l'attività attiva del giorno con spunta rapida, timer drift-proof con `+5m`, cattura rapida di distrazioni/idee e controlli audio integrati.
  - **Sessione Attiva (`/session`)**: percorso strutturato in *Process Mapping → Priming (opzionale) → Timer + Zen Mode + Parcheggio Distrazioni → Retrospettiva finale*.
- **SoundScapes & Mixer Ambientale** — 15 tracce ambientali (pioggia, camino, foresta, onde, rumore marrone, spazio, grilli, ecc.), **modalità Mixer** fino a 4 suoni combinati con volumi indipendenti, 4 preset rapidi e sleep timer (`15M / 30M / 60M`).
- **AI Coach Multimodale** — Chat in streaming con memoria del tuo contesto di studio, supporto a file (PDF, immagini, codice, testo), formule **LaTeX/KaTeX**, diagrammi **Mermaid** e analisi di trascrizioni YouTube.
- **Studio Attivo (Flashcard & Esami Simulati)** — Genera mazzi di flashcard con ripetizione spaziata o simulazioni d'esame con valutazione AI in trentesimi a partire da documenti caricati o appunti testuali.
- **Statistiche, Study DNA & Gamification** — Radar del tuo *Study DNA* (Attenzione, Memoria, Energia, Costanza, Efficienza), cronotipo, indice di rischio burnout, previsione voto basata sui voti inseriti, serie giornaliera, XP, livelli e badge sbloccabili.
- **Personalizzazione & Backup** — Tema Chiaro/Scuro, bilingue **Italiano / Inglese**, durate timer personalizzabili, profilo con avatar/nome modificabile, compressione storage e backup/ripristino `.sql`.

---

## Struttura dell'App

```text
mindflow/
├── App.tsx                       # Router principale, Layout persistente e SoundScapes globale
├── index.tsx                     # Entry point React
├── index.html                    # Template HTML, variabili tema Dark/Light e KaTeX
├── index.css                     # Configurazione Tailwind CSS v4, animazioni e scrollbar
├── server.ts                     # Backend Express + endpoint API Gemini + middleware Vite
├── types.ts                      # Interfacce TypeScript (Task, Test, Project, Session, Stats...)
├── vite.config.ts                # Configurazione Vite & Tailwind plugin
├── tsconfig.json                 # Configurazione TypeScript
├── package.json                  # Dipendenze e script npm
├── .env.example                  # Modello variabili d'ambiente (senza chiavi reali)
├── .gitignore                    # Esclusioni Git (.env.local, node_modules, dist, .DS_Store, *.sql)
│
├── context/
│   ├── AuthContext.tsx           # Autenticazione locale, profilo utente, XP, livelli e badge
│   └── StudyContext.tsx          # Stato globale, calcolo Study DNA, Timer drift-proof e Motore Audio
│
├── pages/
│   ├── Brainstorm.tsx            # Input libero -> estrazione AI di task, esami e progetti
│   ├── Tasks.tsx                 # Lista attività giornaliere/future, filtri, ricerca e drag-and-drop
│   ├── TestsProjects.tsx         # Gestione esami, voti/CFU, progetti, note e diagrammi Mermaid
│   ├── CalendarPage.tsx          # Pagina calendario mensile
│   ├── Chat.tsx                  # AI Coach multimodale con streaming SSE e cronologia sessioni
│   ├── CardStudy.tsx             # Generazione flashcard SRS ed esami simulati AI
│   ├── ActiveSession.tsx         # Sessione di studio guidata (Pomodoro, Feynman, Active Recall, Blurting)
│   ├── Stats.tsx                 # Dashboard statistiche, Study DNA radar, previsione voti e badge
│   └── Login.tsx                 # Accesso/registrazione locale e strumenti di recupero storage
│
├── components/
│   ├── Sidebar.tsx               # Navigazione laterale, stato timer/suoni, livello e streak
│   ├── FocusSessionOverlay.tsx   # Barra Focus compatta (task attivo, timer, note rapide, suoni)
│   ├── SoundScapes.tsx           # Pannello suoni ambientali, modalità Mixer, preset e sleep timer
│   ├── GlobalTimer.tsx           # Widget Pomodoro flottante con barra di progresso reale
│   ├── SettingsModal.tsx         # Impostazioni profilo, tema, lingua, timer e backup/ripristino SQL
│   ├── CalendarWidget.tsx        # Griglia calendario interattiva e vista dettaglio giornaliero
│   ├── RichText.tsx              # Rendering Markdown, formule KaTeX e blocchi Mermaid
│   ├── MermaidDiagram.tsx        # Componente rendering diagrammi Mermaid
│   ├── PageHeader.tsx            # Intestazione riutilizzabile delle pagine
│   ├── WelcomeToast.tsx          # Messaggio di benvenuto contestuale all'orario
│   └── LoadingScreen.tsx         # Schermata di caricamento iniziale
│
├── services/
│   ├── DatabaseService.ts        # Persistenza localStorage + export/import SQL + ottimizzazione spazio
│   ├── geminiService.ts          # Client frontend per gli endpoint /api/gemini/* (JSON e SSE stream)
│   └── youtubeService.ts         # Estrazione ID e trascrizioni da URL YouTube
│
├── utils/
│   ├── soundConfig.ts            # Mappatura delle 15 tracce audio, preset mix e chime Web Audio API
│   ├── dateUtils.ts              # Normalizzazione e calcoli sicuri sulle date locali
│   └── translations.ts           # Dizionario completo Italiano (IT) e Inglese (EN)
│
└── public/
    ├── mindflow-banner.svg       # Banner vettoriale con logo e scritta MindFlow
    ├── favicon.ico               # Icona del sito
    └── Sounds/                   # 15 file audio ambientali (.mp3 / .wav)
```

---

## Architettura Client-Server

- **Frontend (`React 19 + Vite 6 + Tailwind v4`)**: gestisce l'intera interfaccia, la persistenza locale su `localStorage` e il motore audio Web Audio / HTMLAudio.
- **Backend (`Express 5 + tsx` in `server.ts`)**:
  - Espone gli endpoint REST/SSE sotto `/api/gemini/*` (`brainstorm`, `flashcards`, `quiz`, `evaluate-quiz`, `chat`, `chat/stream`) e `/api/health`.
  - In sviluppo monta Vite in `middlewareMode`; in produzione serve i file statici compilati da `dist/`.

---

## Installazione e Avvio Locale

### Prerequisiti
- **Node.js 22+** (consigliato, usato anche per il caricamento nativo dei file `.env.local`)
- Una chiave API di **Google Gemini** ([Google AI Studio](https://aistudio.google.com/))

### Passaggi

1. **Clona il repository ed entra nella cartella** *(con [Git LFS](https://git-lfs.com/) installato per scaricare anche i suoni ambientali)*:
   ```bash
   git clone https://github.com/mxttixcxu/Mindflow.git
   cd Mindflow
   ```

2. **Installa le dipendenze:**
   ```bash
   npm install
   ```

3. **Configura le variabili d'ambiente:**
   Copia il file di esempio e inserisci la tua chiave Gemini:
   ```bash
   cp .env.example .env.local
   ```
   Modifica `.env.local`:
   ```env
   GEMINI_API_KEY=la_tua_chiave_api_gemini
   ```

4. **Avvia l'app in modalità sviluppo:**
   ```bash
   npm run dev
   ```
   Apri il browser su `http://localhost:3000`.

---

## Script Disponibili

| Comando | Descrizione |
| :--- | :--- |
| `npm run dev` | Avvia server Express + Vite HMR su `http://localhost:3000` |
| `npm run build` | Compila il frontend di produzione nella cartella `dist/` |
| `npm run start` | Avvia il server in modalità produzione servendo `dist/` |
| `npm run lint` | Esegue il controllo dei tipi TypeScript (`tsc --noEmit`) |

---

## Scorciatoie da Tastiera

| Scorciatoia | Azione |
| :--- | :--- |
| `Ctrl + Shift + F` / `Cmd + Shift + F` | Attiva o disattiva la **Sessione Focus** |
| `Esc` | Chiude modali, pannello suoni o esce dalla Sessione Focus |
| `Spazio` | Avvia o mette in pausa il timer nella pagina **Sessione Attiva** |
| `Ctrl + Enter` / `Cmd + Enter` | Avvia l'analisi AI nella pagina **Brainstorming** |

---

## Privacy & Dati Locali

- Non è richiesto alcun database esterno: i dati dell'account e dello studio risiedono nel `localStorage` del tuo browser.
- Dalle **Impostazioni** puoi esportare in qualsiasi momento un backup completo `.sql`, reimportarlo su un altro dispositivo o comprimere la cache degli allegati chat.
- I file `.env.local` e i backup `.sql` sono inclusi nel `.gitignore` per proteggere le tue chiavi API e i tuoi dati personali.
