import os

from dotenv import load_dotenv
from fastapi import FastAPI
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
import uvicorn

load_dotenv()

from logging_config import setup_logging

setup_logging()

from runtime import lifespan
from chat_quota import QuotaExceeded, quota_exceeded_handler, refund_reserved
from routers import account, chat, jobs, telemetry, guest, admin_kb, registration, admin_campus, resume, faculty_hours, nearby_dining, memory


async def _validation_error(request, exc: RequestValidationError):
    # The quota dependency runs before FastAPI parses the body, so a malformed
    # /api/chat request can reach 422 with a reservation already spent.
    await refund_reserved(request)
    return await request_validation_exception_handler(request, exc)


app = FastAPI(title="SJSU Student Support API", lifespan=lifespan)
app.add_exception_handler(QuotaExceeded, quota_exceeded_handler)
app.add_exception_handler(RequestValidationError, _validation_error)

# allow_origins=["*"] together with allow_credentials=True is rejected by
# browsers for credentialed requests and is far wider than this app needs. Set
# ALLOWED_ORIGINS to a comma-separated list in deployment.
DEFAULT_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
allowed_origins = [
    origin.strip()
    for origin in os.getenv("ALLOWED_ORIGINS", DEFAULT_ORIGINS).split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
    expose_headers=["Retry-After", "X-Request-Id", "Content-Disposition"],
)

app.include_router(chat.router, prefix="/api")
app.include_router(jobs.router, prefix="/api")
app.include_router(telemetry.router, prefix="/api")
app.include_router(guest.router, prefix="/api")
app.include_router(admin_kb.router, prefix="/api")
app.include_router(registration.router, prefix="/api")
app.include_router(admin_campus.router, prefix="/api")
app.include_router(resume.router, prefix="/api")
app.include_router(faculty_hours.router, prefix="/api")
app.include_router(nearby_dining.router, prefix="/api")
app.include_router(account.router, prefix="/api")
app.include_router(memory.router, prefix="/api")


@app.get("/")
def health():
    return {"status": "ok", "service": "sjsu-student-support-backend"}


if __name__ == "__main__":
    uvicorn.run("main:app", host="0.0.0.0", port=8000, reload=True)
