#!/bin/sh
# Downloads the local AI model once into the llmmodels volume (about 2 GB), then exits.
# Model: Llama 3.2 3B Instruct, Q4_K_M (Llama 3.2 Community Licence — commercial use allowed,
# "Built with Llama"). Already downloaded → nothing to do.
set -e
FILE="/models/${AI_MODEL_FILE:-Llama-3.2-3B-Instruct-Q4_K_M.gguf}"
URL="${AI_MODEL_URL:-https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf}"
if [ -s "$FILE" ]; then
  echo "model present: $FILE"
  exit 0
fi
curl -fL --retry 5 -o "$FILE.part" "$URL"
mv "$FILE.part" "$FILE"
echo "model downloaded: $FILE"
