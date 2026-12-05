"""
TRIEAGLE TIMES — self-hosted IndicTrans2 translation server (free; no API key, no paid service).

Models (AI4Bharat IndicTrans2, MIT licence — verified on the official model cards 2026-12-04):
  en → Indian   ai4bharat/indictrans2-en-indic-dist-200M   (or -1B for higher quality)
  Indian → en   ai4bharat/indictrans2-indic-en-dist-200M   (or -1B)
  Indian → Indian ai4bharat/indictrans2-indic-indic-dist-320M (or -1B)
Pre/post-processing: IndicTransToolkit (MIT).

API (used by the TRIEAGLE TIMES newsroom; listen on a private address only):
  GET  /health     -> {"ok": true, "device": "cpu", "models": {...}, "loaded": [...]}
  POST /translate  {"src_lang": "eng_Latn", "tgt_lang": "mar_Deva", "sentences": ["..."]}
                   -> {"translations": ["..."], "model": "ai4bharat/indictrans2-en-indic-dist-200M"}

Models load on first use and stay in memory. Sizes: dist-200M ≈ 1 GB RAM each, 1B ≈ 4–5 GB.
"""
import os
import threading
import time
from typing import List

import torch
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel, Field
from transformers import AutoModelForSeq2SeqLM, AutoTokenizer

try:
    from IndicTransToolkit import IndicProcessor
except ImportError:  # older package layout
    from IndicTransToolkit.IndicTransToolkit import IndicProcessor

SIZE = os.environ.get("INDICTRANS_SIZE", "dist")  # "dist" (small, CPU-friendly) or "1B"
MODELS = {
    "en-indic": f"ai4bharat/indictrans2-en-indic-{'dist-200M' if SIZE == 'dist' else '1B'}",
    "indic-en": f"ai4bharat/indictrans2-indic-en-{'dist-200M' if SIZE == 'dist' else '1B'}",
    "indic-indic": f"ai4bharat/indictrans2-indic-indic-{'dist-320M' if SIZE == 'dist' else '1B'}",
}
DEVICE = "cuda" if torch.cuda.is_available() else "cpu"
BATCH = int(os.environ.get("INDICTRANS_BATCH", "8"))
THREADS = int(os.environ.get("INDICTRANS_THREADS", "0"))
if THREADS > 0:
    torch.set_num_threads(THREADS)  # keep CPU free for other work on a shared machine

# The 22 scheduled languages + English, as FLORES-200 codes (must match the newsroom catalogue).
CODES = {
    "eng_Latn", "hin_Deva", "mar_Deva", "guj_Gujr", "urd_Arab", "ben_Beng", "tam_Taml", "tel_Telu", "kan_Knda",
    "mal_Mlym", "pan_Guru", "ory_Orya", "asm_Beng", "san_Deva", "kas_Arab", "kas_Deva", "npi_Deva", "gom_Deva",
    "snd_Arab", "snd_Deva", "mni_Mtei", "mni_Beng", "brx_Deva", "doi_Deva", "mai_Deva", "sat_Olck",
}

app = FastAPI(title="TRIEAGLE TIMES IndicTrans2 server")
processor = IndicProcessor(inference=True)
_loaded = {}
_lock = threading.Lock()
# One translation at a time: on a small CPU server, parallel requests only compete for the same core
# and multiply memory use (each beam search holds its own buffers). Others wait their turn.
_infer = threading.Lock()


def direction(src: str, tgt: str) -> str:
    if src == "eng_Latn":
        return "en-indic"
    if tgt == "eng_Latn":
        return "indic-en"
    return "indic-indic"


def load(key: str):
    with _lock:
        if key not in _loaded:
            name = MODELS[key]
            tok = AutoTokenizer.from_pretrained(name, trust_remote_code=True)
            model = AutoModelForSeq2SeqLM.from_pretrained(name, trust_remote_code=True).to(DEVICE)
            model.eval()
            _loaded[key] = (tok, model)
        return _loaded[key]


class TranslateIn(BaseModel):
    src_lang: str
    tgt_lang: str
    sentences: List[str] = Field(..., max_length=256)


@app.get("/health")
def health():
    return {"ok": True, "device": DEVICE, "models": MODELS, "loaded": sorted(_loaded.keys()), "licence": "MIT (AI4Bharat IndicTrans2)"}


@app.post("/translate")
def translate(body: TranslateIn):
    if body.src_lang not in CODES or body.tgt_lang not in CODES:
        raise HTTPException(400, f"Unsupported language code (use FLORES-200 codes such as eng_Latn, mar_Deva)")
    if body.src_lang == body.tgt_lang:
        raise HTTPException(400, "Source and target are the same")
    key = direction(body.src_lang, body.tgt_lang)
    tok, model = load(key)
    with _infer:
        return _translate(body, key, tok, model)


def _translate(body: "TranslateIn", key: str, tok, model):
    started = time.time()
    out: List[str] = []
    # Empty strings are kept in place so the output always has one item per input.
    for i in range(0, len(body.sentences), BATCH):
        chunk = body.sentences[i : i + BATCH]
        idx = [j for j, s in enumerate(chunk) if s.strip()]
        res = [""] * len(chunk)
        if idx:
            batch = processor.preprocess_batch([chunk[j] for j in idx], src_lang=body.src_lang, tgt_lang=body.tgt_lang)
            enc = tok(batch, truncation=True, padding="longest", max_length=256, return_tensors="pt").to(DEVICE)
            with torch.inference_mode():
                gen = model.generate(**enc, use_cache=True, min_length=0, max_length=256, num_beams=5, num_return_sequences=1)
            dec = tok.batch_decode(gen, skip_special_tokens=True, clean_up_tokenization_spaces=True)
            dec = processor.postprocess_batch(dec, lang=body.tgt_lang)
            for j, t in zip(idx, dec):
                res[j] = t
        out.extend(res)
    if len(out) != len(body.sentences):
        raise HTTPException(500, "Incomplete translation")
    return {"translations": out, "model": MODELS[key], "seconds": round(time.time() - started, 2)}
