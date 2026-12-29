# 🔑 bw-env - Secret Injection *(planned)*

> **Status: planned.** This page is linked from the navigation and will be written from real field notes once `bw-env` is documented end to end. See [TODO.md](TODO.md) for the current queue.

The intended story: how Bitwarden-backed secrets reach processes through RAM (`/dev/shm`) without landing in shell history, dotfiles or git, and why a locked vault must auto-lock on sleep.

**Related field notes:**
- [🐚 Zsh + env](system/zsh_env.md) - `.zshenv`/`.zprofile`/`.zshrc` triptych and `zsh -l -c` secret injection
- [🔐 bw-mcp](mcps/bw-mcp.md) - Bitwarden AI-blind vault proxy
