.PHONY: push build preview hf-remote deploy-hf

HF_SPACE ?= https://huggingface.co/spaces/KpihX/techskills
HF_REPO ?= KpihX/techskills
BUILD_CMD = uv run --no-project --with markdown --with pygments python scripts/build.py
UPLOAD_CMD = uv run --no-project --with huggingface_hub --with hf-xet python scripts/upload_hf.py

# Source push - GitHub Pages (docsify) and GitLab stay intact.
push:
	@echo "--> Pushing to all remotes (github & gitlab)..."
	git push gitlab HEAD
	git push github HEAD

# Compile Markdown tutorials + sidebar + assets into dist/ (self-contained static site).
build:
	@echo "--> Building static site into dist/..."
	$(BUILD_CMD)

preview: build
	@echo "--> Preview at http://localhost:8000/"
	python3 -m http.server 8000 --directory dist

hf-remote:
	@git remote get-url hf >/dev/null 2>&1 || git remote add hf $(HF_SPACE).git
	@git remote set-url hf $(HF_SPACE).git
	@echo "--> hf remote: $(HF_SPACE).git"

# Build and push the compiled dist/ tree to the Hugging Face Static Space.
# Uses the Hub API with Xet (git pre-receive rejects raw PNG blobs without git-xet).
deploy-hf: build hf-remote
	@echo "--> Deploying dist/ to $(HF_SPACE)..."
	$(UPLOAD_CMD) --repo $(HF_REPO)
