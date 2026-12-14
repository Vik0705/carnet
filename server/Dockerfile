# Сервер обработки уроков Carnet для Hugging Face Spaces (Docker, бесплатный CPU).
FROM python:3.11-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*

# Hugging Face запускает контейнер от пользователя с uid 1000
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    DATA_DIR=/home/user/data \
    PYTHONUNBUFFERED=1
WORKDIR /home/user/app

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user torch --index-url https://download.pytorch.org/whl/cpu \
 && pip install --no-cache-dir --user -r requirements.txt

# Словарь (≈3 минуты) — отдельным слоем: при правке остального кода он не пересобирается
COPY --chown=user app/__init__.py app/dictionary.py app/build_dictionary.py app/
RUN python -m app.build_dictionary --out $DATA_DIR/dict.sqlite

# Модели и голоса основных языков — тоже заранее
COPY --chown=user app/nlp.py app/audio.py app/prefetch.py app/
RUN python -m app.prefetch fr en de es

COPY --chown=user . .
EXPOSE 7860
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "7860"]
