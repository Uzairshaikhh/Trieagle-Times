# Self-hosted IndicTrans2 translation server (CPU). Build: docker build -t trieagle-indictrans2 .
# Run (private address only):  docker run -d --restart unless-stopped -p 10.88.0.2:7860:7860 -v indictrans-cache:/root/.cache trieagle-indictrans2
FROM python:3.11-slim
RUN apt-get update && apt-get install -y --no-install-recommends build-essential && rm -rf /var/lib/apt/lists/*
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir --extra-index-url https://download.pytorch.org/whl/cpu -r requirements.txt
COPY app.py .
ENV INDICTRANS_SIZE=dist INDICTRANS_BATCH=8
EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860", "--workers", "1"]
