# Website translation (free, self-hosted)

TRIEAGLE TIMES can publish translated versions of stories, videos, section names, website pages and the website's interface words. It uses **free, open-source models that you run yourself**. There is no paid AI or translation API, no API key and no credit system, and nothing falls back to a paid service.

**The e-newspaper is separate.** It is made in **English and Hindi only**, with its own issues, pages and PDFs. Translation never touches it, and its language selector can never show another language.

## Engines and licences

Licences were checked on the official pages on 2026-12-04. Model **weights** were checked, not just code.

| Engine | What it does | Licence |
|---|---|---|
| **IndicTrans2** (AI4Bharat): `indictrans2-en-indic`, `-indic-en`, `-indic-indic` | English ↔ the 22 scheduled Indian languages, and Indian ↔ Indian | Model checkpoints **MIT**; helper library IndicTransToolkit **MIT** |
| **Ollama** with **Qwen2.5-7B** | International languages (French, German, Spanish, Portuguese, Arabic, Chinese, Japanese, Korean) | **Apache-2.0**. Qwen2.5 **3B and smaller are "qwen-research" licensed and not for commercial use**; the system refuses them. |
| **LibreTranslate** (Argos models) | Optional, for other international pairs | Code AGPL-3.0 (fine to run unmodified as a separate server). **Argos model packages publish no licence in their index**, so the system refuses LibreTranslate until you record the licence you read inside the package, and refuses non-commercial (NC) licences. |

Each engine is a server on **your** machine or office network. Only local or private addresses are accepted.

## Supported languages

| Group | Languages | Engine |
|---|---|---|
| Indian | Hindi, Marathi, Gujarati, Urdu, Bengali, Tamil, Telugu, Kannada, Malayalam, Punjabi, Odia, Assamese, Sanskrit, Kashmiri, Nepali, Konkani, Sindhi, Manipuri, Bodo, Dogri, Maithili, Santali (plus English) | IndicTrans2 |
| International | French, German, Spanish, Portuguese, Arabic, Chinese, Japanese, Korean; more can be added under Languages & translation | Ollama (Qwen2.5-7B) or LibreTranslate |

**No language is switched on by default** (English and Hindi are the newsroom's own). A language appears on the website only after:

1. a translation pair into it has been **tested** (a sample sentence through the engine), **and**
2. a person who **reads that language** confirmed the sample is correct (**verified**).

Pairs an engine cannot handle are refused, so unsupported languages are never advertised. Translation quality for each language depends on the model; test with real stories before switching a language on.

## Where to run the translation server

**Hosting limits, honestly:**

- **On the live KVM 2 (2 CPU, 8 GB):** the website uses about 1.7 GB, so the small **English → Indian languages** model runs on the same server. It is limited to 1 CPU core and 3 GB of memory (the `translation` service, switched on with `COMPOSE_PROFILES=translation` in `.env`). Translating *Hindi* stories into other languages needs a second model; add it only if needed, or run it on the office PC.
- Free software still uses CPU, memory and disk on the machine that runs it.

| Machine | IndicTrans2 small ("dist", default) | IndicTrans2 1B | Qwen2.5-7B |
|---|---|---|---|
| Office PC, 16 GB RAM | ✅ about 3 GB for all three directions | ⚠️ tight | ✅ (about 5 GB) |
| VPS KVM 4 (16 GB) | ✅ with CPU limits | ❌ with the website | ⚠️ one at a time |
| VPS KVM 2 (8 GB) | ✅ English → Indian only (on the live server, capped) | ❌ | ❌ |

**Speed without a graphics card:** a 500-word story takes roughly 1–3 minutes with the small models. Translation runs in the background and readers never wait for it.

**Recommended:** the office PC, connected through the private WireGuard link described in [OFFICE_AI.md](OFFICE_AI.md). If the PC is off, translation requests wait in the queue and everything else keeps working. Manual translation also always works: edit any translation by hand in the review screen.

## On the live server (already installed)

The `translation` service runs on the KVM 2. One-time step: the model is free (MIT) but Hugging Face asks you to accept its terms, so it needs a free read token:

1. Create a free account at huggingface.co, open `ai4bharat/indictrans2-en-indic-dist-200M` and click **Agree and access repository**.
2. In your Hugging Face settings → **Access Tokens**, create a token of type **Read**.
3. In hPanel → VPS → **Browser terminal**, run this and paste the token when asked (it is not shown on screen and not saved in the command history):
   ```sh
   cd /opt/trieagle/infrastructure/production && read -rsp "Paste the Hugging Face token: " T && echo && sed -i '/^HF_TOKEN=/d' .env && echo "HF_TOKEN=$T" >> .env && unset T && docker compose up -d translation && echo DONE
   ```
4. In the newsroom → **Languages & translation**, switch IndicTrans2 on with the server address `http://translation:7860`, then test and verify each language as described below.

## Install IndicTrans2 (office PC or another server you control)

```sh
cd infrastructure/translation-server
docker build -t trieagle-indictrans2 .
# Listen only on the private link address (not the internet):
docker run -d --name indictrans2 --restart unless-stopped -p 10.88.0.2:7860:7860 -v indictrans-cache:/root/.cache trieagle-indictrans2
```

- The first translation downloads the models from Hugging Face, which is free (about 1 GB per direction for the small models).
- Set `INDICTRANS_SIZE=1B` for higher quality on a machine with more memory, and `INDICTRANS_THREADS=2` to leave CPU free for other work.
- Then go to **Newsroom → Languages & translation** (Super Admin):
  1. Switch IndicTrans2 on and enter `http://10.88.0.2:7860`.
  2. Add the pairs you want, for example English → Marathi.
  3. **Test** each pair, have a Marathi reader check the sample, and **Verify** it.
  4. Switch Marathi on for the website.

## Daily workflow

1. **Request.** From a story or video ("Translations" panel), or from **Translations → Translate…**, choose selected stories, a whole section, video titles and descriptions, section names, or the interface words, and pick the target languages.
2. **Machine draft.** The media worker translates in the background. Each draft is checked automatically:
   - **numbers** that changed (in any script's digits);
   - **quotation marks** that disappeared;
   - **glossary** terms not used as agreed;
   - output that is much shorter than the original.
3. **Review.** An editor compares original and translation side by side and corrects them; every save is a new version. Or the editor marks the draft as reviewed without changes.
4. **Approve.** Someone with approval rights approves. **Legal, political, investigative and breaking stories need a second person:** the approver cannot be the reviewer.
5. **Publish.** The translation goes live at `/mr/…` (for example) with a visible note that it was machine-assisted and checked by editors, and a link to the original.
6. **English ↔ Hindi** translations instead become a linked **article draft** in the newsroom ("Create article draft"). That draft goes through the normal editorial workflow and can be used in the Hindi or English e-paper.

**Safety rules:**

- **Nothing is overwritten.** A new machine draft never replaces the live version; it goes live only when approved and published. Every version is kept in the history.
- **Outdated:** when the original changes, its translations show "Outdated" in the newsroom, and the website says the original has been updated since the translation was published.

## Subtitles

For uploaded videos:

- Upload **SRT or WebVTT**, or build subtitles from the video's **approved transcript**.
- Translate a track into other languages; the timings stay the same.
- Edit any line, then approve. Viewers choose subtitles in the player.
- Download tracks as `.vtt`.
- YouTube and Vimeo videos use their own players, which subtitles cannot be added to.

**Not provided:** dubbed (spoken) translations. The original video and audio are never changed.

## Website behaviour in a translated language

- **Available:** home, sections, stories, video pages, website pages and search, showing **published translations only**.
- **Script and direction:** pages use the right font for each script (Noto, OFL licence, served from your own site), and right-to-left layout for Urdu, Kashmiri, Sindhi and Arabic.
- **Everything else** (e-paper, careers, live blogs, Shorts and so on) opens the English website. The **e-paper always stays English/Hindi**.
- **Inline formatting:** bold and links *inside* a paragraph are not carried into translations. Embedded videos and photos are kept from the original.
