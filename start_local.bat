@echo off
echo Starting 4DLabs Hub locally...
start "Hub Backend (8000)" cmd /k "cd /d E:\4dlabs-hub\backend && python -m uvicorn main:app --reload --port 8000"
start "Hub Frontend (3000)" cmd /k "cd /d E:\4dlabs-hub\frontend && npm run dev"
echo Both servers started in separate windows. Open http://localhost:3000
