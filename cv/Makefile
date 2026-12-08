#-------------------------------------------------------------------------------
# Makefile for Ashkan Mirzaei's CV
#
# Common commands (run from cv/ or with `make -C cv` from the repo root):
#   make           Build build/Ashkan_Mirzaei_CV.pdf
#   make open      Build and open the PDF in the default viewer
#   make watch     Rebuild automatically whenever .tex/.cls files change
#   make clean     Remove build outputs and temporary files
#-------------------------------------------------------------------------------

SRC       := cv.tex
BUILD_DIR := build
TARGET    := $(BUILD_DIR)/Ashkan_Mirzaei_CV.pdf
SOURCES   := $(SRC) cv.cls $(wildcard sections/*.tex)

ENGINE    ?= auto

.PHONY: all build open watch clean help

all: build

build: $(TARGET)

$(TARGET): $(SOURCES)
	@mkdir -p $(BUILD_DIR)
	@if [ "$(ENGINE)" = "tectonic" ] || { [ "$(ENGINE)" = "auto" ] && command -v tectonic >/dev/null 2>&1; }; then \
		tectonic --outdir $(BUILD_DIR) $(SRC); \
	elif [ "$(ENGINE)" = "latexmk" ] || { [ "$(ENGINE)" = "auto" ] && command -v latexmk >/dev/null 2>&1; }; then \
		latexmk -xelatex -interaction=nonstopmode -halt-on-error -outdir=$(BUILD_DIR) $(SRC); \
	else \
		echo "Error: No LaTeX engine found. Install Tectonic (brew install tectonic) or TeX Live (latexmk)." >&2; \
		exit 1; \
	fi
	@mv $(BUILD_DIR)/cv.pdf $(TARGET)
	@echo "Built $(CURDIR)/$(TARGET)"

open: build
	@if command -v open >/dev/null 2>&1; then \
		open $(TARGET); \
	elif command -v xdg-open >/dev/null 2>&1; then \
		xdg-open $(TARGET); \
	else \
		echo "PDF ready at $(CURDIR)/$(TARGET)"; \
	fi

watch:
	@if command -v fswatch >/dev/null 2>&1; then \
		$(MAKE) build; \
		fswatch -o $(SOURCES) | while read -r _; do $(MAKE) build; done; \
	elif [ "$(ENGINE)" = "latexmk" ] || { [ "$(ENGINE)" = "auto" ] && ! command -v tectonic >/dev/null 2>&1 && command -v latexmk >/dev/null 2>&1; }; then \
		mkdir -p $(BUILD_DIR); \
		latexmk -xelatex -pvc -interaction=nonstopmode -outdir=$(BUILD_DIR) $(SRC); \
	else \
		echo "Watching $(SOURCES) (Ctrl+C to stop)..."; \
		$(MAKE) build; \
		prev=""; \
		while true; do \
			curr=$$(cksum $(SOURCES) 2>/dev/null); \
			if [ "$$curr" != "$$prev" ] && [ -n "$$prev" ]; then \
				$(MAKE) build || true; \
			fi; \
			prev="$$curr"; \
			sleep 1; \
		done; \
	fi

clean:
	@rm -rf $(BUILD_DIR)

help:
	@echo "Targets:"
	@echo "  make           Build $(TARGET)"
	@echo "  make open      Build and open the PDF"
	@echo "  make watch     Watch sources and rebuild on save"
	@echo "  make clean     Remove $(BUILD_DIR)/"
	@echo "Override engine: make ENGINE=tectonic | ENGINE=latexmk"
