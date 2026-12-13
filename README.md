# 4DLabs & Web3 Project Hub

A multi-project Web3 daily check-in, Chrome profile organizer, score tracker, and reminder dashboard designed for **local execution**, **Render** (Python FastAPI backend), and **Firebase** (Hosting + Google Auth + Firestore), publicly visible with a strict **3-user Gmail allowlist**.

---

## 1. Firebase Setup (Once)
1. Go to [Firebase Console](https://console.firebase.google.com/) and create a project.
2. Enable **Authentication → Sign-in method → Google**.
3. Enable **Firestore Database** (Production mode).
4. In **Project Settings → General → Your Apps**, register a **Web App** and copy its config into `frontend/.env.local` (start from `frontend/.env.example`).
5. In **Project Settings → Service Accounts**, click **Generate new private key** and save it as `backend/serviceAccountKey.json` (for local runs).
6. Edit `frontend/firestore.rules` and replace the 3 placeholder emails with yours and your 2 friends' Gmail addresses.

---

## 2. Backend Setup (Local + Render)

### Run Locally
1. Copy `backend/.env.example` to `backend/.env` and fill in:
   - `ALLOWED_EMAILS=you@gmail.com,friend1@gmail.com,friend2@gmail.com`
   - `MASTER_ENCRYPTION_KEY=<32+ char random secret>`
   - `CORS_ORIGINS=http://localhost:3000,https://your-project.web.app`
2. Install dependencies & start FastAPI:
   ```powershell
   cd E:\4dlabs-hub\backend
   python -m pip install -r requirements.txt
   uvicorn main:app --reload --port 8000
   ```

### Deploy Backend to Render
1. Push this repo to GitHub (`.gitignore` excludes `.env` and `serviceAccountKey.json`).
2. In Render: **New → Blueprint** (uses `backend/render.yaml`) or **New → Web Service** (`rootDir: backend`, build: `pip install -r requirements.txt`, start: `uvicorn main:app --host 0.0.0.0 --port $PORT`).
3. Set Render Environment Variables:
   - `ALLOWED_EMAILS`: your 3 comma-separated Gmail addresses
   - `MASTER_ENCRYPTION_KEY`: random 32+ char secret
   - `FIREBASE_SERVICE_ACCOUNT_JSON`: paste the full contents of `serviceAccountKey.json` as one JSON string
   - `CORS_ORIGINS`: `https://<your-firebase-project>.web.app,https://<your-firebase-project>.firebaseapp.com,http://localhost:3000`
   - `CRON_SECRET`: random secret for `/api/cron/reminders`
   - `REMINDER_DISCORD_WEBHOOK_URL`: *(optional)* Discord webhook for daily pending alerts

---

## 3. Frontend Setup (Local + Firebase Hosting)

### Run Locally
```powershell
cd E:\4dlabs-hub\frontend
npm install
npm run dev
```
Open `http://localhost:3000` (or double-click `start_local.bat` from `E:\4dlabs-hub` after configuring `.env` and `.env.local`).

### Deploy Frontend to Firebase Hosting
1. Set `NEXT_PUBLIC_API_URL` in `frontend/.env.local` to your Render URL (`https://your-service.onrender.com`).
2. Build static export & deploy:
   ```powershell
   cd E:\4dlabs-hub\frontend
   npm run build
   npx firebase-tools login
   npx firebase-tools use <your-firebase-project-id>
   npx firebase-tools deploy --only hosting,firestore:rules
   ```

---

## 4. Daily Workflow
1. Open the website and click **Continue with Google**.
2. Open **4DLabs** → click **Import Chrome CSV** → select `E:\Account Management\Chrome-Profiles.csv` (and optionally `MetaMask-Addresses.csv`, `Discord-Accounts.csv`, `X-Accounts.csv`).
3. Click any profile row to inspect/edit **Email, Profile Name, Discord, Twitter/X, MetaMask ID, Phantom ID**, and paste the **Hidden Private Key** (stored AES-256-GCM encrypted, write-only).
4. Click **Buzz All** to run Asia (`ASN`) daily check-ins across all pending accounts without duplicates, updating each account's **Score** and **Streak**.
