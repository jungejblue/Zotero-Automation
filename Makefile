SHELL := /bin/sh
NAME := weekly-papers
VERSION := $(shell sed -n 's/.*"version": "\([^"]*\)".*/\1/p' plugin/manifest.json)
XPI := dist/$(NAME)-$(VERSION).xpi
NODE ?= node
PYTHON ?= python3
FILES := manifest.json bootstrap.js defaults.json core.js ranking.js discovery.js library.js runner.js pane.js pane.xhtml pane.css icon.svg

.PHONY: all build test check package
all: build

build:
	mkdir -p dist
	rm -f "$(XPI).tmp.zip"
	cd plugin && zip -q -X "../$(XPI).tmp.zip" $(FILES)
	unzip -tq "$(XPI).tmp.zip"
	mv "$(XPI).tmp.zip" "$(XPI)"

test:
	$(NODE) tests/weekly.test.js

check: test build

package: check
	$(PYTHON) scripts/package_guide.py
