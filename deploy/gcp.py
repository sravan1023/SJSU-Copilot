"""Deploy SJSUSS one stage at a time. Use backend's Python environment."""
import argparse
import json
import os
from pathlib import Path
import secrets
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from urllib.parse import urlsplit

from dotenv import dotenv_values

ROOT = Path(__file__).resolve().parents[1]
BACKEND = ROOT / "backend"
PROJECT = "project-cfd90a37-282f-49b5-9c0"
REGION = "us-west1"
SERVICE = "sjsuss"
REPO = "sjsuss"
HOSTING_SITE = "sjsuss-demo"  # Firebase Hosting site ID; must match firebase.json
SITE = f"https://{HOSTING_SITE}.web.app"
ACCOUNTS = ("sjsuss-backend", "sjsuss-jobs", "sjsuss-scheduler")
DB_SECRETS = ("SUPABASE_URL", "SUPABASE_SERVICE_KEY")
SERVICE_SECRETS = (*DB_SECRETS, "GOOGLE_EMBEDDING_KEY", "GROQ_API_KEY", "OPENCODE_GO_API_KEY",
                   "GUEST_JWT_SECRET")
JOBS = {
    "campus-refresh": ("campus.registration.refresh", "15m", "1", "0 5 * * *", DB_SECRETS),
    "intern-jobs-refresh": ("services.intern_jobs_refresh", "15m", "1", "0 6 * * *", DB_SECRETS),
    "kb-ingest": ("kb.ingest", "12h", "0", "0 1 * * 1", (*DB_SECRETS, "GOOGLE_EMBEDDING_KEY")),
    "memory-maintenance": ("services.memory_maintenance", "5m", "1", "30 3 * * *", DB_SECRETS),
}


def account(name):
    return f"{name}@{PROJECT}.iam.gserviceaccount.com"


def gcloud(*args, capture=False, cwd=ROOT, data=None):
    cli = shutil.which("gcloud.cmd") or shutil.which("gcloud")
    if not cli:
        for env in ("LOCALAPPDATA", "ProgramFiles(x86)", "ProgramFiles"):
            path = Path(os.environ.get(env, ".")) / "Google/Cloud SDK/google-cloud-sdk/bin/gcloud.cmd"
            if path.is_file():
                cli = str(path)
                break
    if not cli:
        raise SystemExit("Install Google Cloud CLI and sign in with gcloud auth login.")
    result = subprocess.run(
        [cli, *args, f"--project={PROJECT}", "--quiet"], cwd=cwd, check=True,
        input=data, stdout=subprocess.PIPE if capture else None,
    )
    return result.stdout.decode("utf-8").strip() if capture else None


def setup():
    gcloud("services", "enable", "run.googleapis.com", "artifactregistry.googleapis.com",
           "cloudbuild.googleapis.com", "secretmanager.googleapis.com", "cloudscheduler.googleapis.com",
           "storage.googleapis.com", "iam.googleapis.com", "firebase.googleapis.com",
           "firebasehosting.googleapis.com")
    existing = gcloud("iam", "service-accounts", "list", "--format=value(email)", capture=True).splitlines()
    for name in ACCOUNTS:
        if account(name) not in existing:
            gcloud("iam", "service-accounts", "create", name, f"--display-name=SJSUSS {name.removeprefix('sjsuss-')}")


def latest_version(name):
    version = gcloud("secrets", "versions", "list", name, "--filter=state:ENABLED",
                     "--sort-by=~createTime", "--limit=1", "--format=value(name)", capture=True)
    return version.rsplit("/", 1)[-1]


def provision_secrets():
    values = dotenv_values(BACKEND / ".env", interpolate=False)
    existing = {s.rsplit("/", 1)[-1] for s in gcloud(
        "secrets", "list", "--format=value(name)", capture=True).splitlines()}
    for name in SERVICE_SECRETS:
        if name not in existing:
            gcloud("secrets", "create", name, "--replication-policy=automatic")
        if not latest_version(name):
            value = secrets.token_urlsafe(48) if name == "GUEST_JWT_SECRET" else values.get(name)
            if not value:
                raise SystemExit(f"Missing local setting {name}")
            gcloud("secrets", "versions", "add", name, "--data-file=-", data=value.encode("utf-8"))
        accounts = ["sjsuss-backend"]
        if name in JOBS["kb-ingest"][4]:
            accounts.append("sjsuss-jobs")
        for name_of_sa in accounts:
            gcloud("secrets", "add-iam-policy-binding", name, f"--member=serviceAccount:{account(name_of_sa)}",
                   "--role=roles/secretmanager.secretAccessor", "--condition=None", "--format=none")


def check_upload():
    files = gcloud("meta", "list-files-for-upload", capture=True).splitlines()
    shared = {"UI/src/config/audiences.json", "UI/src/config/requirement_tags.json"}
    required = {".dockerignore", "backend/Dockerfile", "backend/requirements.txt", "backend/main.py",
                "backend/kb/seeds.json", "backend/services/intern_jobs_refresh.py",
                "backend/campus/faculty_office_hours.csv"} | shared
    normalized = {Path(f).as_posix().removeprefix("./") for f in files}
    forbidden = {".venv", ".git", "__pycache__", ".pytest_cache", "logs", "tests", "bench"}
    for name in normalized:
        parts = Path(name).parts
        if ((not name.startswith("backend/") and name not in shared and name != ".dockerignore")
                or any(p in forbidden or p == ".env" or p.startswith((".env.", ".test-tmp-")) for p in parts)
                or Path(name).name.startswith("faculty_bookings.json") or name.endswith((".log", ".pyc", ".tmp"))):
            raise SystemExit(f"Unexpected build upload file: {name}")
    if required - normalized:
        raise SystemExit(f"Missing build inputs: {sorted(required - normalized)}")
    print(f"Checked {len(normalized)} Cloud Build inputs.")
    return normalized


def local_build():
    # Docker Desktop can traverse unreadable Windows temp directories even
    # when ignored. Build from the exact files gcloud will send.
    files = check_upload()
    with tempfile.TemporaryDirectory() as tmp:
        for name in files:
            target = Path(tmp) / name
            target.parent.mkdir(parents=True, exist_ok=True)
            shutil.copyfile(ROOT / name, target)
        subprocess.run(["docker", "build", "-f", "backend/Dockerfile",
                        "-t", "sjsuss:local", "."], cwd=tmp, check=True)


def build(build_account=None):
    check_upload()
    existing = gcloud("artifacts", "repositories", "list", f"--location={REGION}",
                      "--format=value(name)", capture=True).splitlines()
    if REPO not in {r.rsplit("/", 1)[-1] for r in existing}:
        gcloud("artifacts", "repositories", "create", REPO, "--repository-format=docker",
               f"--location={REGION}")
    tag = datetime.now(timezone.utc).strftime("%Y%m%d-%H%M%S")
    image = f"{REGION}-docker.pkg.dev/{PROJECT}/{REPO}/{SERVICE}:{tag}"
    identity = ([f"--service-account=projects/{PROJECT}/serviceAccounts/{build_account}"]
                if build_account else [])
    gcloud("builds", "submit", ".", f"--region={REGION}", "--config=deploy/cloudbuild.yaml",
           f"--substitutions=_IMAGE={image}", *identity)
    print(f"Built {image}")


def secret_refs(names):
    refs = []
    for name in names:
        version = latest_version(name)
        if not version.isdecimal():
            raise SystemExit(f"No enabled version for {name}")
        refs.append(f"{name}={name}:{version}")
    return ",".join(refs)


def deploy_backend(image):
    if not image or not image.startswith(f"{REGION}-docker.pkg.dev/{PROJECT}/{REPO}/{SERVICE}"):
        raise SystemExit("Pass --image with the image printed by the build stage.")
    values = dotenv_values(BACKEND / ".env")
    # Only these application settings may be sent as plain configuration.
    plain = {k: values[k] for k in (
        "MODEL_FAST", "MODEL_QUALITY", "GROQ_FALLBACK_MODEL", "GROQ_FALLBACK_MODEL_FAST",
        "REASONING_EFFORT", "MAX_PROMPT_TOKENS", "MAX_COMPLETION_TOKENS", "SUPABASE_JWT_AUD",
        "JWKS_CACHE_SECONDS", "LOG_LEVEL", "RETRIEVAL_DEADLINE", "CRAWL_TIMEOUT", "BLOCKING_POOL_SIZE",
        "SEARCH_POOL_SIZE", "KB_TIMEOUT", "KB_MAX_CHUNKS", "KB_MIN_RANK", "KB_STRONG_RANK",
        "GUEST_RATE_PER_MIN", "GUEST_RATE_BURST", "USER_RATE_PER_MIN", "USER_RATE_BURST",
        "CHAT_QUOTA_ENABLED", "CHAT_QUOTA_USER", "CHAT_QUOTA_GUEST", "CHAT_QUOTA_WINDOW_HOURS",
        "IP_RATE_PER_MIN", "IP_RATE_BURST", "GUEST_SESSION_PER_HOUR", "GUEST_SESSION_BURST",
        "MAX_CONCURRENT_PER_PRINCIPAL", "REG_RATE_USER_PER_MIN", "REG_RATE_USER_BURST",
        "REG_RATE_GUEST_PER_MIN", "REG_RATE_GUEST_BURST", "REG_IP_RATE_PER_MIN", "REG_IP_RATE_BURST",
        "REG_API_ENABLED", "REG_CHAT_ENABLED", "DEGREE_CONTEXT_ENABLED", "FACULTY_HOURS_ENABLED",
        "NEARBY_DINING_ENABLED", "JOB_FETCHER_PERSIST_WORKER_RESULTS", "PIPELINE_KEY",
        "MEMORY_ENABLED", "MEMORY_LEARNING_ENABLED", "MEMORY_SUMMARIES_ENABLED", "MEMORY_RECALL_ENABLED",
        "MEMORY_IMPORT_ENABLED", "MEMORY_WORKER_ENABLED", "MEMORY_IGNORE_LEGACY_PROMPT",
        "MEMORY_READ_TIMEOUT_S", "MEMORY_PROVIDER_TOKENS_PER_MIN",
    ) if values.get(k)}
    plain.update(CLOUD_RUN_CLIENT_IP="true", KB_RETRIEVAL_ENABLED="true", RATE_LIMIT_ENABLED="true",
                 CRISIS_CARD_ENABLED="true", ALLOWED_ORIGINS=f"{SITE},https://{HOSTING_SITE}.firebaseapp.com")
    with tempfile.TemporaryDirectory() as tmp:
        env_file = Path(tmp) / "env.yaml"
        env_file.write_text(json.dumps(plain), encoding="utf-8")
        gcloud("run", "deploy", SERVICE, f"--image={image}", f"--region={REGION}",
               f"--service-account={account('sjsuss-backend')}", "--min=1", "--max=1", "--cpu=1",
               "--memory=1Gi", "--no-cpu-throttling" if plain.get("MEMORY_WORKER_ENABLED") == "true" else "--cpu-throttling",
               "--concurrency=80", "--timeout=300s",
               "--allow-unauthenticated", f"--env-vars-file={env_file}",
               f"--set-secrets={secret_refs(SERVICE_SECRETS)}")


def deploy_jobs():
    revision = gcloud("run", "services", "describe", SERVICE, f"--region={REGION}",
                      "--format=value(status.latestReadyRevisionName)", capture=True)
    image = gcloud("run", "revisions", "describe", revision, f"--region={REGION}",
                   "--format=value(status.imageDigest)", capture=True)
    if "@sha256:" not in image:
        raise SystemExit("Could not resolve the deployed image digest.")
    for name, (module, timeout, retries, _, required) in JOBS.items():
        gcloud("run", "jobs", "deploy", name, f"--image={image}", f"--region={REGION}",
               f"--service-account={account('sjsuss-jobs')}", "--tasks=1", "--parallelism=1",
               "--cpu=1", "--memory=1Gi", f"--task-timeout={timeout}", f"--max-retries={retries}",
               "--command=python", f"--args=-m,{module}", f"--set-secrets={secret_refs(required)}")
        gcloud("run", "jobs", "add-iam-policy-binding", name, f"--region={REGION}",
               f"--member=serviceAccount:{account('sjsuss-scheduler')}", "--role=roles/run.invoker",
               "--format=none")


def schedules():
    existing = {s.rsplit("/", 1)[-1] for s in gcloud("scheduler", "jobs", "list", f"--location={REGION}",
                                                        "--format=value(name)", capture=True).splitlines()}
    for name, (_, _, _, cron, _) in JOBS.items():
        uri = f"https://run.googleapis.com/v2/projects/{PROJECT}/locations/{REGION}/jobs/{name}:run"
        gcloud("scheduler", "jobs", "update" if name in existing else "create", "http", name,
               f"--location={REGION}", f"--schedule={cron}", "--time-zone=America/Los_Angeles",
               f"--uri={uri}", "--http-method=POST", f"--oauth-service-account-email={account('sjsuss-scheduler')}",
               "--max-retry-attempts=0")


def configure_hosting(enforce):
    url = gcloud("run", "services", "describe", SERVICE, f"--region={REGION}",
                 "--format=value(status.url)", capture=True)
    if not url.startswith("https://") or not (urlsplit(url).hostname or "").endswith(".run.app"):
        raise SystemExit("Expected the deployed service's HTTPS run.app URL.")
    config = ROOT / "firebase.json"
    hosting = json.loads(config.read_text(encoding="utf-8"))
    for entry in hosting["hosting"]["headers"][0]["headers"]:
        if entry["key"].startswith("Content-Security-Policy"):
            words = entry["value"].split()
            for index, word in enumerate(words):
                if word.startswith("https://") and word.endswith(".run.app"):
                    words[index] = url
            entry["value"] = " ".join(words)
            entry["key"] = "Content-Security-Policy" if enforce else "Content-Security-Policy-Report-Only"
    ui = ROOT / "UI"
    values = dotenv_values(ui / ".env")
    if not values.get("VITE_SUPABASE_ANON_KEY") or not values.get("VITE_SUPABASE_URL"):
        raise SystemExit("Set the UI's public Supabase URL and anon key before building.")
    revision = subprocess.check_output(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, text=True).strip()
    version = f"{revision} ({datetime.now(timezone.utc):%Y-%m-%d})"
    env = {**os.environ, "VITE_API_BASE": url, "VITE_SUPABASE_URL": values["VITE_SUPABASE_URL"],
           "VITE_SUPABASE_ANON_KEY": values["VITE_SUPABASE_ANON_KEY"], "VITE_ENABLE_JOB_FETCHER_SCHEDULER": "false",
           "VITE_APP_VERSION": version}
    npm = "npm.cmd" if os.name == "nt" else "npm"
    subprocess.run([npm, "run", "build"], cwd=ui, env=env, check=True)
    config.write_text(json.dumps(hosting, indent=2) + "\n", encoding="utf-8")
    print(f"Built Hosting assets for {url}.")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("stage", choices=("setup", "secrets", "check-upload", "local-build", "build", "backend",
                                          "jobs", "schedules", "hosting-report", "hosting-enforce"))
    parser.add_argument("--image", help="Artifact Registry image from the build stage")
    parser.add_argument("--build-account", default=account("sjsuss-build"),
                        help="Email of the authorized Cloud Build service account")
    args = parser.parse_args()
    if args.stage == "backend":
        deploy_backend(args.image)
    elif args.stage == "build":
        build(args.build_account)
    elif args.stage.startswith("hosting-"):
        configure_hosting(args.stage == "hosting-enforce")
    else:
        {"setup": setup, "secrets": provision_secrets, "check-upload": check_upload,
         "local-build": local_build, "jobs": deploy_jobs, "schedules": schedules}[args.stage]()
