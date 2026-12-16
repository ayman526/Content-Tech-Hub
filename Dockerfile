# Contentech — single container image for Vercel's container runtime.
# Runs the Next.js app plus the Python PDF processor (services/pdf-processor),
# with the native tools the PDF/OCR pipelines shell out to:
# python3 + PyMuPDF/ocrmypdf, tesseract, poppler (pdftoppm/pdftohtml), chromium.

FROM node:22-bookworm-slim AS base
ENV DEBIAN_FRONTEND=noninteractive \
    PUPPETEER_SKIP_DOWNLOAD=true \
    NEXT_TELEMETRY_DISABLED=1
RUN apt-get update && apt-get install -y --no-install-recommends \
      python3 python3-venv python3-pip \
      tesseract-ocr tesseract-ocr-eng tesseract-ocr-ara tesseract-ocr-fra tesseract-ocr-deu tesseract-ocr-spa \
      ocrmypdf ghostscript unpaper pngquant \
      poppler-utils \
      chromium fonts-noto-core fonts-noto-cjk \
      ca-certificates curl \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app

# ── Python deps for scripts/*.py and the Flask PDF processor ────────────────
RUN python3 -m venv /app/.pythonlibs
ENV PATH="/app/.pythonlibs/bin:$PATH"
COPY services/pdf-processor/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt python-pptx lxml

# ── Node deps + build ───────────────────────────────────────────────────────
FROM base AS build
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npx prisma generate && npx next build

FROM base AS runtime
ENV NODE_ENV=production \
    PDF_PROCESSOR_SERVICE_URL=http://127.0.0.1:8001
COPY --from=build /app /app
RUN mkdir -p storage/pdfs storage/docx storage/images storage/pptx storage/studio-pdfs \
    && chmod +x scripts/start-container.sh
CMD ["scripts/start-container.sh"]
