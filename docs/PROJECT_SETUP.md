# Initial project setup

This guide describes the current MediFind baseline: a Django REST API, an Expo application for web and mobile, and project documentation. It is an onboarding guide for this repository, not a second generated starter tree.

## Technology

- **Backend:** Python, Django 5.2, Django REST Framework, JWT authentication, and PostgreSQL.
- **Frontend:** TypeScript, React Native, Expo SDK 57, and Expo Router. The same app runs on Android, iOS, and web.
- **Private files:** prescription uploads are stored by the backend outside public static URLs.
- **Database:** PostgreSQL is required. Local settings use `backend/.env`; an optional PostgreSQL URL can be configured there.

## Repository layout

```text
.
|-- backend/
|   |-- accounts/          # Customer accounts and authentication
|   |-- administration/    # Staff review and pharmacy administration
|   |-- config/            # Django settings, URL routing, ASGI, and WSGI
|   |-- customer_data/     # Customer orders and prescriptions
|   |-- pharmacies/        # Pharmacy catalog, inventory, and stock updates
|   |-- riders/            # Rider applications and delivery workflows
|   |-- templates/         # Django admin and email templates
|   |-- manage.py
|   |-- requirements.txt
|   `-- README.md          # Backend setup and API notes
|-- database/              # Reserved for database planning and data assets
|-- docs/                  # Setup, milestone, feature, validation, and team guides
|-- frontend/
|   |-- assets/            # Brand images, fonts, and SVG icons
|   |-- src/
|   |   |-- app/           # Expo Router screens and navigation
|   |   |-- api/           # API and device integrations
|   |   |-- components/    # Shared UI components
|   |   |-- data/          # Catalog and reference data
|   |   |-- domain/        # Cart and stock rules
|   |   |-- features/      # Pharmacy, rider, and staff workflows
|   |   |-- services/      # App services
|   |   |-- state/         # Session and workflow state
|   |   `-- styles/        # Shared visual styles
|   |-- tests/             # Frontend workflow checks
|   |-- package.json
|   `-- app.json
|-- sample_screens/        # Original design references
|-- Start MediFind Local.cmd
|-- Start Customer Website.cmd
`-- Start Mobile App.cmd
```

## Local setup

Use the environment files in this checkout when they already exist. They hold local connection settings and must not be overwritten or committed. For a fresh clone, create the backend and frontend `.env` files from their examples as described below, only when the matching file is absent.

### Backend

1. Install Python and PostgreSQL. Create a PostgreSQL database and user for MediFind.
2. In `backend/`, create and activate a virtual environment, then install the declared project requirements:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   ```

3. If `backend/.env` does not exist, copy `backend/.env.example` to it. Set `DJANGO_SECRET_KEY`, the local `DB_*` values, and any needed allowed hosts or browser origins. An optional PostgreSQL connection URL can be set as `SUPABASE_DB_URL`; it takes precedence over `DB_*`.
4. Create the private prescription-encryption key once, before starting the API. Keep `backend/.local/prescription-encryption.keys` backed up in a restricted location; losing it makes encrypted prescription data unreadable. Never commit or paste the key into tickets or chat.

   ```powershell
   New-Item -ItemType Directory -Force .local | Out-Null
   python -c "from cryptography.fernet import Fernet; from pathlib import Path; Path('.local/prescription-encryption.keys').write_text(Fernet.generate_key().decode('ascii') + '\n', encoding='ascii')"
   ```

   Deployments can instead set `PRESCRIPTION_ENCRYPTION_KEYS` through a secret manager. For key rotation, configure the new key first and retain old keys after it in the comma-separated list until all stored data has been re-encrypted.

5. Apply migrations and start the API from `backend/`:

   ```powershell
   python manage.py migrate
   python manage.py runserver 0.0.0.0:8001
   ```

### Frontend

1. In `frontend/`, install dependencies from the lockfile:

   ```powershell
   npm ci
   ```

2. If needed, copy `frontend/.env.example` to `frontend/.env` and set an API URL/port override. Keep the public support email and phone current; these values are included in the frontend build. Restart Expo after changing API or support settings.
3. Start Expo with `npm start`; use `npm run web` for the browser target.

## Prescription privacy and status updates

Prescription JSON, original filenames, pharmacist review notes, and pharmacy audit details are encrypted before they are written to PostgreSQL. Uploaded prescription files are encrypted in private storage and decrypted only through the authenticated file endpoints. After setting and backing up the encryption key, apply migrations, then use `python manage.py encrypt_prescription_data --dry-run` to count existing rows before running `python manage.py encrypt_prescription_data`. The conversion keeps plaintext legacy records readable until each row or file is converted.

Customers see order and prescription status updates in the signed-in **Updates** page. The app refreshes the inbox every 20 seconds while open; this is in-app polling, not push, SMS, or email delivery.

Catalog performance acceptance steps are in [`PERFORMANCE_ACCEPTANCE.md`](PERFORMANCE_ACCEPTANCE.md).

### Start both locally

From the project root, run `Start MediFind Local.cmd`. It starts Django on port `8001` and Expo on port `8081`. For the browser target, run `Start Customer Website.cmd`. For phone testing, run `Start Mobile App.cmd`; keep the phone and computer on the same Wi-Fi network and scan Expo's QR code with a compatible Expo Go version or a development build.

## Documentation map

- `backend/README.md` covers backend configuration, API routes, database setup, and private prescription files.
- `docs/MILESTONE_*.md` records the checkout, orders, prescriptions, profile, and API integration milestones.
- Feature guides include `ADMIN_INTEGRATION.md`, `RIDER_PORTAL.md`, `RIDER_APPLICATIONS.md`, and `STOCK_UPDATES.md`.
- Design and verification notes include `DESIGN_UPDATE.md`, `CUSTOMER_PREVIEW_VALIDATION.md`, `PHONE_TESTING.md`, `PUBLIC_SCREENS.md`, and the screen captures in `docs/`.
- Team and external-service notes include `GITHUB_WORKFLOW.md`, `OPENSTREETMAP.md`, and `PHARMACY_PARTNERSHIP.md`.

## Local data and secrets

Keep `.env` files, database credentials, the virtual environment, Node dependencies, and private prescription uploads local. The root `.gitignore` excludes environment files, generated dependencies, SQLite development databases, and private uploads. Never place database credentials, Django secrets, or prescription files in frontend code, public assets, or committed documentation.
