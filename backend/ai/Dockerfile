FROM python:3.12-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    HF_HUB_DISABLE_SYMLINKS_WARNING=1 \
    KOTOBA_CPU_INTRA_THREADS=2 \
    KOTOBA_CPU_INTER_THREADS=1 \
    KOTOBA_AI_HOST=0.0.0.0 \
    KOTOBA_AI_PORT=7860

RUN apt-get update && apt-get install -y --no-install-recommends \
    libgomp1 \
    libglib2.0-0 \
    libgl1 \
    && rm -rf /var/lib/apt/lists/*

RUN useradd -m -u 1000 user
WORKDIR /app

COPY requirements.txt ./
RUN pip install --no-cache-dir -r requirements.txt

COPY scripts/setup_models.py ./scripts/setup_models.py
RUN HF_HOME=/tmp/hf-build-cache python scripts/setup_models.py --no-verify \
    && rm -rf /tmp/hf-build-cache /app/models/*/.cache

COPY app/ ./app/
RUN chown -R user:user /app

USER user
ENV HF_HOME=/tmp/hf-cache
EXPOSE 7860

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
