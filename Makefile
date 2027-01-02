PYTHON := $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
PROFILE ?=
AGENT ?=
DB ?= analytics.sqlite3
FRONTEND_DIR ?= frontend
SOURCE_ARGS = --agent "$(if $(AGENT),$(AGENT),auto)" $(if $(ROOT),--root "$(ROOT)",)
VERIFY_ARGS = $(SOURCE_ARGS) --db "$(DB)" $(if $(DIR),--directory "$(DIR)",)
export CODEX_ANALYTICS_PROFILE := $(if $(PROFILE),$(abspath $(PROFILE)),)
.PHONY: setup collect validate snapshot build start publish test hook-install hook-uninstall hook-status hook-drain
setup:
	uv sync --locked
	cd frontend && npm install
collect:
	$(PYTHON) -m log_analysis.collector $(if $(DIR),"$(DIR)",) $(SOURCE_ARGS) --db "$(DB)" $(if $(FORCE),--force,)
	$(PYTHON) -m log_analysis.snapshot $(VERIFY_ARGS) --frontend "$(FRONTEND_DIR)" --retry-changed
validate:
	$(PYTHON) -m log_analysis.validate $(VERIFY_ARGS)
snapshot:
	$(PYTHON) -m log_analysis.snapshot $(VERIFY_ARGS) --frontend "$(FRONTEND_DIR)"
hook-install:
	$(PYTHON) -m log_analysis.hooks install $(if $(AGENT),--agent "$(AGENT)",) $(if $(PROFILE),--profile "$(abspath $(PROFILE))",)
hook-uninstall:
	$(PYTHON) -m log_analysis.hooks uninstall $(if $(AGENT),--agent "$(AGENT)",)
hook-status:
	$(PYTHON) -m log_analysis.hooks status $(if $(AGENT),--agent "$(AGENT)",)
hook-drain:
	$(PYTHON) -m log_analysis.hooks drain
build:
	cd frontend && npm run build
publish: collect
	$(MAKE) build
start:
	cd frontend && DEVMETRY_PYTHON="$(if $(wildcard .venv/bin/python),$(abspath $(PYTHON)),$(PYTHON))" node .analysis-build/index.js
test:
	$(PYTHON) -m unittest discover
	cd frontend && npm test

.PHONY: similarity-sample
similarity-sample:
	cd frontend && node audit-similarity.mjs sample --mode $(if $(MODE),$(MODE),combined)
