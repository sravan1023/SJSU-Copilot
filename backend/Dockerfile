FROM python:3.14-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PORT=8080 \
    AUDIENCES_CONFIG_PATH=/app/config/audiences.json REQUIREMENT_TAGS_PATH=/app/config/requirement_tags.json
WORKDIR /app
COPY backend/requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt \
    && useradd --create-home --uid 10001 copilot \
    && install -d -o copilot -g copilot /app/logs
COPY backend/ .
COPY UI/src/config/audiences.json UI/src/config/requirement_tags.json ./config/
USER copilot
CMD ["sh", "-c", "exec uvicorn main:app --host 0.0.0.0 --port \"$PORT\" --workers 1 --no-proxy-headers"]
