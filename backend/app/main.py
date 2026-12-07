from fastapi import FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.api.routes import router as api_router

app = FastAPI(
    title="SynthGuard Run Explorer API",
    description="Simulated SynthGuard pipeline API. All pipeline output is simulated.",
    version="1.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(HTTPException)
async def http_exception_handler(_request: Request, exc: HTTPException) -> JSONResponse:
    return JSONResponse(
        status_code=exc.status_code,
        content={"detail": exc.detail, "simulated": True},
    )


@app.get("/health")
def health() -> dict[str, str | bool]:
    return {"status": "ok", "simulated": True}


app.include_router(api_router)
