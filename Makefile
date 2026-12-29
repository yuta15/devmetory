PYTHON := $(if $(wildcard .venv/bin/python),.venv/bin/python,python3)
PROFILE ?=
export CODEX_ANALYTICS_PROFILE := $(if $(PROFILE),$(abspath $(PROFILE)),)
.PHONY: setup collect validate snapshot build start publish test
setup:
	uv sync --locked
	cd frontend && npm install
collect:
	$(PYTHON) -m log_analysis.collector $(if $(DIR),"$(DIR)",) --db analytics.sqlite3 $(if $(FORCE),--force,)
	$(MAKE) snapshot DIR="$(DIR)"
validate:
	$(PYTHON) -m log_analysis.validate --db analytics.sqlite3 $(if $(DIR),--directory "$(DIR)",)
snapshot: validate
	$(PYTHON) -m log_analysis.snapshot
build:
	cd frontend && npm run build
publish: collect
	$(MAKE) build
start:
	$(PYTHON) -m http.server 8765 --bind 127.0.0.1 --directory frontend/dist
test:
	$(PYTHON) -m unittest discover
	cd frontend && npm test

.PHONY: similarity-sample
similarity-sample:
	cd frontend && node audit-similarity.mjs sample --mode $(if $(MODE),$(MODE),combined)
