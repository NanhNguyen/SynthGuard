# SynthGuard Backend (Simulated Demo)

FastAPI backend for the SynthGuard Run Explorer. All pipeline output is simulated.

## Prerequisites

- Python 3.11+

## Setup (Windows)

Open PowerShell in the `backend/` directory:

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
```

If PowerShell blocks script execution, run:

```powershell
Set-ExecutionPolicy -ExecutionPolicy RemoteSigned -Scope CurrentUser
```

Or using Command Prompt (`cmd`):

```cmd
python -m venv .venv
.venv\Scripts\activate.bat
pip install -r requirements.txt
```

## Run the server

With the virtual environment activated in `backend/`:

```powershell
uvicorn app.main:app --reload --port 8000
```

Check the health endpoint:

```powershell
curl http://localhost:8000/health
```

Expected response:

```json
{"status": "ok", "simulated": true}
```

## Run tests

```powershell
pytest
```
