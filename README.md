<div align="center">
  <img src="./public/icon-192.png" alt="BrokeWall icon" width="88" height="88" />
  <h1>BrokeWall</h1>
  <p>
    <strong>Another BROKE in the WALLet</strong><br />
    <sub>Private, offline-first personal finance &amp; bank statement tracker PWA · Designed for one-handed mobile use · Zero backend · Italian UI</sub>
  </p>
  <p>
    <a href="https://aimnana.github.io/brokewall-pwa/">
      <img src="https://img.shields.io/badge/Open_PWA-GitHub_Pages-c2410c?style=for-the-badge&logo=googlechrome&logoColor=white" alt="Open PWA on GitHub Pages" />
    </a>
    <img src="https://img.shields.io/badge/Offline_First-IndexedDB-f59e0b?style=for-the-badge" alt="Offline-First IndexedDB" />
    <img src="https://img.shields.io/badge/Encryption-AES--GCM_256-8b5cf6?style=for-the-badge" alt="AES-GCM 256 Encryption" />
    <img src="https://img.shields.io/badge/UI-Italiano-059669?style=for-the-badge" alt="UI in Italian" />
  </p>
  <p>
    <a href="https://github.com/aimNana/brokewall-pwa/issues/new?title=Request%3A%20English%20UI%20translation&body=Hi!%20I%20would%20love%20to%20use%20BrokeWall%20with%20an%20English%20UI.">
      <img src="https://img.shields.io/badge/English_UI%3F-Request_Translation-f59e0b?style=flat-square&logo=github&logoColor=white" alt="Request English UI translation via GitHub Issue" />
    </a>
  </p>
</div>

---

## Overview

**BrokeWall** (*Another BROKE in the WALLet*) lets you track how much you spend, earn, and save in a few taps — by importing bank or prepaid card statements alongside quick manual entries, with zero accounts, subscriptions, or external servers.

All financial data stays strictly on your own device in **IndexedDB** (with optional client-side **AES-GCM 256-bit** encryption), while automatic matching rules sort incoming transactions into customizable categories and subcategories.

---

## Preview

> All screenshots below use only the built-in synthetic sample CSVs.

<table align="center">
  <tr>
    <td align="center" width="25%">
      <img src="./.github/assets/home.png" alt="Home dashboard with period summary and category donut chart" width="185" /><br />
      <sub><strong>Dashboard &amp; Charts</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./.github/assets/import.png" alt="Direct statement import preview with auto-categorization and transfer detection" width="185" /><br />
      <sub><strong>Statement Import</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./.github/assets/movements.png" alt="Uncategorized queue with batch selection and smart grouping" width="185" /><br />
      <sub><strong>Da categorizzare</strong></sub>
    </td>
    <td align="center" width="25%">
      <img src="./.github/assets/analysis.png" alt="Income breakdown, annual summary, and extra analytics" width="185" /><br />
      <sub><strong>Income &amp; Analytics</strong></sub>
    </td>
  </tr>
</table>

---

## Key Features

| Area | What it does |
| :--- | :--- |
| **Dashboard &amp; Dual Theme** | Key figures upfront (**Spent**, **Income**, **Balance**, and **Savings %**), **Terracotta &amp; Oro** (dark) and **Crema Chiara** (light/auto) themes, switchable **Doughnut** or **Horizontal Bar** chart, drill-down from macrocategory → subcategory → individual transactions, and instant navigation across **Week** (Monday start), **Month**, **Year**, or **Custom Date Range**. |
| **Fast Manual Entry (`+`)** | Add expenses or income in seconds — supports inline name + amount parsing (e.g. `Just Eat - 15`), today's date by default, automatic rule suggestions, and quick equal expense splitting (`÷ 2`, `÷ 3`, `÷ 4`). |
| **Statement Import (CSV, Excel, PDF)** | **100% client-side** import of Italian-formatted CSV (`;`, `1.234,56`, `DD/MM/YYYY`, `Windows-1252`/`UTF-8`), `.xlsx`/`.xls` workbooks, and text-based bank PDFs (including two-column Debit/Credit layouts with `esercente` detail lines). Includes auto-detected visual column mapping, saved account/card profiles, deduplication, and 1-tap import undo. |
| **Smart Rules &amp; Triage Queue** | Case-insensitive keyword rules strip noisy bank codes and numbers automatically, with reorderable priorities and retroactive matching. Unrecognized rows land in **Da categorizzare**, where similar descriptions within a `10 €` spread are visually grouped together and expandable individually. |
| **On-the-Fly Categories** | Fully editable expense and income categories/subcategories with consistent colors across the entire app, creatable directly from manual entry, triage, or even mid-import preview. Incremental preset updates deliver new default categories safely without overwriting user edits. |
| **Transfers, Splits &amp; Reimbursements** | Flags internal transfers/top-ups (`giroconti`) to mark as ignored without distorting totals, lets you split one transaction across multiple categories, and detects incoming reimbursements matching shared expenses. |
| **Separate Savings Space** | Dedicated **Conto Risparmi** widget right on the Home screen to track deposits, withdrawals, or direct balance updates on a separate savings account without distorting monthly spending/income totals. |
| **Non-Intrusive Extra Analytics** | Dedicated **Analisi** tabs for **Income**, **Year-over-Month** totals and category monthly averages, plus an **Extra** section for optional monthly **Budgets**, **Fixed vs. Variable recurring expenses**, and **Period-over-Period comparison**. |

---

## Privacy, Security &amp; Backup

- **Zero Backend, Zero Telemetry:** No external API calls ever receive your transactions, descriptions, or balances — everything runs locally in your browser.
- **Optional AES-GCM 256-Bit Vault:** Lock the app with a PIN or passphrase using Web Crypto PBKDF2 key derivation, wiping plaintext IndexedDB tables while encrypted and auto-locking in the background.
- **Portable Backups:** Export and restore all transactions, categories, rules, and column profiles as `.json` (plain or password-encrypted), with an optional monthly reminder banner.

---

## Tech Stack &amp; Local Development

- **Stack:** React 19, TypeScript 5.8, Vite 6, Tailwind CSS v4, Dexie.js (IndexedDB), Chart.js (`react-chartjs-2`), PapaParse, SheetJS (`xlsx`), PDF.js (`pdfjs-dist`), `vite-plugin-pwa` (Workbox), `lucide-react`, Vitest.

```bash
# Install dependencies
npm install

# Start local development server
npm run dev

# Run unit and IndexedDB integration tests
npm test

# Build the production PWA bundle (includes TypeScript check)
npm run build
```

GitHub Pages deployment runs automatically on every push to `main` via GitHub Actions ([`.github/workflows/deploy.yml`](./.github/workflows/deploy.yml)).

---

## Installing as a PWA

1. Open **[https://aimnana.github.io/brokewall-pwa/](https://aimnana.github.io/brokewall-pwa/)** on Android (Chrome) or Desktop.
2. Tap **Installa** under **Altro** (or use **Chrome Menu ⋮ → Install app / Add to Home Screen**).
3. Once cached, the app launches standalone and works **offline**.
