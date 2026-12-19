Masayef Pro — Operations & Firebase Deployment Guide
A Progressive Web App (PWA) for managing resort and hotel reservations, calculating sales team commissions (50/50 split or 100% to the Tourism Company Manager), and tracking contractor accounts and payment channels (InstaPay, mobile wallet, cash, or direct bank transfer to the contractor).
---
1. Project Architecture
The application follows a modular, offline-ready web architecture designed for seamless desktop and mobile operation.
```text
masayef-pro/
├── index.html                      # Main application interface and modal dialogs
├── manifest.json                   # PWA installation settings for mobile and desktop
├── sw.js                           # Service Worker for offline functionality
├── firebase.json                   # Pre-configured settings for Firebase Hosting
├── package.json                    # Defines the npm test command
├── css/
│   └── styles.css                  # Styling (Desktop Sidebar + Mobile Bottom Nav + Print PDF)
├── js/
│   ├── storage.js                  # Current local storage (IndexedDB + backups)
│   ├── storage-firebase.example.js # Ready-to-use template for Firebase Firestore offline sync
│   ├── finance.js                  # Engine for commission and contractor balance calculations
│   ├── ui.js                       # Renders screens, invoices, and WhatsApp campaigns
│   └── app.js                      # Application bootstrap and Service Worker registration
└── tests/
    └── finance.test.js             # 8 automated tests for financial calculation logic
```
---
2. Firebase Integration Tiers (Step-by-Step)
There are two deployment tiers depending on whether you need local-only storage or real-time cloud synchronization across devices.
Tier A: Firebase Hosting Only (Local Storage per Device)
No code modifications required: The `firebase.json` configuration file is already included and ready.
Key Advantage: The Tourism Company Manager receives a direct link (`https://your-app.web.app`), opens it on an Android phone or laptop, and clicks Install. The platform then operates offline just like a native mobile app or desktop program.
Tier B: Cloud Data Sync via Firebase Firestore (with Offline Support)
Use this tier if data needs to synchronize between the Tourism Company Manager’s mobile phone, laptop, and the sales team.
Logo Size Limit: Firestore enforces a `1 MB` maximum per document. When uploading the company logo, keep the image lightweight (under `200 KB`).
Add Firebase Libraries in `index.html`: Immediately before `<script src="js/storage.js" defer></script>`, add the following scripts:
```html
   <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-app-compat.js"></script>
   <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-auth-compat.js"></script>
   <script src="https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore-compat.js"></script>
   ```
Update `js/storage.js`: Apply the template provided in `js/storage-firebase.example.js`, insert your project credentials into `firebaseConfig`, and call `saveStateToFirebase(state)` inside `saveState()` and `loadStateFromFirebase()` inside `loadState()`.
Update `sw.js`: Add the Firebase library URLs to the `ASSETS` array (or rely on browser caching) so the application continues to open without an active internet connection.
---
3. Creating the Firebase Project & Deploying via CLI
Step 1: Set Up the Project in the Firebase Console
Navigate to `console.firebase.google.com` and sign in with your Google account.
Click Create a project and enter a project name (e.g., `masayef-pro`).
If using Cloud Sync (Tier B), complete these three additional settings:
Go to Build → Firestore Database, click Create database, and select Production mode.
Go to Authentication → Sign-in method, enable Email/Password, and create an email and password for the Tourism Company Manager.
Open Project Settings and copy the `firebaseConfig` object.
Step 2: Install Firebase Tools & Deploy via Command Prompt (CMD)
Ensure Node.js is installed on your machine. Open Command Prompt inside the `masayef-pro` directory and run the following commands in order:
```bash
# 1. Install Firebase CLI globally (run once per machine)
npm install -g firebase-tools

# 2. Authenticate with your Google account
firebase login

# 3. Link the project folder (select Hosting, then Use an existing project)
firebase use --add

# 4. Deploy the application to the web
firebase deploy
```
Once deployment finishes, the terminal will output a live URL such as: `Hosting URL: https://masayef-pro.web.app`
---
4. Firestore Security Rules
> **Critical for Client Data Protection:** In the Firebase Console, open **Firestore Database → Rules** and apply the following ruleset so that only authenticated accounts (such as the Tourism Company Manager) can read or modify workspace records.
```javascript
rules_version = '2';
service cloud.firestore {
  match /databases/{database}/documents {
    match /workspaces/{docId} {
      allow read, write: if request.auth != null;
    }
  }
}
```
---
5. Running Tests & Local Preview
Verify commission math and preview the interface locally before deploying updates:
```bash
# Run automated test suite (8 tests for commissions and contractor settlements)
npm test

# Serve the application locally prior to deployment
npx serve .
```
---
6. Installation Guide for the Tourism Company Manager
Platform	Browser	Installation Steps
Laptop / Desktop	Chrome / Edge	Open the live `web.app` link and click the Install icon inside the browser address bar.
Android Mobile	Chrome	Open the live link, tap the menu icon (three dots), and select Install App.
