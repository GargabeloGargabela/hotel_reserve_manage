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
    └── storage.test.js              # Storage, sync, service worker, access-control tests
```

### Data flow

1. On startup the app loads state from **IndexedDB**, falling back to **localStorage**.
2. After sign-in, `checkAccess()` verifies the user is the owner or appears on the allow-list.
3. The local state is then **merged** with the Firestore document `workspaces/temo_main`. Items that exist on only one side are kept, and conflicts are resolved in favor of the most recently updated side (`meta.updatedAt`).
4. Every change is saved locally first, then written to Firestore (if signed in and the document is within the size limit) and to the optional linked backup file.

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

The owner manages the allow-list from **Settings → Access Control**, which is visible only to the owner.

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

1. Open the app and sign in with the owner account.
2. Go to **Settings → Access Control** and add team members' Google emails.
3. Install the PWA from the browser (*Install app* in Chrome or Edge, or *Add to Home Screen* on mobile).

**Releasing updates:** increment `CACHE_NAME` in `sw.js` for every release so clients discard stale caches. The service worker is network-first, so online users receive new files on their next load.

---

## Testing

```bash
npm test
```

The suite uses the built-in Node test runner (`node:test`) with no external dependencies. Browser-only code (`storage.js`, `sw.js`) is executed inside a Node `vm` sandbox with stubbed browser APIs.

Coverage includes:

- Commission splitting, cancelled bookings, refunds, rounding, and negative margins
- Supplier ledger and rep payout calculations
- Customer aggregation and name/phone normalization
- Local persistence, legacy-data normalization, and cloud merge behavior
- Prevention of demo-data uploads and oversized cloud writes
- Time-zone-correct date handling (Africa/Cairo)
- Service worker update strategy and asset integrity
- Access-control logic and a static check of the Firestore rules

Firestore rules are checked statically only. Verify them with the Firebase **Rules Playground** or the Firebase Emulator Suite before relying on them in production.

---

## Data and Backups

- **Local storage:** IndexedDB with a localStorage fallback. The app requests persistent storage to reduce the risk of browser eviction.
- **Manual backup:** download a full JSON backup from Settings. Restoring a backup normalizes missing fields automatically.
- **Linked file (Chrome/Edge desktop):** link a JSON file for automatic saving on every change.
- **Reminder:** a banner appears if no backup has been taken in seven days.
- **Cloud:** application data is stored in one Firestore document. Keep the company logo small, because Firestore limits documents to 1 MB and the app skips cloud writes above roughly 900,000 characters.

---

## Known Limitations

- **Deletions do not propagate between devices.** Because sync merges by item ID, an item deleted on one device can reappear after another device syncs. Fully resolving this requires per-record documents or tombstones.
- **Single-document storage.** All data lives in one Firestore document, which bounds total data size and means concurrent edits are merged rather than applied transactionally.
- **Signing out does not clear local data.** Avoid sharing one browser profile between users.
- **Payments cannot be edited in place.** Delete the incorrect payment and record a new one.
- **Single currency** (EGP) and Egyptian phone-number normalization (other international numbers are preserved unchanged).
- **Placeholder icons.** Replace the files in `icons/` with your own branding.
