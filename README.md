# Masayef Pro

An offline-first Progressive Web App (PWA) for managing hotel and resort bookings, sales commissions, supplier ledgers, and customer follow-up. Built for small travel agencies that sell hotel stays on behalf of contracted suppliers and need accurate, per-booking financial tracking across several payment channels.

The interface is in Arabic (RTL). The application runs entirely in the browser with no build step, stores data locally, and optionally synchronizes to Firebase Cloud Firestore behind Google Sign-In.

---

## Table of Contents

- [Features](#features)
- [Architecture](#architecture)
- [Financial Model](#financial-model)
- [Authentication and Access Control](#authentication-and-access-control)
- [Getting Started](#getting-started)
- [Deployment](#deployment)
- [Testing](#testing)
- [Data and Backups](#data-and-backups)
- [Known Limitations](#known-limitations)

---

## Features

| Area | Capabilities |
| --- | --- |
| **Dashboard** | Total sales, owner profit, supplier balances, sales-team commissions, collection by channel, upcoming check-ins |
| **Bookings** | Create, edit, and filter bookings; record multiple payments per booking; view and delete individual payments; printable PDF receipt; WhatsApp summary |
| **Hotels** | Maintain a hotel/resort directory with a default supplier per hotel |
| **Suppliers** | Per-supplier ledger: cost due, customer payments sent directly to the supplier, owner transfers, recoveries, and net balance |
| **Sales Team** | Per-rep commission rate, earned vs. paid-out commission, payout history, overpayment detection |
| **Customers** | Aggregated customer list (deduplicated by phone number or normalized name), CSV export, personalized WhatsApp campaigns |
| **Settings** | Company profile and logo (shown on receipts), backups, file-linked autosave, owner-only access management |
| **Offline** | Fully usable without a connection; Firestore sync resumes when online |

---

## Architecture

The project is plain HTML, CSS, and JavaScript. There is no bundler or framework.

```text
masayef-pro/
├── index.html                       # App shell and modal markup
├── manifest.json                    # PWA manifest
├── sw.js                            # Service worker (network-first with offline fallback)
├── firebase.json                    # Hosting and Firestore rules configuration
├── firestore.rules                  # Firestore security rules
├── package.json                     # Test script
├── icons/                           # PWA icons (placeholders; replace with your logo)
├── css/
│   └── styles.css                   # Desktop sidebar, mobile bottom navigation, print styles
├── js/
│   ├── storage.js                   # Persistence, sync, merge logic, access checks
│   ├── finance.js                   # Pure financial calculations (no DOM access)
│   ├── ui.js                        # Rendering of all screens, modals, receipts
│   ├── app.js                       # Event bindings, authentication flow, bootstrap
│   └── storage-firebase.example.js  # Legacy reference sample (not loaded)
└── tests/
    ├── finance.test.js              # Core calculation tests
    ├── finance.edge.test.js         # Edge cases and regression tests
    ├── storage.test.js              # Storage, service worker, access-control, demo/isolation tests
    └── sync.test.js                 # Cloud sync v2 and migration tests (in-memory fake Firestore)
```

### Data flow

1. On startup the app loads state from **IndexedDB**, falling back to **localStorage**.
2. After sign-in, `checkAccess()` verifies the user is the owner or appears on the allow-list.
3. `ensureSchema()` checks the marker `workspaces/{id}/meta/main`. If the workspace is still in the legacy single-document format, the **owner's** first sign-in runs a non-destructive migration (see below). Non-owners are asked to wait for the owner to open the app once.
4. The app then attaches one real-time listener per collection. On the first server snapshot each record is reconciled: the larger `_u` timestamp wins, remote-only records are added, and local-only records are either pushed (created offline) or removed (known to have been deleted elsewhere, tracked via a persisted list of synced ids).
5. Every change is saved locally first. A diff against an in-memory mirror then uploads only the changed records and deletes the removed ones (batches of at most 400 operations). Cloud writes are not awaited, so the UI never hangs offline; Firestore's offline queue delivers them later.

### Cloud data model (v2)

```
workspaces/{workspaceId}                    legacy v1 blob (kept read-only as a backup)
workspaces/{workspaceId}/bookings/{id}      one document per record
                         suppliers, salesReps, hotels, settlements, payouts, extraCustomers
workspaces/{workspaceId}/payments/{id}       payments are separate documents ({bookingId, ...}) so two devices adding payments to one booking never overwrite each other
workspaces/{workspaceId}/meta/settings      company settings
workspaces/{workspaceId}/meta/access        { owner, allowed[] } allow-list for this workspace
workspaces/{workspaceId}/meta/main          { schemaVersion, migratedAt, counts } written last by the migration
directory/{workspaceId}                     { name, members[] } index so each user finds their company; written by the owner only
config/access                               legacy allow-list, mirrored during the transition
```

The current company lives in workspace `temo_main`. Each record carries `_u` (last-update time). This removes the 1 MB total-size ceiling and makes deletions propagate between devices.

### Multiple companies

Each company is an independent workspace: its own records, settings and email allow-list. Nothing is shared between workspaces, and the rules scope every path by `{wid}`.

- **Owner page → Companies:** create a company (name + manager email(s)), open any company, and edit a company's manager emails. The owner (`OWNER_EMAIL`) has access to every company.
- **Managers** sign in and are taken straight to their own company; they never see other companies. They cannot change the allow-list.
- **Isolation on a device:** local data is tagged with its workspace. Opening a different company wipes the local copy of the previous one before loading, so data can never be mixed or uploaded into the wrong company (the cloud copy is the source of truth).
- **Finding a company:** at sign-in a non-owner queries `directory` for their email. The legacy first-company allow-list still works as a fallback during the transition.

### Migration safety

- Runs only for the owner, once, and is idempotent.
- Never modifies or deletes the legacy document; the rules make it read-only.
- Copies the allow-list, then all records, then verifies every record exists in the cloud, and only then writes `meta/main`.
- Rollback: deploy the previous hosting version. The legacy document is still intact.

### Core modules

- **`finance.js`** contains pure functions (`getBookingFinancials`, `getSupplierSummary`, `getRepSummary`, `getChannelTotals`, `getAggregatedCustomers`). They accept an optional state argument, which keeps them unit-testable in Node.
- **`storage.js`** owns persistence, `normalizeState()` (repairs incomplete or legacy data), `mergeStates()`, and the access-control helpers.

---

## Financial Model

All amounts are in Egyptian pounds (EGP).

**Commission** per booking = `sell price − cost price`.

- **Owner-sold booking:** the owner keeps 100% of the commission.
- **Rep-sold booking:** the rep receives `rate%` (default 50%), and the owner keeps the remainder. The rate is **snapshotted on the booking** when the seller is chosen, so later changes to a rep's rate do not alter historical commissions.
- **Cancelled booking:** no commission and no supplier cost. Any payments already collected appear as **refund due** on the booking.

**Payment channels**

| Channel | Meaning |
| --- | --- |
| `owner_instapay` | Received by the owner through InstaPay |
| `owner_wallet` | Received by the owner through a mobile wallet |
| `owner_cash` | Cash held by the owner |
| `direct_supplier_bank` | Customer paid the supplier directly by bank transfer |

**Supplier net balance**

```text
net = total cost due
    − customer payments sent directly to the supplier
    − owner transfers to the supplier
    + amounts recovered from the supplier
```

A positive balance means the owner owes the supplier. A negative balance means the supplier holds money that belongs to the owner. Direct supplier payments on cancelled bookings are included, because that money remains with the supplier until refunded.

**Validation:** the UI rejects customer payments larger than the remaining balance and commission payouts larger than the remaining commission.

---

## Authentication and Access Control

Sign-in uses **Google Authentication**. Access is restricted to:

1. The **owner**, identified by the email in `OWNER_EMAIL` (`js/storage.js`) and in `firestore.rules`.
2. Any email listed in the Firestore document `config/access` (`{ owner, allowed: [...] }`).

The owner manages each company's manager emails from **Settings → Companies** (and the current company's list from **Settings → Access Control**). Both are visible only to the owner. Exported CSV cells and image sources are sanitized, and all dynamic HTML attributes are escaped.

> **Security note:** client-side checks only provide user feedback. Enforcement happens in `firestore.rules`, which requires a verified email, grants read/write on `workspaces/*` only to allowed users, restricts writes to `config/access` to the owner, and denies every other path. Always deploy the rules before sharing the app.

To change the owner, update both `OWNER_EMAIL` in `js/storage.js` and the email in `firestore.rules`.

---

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) 18 or later (for tests and the local server)
- A Firebase project with **Firestore** and **Authentication (Google provider)** enabled
- [Firebase CLI](https://firebase.google.com/docs/cli): `npm install -g firebase-tools`

### Configure Firebase

1. In the Firebase console, create a project and enable **Google** under *Authentication → Sign-in method*.
2. Create a **Firestore** database in production mode.
3. Add your hosting domain (for example `your-project.web.app`) to *Authentication → Settings → Authorized domains*.
4. Replace the `firebaseConfig` object in `js/storage.js` with the values from *Project settings → Your apps*.
5. Set your owner email in `js/storage.js` (`OWNER_EMAIL`) and `firestore.rules`.

### Run locally

```bash
npx serve .
```

Open the printed URL. Without Firebase libraries or sign-in, the app runs in local-only mode with demonstration data.

---

## Deployment

```bash
firebase login
firebase use --add            # select your Firebase project

# Deploy security rules first
firebase deploy --only firestore:rules

# Then deploy the app
firebase deploy --only hosting
```

After deploying:

1. Open the app and sign in with the owner account. The first owner sign-in migrates the data automatically; confirm it in **Settings → Workspace and Backups**.
2. Go to **Settings → Companies** to create further companies and add each manager's Google email, or **Access Control** for the current company.
3. Install the PWA from the browser (*Install app* in Chrome or Edge, or *Add to Home Screen* on mobile).

**Releasing updates:** increment `CACHE_NAME` in `sw.js` for every release so clients discard stale caches. The service worker is network-first, so online users receive new files on their next load.

---

## Testing

```bash
npm test
```

109 tests, no dependencies. The suite uses the built-in Node test runner (`node:test`) with no external dependencies. Browser-only code (`storage.js`, `sw.js`) is executed inside a Node `vm` sandbox with stubbed browser APIs.

Coverage includes:

- Commission splitting, cancelled bookings, refunds, rounding, and negative margins
- Supplier ledger and rep payout calculations
- Customer aggregation and name/phone normalization
- Local persistence and legacy-data normalization
- Cloud sync v2 against a fake Firestore: migration (idempotent, verified, non-destructive), per-record push, deletes, offline reconcile, batching
- Prevention of demo-data uploads and oversized settings writes
- Time-zone-correct date handling (Africa/Cairo)
- Service worker update strategy and asset integrity
- Access-control logic and a static check of the Firestore rules

`npm test` checks the Firestore rules statically only. The real rules tests run on the Firebase Emulator:

```bash
npm install            # once: installs the emulator test tooling (dev dependencies)
npm run test:rules     # needs Java 11+ installed; the first run downloads the Firestore emulator
```

`tests/rules/firestore.rules.test.js` covers: anonymous and unverified users, strangers, the owner, a manager of company A versus company B (data isolation), the `directory` query, the read-only legacy document, the transition fallback to `config/access`, and the catch-all deny. Run it before every rules deployment.

---

## Data and Backups

- **Local storage:** IndexedDB with a localStorage fallback. The app requests persistent storage to reduce the risk of browser eviction.
- **Manual backup:** download a full JSON backup from Settings. Restoring a backup normalizes missing fields automatically.
- **Linked file (Chrome/Edge desktop):** link a JSON file for automatic saving on every change.
- **Reminder:** a banner appears if no backup has been taken in seven days.
- **Cloud:** one Firestore document per record. Only the settings document (which holds the logo) is size-limited: keep the logo small, because the app skips cloud writes above roughly 900,000 characters.
- **Cloud backup:** the owner page can download a full backup read fresh from the cloud. Also enable Firestore scheduled backups or Point-in-time recovery in the Firebase console.

---

## Known Limitations

- **Conflicts are per record, last-writer-wins.** Two devices editing the same booking offline resolve by the newest `_u` (including nested payments).
- **Switching company reloads the app** and re-downloads that company's data from the cloud (switching offline is not supported).
- **Importing a backup is a restore:** records missing from the imported file are deleted from the cloud workspace as well.
- **Transition code.** The legacy `config/access` mirror and the legacy-document rule should be removed once all clients have migrated.
- **Payments cannot be edited in place.** Delete the incorrect payment and record a new one.
- **Rules are untested against a live emulator.** Verify with the Rules Playground or Emulator Suite, in particular the `directory` query (`email in resource.data.members`) with a real manager account.
- **Single currency** (EGP) and Egyptian phone-number normalization (other international numbers are preserved unchanged).
- **Placeholder icons.** Replace the files in `icons/` with your own branding.
