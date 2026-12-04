# Running the free AI models on an office PC

The website runs on the hosting server (VPS). The optional AI features run on **one office computer**: translation drafts, photo caption ideas and audio/video transcription. The server reaches that computer through a **private encrypted link** (WireGuard).

- **Free:** Ollama, a Whisper server and WireGuard are all free, open-source software.
- **Nothing leaves your control:** stories, photos and recordings go only between your server and your office PC. No outside AI company sees them.
- **Nothing is opened on the office router:** the office PC connects *out* to the server.
- **Nothing breaks if the PC is off:** the AI buttons simply say the model isn't reachable, and transcription requests wait in a queue until the PC is back. Grammar checks, summaries, SEO checks and everything else keep working. They need no AI service.

> Using a **KVM 4 (16 GB)** server instead? Then the models can run on the server itself and you don't need any of this. See "Running the models on the server" at the end.

## What the office PC needs

| | |
|---|---|
| Memory | **16 GB RAM** (32 GB is more comfortable) |
| System | Windows 10/11 (64-bit), macOS, or Linux |
| Disk | About 20 GB free for the models |
| Graphics card | Optional. An NVIDIA card with 6 GB or more makes answers 5–10 times faster; without one it still works, just slower |
| Power | Switched on during working hours; it must also be on when transcriptions should run |

## Step 1: install Ollama (translation and captions)

1. Download **Ollama** from ollama.com and install it.
2. Open Command Prompt and download the models (a few GB each, one time only):
   ```
   ollama pull qwen2.5:7b
   ollama pull qwen2.5vl:7b
   ```
   - `qwen2.5:7b` writes the translation drafts and headline ideas. It handles Hindi reasonably well.
   - `qwen2.5vl:7b` suggests photo captions.
   - **Licences checked (2026-12-04):** Qwen2.5-7B and Qwen2.5-VL-7B are Apache-2.0, so commercial use is allowed. Do **not** use Qwen2.5 3B or smaller: they carry the "qwen-research" licence, which does not cover commercial use. For any other model, read its licence before installing it.
3. Let the server reach Ollama. Ollama normally listens only to the PC itself.
   - **Windows:** System → Environment variables → add `OLLAMA_HOST` with the value `0.0.0.0`. Then quit Ollama from the system tray and start it again.

## Step 2: install a Whisper server (transcription)

The newsroom talks to any Whisper server that offers the standard `/v1/audio/transcriptions` address. The simplest is **speaches** (formerly faster-whisper-server), run with Docker.

1. Install **Docker Desktop**. It is free for small businesses: under 250 employees and under $10 million revenue.
2. Start the server:
   ```
   docker run -d --name speaches --restart unless-stopped -p 8000:8000 ghcr.io/speaches-ai/speaches:latest-cpu
   ```
   With an NVIDIA graphics card, use the `latest-cuda` image and add `--gpus all`.
3. Download the speech model. Use a **multilingual** model (not one ending in `.en`) so Hindi works. The speaches documentation explains how; it is one command.
   - `Systran/faster-whisper-small`: good speed on a normal PC.
   - `Systran/faster-whisper-medium`: noticeably better Hindi, but slower without a graphics card.

## Step 3: connect the PC to the server (WireGuard)

1. **On the office PC:** install **WireGuard** from wireguard.com.
2. Click **Add Tunnel → Add empty tunnel**. Name it `trieagle`. The app shows this PC's **public key**; copy it.
3. **On the server**, run once, using the public key from the office PC:
   ```sh
   sudo sh infrastructure/office-ai/vps-setup-wireguard.sh "THE_OFFICE_PC_PUBLIC_KEY="
   ```
   It prints the **server's public key**.
4. If your provider has its own firewall (Hostinger: VPS → Firewall), allow **UDP port 51820** there.
5. **Back on the office PC**, complete the tunnel so it reads like this. Keep the `PrivateKey` line the app already filled in:
   ```
   [Interface]
   PrivateKey = (already filled in by the app)
   Address = 10.88.0.2/24

   [Peer]
   PublicKey = THE_SERVER_PUBLIC_KEY_FROM_STEP_3
   Endpoint = YOUR_VPS_IP:51820
   AllowedIPs = 10.88.0.1/32
   PersistentKeepalive = 25
   ```
   Click **Save**, then **Activate**. Tick "Start on boot" in the app's settings if available.
   `AllowedIPs = 10.88.0.1/32` means **only** traffic to the server goes through the link; the office's normal internet is unaffected.
6. **Allow only the server to use the AI programs.** In PowerShell as Administrator:
   ```powershell
   New-NetFirewallRule -DisplayName "Trieagle AI (server only)" -Direction Inbound -Protocol TCP -LocalPort 11434,8000 -RemoteAddress 10.88.0.1 -Action Allow
   ```
   If Windows asked earlier whether to allow Ollama or Docker on "public networks", answer **no** for public networks.

## Step 4: switch it on in the newsroom

In the newsroom, signed in as Super Admin: **Settings → AI assistance**.

| Setting | Value |
|---|---|
| Use a local model… | ✓ |
| Model server | `http://10.88.0.2:11434` |
| Text model | `qwen2.5:7b` |
| Photo model | `qwen2.5vl:7b` |
| Transcribe uploaded videos and podcasts | ✓ |
| Speech-to-text server | `http://10.88.0.2:8000` |
| Whisper model | `Systran/faster-whisper-small` |

Save. Both status lines should say **connected**. Then try it out:

- open a story → Assistant → **Create Hindi draft**;
- under a photo → **Caption ideas**;
- in a video or podcast → **Transcribe**.

## Good to know

- **Speed without a graphics card:**
  - A translation draft of a 500-word story takes about 1–3 minutes.
  - A caption takes 20–60 seconds.
  - Transcription runs at roughly real time with the small model; a 10-minute video takes about 10 minutes, in the background.
- **Quality:**
  - Translations are **drafts**. A fluent editor must check every sentence; the system flags any number that changed.
  - Transcripts mishear names. They stay hidden from readers until an editor corrects and approves them.
- **Safety:** the newsroom only accepts AI addresses on your own network. Paid or outside AI services cannot be entered.

## Running the models on the server instead (KVM 4, 16 GB)

1. Install Ollama on the server:
   ```sh
   curl -fsSL https://ollama.com/install.sh | sh
   ```
2. Let the site's programs (in Docker) reach Ollama, but nobody on the internet:
   - Run `systemctl edit ollama` and add:
     ```
     [Service]
     Environment=OLLAMA_HOST=0.0.0.0
     ```
   - Then:
     ```sh
     systemctl restart ollama
     ufw allow from 172.16.0.0/12 to any port 11434 proto tcp
     ufw deny 11434
     ```
   - Check that `ufw status` says **active**. In Hostinger's VPS firewall, do **not** open port 11434.
3. Start Whisper bound **only to Docker's internal address**. A Docker port published on 0.0.0.0 would bypass the firewall and be public:
   ```sh
   docker run -d --name speaches --restart unless-stopped -p 172.17.0.1:8000:8000 ghcr.io/speaches-ai/speaches:latest-cpu
   ```
4. In Settings → AI assistance, use `http://host.docker.internal:11434` and `http://host.docker.internal:8000`.
5. Check from your own computer that `http://YOUR_VPS_IP:11434` and `http://YOUR_VPS_IP:8000` do **not** open. They must time out.

On a 16 GB server, run one model at a time: `qwen2.5:7b` (about 5 GB) and `faster-whisper-small`. Skip the photo model, or load it only when needed. Do not use Qwen 3B models: their licence is not for commercial use.
